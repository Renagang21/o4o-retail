import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymizedEmail } from '../src/account.js';
import { auditLogs, memberships, policyAcceptances, policyDocuments, user, verification, withdrawnAccounts } from '../src/db/schema/index.js';
import { contentHash, kstToday } from '../src/policy.js';
import { runRetention } from '../src/retention.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 회원 탈퇴: 익명화(행은 남김) → 로그인·세션·구성원 권한 끊김, 약관 동의 증빙은 그대로, 원래 연락처는 분리 보관.
 * 혼자 경영자인 사업체가 있으면 막는다. 보존기간 정리 작업은 기본이 ‘건수 보고’다.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'wadmin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

async function signIn(email: string) {
  return t.app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: { origin: 'http://localhost:5173' },
    payload: { email, password: 'correct-horse-battery' },
  });
}

describe('회원 탈퇴', () => {
  it('확인 문구가 없으면 거절하고, 혼자 경영자인 사업체가 있으면 막는다', async () => {
    const owner = await signUp(t, 'wowner');
    expect((await owner.request('POST', '/api/me/withdraw', { body: { confirm: '예' } })).status).toBe(400);
    await activeOrg(admin, owner, 'store', '탈퇴 시험 매장');
    const r = await owner.request('POST', '/api/me/withdraw', { body: { confirm: '탈퇴' } });
    expect(r.status).toBe(409);
    expect(r.body.error.code, JSON.stringify(r.body)).toBe('LAST_OWNER');
  });

  it('본인 탈퇴: 익명화·로그인 차단·구성원 해제, 동의 증빙과 분리 보관 정보는 남는다', async () => {
    const owner = await signUp(t, 'wowner2');
    const staff = await signUp(t, 'wstaff');
    const org = await activeOrg(admin, owner, 'store', '직원 탈퇴 매장');
    await t.db.insert(memberships).values({ orgId: org, userId: staff.userId, role: 'staff', status: 'active' });

    // 약관 동의 기록(증빙)을 하나 남겨 둔다
    const content = '탈퇴 시험용 약관 본문입니다.';
    const [doc] = await t.db
      .insert(policyDocuments)
      .values({ kind: 'terms', audience: 'store', version: 9000 + Math.floor(Math.random() * 900), title: '시험', content, contentHash: contentHash(content), effectiveDate: kstToday(), status: 'draft', createdBy: admin.userId })
      .returning();
    await t.db.insert(policyAcceptances).values({ userId: staff.userId, documentId: doc!.id, kind: 'terms', audience: 'store', version: doc!.version, contentHash: doc!.contentHash });

    // 인증 코드: 탈퇴 회원의 비밀번호 재설정 코드는 지우고, 다른 회원 것은 남긴다
    const soon = new Date(Date.now() + 3_600_000);
    const [mine] = await t.db.insert(verification).values({ id: `v-${staff.userId}`, identifier: 'reset-password:mine', value: staff.userId, expiresAt: soon }).returning();
    const [others] = await t.db.insert(verification).values({ id: `v-${owner.userId}`, identifier: 'reset-password:others', value: owner.userId, expiresAt: soon }).returning();

    const res = await staff.request('POST', '/api/me/withdraw', { body: { confirm: '탈퇴', reason: '폐업' } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.retainUntil).toBe(`${Number(kstToday().slice(0, 4)) + 5}${kstToday().slice(4)}`);

    const u = await t.db.query.user.findFirst({ where: eq(user.id, staff.userId) });
    expect(u?.email).toBe(anonymizedEmail(staff.userId));
    expect(u?.name).toBe('탈퇴 회원');
    expect(u?.withdrawnAt).toBeTruthy();

    // 세션이 끊기고 다시 로그인할 수 없다
    expect((await staff.request('GET', '/api/me')).status).toBe(401);
    expect((await signIn(staff.email)).statusCode).not.toBe(200);

    expect(await t.db.query.verification.findFirst({ where: eq(verification.id, mine!.id) })).toBeUndefined();
    expect(await t.db.query.verification.findFirst({ where: eq(verification.id, others!.id) })).toBeTruthy();
    await t.db.delete(verification).where(eq(verification.id, others!.id));

    const m = await t.db.query.memberships.findFirst({ where: eq(memberships.userId, staff.userId) });
    expect(m?.status).toBe('revoked');

    const acc = await t.db.select().from(policyAcceptances).where(eq(policyAcceptances.userId, staff.userId));
    expect(acc).toHaveLength(1);
    const kept = await t.db.query.withdrawnAccounts.findFirst({ where: eq(withdrawnAccounts.userId, staff.userId) });
    expect(kept?.email).toBe(staff.email);
    expect(kept?.processedBy).toBe('self');

    // 같은 이메일로 새로 가입할 수 있다(이전 계정과 섞이지 않음)
    const again = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin: 'http://localhost:5173' },
      payload: { email: staff.email, password: 'correct-horse-battery', name: '재가입' },
    });
    expect(again.statusCode).toBe(200);
    expect(JSON.parse(again.body).user.id).not.toBe(staff.userId);

    await t.db.execute(sql`delete from policy_acceptances where document_id = ${doc!.id}`);
    await t.db.execute(sql`delete from policy_documents where id = ${doc!.id}`);
  });

  it('운영자 탈퇴 처리·회원 목록·보존 정보 조회(감사 기록)', async () => {
    const member = await signUp(t, 'wmember');
    const other = await signUp(t, 'wother');
    expect((await other.request('POST', `/api/admin/users/${member.userId}/withdraw`, { body: { reason: '요청' } })).status).toBe(403);
    expect((await admin.request('POST', `/api/admin/users/${member.userId}/withdraw`, { body: { reason: '' } })).status).toBe(400);

    const list = await admin.request('GET', `/api/admin/users?q=${encodeURIComponent(member.email)}`);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body.map((r: { id: string }) => r.id)).toEqual([member.userId]);

    const done = await admin.request('POST', `/api/admin/users/${member.userId}/withdraw`, { body: { reason: '문의함 탈퇴 요청' } });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((await admin.request('POST', `/api/admin/users/${member.userId}/withdraw`, { body: { reason: '두 번' } })).body.error.code).toBe('ALREADY_WITHDRAWN');

    // 기본 목록에서는 빠지고, ‘탈퇴만’에서 보인다(익명 이름)
    expect((await admin.request('GET', `/api/admin/users?q=${encodeURIComponent(member.email)}`)).body).toHaveLength(0);
    const only = await admin.request('GET', `/api/admin/users?withdrawn=only&q=${member.userId.slice(0, 6).toLowerCase()}`);
    expect(only.status).toBe(200);

    const found = await admin.request('GET', `/api/admin/withdrawn-accounts?email=${encodeURIComponent(member.email)}`);
    expect(found.body[0].processedBy).toBe(`admin:${admin.userId}`);
    const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.action, 'account.withdrawn_lookup'));
    expect(logs.length).toBeGreaterThan(0);

    // 운영자 본인은 탈퇴할 수 없다
    expect((await admin.request('POST', '/api/me/withdraw', { body: { confirm: '탈퇴' } })).body.error.code).toBe('ADMIN_ACCOUNT');
  });
});

describe('보존기간 정리', () => {
  it('기본은 건수만 보고하고, purge 일 때 기한 지난 기록만 지운다', async () => {
    const old = new Date(Date.now() - 800 * 86400_000);
    const [row] = await t.db.insert(auditLogs).values({ actorUserId: null, action: 'retention.test', targetType: 'system', targetId: 'x', createdAt: old }).returning();
    const fresh = await t.db.insert(auditLogs).values({ actorUserId: null, action: 'retention.test', targetType: 'system', targetId: 'y' }).returning();

    const report = await runRetention(t.db);
    expect(report.purged).toBe(false);
    expect(report.counts.auditLogs).toBeGreaterThanOrEqual(1);
    expect(await t.db.query.auditLogs.findFirst({ where: eq(auditLogs.id, row!.id) })).toBeTruthy();

    const done = await runRetention(t.db, { purge: true });
    expect(done.counts.auditLogs).toBeGreaterThanOrEqual(1);
    expect(await t.db.query.auditLogs.findFirst({ where: eq(auditLogs.id, row!.id) })).toBeUndefined();
    expect(await t.db.query.auditLogs.findFirst({ where: eq(auditLogs.id, fresh[0]!.id) })).toBeTruthy();
  });
});
