import { randomBytes, randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { user } from '../src/db/schema/index.js';
import { checkReviewEnvironment, cleanupReviewEnvironment, REVIEW_PREFIX, seedReviewEnvironment, type ReviewSeedResult } from '../src/scripts/review-seed.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 심사 자료 확인·정리(--check / --cleanup).
 * - 미리 보기는 아무것도 지우지 않는다.
 * - 실제 정리는 이름이 [심사용]으로 시작하는 사업체와 그 자료만 지우고, 일반 사업체와 그 자료는 그대로 둔다.
 * - 심사·내부 계정은 탈퇴 처리(익명화)하고, OAuth 클라이언트 등록 정보(oauth_client)는 지우지 않는다.
 */

const ORIGIN = 'http://localhost:5173';
let t: Awaited<ReturnType<typeof createTestApp>>;
let seeded: ReviewSeedResult;
let admin: Client;
let normalOwner: Client;
let normalStore: string;
let normalProductId: string;
let normalContentId: string;
const domain = `rc-${randomUUID().slice(0, 6)}.example.test`;
const reviewerEmail = `rc-reviewer-${randomUUID().slice(0, 8)}@example.test`;
const isolationEmail = `rc-isolation-${randomUUID().slice(0, 8)}@example.test`;
const password = randomBytes(18).toString('base64url');
const opts = () => ({ emails: [reviewerEmail, isolationEmail], internalDomain: domain });

const count = async (q: string) => Number((await t.db.execute<{ n: number }>(sql.raw(q))).rows[0]!.n);
const snapshot = async () => ({
  orgs: await count('select count(*)::int as n from organizations'),
  orders: await count('select count(*)::int as n from orders'),
  products: await count('select count(*)::int as n from products'),
  listings: await count('select count(*)::int as n from store_listings'),
  contents: await count('select count(*)::int as n from content_items'),
  activeUsers: await count('select count(*)::int as n from auth_user where withdrawn_at is null'),
  oauthClients: await count('select count(*)::int as n from oauth_client'),
  consents: await count('select count(*)::int as n from policy_acceptances'),
});

beforeAll(async () => {
  t = await createTestApp();
  seeded = await seedReviewEnvironment(t.app, t.db, { reviewerEmail, reviewerPassword: password, origin: ORIGIN, internalDomain: domain, isolationEmail, isolationPassword: password });
  // 일반 사업체와 그 자료(지우면 안 된다)
  admin = await signUp(t, 'rc-admin');
  await makeAdmin(t, admin);
  normalOwner = await signUp(t, 'rc-normal');
  normalStore = await activeOrg(admin, normalOwner, 'store', '정리 시험 일반 매장');
  const p = await normalOwner.request('POST', '/api/org/products', { org: normalStore, body: { name: '정리 시험 일반 상품', barcode: '8800000000091' } });
  expect(p.status).toBe(201);
  normalProductId = p.body.id;
  const c = await normalOwner.request('POST', '/api/org/contents', { org: normalStore, body: { requestId: randomUUID(), title: '일반 매장 안내문', body: '<p>가상 안내</p>' } });
  expect(c.status).toBeLessThan(300);
  normalContentId = c.body.id;
  // 심사 계정과 일반 회원이 외부 AI 를 연결해 둔다(OAuth 클라이언트 등록 정보가 생긴다)
  const mcp = mcpClient(t);
  await mcp.connect(normalOwner, 'retail:read');
  const login = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email: reviewerEmail, password } });
  const set = login.headers['set-cookie'];
  const cookies = (Array.isArray(set) ? set : [set ?? '']).map((x) => x.split(';')[0]).join('; ');
  await mcp.connect({ userId: '', email: reviewerEmail, cookies, request: async () => ({ status: 0, body: null }) }, 'retail:read');
});
afterAll(async () => {
  await t.app.close();
});

const seededOrgIds = () => [seeded.orgs.store, seeded.orgs.supplier, seeded.orgs.coopA, seeded.orgs.coopB, seeded.isolation!.store];

