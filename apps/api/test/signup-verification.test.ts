import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureVerifiedEmailUser } from '../src/account.js';
import { account, memberships, user } from '../src/db/schema/index.js';
import { runRetention } from '../src/retention.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/** 이메일 가입은 메일 인증을 마쳐야 끝난다: 메일 없이는 가입을 받지 않고, 인증 전 신청은 회원 목록·집계에서 빠지며 7일 뒤 지운다 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp(); // 메일 발송 없음
  admin = await signUp(t, 'sv-admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t?.app.close();
});

const DAY = 86_400_000;
/** 인증을 마치지 않은 가입 신청(만든 지 days 일) */
async function applicant(label: string, days = 0) {
  const email = `${label}-${randomUUID().slice(0, 8)}@example.test`;
  const { userId } = await ensureVerifiedEmailUser(t.db, { email, password: 'correct-horse-battery', name: label });
  await t.db.update(user).set({ emailVerified: false, createdAt: new Date(Date.now() - days * DAY) }).where(eq(user.id, userId));
  return { email, userId };
}
const exists = async (id: string) => !!(await t.db.query.user.findFirst({ where: eq(user.id, id), columns: { id: true } }));

describe('이메일 가입 인증 필수', () => {
  it('메일 발송이 꺼져 있으면 이메일 가입을 받지 않는다', async () => {
    const r = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin: 'http://localhost:5173' },
      payload: { email: `nomail-${randomUUID().slice(0, 8)}@example.test`, password: 'correct-horse-battery', name: 'x' },
    });
    expect(r.statusCode).toBe(503);
    expect(r.json().code).toBe('MAIL_UNAVAILABLE');
  });

  it('인증 전 신청자는 로그인되지 않는다', async () => {
    const a = await applicant('sv-login');
    const r = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { origin: 'http://localhost:5173' },
      payload: { email: a.email, password: 'correct-horse-battery' },
    });
    expect(r.statusCode).toBe(403);
    expect(String(r.headers['set-cookie'] ?? '')).not.toContain('session_token=');
  });

  it('운영자 회원 목록·검색·집계에서 인증 전 신청자는 빠지고, 인증하면 보인다', async () => {
    const a = await applicant('sv-list');
    const q = `/api/admin/users?q=${encodeURIComponent(a.email)}`;
    expect((await admin.request('GET', q)).body).toEqual([]);
    const count = async () => (await t.db.execute<{ n: number }>(sql`select count(*)::int as n from auth_user where email_verified or withdrawn_at is not null`)).rows[0]!.n;
    const before = await count();
    await t.db.update(user).set({ emailVerified: true }).where(eq(user.id, a.userId));
    expect((await admin.request('GET', q)).body.map((r: { id: string }) => r.id)).toEqual([a.userId]);
    expect(await count()).toBe(before + 1);
  });
});

describe('인증 전 가입 신청 자동 정리(7일)', () => {
  it('7일 지난 신청만 지우고, 인증·소셜·구성원·운영자·탈퇴 계정과 최근 신청은 남긴다', async () => {
    const old = await applicant('sv-old', 8);
    const recent = await applicant('sv-recent', 2);
    const verified = await signUp(t, 'sv-verified');
    await t.db.update(user).set({ createdAt: new Date(Date.now() - 30 * DAY) }).where(eq(user.id, verified.userId));
    const social = await applicant('sv-social', 8);
    await t.db.insert(account).values({ id: randomUUID(), userId: social.userId, accountId: `g-${randomUUID()}`, providerId: 'google', createdAt: new Date(), updatedAt: new Date() });
    const owner = await signUp(t, 'sv-owner');
    const org = await activeOrg(admin, owner, 'store', '정리 시험 매장');
    const member = await applicant('sv-member', 8);
    await t.db.insert(memberships).values({ orgId: org, userId: member.userId, role: 'staff', status: 'active' });
    const withdrawn = await applicant('sv-withdrawn', 8);
    await t.db.update(user).set({ withdrawnAt: new Date() }).where(eq(user.id, withdrawn.userId));

    const dry = await runRetention(t.db, { dryRun: true });
    expect(dry.counts.unverifiedSignups).toBeGreaterThanOrEqual(1);
    expect(await exists(old.userId)).toBe(true);

    const done = await runRetention(t.db);
    expect(done.counts.unverifiedSignups).toBeGreaterThanOrEqual(1);
    expect(await exists(old.userId)).toBe(false);
    for (const keep of [recent.userId, verified.userId, social.userId, member.userId, withdrawn.userId, admin.userId]) expect(await exists(keep)).toBe(true);
  });
});
