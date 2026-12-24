import { randomUUID } from 'node:crypto';
/**
 * 공용 Demo 결합 시험(o4o-management #36 12/24 1·2번): 서버 보호(demo.ts) + 기본 시연 자료 보호(demo-data.ts), 웹 경로.
 * 합성 계정·합성 sandbox 매장만 쓴다.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { designateDemo, configureDemo } from '../src/demo.js';
import { configureDemoData, cleanupDemoAdded } from '../src/demo-data.js';
import { products, storeListings, storeSites, subscriptions } from '../src/db/schema/index.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client, owner: Client, consumer: Client;
let store: string, slug: string;
beforeAll(async () => {
  t = await createTestApp({ env: { DEMO_PROTECT: 'on', SUBSCRIPTION_ENFORCEMENT: 'on' } });
  configureDemo({ on: true });
  admin = await signUp(t, 'cb-admin'); await makeAdmin(t, admin);
  owner = await signUp(t, 'cb-owner'); consumer = await signUp(t, 'cb-consumer');
  const r = await owner.request('POST', '/api/organizations', { body: { kind: 'store', name: '합성 결합 Demo 매장' } });
  store = r.body.id;
  await admin.request('POST', `/api/admin/organizations/${store}/sandbox`, { body: { sandbox: true } });
  await admin.request('POST', `/api/admin/organizations/${store}/approve`);
  await t.db.insert(subscriptions).values({ orgId: store, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) });
  slug = `cb-${randomUUID().slice(0, 6)}`;
  await t.db.insert(storeSites).values({ orgId: store, slug, title: slug, enabled: true, updatedBy: owner.userId });
  await designateDemo(t.db, { userEmails: [owner.email, consumer.email], orgIds: [store], on: true, apply: true });
});
afterAll(async () => { configureDemoData({ baseUntil: null }); await t?.app.close(); });

it('/api/me 표시 · 기본 글·판매가·취급 해제·문의 답변 거절(웹 경로) · 추가분 허용 · 공용 목록 공유 · 정리는 추가분만', async () => {
  const me = (await owner.request('GET', '/api/me')).body;
  expect(me.demo).toBe(true);
  expect(me.memberships.find((m: { orgId: string }) => m.orgId === store).demo).toBe(true);
  const save = (title: string, contentId?: string, version = 1) => owner.request('POST', '/api/org/contents', { org: store, body: { requestId: randomUUID(), title, body: '<p>합성</p>', ...(contentId ? { contentId, expectedVersion: version } : {}) } });
  const base = (await save('기본 글')).body.id as string;
  const [p] = await t.db.insert(products).values({ name: '합성 기본 상품', status: 'verified', submittedByOrgId: store, submittedBy: owner.userId }).returning({ id: products.id });
  const [baseListing] = await t.db.insert(storeListings).values({ storeOrgId: store, productId: p!.id, priceWon: 1000, createdBy: owner.userId }).returning({ id: storeListings.id });
  const baseMsg = (await consumer.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '기본 문의' } })).body.id as string;
  await new Promise((r) => setTimeout(r, 20));
  const baseUntil = new Date();
  configureDemoData({ baseUntil });
  await new Promise((r) => setTimeout(r, 20));

  const edit = await save('고침', base);
  expect([edit.status, edit.body.error?.code ?? edit.body.code]).toEqual([403, 'DEMO_PROTECTED']);
  const price = await owner.request('POST', `/api/org/listings/${baseListing!.id}`, { org: store, body: { priceWon: 1 } });
  expect(price.status).toBe(403);
  expect((await owner.request('DELETE', `/api/org/listings/${baseListing!.id}`, { org: store })).status).toBe(403);
  const del = await owner.request('POST', `/api/org/contents/${base}/delete`, { org: store, body: { expectedVersion: 1 } });
  expect(del.status).toBe(403);
  const rep = await owner.request('POST', `/api/org/store-messages/${baseMsg}/reply`, { org: store, body: { reply: '답' } });
  expect(rep.status).toBe(403);

  const added = (await save('추가 글')).body.id as string;
  expect((await save('추가 글 고침', added)).status).toBe(200);
  const addMsg = (await consumer.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '추가 문의' } })).body.id as string;
  expect((await owner.request('POST', `/api/org/store-messages/${addMsg}/reply`, { org: store, body: { reply: '네' } })).status).toBe(200);
  // 공용 소비자: 다른 체험자가 남긴 문의도 같은 계정 목록에 보인다
  const mine = (await consumer.request('GET', '/api/me/store-messages')).body.items as { body: string }[];
  expect(mine.map((m) => m.body).sort()).toEqual(['기본 문의', '추가 문의']);

  const plan = await cleanupDemoAdded(t.db, { storeOrgId: store, baseUntil }, { apply: true });
  expect(plan).toMatchObject({ contents: 1, messages: 1 });
  const left = (await consumer.request('GET', '/api/me/store-messages')).body.items as { body: string }[];
  expect(left.map((m) => m.body)).toEqual(['기본 문의']);
});
