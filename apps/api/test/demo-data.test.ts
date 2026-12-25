import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contentItems, orders, productGuides, products, storeListings, storeMessages } from '../src/db/schema/index.js';
import { assertDemoEditable, cleanupDemoAdded, configureDemoData, demoBaseCounts, guardDemoBase, isDemoBase, type DemoStore } from '../src/demo-data.js';
import { resolveOrgScope } from '../src/http/context.js';
import { configureDemo } from '../src/demo.js';
import { organizations, user } from '../src/db/schema/index.js';
import { saveContent, setContentStatus } from '../src/modules/content.js';
import { removeListing, updateListing } from '../src/modules/catalog.js';
import { saveProductGuide } from '../src/modules/store-channels.js';
import { cancelOrder, updateOrderDraft } from '../src/modules/ordering.js';
import { closeStoreMessage, replyStoreMessage } from '../src/modules/store-messages.js';
import { sendStoreMessage } from '../src/modules/store-messages.js';
import { demoArgs, runDemoCleanup } from '../src/scripts/demo-data.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 공용 Demo 자료 보존(o4o-management #36 12/24 2번). 합성 계정·격리 시험 DB 만 쓴다.
 * 기본 시연 자료 보호 · 추가 합성 자료만 초기화/기간별 정리 · 다른 매장·보낸 발주·실제 회원 자료 유지 · Demo 아님(null)은 아무 영향 없음.
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'demo-admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t?.app.close();
});

async function store(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'store', `${label} 가상상회`);
  const slug = `${label}-${randomUUID().slice(0, 6)}`;
  expect((await owner.request('POST', '/api/org/site', { org, body: { slug, title: `${label} 홈페이지`, enabled: true } })).status).toBe(200);
  return { owner, org, slug };
}

/** 가상 상품을 만들어 매장에 취급시키고, 상품 안내 하나를 붙인다 */
async function list(s: { owner: Client; org: string }, name: string) {
  const [p] = await t.db.insert(products).values({ name, status: 'verified', submittedByOrgId: s.org, submittedBy: s.owner.userId }).returning({ id: products.id });
  const [l] = await t.db.insert(storeListings).values({ storeOrgId: s.org, productId: p!.id, priceWon: 1000, createdBy: s.owner.userId }).returning({ id: storeListings.id });
  await t.db.insert(productGuides).values({ storeOrgId: s.org, productId: p!.id, lang: 'ko', body: `${name} 안내`, updatedBy: s.owner.userId });
  return { listingId: l!.id, productId: p!.id };
}

async function post(s: { owner: Client; org: string }, title: string) {
  const r = await s.owner.request('POST', '/api/org/contents', { org: s.org, body: { requestId: randomUUID(), title, body: '<p>가상 시연 글</p>' } });
  expect(r.status).toBe(200);
  return r.body.id as string;
}

async function draftOrder(s: { owner: Client; org: string }, status: 'draft' | 'submitted' = 'draft') {
  const [o] = await t.db.insert(orders).values({ storeOrgId: s.org, requestId: randomUUID(), createdBy: s.owner.userId, status }).returning({ id: orders.id });
  return o!.id;
}

/** 기본 자료를 갖춘 Demo 매장. 기준 시각은 기본 자료 직후 */
async function demoStore(label: string) {
  const s = await store(label);
  const consumer = await signUp(t, `${label}-consumer`);
  const base = {
    listing: await list(s, `${label} 기본 상품`),
    content: await post(s, `${label} 기본 글`),
    message: (await sendStoreMessage(t.db, consumer.userId, { storeSlug: s.slug, body: '기본 문의 사례' })).id,
    order: await draftOrder(s),
  };
  await new Promise((r) => setTimeout(r, 20));
  const demo: DemoStore = { storeOrgId: s.org, baseUntil: new Date() };
  await new Promise((r) => setTimeout(r, 20));
  return { s, consumer, base, demo };
}

