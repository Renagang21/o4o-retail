import { randomBytes } from 'node:crypto';
import { normalizeGtin } from '@o4o-retail/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { operatorKakaoConnections, opsAlertState, platformAdmins, userNotices } from '../src/db/schema/index.js';
import type { Mailer, MailMessage } from '../src/mail/mailer.js';
import { alertPath, operatorAlerts, runMemberKakao, runOpsAlerts } from '../src/modules/ops-alerts.js';
import { createGrantBox, KakaoGatewayError, type Grant, type KakaoGateway } from '../src/ops-kakao.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 운영자 알림 수용시험: 관리자 대시보드 알림 목록, 이메일·카카오톡(가짜 PlayMCP) 발송,
 * 같은 내용 반복 방지·6시간 뒤 재알림·하루 요약 1회, 토큰 갱신·실패 시 다시 연결, 하루 한도, 해제.
 */

const KEY = randomBytes(32).toString('hex');
const sent: MailMessage[] = [];
const mailer: Mailer = { send: async (m) => void sent.push(m) };
const memos: { access: string; text: string }[] = [];
const fake = { refreshFails: false, refreshed: 0 };
const kakao: KakaoGateway = {
  async exchange(token) {
    if (token !== 'good-ott') throw new KakaoGatewayError(400, 'OTT_REJECTED');
    return { access: 'acc-1', refresh: 'ref-1', expires: Date.now() + 3600_000 };
  },
  async refresh(prev: Grant) {
    fake.refreshed++;
    if (fake.refreshFails) throw new KakaoGatewayError(400);
    return { access: `${prev.access}-new`, refresh: prev.refresh, expires: Date.now() + 3600_000 };
  },
  async send(access, text) {
    if (text !== undefined) memos.push({ access, text });
  },
};

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
const box = createGrantBox(KEY);
const deps = (now: Date, kakaoDailyLimit = 20) => ({ mailer, kakao, box, appOrigin: 'http://localhost:5173', kakaoDailyLimit, now });

beforeAll(async () => {
  t = await createTestApp({ mailer, kakao, env: { BILLING_ENCRYPTION_KEY: KEY } });
  admin = await signUp(t, 'ops-admin');
  await makeAdmin(t, admin);
  await t.db.delete(opsAlertState);
});
afterAll(async () => {
  await t.app.close();
});

