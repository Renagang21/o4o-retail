import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/** 약관·개인정보처리방침 판 관리와 동의 기록, 하단 사업자 정보 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

const policy = (kind: 'terms' | 'privacy', extra: Record<string, unknown> = {}) => ({
  kind,
  title: kind === 'terms' ? '이용약관' : '개인정보처리방침',
  content: `${kind} 본문입니다. 시험용 가상 문서.`,
  effectiveDate: '2026-12-07',
  ...extra,
});

describe('약관 판과 동의', () => {
  it('게시한 판에 동의를 받고, 다시 동의가 필요한 판만 다시 묻는다', async () => {
    const u = await signUp(t, 'member');
    expect((await u.request('POST', '/api/admin/policies', { body: policy('terms') })).status).toBe(403);

    const terms = await admin.request('POST', '/api/admin/policies', { body: policy('terms') });
    const privacy = await admin.request('POST', '/api/admin/policies', { body: policy('privacy') });
    expect(terms.body).toMatchObject({ version: 1, status: 'draft' });
    // 작성 중인 판은 공개되지 않는다
    expect((await t.app.inject({ method: 'GET', url: '/api/public/policies/terms' })).statusCode).toBe(404);
    await admin.request('POST', `/api/admin/policies/${terms.body.id}/publish`);
    await admin.request('POST', `/api/admin/policies/${privacy.body.id}/publish`);
    expect((await admin.request('POST', `/api/admin/policies/${terms.body.id}/publish`)).body.error.code).toBe('POLICY_NOT_DRAFT');

    const pub = JSON.parse((await t.app.inject({ method: 'GET', url: '/api/public/policies/terms' })).body);
    expect(pub).toMatchObject({ version: 1, title: '이용약관' });

    let me = await u.request('GET', '/api/me');
    expect(me.body.pendingPolicies.map((p: { kind: string }) => p.kind).sort()).toEqual(['privacy', 'terms']);
    await u.request('POST', '/api/me/policy-acceptances', { body: { documentIds: [terms.body.id, privacy.body.id] } });
    me = await u.request('GET', '/api/me');
    expect(me.body.pendingPolicies).toEqual([]);

    // 다시 동의가 필요 없는 개정은 묻지 않는다
    const minor = await admin.request('POST', '/api/admin/policies', { body: policy('terms', { content: '오탈자 수정한 약관 본문입니다.' }) });
    await admin.request('POST', `/api/admin/policies/${minor.body.id}/publish`);
    expect((await u.request('GET', '/api/me')).body.pendingPolicies).toEqual([]);
    // 이전 판 ID 로는 동의할 수 없다 (보관됨)
    expect((await u.request('POST', '/api/me/policy-acceptances', { body: { documentIds: [terms.body.id] } })).body.error.code).toBe('POLICY_CHANGED');

    const major = await admin.request('POST', '/api/admin/policies', {
      body: policy('privacy', { content: '수집 항목이 바뀐 처리방침 본문입니다.', requiresReacceptance: true, changeReason: '수집 항목 추가' }),
    });
    await admin.request('POST', `/api/admin/policies/${major.body.id}/publish`);
    me = await u.request('GET', '/api/me');
    expect(me.body.pendingPolicies).toEqual([expect.objectContaining({ kind: 'privacy', version: 2, changeReason: '수집 항목 추가' })]);
    const acc = await u.request('POST', '/api/me/policy-acceptances', { body: { documentIds: [major.body.id] } });
    expect(acc.body.pending).toEqual([]);

    const list = await admin.request('GET', '/api/admin/policies');
    expect(list.body.find((d: { id: string }) => d.id === major.body.id)).toMatchObject({ status: 'published', accepted: 1 });
    const hist = JSON.parse((await t.app.inject({ method: 'GET', url: '/api/public/policies/privacy' })).body);
    expect(hist.history.map((h: { version: number }) => h.version)).toEqual([2, 1]);
  });

  it('사업자 정보는 운영자가 넣은 값만 공개한다', async () => {
    expect(JSON.parse((await t.app.inject({ method: 'GET', url: '/api/public/legal-profile' })).body)).toEqual({});
    await admin.request('POST', '/api/admin/legal-profile', { body: { companyName: '가상 상호', email: 'help@example.test' } });
    expect(JSON.parse((await t.app.inject({ method: 'GET', url: '/api/public/legal-profile' })).body)).toEqual({
      companyName: '가상 상호',
      email: 'help@example.test',
    });
  });
});