describe('공용 Demo 기본 자료 보호', () => {
  it('기준 시각 전 자료는 기본, 뒤에 만든 자료는 추가. 기본만 거절한다', async () => {
    const { s, base, demo, consumer } = await demoStore('demo-guard');
    const added = { listing: await list(s, '추가 상품'), content: await post(s, '추가 글'), message: (await sendStoreMessage(t.db, consumer.userId, { storeSlug: s.slug, body: '추가 문의' })).id };

    expect(await isDemoBase(t.db, demo, 'listing', base.listing.listingId)).toBe(true);
    expect(await isDemoBase(t.db, demo, 'content', base.content)).toBe(true);
    expect(await isDemoBase(t.db, demo, 'message', base.message)).toBe(true);
    expect(await isDemoBase(t.db, demo, 'order', base.order)).toBe(true);
    await expect(assertDemoEditable(t.db, demo, 'content', base.content)).rejects.toMatchObject({ statusCode: 403, code: 'DEMO_PROTECTED' });
    await expect(assertDemoEditable(t.db, demo, 'listing', base.listing.listingId)).rejects.toMatchObject({ code: 'DEMO_PROTECTED' });

    await expect(assertDemoEditable(t.db, demo, 'content', added.content)).resolves.toBeUndefined();
    await expect(assertDemoEditable(t.db, demo, 'listing', added.listing.listingId)).resolves.toBeUndefined();
    await expect(assertDemoEditable(t.db, demo, 'message', added.message)).resolves.toBeUndefined();
  });

  it('Demo 아님(null·기능 꺼짐)과 다른 매장 자료는 막지 않는다(기존 권한 확인에 맡김)', async () => {
    const { base, demo } = await demoStore('demo-off');
    const other = await store('demo-other');
    const otherPost = await post(other, '다른 매장 글');
    await expect(assertDemoEditable(t.db, null, 'content', base.content)).resolves.toBeUndefined();
    expect(await isDemoBase(t.db, demo, 'content', otherPost)).toBe(false);
    expect(await isDemoBase(t.db, demo, 'content', randomUUID())).toBe(false);
  });
});

describe('추가 합성 자료 정리(초기화·기간별 후보)', () => {
  it('미리보기는 건수만 보이고 지우지 않는다. 적용하면 추가분만 지우고 기본·보낸 발주·다른 매장은 남긴다', async () => {
    const { s, base, demo, consumer } = await demoStore('demo-clean');
    const other = await store('demo-clean-other');
    const otherListing = await list(other, '다른 매장 상품');
    const otherPost = await post(other, '다른 매장 글');
    const before = await demoBaseCounts(t.db, demo);

    const added = {
      listing: await list(s, '추가 상품 A'),
      content: await post(s, '추가 글 A'),
      message: (await sendStoreMessage(t.db, consumer.userId, { storeSlug: s.slug, body: '추가 문의 A' })).id,
      draft: await draftOrder(s),
      sent: await draftOrder(s, 'submitted'),
    };

    const preview = await cleanupDemoAdded(t.db, demo);
    expect(preview).toEqual({ listings: 1, guides: 1, contents: 1, messages: 1, orders: 1, products: 0, pcResults: 0, kept: { sentOrders: 1, products: 0 } });
    expect(await t.db.select({ id: contentItems.id }).from(contentItems).where(eq(contentItems.id, added.content))).toHaveLength(1);

    const done = await cleanupDemoAdded(t.db, demo, { apply: true });
    expect(done).toEqual(preview);
    expect(await t.db.select({ id: contentItems.id }).from(contentItems).where(eq(contentItems.id, added.content))).toHaveLength(0);
    expect(await t.db.select({ id: storeListings.id }).from(storeListings).where(eq(storeListings.id, added.listing.listingId))).toHaveLength(0);
    expect(await t.db.select({ p: productGuides.productId }).from(productGuides).where(eq(productGuides.productId, added.listing.productId))).toHaveLength(0);
    expect(await t.db.select({ id: storeMessages.id }).from(storeMessages).where(eq(storeMessages.id, added.message))).toHaveLength(0);
    expect(await t.db.select({ id: orders.id }).from(orders).where(inArray(orders.id, [added.draft, added.sent]))).toEqual([{ id: added.sent }]);

    // 기본 자료와 그 상품 안내, 다른 매장 자료는 그대로
    expect(await demoBaseCounts(t.db, demo)).toEqual(before);
    expect(await t.db.select({ p: productGuides.productId }).from(productGuides).where(eq(productGuides.productId, base.listing.productId))).toHaveLength(1);
    expect(await t.db.select({ id: storeListings.id }).from(storeListings).where(eq(storeListings.id, otherListing.listingId))).toHaveLength(1);
    expect(await t.db.select({ id: contentItems.id }).from(contentItems).where(eq(contentItems.id, otherPost))).toHaveLength(1);

    // 다시 해도 지울 것이 없다(보낸 발주만 남김으로 보고)
    expect(await cleanupDemoAdded(t.db, demo, { apply: true })).toEqual({ listings: 0, guides: 0, contents: 0, messages: 0, orders: 0, products: 0, pcResults: 0, kept: { sentOrders: 1, products: 0 } });
  });

  it('기간별 정리는 정한 시각보다 오래된 추가 자료만 지운다(보존기간은 부르는 쪽이 정함)', async () => {
    const { s, demo } = await demoStore('demo-period');
    const old = await post(s, '오래된 추가 글');
    await new Promise((r) => setTimeout(r, 20));
    const cut = new Date();
    await new Promise((r) => setTimeout(r, 20));
    const fresh = await post(s, '최근 추가 글');

    const r = await cleanupDemoAdded(t.db, demo, { olderThan: cut, apply: true });
    expect(r.contents).toBe(1);
    const left = await t.db.select({ id: contentItems.id }).from(contentItems).where(inArray(contentItems.id, [old, fresh]));
    expect(left).toEqual([{ id: fresh }]);
  });
});

