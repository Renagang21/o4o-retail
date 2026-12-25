import { ORG_HEADER } from '@o4o-retail/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureVerifiedEmailUser } from '../src/account.js';
import { mailOutbox, memberships, platformAdmins, user } from '../src/db/schema/index.js';
import { dispatchMail } from '../src/mail/outbox.js';
import type { MailMessage } from '../src/mail/mailer.js';
import { seedRoleTestEnvironment, ROLE_NAMES, type RoleAccounts } from '../src/scripts/role-test-seed.js';
import { checkIsolation } from '../src/scripts/review-seed.js';
import { activeOrg, createTestApp, makeAdmin, signUp } from './helpers.js';

/** 직역 시험 계정 네 개: 역할대로 쓰이고, 경영자·직원 권한 차이가 보이며, 메일·실제 목록과 섞이지 않는다 */

const ORIGIN = 'http://localhost:5173';
const password = randomBytes(18).toString('base64url');
const tag = randomUUID().slice(0, 6);
const accounts: RoleAccounts = {
  owner: `rt-owner-${tag}@example.test`,
  supplier: `rt-supplier-${tag}@example.test`,
  staff: `rt-staff-${tag}@example.test`,
  member: `rt-member-${tag}@example.test`,
};
const sent: MailMessage[] = [];
let t: Awaited<ReturnType<typeof createTestApp>>;
let seeded: Awaited<ReturnType<typeof seedRoleTestEnvironment>>;

beforeAll(async () => {
  t = await createTestApp({ env: { SUBSCRIPTION_ENFORCEMENT: 'on' }, mailer: { async send(m) { sent.push(m); } } });
  seeded = await seedRoleTestEnvironment(t.app, t.db, { accounts, password, origin: ORIGIN });
});
afterAll(async () => {
  await t?.app.close();
});

async function login(email: string) {
  const r = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password } });
  expect(r.statusCode, r.body).toBe(200);
  const cookie = ([] as string[]).concat(r.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  return (method: 'GET' | 'POST', url: string, opts: { org?: string; body?: unknown } = {}) =>
    t.app.inject({ method, url, headers: { cookie, origin: ORIGIN, ...(opts.org ? { [ORG_HEADER]: opts.org } : {}) }, ...(opts.body !== undefined ? { payload: opts.body as object } : {}) });
}

