import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { organizations, subscriptions, supplierOffers } from '../src/db/schema/index.js';
import { REVIEW_PREFIX, reviewGtin, seedReviewEnvironment, checkReviewEnvironment, checkIsolation, type ReviewSeedResult } from '../src/scripts/review-seed.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 시험·심사용(sandbox) 사업체 격리.
 * 심사용 가상 자료(상품·공급자·협업체·모집·콘텐츠·공개 화면)는 실제 회원의 공용 목록·찾기·검색 색인에 나오지 않고,
 * 반대로 심사 계정도 실제 회원 자료를 보지 못한다. 서로 발주·가입·신청도 할 수 없다.
 */
type App = Awaited<ReturnType<typeof createTestApp>>;
let t: App;
let seeded: ReviewSeedResult;
let admin: Client;
let realOwner: Client;
let realStore: string;
let realSupplier: string;
let realCoop: string;
let realProductId: string;
let reviewer: { cookie: string };
const ORIGIN = 'http://localhost:5173';
const reviewerEmail = `sbx-${randomUUID().slice(0, 8)}@example.test`;
const password = randomBytes(18).toString('base64url');
const noReview = (body: unknown) => expect(JSON.stringify(body)).not.toContain(REVIEW_PREFIX);

async function asReviewer(method: 'GET' | 'POST', url: string, opts: { org?: string; body?: unknown } = {}) {
  const r = await t.app.inject({
    method,
    url,
    headers: { cookie: reviewer.cookie, origin: ORIGIN, ...(opts.org ? { 'x-org-id': opts.org } : {}) },
    ...(opts.body !== undefined ? { payload: opts.body as object } : {}),
  });
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
}

beforeAll(async () => {
  t = await createTestApp({ env: { SUBSCRIPTION_ENFORCEMENT: 'on' } });
  seeded = await seedReviewEnvironment(t.app, t.db, { reviewerEmail, reviewerPassword: password, origin: ORIGIN, internalDomain: 'example.test' });
  const res = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email: reviewerEmail, password } });
  const set = res.headers['set-cookie'];
  reviewer = { cookie: (Array.isArray(set) ? set : [set ?? '']).map((c) => c.split(';')[0]).join('; ') };

  // 실제 회원: 매장·공급자·협업체, 검수된 상품 하나와 그 공급 상품
  admin = await signUp(t, 'sbx-admin');
  await makeAdmin(t, admin);
  realOwner = await signUp(t, 'sbx-real');
  realStore = await activeOrg(admin, realOwner, 'store', '실제 매장');
  realSupplier = await activeOrg(admin, realOwner, 'supplier', '실제 공급자');
  realCoop = await activeOrg(admin, realOwner, 'cooperative', '실제 협업체');
  const end = new Date(Date.now() + 30 * 86_400_000);
  await t.db.insert(subscriptions).values({ orgId: realStore, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: end });
  const p = await realOwner.request('POST', '/api/org/products', { org: realSupplier, body: { name: '실제 보리차', barcode: '8801234567893' } });
  expect(p.status).toBe(201);
  realProductId = p.body.id;
  expect((await admin.request('POST', `/api/admin/products/${realProductId}/review`, { body: { decision: 'verified' } })).status).toBe(200);
  await t.db.insert(supplierOffers).values({ supplierOrgId: realSupplier, productId: realProductId, supplyPriceWon: 1000, createdBy: realOwner.userId });
  await realOwner.request('POST', '/api/org/coop-profile', {
    org: realCoop,
    body: { slug: `real-coop-${randomUUID().slice(0, 6)}`, collabType: 'cooperative', industry: 'living', region: '서울', intro: '실제 조합', features: { notices: true, materials: true, community: false, supply: true }, published: true },
  });
});
afterAll(async () => {
  await t.app.close();
});