describe('정리 명령 인자(기본 미리보기, 기준 시각 필수)', () => {
  const id = '11111111-2222-4333-8444-555555555555';
  const now = new Date('2026-12-24T00:00:00Z');
  it('미리보기가 기본, 기간은 일 단위', () => {
    const a = demoArgs(['--store', id, '--base-until', '2026-12-20T00:00:00Z', '--older-than-days', '7'], now);
    expect(a.apply).toBe(false);
    expect(a.olderThan?.toISOString()).toBe('2026-12-17T00:00:00.000Z');
    expect(demoArgs(['--store', id, '--base-until', '2026-12-20T00:00:00Z', '--apply'], now)).toMatchObject({ apply: true, olderThan: undefined });
  });
  it('매장 id·기준 시각이 없거나 기준 시각이 미래면 거절', () => {
    expect(() => demoArgs(['--base-until', '2026-12-20T00:00:00Z'], now)).toThrow('--store');
    expect(() => demoArgs(['--store', id], now)).toThrow('--base-until');
    expect(() => demoArgs(['--store', id, '--base-until', '2027-01-01T00:00:00Z'], now)).toThrow('--base-until');
    expect(() => demoArgs(['--store', id, '--base-until', '2026-12-20T00:00:00Z', '--older-than-days', '0'], now)).toThrow('--older-than-days');
  });
  it('매장이 아닌 id·Demo 로 지정하지 않은 매장은 거절, Demo 매장이면 이름·건수만 보고', async () => {
    const { demo } = await demoStore('demo-cli');
    await expect(runDemoCleanup(t.db, { demo, apply: false, olderThan: undefined })).rejects.toThrow('Demo 로 지정한 매장이 아닙니다');
    await t.db.update(organizations).set({ demo: true }).where(eq(organizations.id, demo.storeOrgId));
    const r = await runDemoCleanup(t.db, { demo, apply: false, olderThan: undefined });
    expect(r).toMatchObject({ mode: 'dry-run', store: 'demo-cli 가상상회', removed: { contents: 0 }, base: { listings: 1, contents: 1, messages: 1, orders: 1 } });
    await expect(runDemoCleanup(t.db, { demo: { ...demo, storeOrgId: randomUUID() }, apply: false, olderThan: undefined })).rejects.toThrow('매장이 없습니다');
  });
});