describe('운영자 알림', () => {
  it('관리자 화면에 작업 지연·처리 대기 알림이 보이고, 운영자만 본다', async () => {
    const user = await signUp(t, 'ops-user');
    expect((await user.request('GET', '/api/admin/alerts')).status).toBe(403);
    // 처리 대기 하나 만들기(승인 대기 사업체)
    expect((await user.request('POST', '/api/organizations', { body: { kind: 'store', name: '알림 시험 매장' } })).status).toBe(201);
    const r = await admin.request('GET', '/api/admin/alerts');
    expect(r.status).toBe(200);
    const keys = (r.body.alerts as { key: string; level: string }[]).map((a) => a.key);
    expect(keys).toContain('pending:orgsPending');
    expect(keys.some((k) => k.startsWith('job-'))).toBe(true);
  });

  it('카카오톡 연결: 잘못된 코드는 거절, 맞는 코드는 암호화해 저장, 시험 발송', async () => {
    expect((await admin.request('GET', '/api/admin/kakao-alerts')).body).toMatchObject({ available: true, connected: false });
    expect((await admin.request('POST', '/api/admin/kakao-alerts/connection', { body: { token: 'bad' } })).body.error.code).toBe('OTT_REJECTED');
    expect((await admin.request('POST', '/api/admin/kakao-alerts/connection', { body: { token: 'good-ott' } })).status).toBe(200);
    const [row] = await t.db.select().from(operatorKakaoConnections).where(eq(operatorKakaoConnections.userId, admin.userId));
    expect(row!.credentialCipher).toBeTruthy();
    expect(row!.credentialCipher).not.toContain('acc-1');
    expect((await admin.request('POST', '/api/admin/kakao-alerts/test')).status).toBe(200);
    expect(memos.at(-1)!.text).toContain('카카오톡 알림 시험');
  });

  it('같은 내용은 한 번, 6시간 뒤 다시, 하루 요약은 9시 이후 하루 한 번', async () => {
    memos.length = 0;
    sent.length = 0;
    // 상품 운영만 맡은 운영자: 승인 대기·정기 작업 오류는 받지 않는다
    const op = await signUp(t, 'ops-duty-products');
    await t.db.insert(platformAdmins).values({ userId: op.userId, role: 'operator', duties: ['products'] });
    const at10 = new Date('2026-12-09T01:00:00Z'); // 한국 10시
    const first = await runOpsAlerts(t.db, deps(at10));
    expect(first).toMatchObject({ urgentSent: true, digestSent: true, kakao: 2 });
    expect(sent.some((m) => m.to === admin.email && m.subject.includes('운영 확인 필요'))).toBe(true);
    expect(sent.some((m) => m.subject.includes('오늘 처리 대기'))).toBe(true);
    expect(memos.every((m) => m.text.length <= 200)).toBe(true);
    const opMails = sent.filter((m) => m.to === op.email);
    expect(opMails.some((m) => m.subject.includes('운영 확인 필요'))).toBe(false);
    expect(opMails.every((m) => !m.text.includes('승인 대기 사업체') && !m.text.includes('정기 작업'))).toBe(true);
    // 링크는 실제 처리 화면: 한 종류면 그 대기 목록, 여러 종류 요약은 운영 홈(대기 업무 목록), 정기 작업 오류는 시스템 상태.
    // 같은 시험 DB 를 다른 시험이 함께 써 대기 종류 수가 달라질 수 있으므로 지금 대기 목록으로 기대값을 정한다
    const pending = (await operatorAlerts(t.db, at10)).filter((a) => a.level === 'pending');
    const bossDigest = sent.find((m) => m.to === admin.email && m.subject.includes('오늘 처리 대기'));
    expect(bossDigest?.text).toContain(`http://localhost:5173${alertPath(pending)}\n`);
    const bossUrgent = sent.find((m) => m.to === admin.email && m.subject.includes('운영 확인 필요'));
    expect(bossUrgent?.text).toContain('http://localhost:5173/admin/system');
    expect(alertPath([{ path: '/operations/support/inquiries' }, { path: '/operations/support/inquiries' }])).toBe('/operations/support/inquiries');
    expect(alertPath([{ path: '/operations/support/inquiries' }, { path: '/operations/products/review' }])).toBe('/operations');
    // 바로 다시: 보내지 않는다
    const again = await runOpsAlerts(t.db, deps(new Date(at10.getTime() + 10 * 60_000)));
    expect(again).toMatchObject({ urgentSent: false, digestSent: false, kakao: 0 });
    // 7시간 뒤(같은 날 17시): 급한 알림만 다시
    const later = await runOpsAlerts(t.db, deps(new Date(at10.getTime() + 7 * 3600_000)));
    expect(later).toMatchObject({ urgentSent: true, digestSent: false });
  });

  it('하루 한도를 넘으면 건너뛰고, 토큰이 곧 끝나면 갱신, 갱신 실패면 다시 연결 필요', async () => {
    const next = new Date('2026-12-10T01:00:00Z');
    // 한도 1: 이미 오늘(12-10) 보낸 것이 없으니 1건만
    const limited = await runOpsAlerts(t.db, deps(next, 1));
    expect(limited.kakao).toBe(1);
    // 토큰을 곧 끝나게 바꾼다 → 갱신 후 발송
    // 만료 시각은 시험 속 시각 기준(실제 오늘 날짜와 겹쳐도 같은 결과)
    const day3 = new Date('2026-12-11T01:00:00Z');
    const soon = box.seal(admin.userId, { access: 'old', refresh: 'r', expires: day3.getTime() + 10_000 });
    await t.db.update(operatorKakaoConnections).set({ credentialCipher: soon, sentDay: null, sentCount: 0 }).where(eq(operatorKakaoConnections.userId, admin.userId));
    await t.db.delete(opsAlertState);
    const refreshed = await runOpsAlerts(t.db, deps(day3));
    expect(refreshed.kakao).toBeGreaterThan(0);
    expect(fake.refreshed).toBeGreaterThan(0);
    expect(memos.at(-1)!.access).toMatch(/^old-new/);
    // 갱신 실패 → 연결이 풀리고 관리자 화면에 '다시 연결 필요'
    fake.refreshFails = true;
    await t.db.update(operatorKakaoConnections).set({ credentialCipher: soon }).where(eq(operatorKakaoConnections.userId, admin.userId));
    await t.db.delete(opsAlertState);
    const failed = await runOpsAlerts(t.db, deps(new Date('2026-12-12T01:00:00Z')));
    expect(failed.kakaoFailed).toBeGreaterThan(0);
    expect((await admin.request('GET', '/api/admin/kakao-alerts')).body).toMatchObject({ connected: false, problem: 'reconnect_required' });
  });

  it('해제하면 더 보내지 않는다', async () => {
    fake.refreshFails = false;
    await admin.request('POST', '/api/admin/kakao-alerts/connection', { body: { token: 'good-ott' } });
    expect((await t.app.inject({ method: 'DELETE', url: '/api/admin/kakao-alerts/connection', headers: { cookie: admin.cookies, origin: 'http://localhost:5173' } })).statusCode).toBe(200);
    await t.db.delete(opsAlertState);
    const r = await runOpsAlerts(t.db, deps(new Date('2026-12-13T01:00:00Z')));
    expect(r.kakao).toBe(0);
  });

  it('회원도 같은 방식으로 연결하고, 연결 뒤 생긴 새 알림은 건수만 카카오톡으로 한 번 받는다', async () => {
    fake.refreshFails = false;
    const member = await signUp(t, 'kakao-member');
    expect((await member.request('GET', '/api/admin/kakao-alerts')).status).toBe(403);
    expect((await member.request('GET', '/api/me/kakao-alerts')).body).toMatchObject({ available: true, connected: false });
    // 처음 시작하기: 연동이 켜져 있으면 카카오톡 알림 연결을 안내하고, 연결하면 완료로 바뀐다
    const kakaoItem = async () => (await member.request('GET', '/api/me/getting-started')).body.personal.find((i: { key: string }) => i.key === 'kakao');
    expect(await kakaoItem()).toMatchObject({ state: 'todo', optional: true, href: '/my/settings#kakao' });
    // 연결 전 알림은 보내지 않는다
    await t.db.insert(userNotices).values({ userId: member.userId, kind: 'member.approved', message: '연결 전 알림' });
    expect((await member.request('POST', '/api/me/kakao-alerts/connection', { body: { token: 'good-ott' } })).status).toBe(200);
    expect((await kakaoItem()).state).toBe('done');
    const at = new Date(Date.now() + 60_000);
    expect(await runMemberKakao(t.db, deps(at), at)).toMatchObject({ kakao: 0 });
    await t.db.insert(userNotices).values([
      { userId: member.userId, kind: 'member.approved', message: '○○ 매장 승인', createdAt: new Date(at.getTime() + 1000) },
      { userId: member.userId, kind: 'member.approved', message: '△△ 매장 승인', createdAt: new Date(at.getTime() + 2000) },
    ]);
    memos.length = 0;
    const later = new Date(at.getTime() + 600_000);
    expect(await runMemberKakao(t.db, deps(later), later)).toMatchObject({ kakao: 1 });
    expect(memos.filter((m) => m.text.includes('새 알림 2건'))).toHaveLength(1);
    expect(memos.some((m) => m.text.includes('매장 승인'))).toBe(false); // 내용은 보내지 않는다
    const again = new Date(later.getTime() + 600_000);
    expect((await runMemberKakao(t.db, deps(again), again)).kakao).toBe(0);
    expect((await t.app.inject({ method: 'DELETE', url: '/api/me/kakao-alerts/connection', headers: { cookie: member.cookies, origin: 'http://localhost:5173' } })).statusCode).toBe(200);
    expect((await member.request('GET', '/api/me/kakao-alerts')).body).toMatchObject({ connected: false });
  });
});