describe('시험·심사용 지정', () => {
  it('review-seed 가 만든 사업체는 모두 시험·심사용으로 지정되어 있다', async () => {
    const report = await checkReviewEnvironment(t.db);
    expect(report.orgs.length).toBeGreaterThanOrEqual(4);
    expect(report.notSandbox).toBe(0);
    const rows = await t.db.select({ sandbox: organizations.sandbox }).from(organizations).where(eq(organizations.id, seeded.orgs.supplier));
    expect(rows[0]?.sandbox).toBe(true);
  });

  it('승인된 사업체의 지정은 바꿀 수 없고, 운영자만 바꿀 수 있다', async () => {
    const after = await admin.request('POST', `/api/admin/organizations/${realStore}/sandbox`, { body: { sandbox: true } });
    expect(after.status).toBe(409);
    const other = await signUp(t, 'sbx-other');
    const created = await other.request('POST', '/api/organizations', { body: { kind: 'store', name: '대기 매장' } });
    expect((await other.request('POST', `/api/admin/organizations/${created.body.id}/sandbox`, { body: { sandbox: true } })).status).toBe(403);
    const ok = await admin.request('POST', `/api/admin/organizations/${created.body.id}/sandbox`, { body: { sandbox: true } });
    expect(ok.status).toBe(200);
    expect(ok.body.sandbox).toBe(true);
  });
});

describe('실제 회원에게 [심사용] 자료가 보이지 않는다', () => {
  it('공통 상품 검색·바코드 대조·등록 중복 확인', async () => {
    const search = await realOwner.request('GET', `/api/products?barcode=${reviewGtin(1)}`, { org: realStore });
    expect(search.status).toBe(200);
    expect(search.body).toEqual([]);
    noReview((await realOwner.request('GET', '/api/products?q=%EC%8B%AC%EC%82%AC', { org: realStore })).body);
    const match = await realOwner.request('POST', '/api/org/products/match', { org: realStore, body: { rows: [{ row: 1, barcode: reviewGtin(1), name: '아무 상품' }] } });
    expect(match.status).toBe(200);
    noReview(match.body);
    // 같은 바코드로 등록 요청해도 심사 상품을 ‘이미 있음’으로 알려 주지 않는다
    const own = await realOwner.request('POST', '/api/org/products', { org: realSupplier, body: { name: '내 상품', barcode: reviewGtin(1) } });
    expect(own.status).toBe(201);
  });

  it('공급 상품·발주·발주 추천', async () => {
    const offers = await realOwner.request('GET', '/api/org/supply-offers', { org: realStore });
    expect(offers.status).toBe(200);
    noReview(offers.body);
    // 공용 시험 DB 에는 다른 시험의 공급 상품이 많아 첫 쪽에 안 보일 수 있으므로 검색으로 확인한다
    const mine = await realOwner.request('GET', `/api/org/supply-offers?supplierOrgId=${realSupplier}`, { org: realStore });
    expect(mine.status).toBe(200);
    noReview(mine.body);
    expect(JSON.stringify(mine.body)).toContain('실제 공급자');
    const order = await realOwner.request('POST', '/api/org/orders', { org: realStore, body: { supplierOrgId: seeded.orgs.supplier, requestId: randomUUID(), items: [{ productId: realProductId, quantity: 1 }] } });
    expect(order.status).toBe(404);
  });

  it('조합 찾기·가입 신청·공급 제안 대상', async () => {
    noReview((await realOwner.request('GET', '/api/coop-directory')).body);
    noReview((await realOwner.request('GET', '/api/cooperatives')).body);
    expect((await realOwner.request('GET', `/api/coop-directory/${seeded.orgs.coopA}`)).status).toBe(404);
    noReview((await realOwner.request('GET', '/api/org/supply-proposals/cooperatives', { org: realSupplier })).body);
    const apply = await realOwner.request('POST', '/api/org/cooperatives', { org: realStore, body: { cooperativeOrgId: seeded.orgs.coopA, agreedVersion: 1 } });
    expect(apply.status).toBe(404);
  });

  it('판매 매장 모집·상품 런칭·크리에이터 캠페인·공급자 콘텐츠', async () => {
    noReview((await realOwner.request('GET', '/api/org/recruitments?only=all', { org: realStore })).body);
    noReview((await realOwner.request('GET', '/api/org/recruitments', { org: realStore })).body);
    noReview((await realOwner.request('GET', '/api/org/fundings', { org: realStore })).body);
    noReview((await realOwner.request('GET', '/api/creator/campaigns')).body);
    noReview((await realOwner.request('GET', '/api/org/shared-contents', { org: realStore })).body);
    const apply = await realOwner.request('POST', `/api/org/recruitments/${seeded.recruitmentId}/apply`, { org: realStore, body: { message: '신청' } });
    expect(apply.status).toBe(404);
  });

  it('사이트맵에는 심사 사업체의 공개 화면이 없다', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/sitemap.xml' });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('review');
  });
});