describe('심사 자료 확인·정리', () => {
  it('--check: 심사 사업체·딸린 자료 수·정리할 계정을 보여 주고 아무것도 바꾸지 않는다', async () => {
    const before = await snapshot();
    const r = await checkReviewEnvironment(t.db, opts());
    const ids = r.orgs.map((o) => o.id);
    for (const id of seededOrgIds()) expect(ids).toContain(id);
    expect(ids).not.toContain(normalStore);
    expect(r.orgs.every((o) => o.name.startsWith(REVIEW_PREFIX))).toBe(true);
    expect(r.products).toBeGreaterThanOrEqual(seeded.products);
    expect(r.rows['orders.store_org_id']).toBeGreaterThanOrEqual(2);
    // 준비 계정·B 운영 보조(내부 도메인) + 심사 계정 + 격리 확인 계정
    expect(r.users).toHaveLength(4);
    expect(r.users.filter((u) => u.source === 'named')).toHaveLength(2);
    expect(r.blocks).toEqual([]);
    expect(r.oauthClients).toBe(before.oauthClients);
    expect(JSON.stringify(r)).not.toContain(reviewerEmail); // 이메일은 출력하지 않는다
    expect(await snapshot()).toEqual(before);
  });

  it('--cleanup 미리 보기는 아무것도 지우지 않는다', async () => {
    const before = await snapshot();
    const r = await cleanupReviewEnvironment(t.db, opts());
    expect(r.mode).toBe('preview');
    expect(r.orgs.length).toBeGreaterThanOrEqual(5);
    expect(await snapshot()).toEqual(before);
  });

  it('일반 사업체가 심사 상품을 쓰고 있으면 막고, 아무것도 지우지 않는다', async () => {
    const offers = await t.db.execute<{ product_id: string }>(sql`select product_id from supplier_offers where supplier_org_id = ${seeded.orgs.supplier} limit 1`);
    const productId = offers.rows[0]!.product_id;
    // 시험·심사용 격리로 일반 사업체는 화면·API 로는 심사 상품을 취급 등록할 수 없다(격리 전 자료나 직접 고친 자료를 가정해 넣는다)
    const listed = await normalOwner.request('POST', '/api/org/listings', { org: normalStore, body: { productId, priceWon: 5000 } });
    expect(listed.status).toBe(404);
    await t.db.execute(sql`insert into store_listings (store_org_id, product_id, price_won, created_by) values (${normalStore}, ${productId}, 5000, ${normalOwner.userId})`);
    try {
      const r = await cleanupReviewEnvironment(t.db, opts());
      expect(r.blocks.map((b) => b.reason)).toContain('SHARED_PRODUCTS');
      const before = await snapshot();
      await expect(cleanupReviewEnvironment(t.db, { ...opts(), apply: true })).rejects.toThrow('지울 수 없는');
      expect(await snapshot()).toEqual(before);
    } finally {
      await t.db.execute(sql`delete from store_listings where store_org_id = ${normalStore} and product_id = ${productId}`);
    }
  });

  it('--cleanup --apply: [심사용] 사업체만 지우고 일반 사업체·자료·oauth_client 는 그대로, 심사 계정은 탈퇴 처리', async () => {
    const before = await snapshot();
    const r = await cleanupReviewEnvironment(t.db, { ...opts(), apply: true });
    expect(r.mode).toBe('applied');
    expect(await count(`select count(*)::int as n from organizations where left(name, 5) = '[심사용]'`)).toBe(0);
    for (const id of seededOrgIds()) expect(await count(`select count(*)::int as n from organizations where id = '${id}'`)).toBe(0);
    expect(await count(`select count(*)::int as n from orders where store_org_id = '${seeded.orgs.store}'`)).toBe(0);
    // 일반 사업체와 그 자료
    expect(await count(`select count(*)::int as n from organizations where id = '${normalStore}' and status = 'active'`)).toBe(1);
    expect(await count(`select count(*)::int as n from products where id = '${normalProductId}'`)).toBe(1);
    expect(await count(`select count(*)::int as n from content_items where id = '${normalContentId}'`)).toBe(1);
    expect((await normalOwner.request('GET', '/api/org/contents', { org: normalStore })).status).toBe(200);
    // OAuth 클라이언트 등록 정보와 약관 동의 증빙은 그대로
    const after = await snapshot();
    expect(after.oauthClients).toBe(before.oauthClients);
    expect(after.consents).toBe(before.consents);
    expect(after.orgs).toBe(before.orgs - r.orgs.length);
    // 계정은 지우지 않고 탈퇴 처리(익명화): 심사 이메일로 다시 로그인할 수 없고, 일반 회원은 그대로
    expect(after.activeUsers).toBe(before.activeUsers - 4);
    expect(await t.db.$count(user, eq(user.email, reviewerEmail))).toBe(0);
    const login = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email: reviewerEmail, password } });
    expect(login.statusCode).not.toBe(200);
    expect((await t.db.query.user.findFirst({ where: eq(user.id, normalOwner.userId) }))?.withdrawnAt).toBeNull();
    // 남은 심사 자료 없음
    const left = await checkReviewEnvironment(t.db, opts());
    expect(left.orgs).toEqual([]);
    expect(left.users).toEqual([]);
  });

  it('정리한 뒤에는 같은 심사 이메일로 다시 만들 수 있다', async () => {
    const again = await seedReviewEnvironment(t.app, t.db, { reviewerEmail, reviewerPassword: password, origin: ORIGIN, internalDomain: domain });
    expect(again.orgs.store).not.toBe(seeded.orgs.store);
    const r = await cleanupReviewEnvironment(t.db, { ...opts(), apply: true });
    expect(r.orgs).toHaveLength(4);
  });
});