describe('직역 시험 계정', () => {
  it('네 계정은 인증을 마친 시험용 계정이고, 준비용 운영 권한은 남지 않는다', async () => {
    const rows = await t.db.select({ id: user.id, v: user.emailVerified, s: user.sandbox }).from(user).where(inArray(user.email, Object.values(accounts)));
    expect(rows).toHaveLength(4);
    for (const r of rows) expect([r.v, r.s]).toEqual([true, true]);
    expect(await t.db.$count(platformAdmins, eq(platformAdmins.userId, seeded.accounts.owner.userId))).toBe(0);
    const setup = await t.db.select({ id: user.id }).from(user).where(eq(user.name, '직역 시험 준비'));
    for (const u of setup) expect(await t.db.$count(platformAdmins, eq(platformAdmins.userId, u.id))).toBe(0);
    expect(seeded.orders).not.toBeNull();
    expect(seeded.products).toBe(3);
  });

  it('경영자·직원은 같은 매장, 공급자는 공급 사업체 경영자, 일반 회원은 사업체가 없다', async () => {
    const mine = async (userId: string) =>
      t.db.select({ orgId: memberships.orgId, role: memberships.role, status: memberships.status }).from(memberships).where(eq(memberships.userId, userId));
    expect(await mine(seeded.accounts.owner.userId)).toEqual([{ orgId: seeded.orgs.store, role: 'owner', status: 'active' }]);
    expect(await mine(seeded.accounts.staff.userId)).toEqual([{ orgId: seeded.orgs.store, role: 'staff', status: 'active' }]);
    expect(await mine(seeded.accounts.supplier.userId)).toEqual([{ orgId: seeded.orgs.supplier, role: 'owner', status: 'active' }]);
    expect(await mine(seeded.accounts.member.userId)).toEqual([]);
  });

  it('경영자는 발주를 보내고, 직원은 발주를 보고 초안을 만들지만 보내기는 못 한다', async () => {
    const owner = await login(accounts.owner);
    const staff = await login(accounts.staff);
    const store = seeded.orgs.store;
    expect((await staff('GET', '/api/org/orders', { org: store })).statusCode).toBe(200);
    const offers = await (await login(accounts.supplier))('GET', '/api/org/offers', { org: seeded.orgs.supplier });
    const productId = (JSON.parse(offers.body) as { product: { id: string } }[])[0]!.product.id;
    const draft = await staff('POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: seeded.orgs.supplier, items: [{ productId, quantity: 1 }] } });
    expect(draft.statusCode, draft.body).toBe(201);
    const id = JSON.parse(draft.body).id as string;
    expect((await staff('POST', `/api/org/orders/${id}/submit`, { org: store, body: {} })).statusCode).toBe(403);
    expect((await owner('POST', `/api/org/orders/${id}/submit`, { org: store, body: {} })).statusCode).toBe(200);
    // 구독 관리는 경영자만
    expect((await staff('GET', '/api/org/billing', { org: store })).statusCode).toBe(403);
    // 공급자는 받은 발주를 본다
    const supplier = await login(accounts.supplier);
    expect((await supplier('GET', '/api/org/supplier-orders', { org: seeded.orgs.supplier })).statusCode).toBe(200);
    // 일반 회원은 사업체 업무가 없다
    const member = await login(accounts.member);
    expect((await member('GET', '/api/org/orders', { org: store })).statusCode).toBe(403);
    expect((await member('GET', '/api/me')).statusCode).toBe(200);
  });

  it('시험 계정에는 업무 메일을 보내지 않고, 본인이 요청한 비밀번호 재설정 메일만 보낸다', async () => {
    while ((await dispatchMail(t.db, { async send(m) { sent.push(m); } })).claimed) {
      /* 남은 것 */
    }
    expect(sent.filter((m) => Object.values(accounts).includes(m.to))).toEqual([]);
    const before = await t.db.select({ s: mailOutbox.status, kind: mailOutbox.kind }).from(mailOutbox).where(eq(mailOutbox.toEmail, accounts.owner));
    expect(before.every((r) => r.s === 'skipped')).toBe(true);
    // 비밀번호 찾기는 그 계정의 유일한 복구 경로라 시험 계정 주소로도 나간다(o4o-management #45 8055624947 D1)
    await t.app.inject({ method: 'POST', url: '/api/auth/request-password-reset', headers: { origin: ORIGIN }, payload: { email: accounts.owner, redirectTo: `${ORIGIN}/reset-password` } });
    expect(sent.filter((m) => m.to === accounts.owner).map((m) => m.subject).join()).toContain('비밀번호');
    expect(sent.filter((m) => Object.values(accounts).includes(m.to) && m.to !== accounts.owner)).toEqual([]);
    const after = await t.db.select({ s: mailOutbox.status, kind: mailOutbox.kind }).from(mailOutbox).where(eq(mailOutbox.toEmail, accounts.owner));
    expect(after.filter((r) => r.kind === 'auth.reset').map((r) => r.s)).toEqual(['sent']);
    expect(after.filter((r) => r.kind !== 'auth.reset').every((r) => r.s === 'skipped')).toBe(true);
  });

  it('실제 회원과 섞이지 않는다: 시험 매장·공급자는 시험 쪽, 일반 회원도 시험 쪽으로 본다', async () => {
    expect((await checkIsolation(t.db)).ok).toBe(true);
    const admin = await signUp(t, 'rt-admin');
    await makeAdmin(t, admin);
    const real = await signUp(t, 'rt-real');
    const realStore = await activeOrg(admin, real, 'store', '실제 동네 가게');
    const products = await real.request('GET', `/api/products?q=${encodeURIComponent('[시험]')}`, { org: realStore });
    expect(products.status).toBe(200);
    expect(JSON.stringify(products.body)).not.toContain('[시험]');
    const memberSide = await t.db.execute<{ s: boolean }>(
      // userInSandbox 와 같은 판정: 시험용 계정은 사업체가 없어도 시험 쪽
      sql`select exists (select 1 from auth_user where id = ${seeded.accounts.member.userId} and sandbox) as s`,
    );
    expect(memberSide.rows[0]!.s).toBe(true);
  });

  it('다시 실행하면 계정·사업체·업무 자료를 새로 만들지 않는다', async () => {
    const again = await seedRoleTestEnvironment(t.app, t.db, { accounts, password, origin: ORIGIN });
    expect(again.orgs).toEqual({ store: seeded.orgs.store, supplier: seeded.orgs.supplier, created: false });
    expect(Object.values(again.accounts).every((a) => !a.created)).toBe(true);
    expect(again.orders).toBeNull();
    const names = await t.db.execute<{ n: number }>(sql`select count(*)::int as n from organizations where name in (${ROLE_NAMES.store}, ${ROLE_NAMES.supplier})`);
    expect(names.rows[0]!.n).toBe(2);
  });

  it('이미 있는 계정은 받은 비밀번호가 맞아야 쓴다(남의 계정을 시험 계정으로 바꾸지 않는다)', async () => {
    const email = `rt-other-${tag}@example.test`;
    await ensureVerifiedEmailUser(t.db, { email, password: 'someone-elses-password', name: '다른 사람' });
    await expect(seedRoleTestEnvironment(t.app, t.db, { accounts: { ...accounts, member: email }, password, origin: ORIGIN })).rejects.toThrow('비밀번호');
    const [row] = await t.db.select({ s: user.sandbox }).from(user).where(eq(user.email, email));
    expect(row!.s).toBe(false);
  });
});