describe('심사 계정도 실제 회원 자료를 보지 못한다', () => {
  it('실제 공급자·상품·조합이 보이지 않고 발주할 수 없다', async () => {
    const offers = await asReviewer('GET', '/api/org/supply-offers', { org: seeded.orgs.store });
    expect(offers.status).toBe(200);
    expect(JSON.stringify(offers.body)).not.toContain('실제 공급자');
    expect(JSON.stringify(offers.body)).toContain(REVIEW_PREFIX);
    const search = await asReviewer('GET', '/api/products?barcode=8801234567893', { org: seeded.orgs.store });
    expect(search.body).toEqual([]);
    expect(JSON.stringify((await asReviewer('GET', '/api/coop-directory')).body)).not.toContain('실제 협업체');
    const order = await asReviewer('POST', '/api/org/orders', { org: seeded.orgs.store, body: { supplierOrgId: realSupplier, requestId: randomUUID(), items: [{ productId: realProductId, quantity: 1 }] } });
    expect(order.status).toBe(404);
  });

  it('공개 포럼에는 쓰지 못한다', async () => {
    const forums = await asReviewer('GET', '/api/community/forums');
    const open = (forums.body as { slug: string; kind: string }[]).find((f) => f.kind === 'open');
    if (open) {
      const post = await asReviewer('POST', `/api/community/forums/${open.slug}/posts`, { body: { title: '시험', body: '시험 글' } });
      expect(post.status).toBe(403);
    }
  });

  it('실제 사업체 초대를 받아도 함께 속할 수 없다', async () => {
    const inv = await realOwner.request('POST', '/api/org/invitations', { org: realStore, body: { email: reviewerEmail, role: 'staff' } });
    expect(inv.status).toBe(201);
    const token = inv.body.token as string | undefined;
    if (token) {
      const accept = await asReviewer('POST', '/api/invitations/accept', { body: { token } });
      expect(accept.status).toBe(409);
      expect(accept.body.error.code).toBe('SANDBOX_MIXED');
    }
  });
});

describe('운영 격리 점검(--isolation-check, 읽기 전용)', () => {
  it('심사 환경과 실제 회원 자료가 함께 있어도 섞인 자료는 0건이다', async () => {
    const out = await checkIsolation(t.db);
    expect(out.leaks).toEqual(Object.fromEntries(Object.keys(out.leaks).map((k) => [k, 0])));
    expect(out.ok).toBe(true);
    expect(out.info.sandboxOrgs).toBeGreaterThan(0);
  });

  it('실제 매장이 심사 상품을 취급하는 행이 생기면 잡아낸다', async () => {
    const review = (await t.db.execute<{ id: string }>(
      sql`select p.id from products p join organizations o on o.id = p.submitted_by_org_id where o.sandbox limit 1`,
    )).rows[0]!;
    await t.db.execute(sql`insert into store_listings (store_org_id, product_id, price_won, created_by) values (${realStore}, ${review.id}, 5000, ${realOwner.userId})`);
    try {
      const out = await checkIsolation(t.db);
      expect(out.ok).toBe(false);
      expect(out.leaks.listings).toBe(1);
    } finally {
      await t.db.execute(sql`delete from store_listings where store_org_id = ${realStore} and product_id = ${review.id}`);
    }
  });
});