/** 다른 시험과 겹치지 않는 바코드 */
function gtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error('unreachable');
}

describe('처리하면 대기 건수와 알림이 줄어든다', () => {
  it('사업 참여 승인·회원 문의 답변·상품 검수: 알림 링크는 그 처리 화면, 처리 뒤 건수가 하나 준다', async () => {
    const overview = async () => (await admin.request('GET', '/api/admin/overview')).body as Record<string, number>;
    const alertOf = async (k: string) => ((await admin.request('GET', '/api/admin/alerts')).body.alerts as { key: string; path: string }[]).find((a) => a.key === `pending:${k}`);
    const applicant = await signUp(t, 'flow-applicant');
    const before = (await overview()) as Record<string, number> & { orgsPending: number; inquiriesOpen: number; productsUnverified: number };

    // 사업 참여 신청 → 승인
    const org = await applicant.request('POST', '/api/organizations', { body: { kind: 'supplier', name: '흐름 시험 공급' } });
    expect(org.status).toBe(201);
    expect((await overview()).orgsPending).toBe(before.orgsPending + 1);
    expect((await alertOf('orgsPending'))!.path).toBe('/operations/members/approvals');
    expect((await admin.request('POST', `/api/admin/organizations/${org.body.id}/approve`)).status).toBe(200);
    expect((await overview()).orgsPending).toBe(before.orgsPending);

    // 회원 문의 → 답변
    const inq = await applicant.request('POST', '/api/inquiries', { body: { category: 'question', title: '흐름 시험 문의', body: '처리 뒤 건수가 줄어드는지' } });
    expect(inq.status).toBe(201);
    expect((await overview()).inquiriesOpen).toBe(before.inquiriesOpen + 1);
    expect((await alertOf('inquiriesOpen'))!.path).toContain('/operations/support');
    expect((await admin.request('POST', `/api/admin/inquiries/${inq.body.id}/answer`, { body: { answer: '확인했습니다.' } })).status).toBe(200);
    expect((await overview()).inquiriesOpen).toBe(before.inquiriesOpen);

    // 공급 상품 등록(검수 대기) → 검수
    const sub = await applicant.request('POST', '/api/org/supplier-import/submit', {
      org: org.body.id,
      body: { requestId: crypto.randomUUID(), rows: [{ name: '흐름 시험 상품', barcode: gtin(), supplierCode: 'FLOW-1', supplyPriceWon: 1000, stock: 5 }] },
    });
    expect(sub.status).toBe(200);
    expect((await overview()).productsUnverified).toBe(before.productsUnverified + 1);
    expect((await alertOf('productsUnverified'))!.path).toContain('/operations/products');
    expect((await admin.request('POST', `/api/admin/products/${sub.body.rows[0].productId}/review`, { body: { decision: 'verified' } })).status).toBe(200);
    expect((await overview()).productsUnverified).toBe(before.productsUnverified);
  });
});
