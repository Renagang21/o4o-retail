import { randomBytes, randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { ORG_HEADER } from '@o4o-retail/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
/**
 * 공용 Demo = 기존 공개 시범매장 그대로(o4o-management #36 8035862313 2번).
 * 실제 시드 함수(seedRetailtokDemo)로 격리 DB 에 같은 모양의 시범매장을 만들고, 보호 끔(심사 중)과 켬(전환 뒤)에서
 * 같은 계정·매장 ID·공개 주소·문의 단추가 유지되는지, 기본 자료 보호·추가 체험·정리 범위를 본다. 합성 계정·가상 자료만.
 */
import { configureDemo, designateDemo } from '../src/demo.js';
import { cleanupDemoAdded, configureDemoData, demoBaseCounts } from '../src/demo-data.js';
import { contentItems, organizations, products, storeListings, storeMessages } from '../src/db/schema/index.js';
import { seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { publicDirectory } from '../src/modules/public-pages.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

const ORIGIN = 'http://localhost:5173';
const password = randomBytes(18).toString('base64url');
const tag = randomUUID().slice(0, 6);
const accounts = { owner: `ex-owner-${tag}@example.test`, consumer: `ex-consumer-${tag}@example.test` };
const slug = `retailtok-demo-${tag}`;
let t: Awaited<ReturnType<typeof createTestApp>>;
let seeded: Awaited<ReturnType<typeof seedRetailtokDemo>>;
let owner: Client, consumer: Client;

async function login(email: string): Promise<Client> {
  const res = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password } });
  expect(res.statusCode, res.body).toBe(200);
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  return {
    userId: JSON.parse(res.body).user.id, email, cookies,
    async request(method, url, opts = {}) {
      const r = await t.app.inject({ method, url, headers: { cookie: cookies, ...(opts.org ? { [ORG_HEADER]: opts.org } : {}) }, ...(opts.body !== undefined ? { payload: opts.body as object } : {}) });
      return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
    },
  } as Client;
}

/** 공개 화면에서 보이는 것(심사·체험자가 보는 것): 홈 응답·문의 단추·매장 찾기·상품 수 */
async function publicView() {
  const home = await t.app.inject({ method: 'GET', url: `/pub/h/${slug}` });
  // 공개 목록(검색 엔진·AI 매장 찾기가 읽는 목록). 시험 DB 에 쌓인 다른 시범매장과 섞이지 않게 주소로 거른다
  const listed = await publicDirectory(t.db, ORIGIN, { slug });
  return { home: home.statusCode, ask: home.body.includes('이 매장에 문의하기'), found: listed.length === 1 };
}

beforeAll(async () => {
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok', DEMO_PROTECT: 'on' } });
  seeded = await seedRetailtokDemo(t.app, t.db, { accounts, password, origin: ORIGIN, slug });
  owner = await login(accounts.owner);
  consumer = await login(accounts.consumer);
});
afterAll(async () => {
  // 시범 공급자는 같은 DB 의 다른 시험 파일이 이름으로 다시 쓰므로 지정을 풀어 둔다(다음 파일 시드의 발주 제출이 막히지 않게)
  if (seeded) await designateDemo(t.db, { userEmails: [accounts.owner, accounts.consumer], orgIds: [seeded.orgs.store, seeded.orgs.supplier], on: false, apply: true });
  configureDemo({ on: true }); configureDemoData({ baseUntil: null }); await t?.app.close();
});

