import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, kstToday } from '../src/policy.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 약관 판 수명주기: 초안 수정·삭제, 게시 원문 보존, 시행일·적용 종료일, 일반 7일·중대 30일 공지,
 * 개정 사유·신구 비교, 개별 통지·동의·거절 기록, 간주 동의, 게시 취소, 사업 참여 약관, 회원별 조회.
 * 시계를 옮겨(clock.days) 시행일이 지난 뒤를 시험한다.
 */

const clock = { days: 0 };
const base = kstToday();
const day = (n: number) => addDays(base, n);

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp({ now: () => new Date(Date.now() + clock.days * 86_400_000) });
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  // 게시 판은 트리거로 지울 수 없으므로 TRUNCATE 로 비운다(다른 시험 파일이 빈 상태를 가정)
  await t.db.execute(sql`truncate policy_notices, policy_acceptances, policy_documents`);
  await t.db.execute(sql`delete from legal_profile`);
  await t.app.close();
});

const pub = async (url: string) => {
  const res = await t.app.inject({ method: 'GET', url });
  return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? JSON.parse(res.body) : res.body, headers: res.headers };
};

const draft = (kind: string, extra: Record<string, unknown> = {}) => ({
  kind,
  title: `${kind} 시험 문서`,
  content: `제1조 목적\n시험용 가상 ${kind} 본문입니다.\n제2조 정의\n가상 정의입니다.`,
  effectiveDate: day(0),
  ...extra,
});

async function create(body: Record<string, unknown>) {
  const r = await admin.request('POST', '/api/admin/policies', { body });
  expect(r.status).toBe(201);
  return r.body.id as string;
}
const publish = (id: string) => admin.request('POST', `/api/admin/policies/${id}/publish`);

