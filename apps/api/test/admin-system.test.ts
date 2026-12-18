import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { adminOverviewItems } from '@o4o-retail/shared';
import { auditLogs, organizations, platformAdmins } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/*
 * A4: 시스템 상태, 최종 삭제 3구분, 막아 둔 QR 목록, 할 일 요약 빠진 5종.
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let boss: Client;
let op: Client;
let owner: Client;

beforeAll(async () => {
  t = await createTestApp();
  boss = await signUp(t, 'sys-boss');
  await makeAdmin(t, boss);
  op = await signUp(t, 'sys-op');
  // 담당 업무를 모두 맡겨도 운영자는 관리자 전용 화면을 쓸 수 없다
  await t.db.insert(platformAdmins).values({ userId: op.userId, role: 'operator', duties: ['members', 'products', 'cooperation', 'content', 'support', 'usage'] });
  owner = await signUp(t, 'sys-owner');
});
afterAll(async () => {
  await t?.app.close();
});

describe('시스템 상태', () => {
  it('DB 응답·마이그레이션·설정 켜짐·회원 요약을 보이고, 비밀값은 내보내지 않는다', async () => {
    const r = await boss.request('GET', '/api/admin/system');
    expect(r.status).toBe(200);
    expect(r.body.database).toMatchObject({ ok: true });
    expect(r.body.migrations.applied).toBeGreaterThan(30);
    expect(r.body.config).toMatchObject({ fileStorage: expect.any(String), payments: expect.any(Boolean), adminGoogleOnly: expect.any(Boolean) });
    expect(r.body.users.n).toBeGreaterThan(0);
    expect(JSON.stringify(r.body)).not.toMatch(/secret|password|BETTER_AUTH/i);
    expect((await op.request('GET', '/api/admin/system')).status).toBe(403);
    expect((await owner.request('GET', '/api/admin/system')).status).toBe(403);
  });
});

describe('시험 메일', () => {
  it('메일이 꺼져 있으면 알리고, 켜져 있으면 요청한 관리자 본인에게 한 통 보낸다', async () => {
    expect((await boss.request('POST', '/api/admin/system/test-mail')).body.error.code).toBe('MAIL_OFF');
    expect((await op.request('POST', '/api/admin/system/test-mail')).status).toBe(403);
    const sent: { to: string; subject: string }[] = [];
    const m = await createTestApp({ mailer: { send: async (x) => void sent.push(x) } });
    try {
      const admin = await signUp(m, 'sys-mail');
      await makeAdmin(m, admin);
      const r = await admin.request('POST', '/api/admin/system/test-mail');
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.sent).toBe(true);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.subject).toContain('시험 메일');
    } finally {
      await m.app.close();
    }
  });
});

describe('할 일 요약', () => {
  it('정정 요청·신고·포럼 요청·결제 실패·계약 종료 임박을 세고, 등록부의 항목과 같다', async () => {
    const store = await activeOrg(boss, owner, 'store', '요약 시험 매장');
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const before = (await boss.request('GET', '/api/admin/overview')).body;
    await t.db.update(organizations).set({ contractEndsOn: soon }).where(eq(organizations.id, store));
    const r = await boss.request('GET', '/api/admin/overview');
    expect(r.status).toBe(200);
    for (const k of Object.keys(adminOverviewItems)) expect(typeof r.body[k], k).toBe('number');
    expect(r.body.terminationsDue).toBe(before.terminationsDue + 1);
  });
});

describe('막아 둔 QR', () => {
  it('막은 QR 을 최근 것부터 보이고, 풀면 목록에서 빠진다', async () => {
    const store = await activeOrg(boss, owner, 'store', 'QR 막기 시험 매장');
    const qr = await owner.request('POST', '/api/org/qr-codes', { org: store, body: { label: '입구', targetType: 'link', url: 'https://example.com/a' } });
    expect(qr.status).toBe(200);
    const code = qr.body.code as string;
    expect((await op.request('POST', `/api/admin/qr-codes/${code}/block`, { body: { reason: '피싱 신고' } })).status).toBe(200);
    let list = await op.request('GET', '/api/admin/qr-codes/blocked');
    expect(list.body[0]).toMatchObject({ code, label: '입구', blockedReason: '피싱 신고', orgName: 'QR 막기 시험 매장' });
    expect((await owner.request('GET', '/api/admin/qr-codes/blocked')).status).toBe(403);
    await op.request('POST', `/api/admin/qr-codes/${code}/unblock`);
    list = await op.request('GET', '/api/admin/qr-codes/blocked');
    expect(list.body.some((q: { code: string }) => q.code === code)).toBe(false);
  });
});

describe('최종 삭제', () => {
  it('두 가지 미리 보기를 보이고, 전체 관리자만 쓸 수 있다(보존기간 정리는 매일 자동)', async () => {
    const r = await boss.request('GET', '/api/admin/purge');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ confirmText: '최종 삭제', sandbox: expect.any(Object), closed: expect.any(Object) });
    expect(r.body).not.toHaveProperty('retention');
    expect(r.body.keeps.map((k: { item: string }) => k.item)).toEqual(expect.arrayContaining(['OAuth 연결 설정(외부 AI 앱 등록)', '결제·환불 기록']));
    expect(r.body.closed).not.toHaveProperty('deletableIds');
    expect((await op.request('GET', '/api/admin/purge')).status).toBe(403);
    expect((await op.request('POST', '/api/admin/purge/closed', { body: { confirm: 0, confirmText: '최종 삭제', reason: '정리' } })).status).toBe(403);
    expect((await boss.request('POST', '/api/admin/purge/retention', { body: { confirm: 0, confirmText: '최종 삭제', reason: '정리' } })).status).toBe(400);
  });

  it('확인 글이 다르거나 건수가 바뀌었으면 지우지 않는다', async () => {
    const view = (await boss.request('GET', '/api/admin/purge')).body;
    const wrongText = await boss.request('POST', '/api/admin/purge/closed', { body: { confirm: view.closed.deletable, confirmText: '삭제', reason: '정리' } });
    expect(wrongText.body.error.code).toBe('CONFIRM_TEXT');
    const changed = await boss.request('POST', '/api/admin/purge/closed', { body: { confirm: view.closed.deletable + 1, confirmText: '최종 삭제', reason: '정리' } });
    expect(changed.body.error.code).toBe('PURGE_CHANGED');
    expect((await boss.request('POST', '/api/admin/purge/closed', { body: { confirm: 0, confirmText: '최종 삭제', reason: 'x' } })).status).toBe(400); // 사유 2자 이상
  });

  it('시험용 사업체를 지우되 OAuth 연결 설정은 남기고 감사 기록을 남긴다', async () => {
    const store = await activeOrg(boss, owner, 'store', '최종 삭제 시험 매장');
    await t.db.update(organizations).set({ sandbox: true }).where(eq(organizations.id, store));
    const oauthBefore = Number((await t.db.execute<{ n: number }>(sql`select count(*)::int as n from oauth_client`)).rows[0]!.n);
    const view = (await boss.request('GET', '/api/admin/purge')).body.sandbox;
    expect(view.orgs.map((o: { id: string }) => o.id)).toContain(store);
    if (view.blocks.length) {
      // 다른 시험 파일이 남긴 시험용 사업체가 막고 있으면 실행은 거절된다
      const r = await boss.request('POST', '/api/admin/purge/sandbox', { body: { confirm: 0, confirmText: '최종 삭제', reason: '시험 자료 정리' } });
      expect(r.body.error.code).toBe('PURGE_BLOCKED');
      return;
    }
    const r = await boss.request('POST', '/api/admin/purge/sandbox', { body: { confirm: view.deletable, confirmText: '최종 삭제', reason: '시험 자료 정리' } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.deleted).toBe(view.deletable);
    expect(await t.db.query.organizations.findFirst({ where: eq(organizations.id, store) })).toBeUndefined();
    expect(Number((await t.db.execute<{ n: number }>(sql`select count(*)::int as n from oauth_client`)).rows[0]!.n)).toBe(oauthBefore);
    const log = await t.db.query.auditLogs.findFirst({ where: eq(auditLogs.action, 'purge.sandbox_data'), orderBy: (a, { desc }) => desc(a.createdAt) });
    expect(log).toMatchObject({ actorUserId: boss.userId, detail: expect.objectContaining({ reason: '시험 자료 정리' }) });
  });
});