it('심사 중(보호 끔) → 전환(같은 계정·매장 지정, 보호 켬): 주소·문의 단추·ID 유지, 안내 표시, 기본 자료 보호, 추가 상품 체험, 정리는 체험분만', async () => {
  const store = seeded.orgs.store;
  const [row] = await t.db.select({ sandbox: organizations.sandbox }).from(organizations).where(eq(organizations.id, store));
  expect(row!.sandbox).toBe(false); // 공개 검색·문의 단추를 위해 시범매장은 sandbox 가 아니다

  // ── 심사 중: 보호 끔. Demo 표시도 기준 시각도 없다 → 화면·업무 그대로
  configureDemo({ on: false });
  const off = await publicView();
  expect(off).toEqual({ home: 200, ask: true, found: true });
  const meOff = (await owner.request('GET', '/api/me')).body;
  expect(meOff.demo).toBeFalsy();
  expect(meOff.memberships.find((m: { orgId: string }) => m.orgId === store).demo).toBeUndefined();
  const listingsOff = (await owner.request('GET', '/api/org/listings', { org: store })).body;
  const baseListing = (listingsOff.items ?? listingsOff)[0] as { id: string; priceWon: number };
  // 심사 중에는 기존대로 판매가를 고칠 수 있다(되돌려 둔다)
  expect((await owner.request('POST', `/api/org/listings/${baseListing.id}`, { org: store, body: { priceWon: baseListing.priceWon + 1 } })).status).toBe(200);
  expect((await owner.request('POST', `/api/org/listings/${baseListing.id}`, { org: store, body: { priceWon: baseListing.priceWon } })).status).toBe(200);

  // 지정: 1팀 #228 — 공용 계정만 있는 공개 사업체는 sandbox 표시 없이 그대로 지정(같은 계정·매장·공급자)
  configureDemo({ on: true });
  await designateDemo(t.db, { userEmails: [accounts.owner, accounts.consumer], orgIds: [store, seeded.orgs.supplier], on: true, apply: true });
  const [after] = await t.db.select({ sandbox: organizations.sandbox, demo: organizations.demo }).from(organizations).where(eq(organizations.id, store));
  expect(after).toEqual({ sandbox: false, demo: true });
  const baseUntil = new Date();
  configureDemoData({ baseUntil });
  await new Promise((r) => setTimeout(r, 20));
  const baseCounts = await demoBaseCounts(t.db, { storeOrgId: store, baseUntil });

  // ── 전환 뒤: 같은 로그인·매장 ID·공개 주소·문의 단추
  expect(await publicView()).toEqual(off);
  const meOn = (await owner.request('GET', '/api/me')).body;
  expect(meOn.demo).toBe(true);
  expect(meOn.memberships.find((m: { orgId: string }) => m.orgId === store).demo).toBe(true);
  expect((await consumer.request('GET', '/api/me')).body.demo).toBe(true);

  // 기본 자료 보호: 진열 8종 판매가·취급 해제, 소식 초안, 기본 문의 답변
  expect(baseCounts.listings).toBe(8);
  const price = await owner.request('POST', `/api/org/listings/${baseListing.id}`, { org: store, body: { priceWon: 1 } });
  expect([price.status, price.body.error?.code]).toEqual([403, 'DEMO_PROTECTED']);
  expect((await owner.request('DELETE', `/api/org/listings/${baseListing.id}`, { org: store })).status).toBe(403);
  const [news] = await t.db.select({ id: contentItems.id, version: contentItems.version }).from(contentItems).where(eq(contentItems.orgId, store));
  const edit = await owner.request('POST', '/api/org/contents', { org: store, body: { requestId: randomUUID(), title: '고침', body: '<p>x</p>', contentId: news!.id, expectedVersion: news!.version } });
  expect(edit.status).toBe(403);
  const baseMsgs = await t.db.select({ id: storeMessages.id }).from(storeMessages).where(eq(storeMessages.orgId, store));
  const baseRoot = baseMsgs[0]!.id;
  expect((await owner.request('POST', `/api/org/store-messages/${baseRoot}/reply`, { org: store, body: { reply: '답' } })).status).toBe(403);

  // 추가 상품 체험: 기존 공급 상품은 모두 진열돼 있으므로 체험자가 합성 상품을 등록 요청 → 취급 → 판매가 수정
  const req = await owner.request('POST', '/api/org/products', { org: store, body: { name: `체험 상품 ${tag}` } });
  expect(req.status).toBe(201);
  const added = await owner.request('POST', '/api/org/listings', { org: store, body: { productId: req.body.id, priceWon: 1000 } });
  expect(added.status).toBe(201);
  expect((await owner.request('POST', `/api/org/listings/${added.body.id}`, { org: store, body: { priceWon: 1200 } })).status).toBe(200);
  // 추가 문의·답변, 공유 사례 열람(같은 소비자 계정 목록에 기본 사례와 추가 사례가 함께 보인다)
  const ask = await consumer.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '체험 문의' } });
  expect(ask.status, JSON.stringify(ask.body)).toBe(200);
  expect((await owner.request('POST', `/api/org/store-messages/${ask.body.id}/reply`, { org: store, body: { reply: '체험 답변' } })).status).toBe(200);
  const shared = (await consumer.request('GET', '/api/me/store-messages')).body.items as unknown[];
  expect(shared.length).toBe(seeded.messages + 1);
  const ownerInbox = (await owner.request('GET', '/api/org/store-messages', { org: store })).body;
  expect((ownerInbox.items ?? ownerInbox).length).toBeGreaterThanOrEqual(seeded.messages + 1);

  // 일반 회원: 문의 단추는 그대로 보이지만 문의는 체험 계정만(1팀 DEMO_STORE 안내)
  const stranger = await signUp(t, 'ex-stranger');
  const blocked = await stranger.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '일반 문의' } });
  expect([blocked.status, blocked.body.error?.code]).toEqual([403, 'DEMO_STORE']);

  // 정리: 미리보기 → 실행. 체험분(취급 1·등록 요청 상품 1·문의 1)만, 기본 자료·공개 화면은 그대로
  const preview = await cleanupDemoAdded(t.db, { storeOrgId: store, baseUntil });
  expect(preview).toEqual({ listings: 1, guides: 0, contents: 0, messages: 1, orders: 0, products: 1, pcResults: 0, kept: { sentOrders: 0, products: 0 } });
  expect(await cleanupDemoAdded(t.db, { storeOrgId: store, baseUntil }, { apply: true })).toEqual(preview);
  expect(await t.db.select({ id: products.id }).from(products).where(eq(products.id, req.body.id))).toEqual([]);
  expect(await demoBaseCounts(t.db, { storeOrgId: store, baseUntil })).toEqual(baseCounts);
  expect((await t.db.select({ n: sql<number>`count(*)::int` }).from(storeListings).where(eq(storeListings.storeOrgId, store)))[0]!.n).toBe(8);
  expect(((await consumer.request('GET', '/api/me/store-messages')).body.items as unknown[]).length).toBe(seeded.messages);
  expect(await publicView()).toEqual(off);
  expect(await cleanupDemoAdded(t.db, { storeOrgId: store, baseUntil })).toMatchObject({ listings: 0, messages: 0, products: 0 });

  // 복귀(재심사 등): 보호를 끄면 다시 심사 중 화면·업무
  configureDemo({ on: false });
  expect((await owner.request('GET', '/api/me')).body.demo).toBeFalsy();
  expect(await publicView()).toEqual(off);
  expect((await owner.request('POST', `/api/org/listings/${baseListing.id}`, { org: store, body: { priceWon: baseListing.priceWon } })).status).toBe(200);
});