describe('약관 판 관리', () => {
  let termsV1 = '';
  let privacyV1 = '';
  let termsV2 = '';
  let member: Client;

  it('초안은 고치고 지울 수 있고 공개되지 않는다. 운영자만 관리한다', async () => {
    const u = await signUp(t, 'nobody');
    expect((await u.request('POST', '/api/admin/policies', { body: draft('terms') })).status).toBe(403);

    const tmp = await create(draft('terms', { title: '지울 초안' }));
    const patched = await admin.request('PATCH', `/api/admin/policies/${tmp}`, { body: { title: '고친 초안', content: '고친 본문입니다. 열 글자 이상.' } });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ title: '고친 초안', phase: 'draft' });
    expect((await pub('/api/public/policies/terms')).status).toBe(404);
    expect((await admin.request('DELETE', `/api/admin/policies/${tmp}`)).body).toEqual({ id: tmp, deleted: true });
  });

  it('최초 제정은 오늘 이후 시행일로 게시하고, 게시한 원문은 고치거나 지울 수 없다', async () => {
    const past = await create(draft('terms', { effectiveDate: day(-1) }));
    expect((await publish(past)).body.error.code).toBe('POLICY_DATE_PAST');
    await admin.request('DELETE', `/api/admin/policies/${past}`);

    termsV1 = await create(draft('terms'));
    privacyV1 = await create(draft('privacy'));
    const r = await publish(termsV1);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ phase: 'current', noticed: 0 });
    await publish(privacyV1);
    expect((await publish(termsV1)).body.error.code).toBe('POLICY_NOT_DRAFT');

    expect((await admin.request('PATCH', `/api/admin/policies/${termsV1}`, { body: { title: '몰래 고침' } })).body.error.code).toBe('POLICY_NOT_DRAFT');
    expect((await admin.request('DELETE', `/api/admin/policies/${termsV1}`)).body.error.code).toBe('POLICY_NOT_DRAFT');
    // DB 에서 직접 고쳐도 트리거가 막는다
    await expect(t.db.execute(sql`update policy_documents set content = '바꿈' where id = ${termsV1}`)).rejects.toThrow();
    await expect(t.db.execute(sql`delete from policy_documents where id = ${termsV1}`)).rejects.toThrow();
  });

  it('처음 가입한 회원만 작업공간 전에 동의하고, 동의 기록에는 IP·브라우저를 남기지 않는다', async () => {
    member = await signUp(t, 'member');
    // 가입 화면은 이용약관(동의)과 개인정보처리방침(안내)을 함께 보여 준다
    const signupList = await pub('/api/public/policies');
    expect(signupList.body.map((d: { kind: string }) => d.kind).sort()).toEqual(['privacy', 'terms']);
    let me = await member.request('GET', '/api/me');
    // 동의를 받는 것은 이용약관뿐이다. 개인정보처리방침은 동의 대상이 아니다
    expect(me.body.pendingPolicies.map((p: { kind: string }) => p.kind).sort()).toEqual(['terms']);
    expect(me.body.ageConfirmRequired).toBe(true);
    // 처리방침에 동의를 받지 않는다
    expect((await member.request('POST', '/api/me/policy-acceptances', { body: { documentIds: [termsV1, privacyV1], ageConfirmed: true } })).status).toBe(409);
    // 만 14세 이상 확인 없이는 동의를 마칠 수 없다
    const noAge = await member.request('POST', '/api/me/policy-acceptances', { body: { documentIds: [termsV1] } });
    expect(noAge.body.error.code).toBe('AGE_CONFIRM_REQUIRED');
    const acc = await member.request('POST', '/api/me/policy-acceptances', { body: { documentIds: [termsV1], ageConfirmed: true } });
    expect(acc.status).toBe(200);
    expect(acc.body.required).toEqual([]);
    expect(acc.body.ageConfirmRequired).toBe(false);
    me = await member.request('GET', '/api/me');
    expect(me.body.pendingPolicies).toEqual([]);
    expect(me.body.ageConfirmRequired).toBe(false);
    const [row] = (await t.db.execute(sql`select * from policy_acceptances where user_id = ${member.userId} and document_id = ${termsV1}`)).rows as Record<string, unknown>[];
    expect(row).toMatchObject({ method: 'signup', decision: 'accepted' });
    expect(row).not.toHaveProperty('ip');
    expect(row).not.toHaveProperty('user_agent');
  });

  it('개정은 사유가 있어야 하고 일반 7일·중대 30일 전에 공지해야 한다', async () => {
    const asInitial = await create(draft('terms', { effectiveDate: day(10), content: '개정 본문 첫 줄\n바뀐 둘째 줄입니다.' }));
    expect((await publish(asInitial)).body.error.code).toBe('POLICY_CHANGE_TYPE');
    await admin.request('PATCH', `/api/admin/policies/${asInitial}`, { body: { changeType: 'minor' } });
    expect((await publish(asInitial)).body.error.code).toBe('POLICY_REASON_REQUIRED');
    await admin.request('PATCH', `/api/admin/policies/${asInitial}`, { body: { changeReason: '용어 정리', effectiveDate: day(6) } });
    const short = await publish(asInitial);
    expect(short.body.error.code).toBe('POLICY_NOTICE_PERIOD');
    expect(short.body.error.message).toContain(day(7));

    await admin.request('PATCH', `/api/admin/policies/${asInitial}`, { body: { changeType: 'major', effectiveDate: day(29) } });
    expect((await publish(asInitial)).body.error.code).toBe('POLICY_NOTICE_PERIOD');
    await admin.request('DELETE', `/api/admin/policies/${asInitial}`);
  });

  it('일반 개정을 게시하면 회원에게 개별 통지하고 접근은 막지 않는다. 앞 판의 적용 종료일이 정해진다', async () => {
    termsV2 = await create(
      draft('terms', {
        effectiveDate: day(7),
        changeType: 'minor',
        changeReason: '용어 정리',
        comparison: '제2조: 정의 문구를 고쳤습니다.',
        content: `제1조 목적\n시험용 가상 terms 본문입니다.\n제2조 정의\n바뀐 정의입니다.`,
      }),
    );
    const r = await publish(termsV2);
    expect(r.status).toBe(200);
    expect(r.body.phase).toBe('scheduled');
    expect(r.body.noticed).toBeGreaterThanOrEqual(2);
    expect(r.body.previous).toMatchObject({ id: termsV1 });

    // 시행 예정 판이 있으면 그 범위에 또 게시할 수 없다
    const another = await create(draft('terms', { effectiveDate: day(40), changeType: 'minor', changeReason: '또 개정' }));
    expect((await publish(another)).body.error.code).toBe('POLICY_SCHEDULED_EXISTS');

    const me = await member.request('GET', '/api/me');
    expect(me.body.pendingPolicies).toEqual([]);
    expect(me.body.policyChanges).toEqual([expect.objectContaining({ id: termsV2, kind: 'terms', changeReason: '용어 정리', phase: 'scheduled' })]);

    const page = await pub('/api/public/policies/terms');
    expect(page.body).toMatchObject({ id: termsV1, phase: 'current', effectiveTo: day(6), upcoming: { id: termsV2, effectiveDate: day(7) } });
    // 이력: 게시한 판만(초안·삭제한 초안 제외), 최신 판부터
    expect(page.body.history.map((h: { id: string }) => h.id)).toEqual([termsV2, termsV1]);

    const diff = await pub(`/api/public/policies/terms/versions/${page.body.upcoming.version}/diff`);
    expect(diff.status).toBe(200);
    expect(diff.body.comparison).toContain('제2조');
    expect(diff.body.lines).toEqual(
      expect.arrayContaining([
        { op: 'del', text: '가상 정의입니다.' },
        { op: 'add', text: '바뀐 정의입니다.' },
        { op: 'same', text: '제1조 목적' },
      ]),
    );

    const file = await pub(`/api/public/policies/terms/versions/${page.body.version}/download`);
    expect(file.status).toBe(200);
    expect(String(file.headers['content-disposition'])).toContain('attachment');
    expect(file.body).toContain('적용 기간:');
    expect(file.body).toContain('시험용 가상 terms 본문입니다.');
    // 스크립트 없이 읽는 지금 판 글: 내려받기와 같은 글, 첨부 아님(웹 noscript 가 가리킴)
    const text = await pub('/api/public/policies/terms/text');
    expect(text.status).toBe(200);
    expect(String(text.headers['content-type'])).toContain('text/plain');
    expect(text.headers['content-disposition']).toBeUndefined();
    expect(text.body).toBe(file.body);
    expect((await pub('/api/public/policies/participation/text')).status).toBe(404);
    await admin.request('DELETE', `/api/admin/policies/${another}`);
  });

  it('회원은 거절·동의할 수 있고 기록은 쌓이기만 한다. 거절하면 계약 해지를 안내한다', async () => {
    const no = await member.request('POST', '/api/me/policy-responses', { body: { documentId: termsV2, decision: 'rejected' } });
    expect(no.status).toBe(200);
    expect(no.body.nextAction).toContain('해지');
    expect(no.body.applied.find((d: { id: string }) => d.id === termsV2).state).toBe('rejected');
    const yes = await member.request('POST', '/api/me/policy-responses', { body: { documentId: termsV2, decision: 'accepted' } });
    expect(yes.body.applied.find((d: { id: string }) => d.id === termsV2).state).toBe('accepted');
    expect(yes.body.changes).toEqual([]);
    await expect(t.db.execute(sql`update policy_acceptances set decision = 'accepted' where user_id = ${member.userId}`)).rejects.toThrow();

    const list = await admin.request('GET', '/api/admin/policies');
    expect(list.body.find((d: { id: string }) => d.id === termsV2).responses).toMatchObject({ accepted: 1, rejected: 0 });
    const detail = await admin.request('GET', `/api/admin/policies/${termsV2}`);
    expect(detail.body.diff.from.id).toBe(termsV1);
  });

  it('시행일이 지나면 새 판이 적용되고, 통지받고 거절하지 않은 회원은 동의로 본다', async () => {
    const quiet = await signUp(t, 'quiet');
    await quiet.request('POST', '/api/me/policy-acceptances', { body: { documentIds: (await pub('/api/public/policies')).body.map((d: { id: string }) => d.id) } });
    // 가입 때 시행 예정 판까지 동의했다
    expect((await quiet.request('GET', '/api/me/policies')).body.changes).toEqual([]);

    const silent = (await t.db.execute(sql`select user_id from policy_notices where document_id = ${termsV2} and user_id <> ${member.userId} limit 1`)).rows[0] as { user_id: string };
    clock.days = 8;
    try {
      const page = await pub('/api/public/policies/terms');
      expect(page.body.id).toBe(termsV2);
      expect(page.body.history.find((h: { id: string }) => h.id === termsV1).phase).toBe('ended');
      const old = await pub(`/api/public/policies/terms/versions/${page.body.history.find((h: { id: string }) => h.id === termsV1).version}`);
      expect(old.body.content).toContain('가상 정의입니다.');

      const found = await t.db.execute(sql`select email from auth_user where id = ${silent.user_id}`);
      const look = await admin.request('GET', `/api/admin/policy-members?email=${encodeURIComponent((found.rows[0] as { email: string }).email)}`);
      expect(look.status).toBe(200);
      expect(look.body.applied.find((d: { id: string }) => d.id === termsV2).state).toBe('deemed');
    } finally {
      clock.days = 0;
    }
  });

  it('시행 전 판은 게시를 취소할 수 있고 앞 판이 계속 적용된다', async () => {
    const v = await create(draft('privacy', { effectiveDate: day(30), changeType: 'major', changeReason: '수집 항목 추가' }));
    expect((await publish(v)).status).toBe(200);
    expect((await pub('/api/public/policies/privacy')).body.effectiveTo).toBe(day(29));
    const w = await admin.request('POST', `/api/admin/policies/${v}/withdraw`);
    expect(w.status).toBe(200);
    expect(w.body.reopened).toMatchObject({ id: privacyV1 });
    expect((await pub('/api/public/policies/privacy')).body).toMatchObject({ id: privacyV1, effectiveTo: null, upcoming: null });
    expect((await admin.request('POST', `/api/admin/policies/${v}/withdraw`)).body.error.code).toBe('POLICY_NOT_SCHEDULED');
    expect((await admin.request('POST', `/api/admin/policies/${termsV1}/withdraw`)).body.error.code).toBe('POLICY_NOT_SCHEDULED');
    // 게시 취소한 판도 원문은 남는다
    expect((await admin.request('GET', `/api/admin/policies/${v}`)).body).toMatchObject({ status: 'withdrawn', phase: 'withdrawn' });
  });
});