describe('업무 함수 연결(웹·외부 AI 공통): Demo 매장 표시 + 기준 시각이 있을 때만 기본 자료를 막는다', () => {
  // 서버 보호 기능(개발 1)이 resolveOrgScope 에서 채우는 scope.org.demo 를 시험에서는 직접 더한다
  const scopeOf = async (owner: Client, org: string, demo: boolean) => {
    const s = await resolveOrgScope(t.db, { userId: owner.userId } as never, org, 'content.write');
    return { ...s, org: { ...s.org, demo } } as typeof s;
  };
  const protectedErr = { statusCode: 403, code: 'DEMO_PROTECTED' };

  it('기본 자료: 글 고치기·상태, 판매가·취급 해제, 상품 안내, 문의 답변·처리 완료, 발주 초안 고치기·취소를 거절', async () => {
    const { s, base, demo } = await demoStore('demo-wire');
    configureDemoData({ baseUntil: demo.baseUntil });
    configureDemo({ on: true });
    try {
      const scope = await scopeOf(s.owner, s.org, true);
      await expect(saveContent(t.db, scope, { requestId: randomUUID(), contentId: base.content, title: '고침', body: '<p>x</p>' } as never, 'web')).rejects.toMatchObject(protectedErr);
      await expect(setContentStatus(t.db, scope, base.content, 1, 'archived')).rejects.toMatchObject(protectedErr);
      await expect(updateListing(t.db, scope, base.listing.listingId, { priceWon: 1 })).rejects.toMatchObject(protectedErr);
      await expect(removeListing(t.db, scope, base.listing.listingId)).rejects.toMatchObject(protectedErr);
      await expect(saveProductGuide(t.db, scope, { productId: base.listing.productId, lang: 'ko', body: '고친 안내' })).rejects.toMatchObject(protectedErr);
      await expect(replyStoreMessage(t.db, scope, base.message, { reply: '답변' })).rejects.toMatchObject(protectedErr);
      await expect(closeStoreMessage(t.db, scope, base.message)).rejects.toMatchObject(protectedErr);
      await expect(updateOrderDraft(t.db, scope, base.order, { items: [] } as never)).rejects.toMatchObject(protectedErr);
      await expect(cancelOrder(t.db, scope, base.order)).rejects.toMatchObject(protectedErr);
      // 기본 자료는 그대로
      expect(await demoBaseCounts(t.db, demo)).toEqual({ listings: 1, contents: 1, messages: 1, orders: 1 });
    } finally {
      configureDemoData({ baseUntil: null });
      configureDemo({ on: false });
    }
  });

  it('추가 자료는 고치고 지울 수 있다(Demo 이용자끼리 함께 체험)', async () => {
    const { s, demo, consumer } = await demoStore('demo-wire-add');
    // 보호가 켜지면 Demo 매장은 Demo 계정의 문의만 다룬다(demo.ts). 공용 소비자를 Demo 로 표시
    await t.db.update(user).set({ demo: true }).where(eq(user.id, consumer.userId));
    await t.db.update(organizations).set({ demo: true }).where(eq(organizations.id, s.org));
    configureDemoData({ baseUntil: demo.baseUntil });
    configureDemo({ on: true });
    try {
      const scope = await scopeOf(s.owner, s.org, true);
      const added = await list(s, '추가 상품 B');
      const content = await post(s, '추가 글 B');
      const message = (await sendStoreMessage(t.db, consumer.userId, { storeSlug: s.slug, body: '추가 문의 B' })).id;
      expect((await updateListing(t.db, scope, added.listingId, { priceWon: 2500 })).priceWon).toBe(2500);
      await saveProductGuide(t.db, scope, { productId: added.productId, lang: 'ko', body: '추가 안내' });
      await setContentStatus(t.db, scope, content, 1, 'ready');
      expect((await replyStoreMessage(t.db, scope, message, { reply: '네, 있습니다.' })).reply).toBe('네, 있습니다.');
      await closeStoreMessage(t.db, scope, message);
      await removeListing(t.db, scope, added.listingId);
    } finally {
      configureDemoData({ baseUntil: null });
      configureDemo({ on: false });
    }
  });

  it('Demo 표시가 없거나(일반 매장), 보호 스위치(DEMO_PROTECT)가 꺼졌거나, 기준 시각이 없으면 아무것도 막지 않는다', async () => {
    const { s, base, demo } = await demoStore('demo-wire-off');
    const plain = await scopeOf(s.owner, s.org, false);
    const marked = await scopeOf(s.owner, s.org, true);
    configureDemoData({ baseUntil: demo.baseUntil });
    configureDemo({ on: true });
    try {
      await expect(guardDemoBase(t.db, plain, 'content', base.content)).resolves.toBeUndefined();
      expect((await updateListing(t.db, plain, base.listing.listingId, { priceWon: 1200 })).priceWon).toBe(1200);
      configureDemo({ on: false });
      await expect(guardDemoBase(t.db, marked, 'content', base.content)).resolves.toBeUndefined();
    } finally {
      configureDemoData({ baseUntil: null });
      configureDemo({ on: false });
    }
    await expect(guardDemoBase(t.db, marked, 'content', base.content)).resolves.toBeUndefined();
    expect((await updateListing(t.db, marked, base.listing.listingId, { priceWon: 1300 })).priceWon).toBe(1300);
  });
});