it('정리는 다른 자료가 쓰는 등록 요청 상품을 지우지 않고 남긴다', async () => {
  configureDemo({ on: true });
  const store = seeded.orgs.store;
  const baseUntil = new Date();
  configureDemoData({ baseUntil });
  await new Promise((r) => setTimeout(r, 20));
  const req = await owner.request('POST', '/api/org/products', { org: store, body: { name: `공유된 체험 상품 ${tag}` } });
  // 다른 매장이 같은 상품을 쓰고 있다고 가정(외래키로 묶인 자료)
  const other = await signUp(t, 'ex-other');
  const admin = await signUp(t, 'ex-admin'); await makeAdmin(t, admin);
  const r = await other.request('POST', '/api/organizations', { body: { kind: 'store', name: '다른 합성 매장' } });
  await admin.request('POST', `/api/admin/organizations/${r.body.id}/approve`);
  await t.db.insert(storeListings).values({ storeOrgId: r.body.id, productId: req.body.id, createdBy: other.userId });
  const done = await cleanupDemoAdded(t.db, { storeOrgId: store, baseUntil }, { apply: true });
  expect(done).toMatchObject({ products: 0, kept: { products: 1 } });
  expect(await t.db.select({ id: products.id }).from(products).where(eq(products.id, req.body.id))).toHaveLength(1);
});