describe('사업 참여 약관', () => {
  it('유형별 참여 약관이 게시돼 있으면 동의해야 신청할 수 있다', async () => {
    const id = await create(draft('participation', { audience: 'store', title: '매장 참여 약관' }));
    expect((await publish(id)).status).toBe(200);
    const shown = await pub('/api/public/participation-policies/store');
    expect(shown.body.map((d: { id: string }) => d.id)).toEqual([id]);

    const owner = await signUp(t, 'owner');
    const without = await owner.request('POST', '/api/organizations', { body: { kind: 'store', name: '가상 매장' } });
    expect(without.status).toBe(409);
    expect(without.body.error.code).toBe('POLICY_CONSENT_REQUIRED');
    const ok = await owner.request('POST', '/api/organizations', { body: { kind: 'store', name: '가상 매장', policyDocumentIds: [id] } });
    expect(ok.status).toBe(201);
    // 다른 유형은 약관이 없으면 그대로 신청한다
    expect((await owner.request('POST', '/api/organizations', { body: { kind: 'supplier', name: '가상 공급자' } })).status).toBe(201);

    const state = await owner.request('GET', '/api/me/policies');
    expect(state.body.applied.find((d: { id: string }) => d.id === id)).toMatchObject({ state: 'accepted', method: 'participation', audience: 'store' });
  });

  it('사업자 정보는 운영자가 넣은 값만 공개한다', async () => {
    expect((await pub('/api/public/legal-profile')).body).toEqual({});
    await admin.request('POST', '/api/admin/legal-profile', { body: { companyName: '가상 상호', email: 'help@example.test' } });
    expect((await pub('/api/public/legal-profile')).body).toEqual({ companyName: '가상 상호', email: 'help@example.test' });
  });
});
