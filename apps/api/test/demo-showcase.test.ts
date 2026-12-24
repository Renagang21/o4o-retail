import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listMyStoreMessages } from '../src/modules/store-messages.js';
import { DEMO_INTRO, DEMO_SHOWCASE, seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { createTestApp, signUp } from './helpers.js';

/**
 * 표준 시연 화면(o4o-management #36 12/24 2번): 시범 매장 홈페이지에 체험 안내·상품 설명·블로그·홍보 예시·AI 이용 안내를 게시하고,
 * 검색 → 홈 → 전시 → 체험(문의) → 저장·재조회가 이어지는지, 실사용자·다른 체험자에게 남의 문의가 보이지 않는지 본다.
 * 무료 retailtok(구독 없음)은 바로 공개되고, 구독 O4O Retail(제한 켬)은 구독 없는 매장 홈페이지를 공개하지 않는다.
 */
const ORIGIN = 'http://localhost:5173';
const password = randomBytes(18).toString('base64url');
const text = (html: string) => html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('retailtok(무료) 표준 시연 화면', () => {
  const tag = randomUUID().slice(0, 6);
  const accounts = { owner: `show-owner-${tag}@example.test`, consumer: `show-consumer-${tag}@example.test` };
  const slug = `show-${tag}`;
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let seeded: Awaited<ReturnType<typeof seedRetailtokDemo>>;
  beforeAll(async () => {
    t = await createTestApp({ env: { APP_SERVICE: 'retailtok' } });
    seeded = await seedRetailtokDemo(t.app, t.db, { accounts, password, origin: ORIGIN, slug });
  }, 90_000);
  afterAll(async () => {
    await t?.app.close();
  });

  it('검색 → 홈 → 전시: 매장 찾기에 나오고, 홈페이지에 체험 안내와 시연 글 4개·상품이 보인다', async () => {
    expect(seeded.showcase).toEqual({ posts: DEMO_SHOWCASE.length, intro: false });
    const found = await t.app.inject({ method: 'GET', url: `/api/public/stores?q=${encodeURIComponent('시범매장')}` });
    const store = (JSON.parse(found.body).stores as { homeUrl: string; intro: string }[]).find((s) => s.homeUrl.endsWith(`/pub/h/${slug}`));
    expect(store?.intro).toBe(DEMO_INTRO);
    const home = await t.app.inject({ method: 'GET', url: `/pub/h/${slug}` });
    expect(home.statusCode).toBe(200);
    const page = text(home.body);
    expect(page).toContain('실제 이름·연락처·주소·주문 정보는 적지 마세요');
    for (const post of DEMO_SHOWCASE) expect(page).toContain(post.title);
    expect(page).toContain('보리차 1L');
    // 게시하지 않은 소식 초안은 홈페이지에 나오지 않는다
    expect(page).not.toContain('[시범] 이번 주 매장 소식');
  });

  it('시연 글 상세: 상품 설명 글에 연결 상품이 보이고, AI 이용 안내에 실제 정보 입력 금지 안내가 있다', async () => {
    const keys = (await t.db.query.contentItems.findMany({ where: (c, { eq }) => eq(c.orgId, seeded.orgs.store) })).filter((c) => c.status === 'ready' && c.onHomepage);
    expect(keys.map((c) => c.title).sort()).toEqual(DEMO_SHOWCASE.map((p) => p.title).sort());
    const read = async (title: string) => text((await t.app.inject({ method: 'GET', url: `/pub/c/${keys.find((c) => c.title === title)!.publicKey}` })).body);
    const product = await read(DEMO_SHOWCASE[0]!.title);
    expect(product).toContain('볶은 옥수수차 20티백');
    const ai = await read(DEMO_SHOWCASE[3]!.title);
    expect(ai).toContain('시범매장 찾아 줘');
    expect(ai).toContain('실제 이름·연락처·주소·주문 정보는 적지 마세요');
  });

  it('체험 → 저장·재조회: 새 체험자가 문의하면 본인 화면에 남고, 매장이 답하면 다시 볼 수 있다', async () => {
    const visitor = await signUp(t, 'show-visitor');
    expect((await visitor.request('GET', `/api/me/store-messages/store?slug=${slug}`)).body).toMatchObject({ name: 'retailtok 시범매장' });
    const sent = await visitor.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '[체험] 보리차 있나요?' } });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    // 전화·계좌 모양 숫자는 받지 않는다(실제 정보 입력 방지)
    expect((await visitor.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '010 1234 5678 로 연락 주세요' } })).status).toBe(400);
    const mine = (await visitor.request('GET', '/api/me/store-messages')).body.items as { id: string; store: { name: string } }[];
    expect(mine.map((m) => m.id)).toEqual([sent.body.id]);
    const ownerLogin = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email: accounts.owner, password } });
    const cookie = ([] as string[]).concat(ownerLogin.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
    const reply = await t.app.inject({ method: 'POST', url: `/api/org/store-messages/${sent.body.id}/reply`, headers: { cookie, origin: ORIGIN, 'x-org-id': seeded.orgs.store }, payload: { reply: '[체험] 있습니다' } });
    expect(reply.statusCode, reply.body).toBe(200);
    const again = (await visitor.request('GET', '/api/me/store-messages')).body.items as { id: string; reply?: string }[];
    expect(again[0]).toMatchObject({ id: sent.body.id, reply: '[체험] 있습니다' });
  });

  it('노출 차단: 다른 체험자·실사용자는 시범 소비자나 다른 체험자의 문의를 보지 못하고 이어 쓸 수 없다', async () => {
    const first = await signUp(t, 'show-a');
    const second = await signUp(t, 'show-b');
    const a = await first.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '[체험] A 의 문의' } });
    expect((await second.request('GET', '/api/me/store-messages')).body.items).toEqual([]);
    expect((await second.request('POST', '/api/me/store-messages', { body: { threadId: a.body.id, body: '끼어들기' } })).status).toBe(404);
    const demoThreads = (await listMyStoreMessages(t.db, seeded.accounts.consumer.userId)).map((m) => m.id);
    for (const id of demoThreads) expect((await first.request('POST', '/api/me/store-messages', { body: { threadId: id, body: '끼어들기' } })).status).toBe(404);
    // 공개 홈페이지에는 문의 내용이 나오지 않는다
    expect(text((await t.app.inject({ method: 'GET', url: `/pub/h/${slug}` })).body)).not.toContain('A 의 문의');
  });

  it('다시 실행해도 시연 글이 늘지 않고, 바뀐 소개는 체험 안내로 되돌린다', async () => {
    await t.db.execute((await import('drizzle-orm')).sql`update store_sites set intro = '옛 소개' where org_id = ${seeded.orgs.store}`);
    const again = await seedRetailtokDemo(t.app, t.db, { accounts, password, origin: ORIGIN, slug });
    expect(again.showcase).toEqual({ posts: 0, intro: true });
    const ready = (await t.db.query.contentItems.findMany({ where: (c, { eq }) => eq(c.orgId, seeded.orgs.store) })).filter((c) => c.status === 'ready');
    expect(ready).toHaveLength(DEMO_SHOWCASE.length);
  });
});

describe('O4O Retail(구독) 차이', () => {
  it('같은 시범 자료라도 구독 제한을 켠 O4O Retail 은 구독 없는 매장 홈페이지를 공개하지 않는다(무료 retailtok 은 위처럼 바로 공개)', async () => {
    const tag = randomUUID().slice(0, 6);
    const slug = `show-o4o-${tag}`;
    // 자료는 제한 없이 만들고(같은 DB), 같은 매장을 구독 제한을 켠 O4O Retail 서버로 본다
    const free = await createTestApp({ env: { APP_SERVICE: 'retailtok' } });
    const paid = await createTestApp({ env: { SUBSCRIPTION_ENFORCEMENT: 'on' } });
    try {
      const seeded = await seedRetailtokDemo(free.app, free.db, { accounts: { owner: `show-o4o-owner-${tag}@example.test`, consumer: `show-o4o-consumer-${tag}@example.test` }, password, origin: ORIGIN, slug });
      expect(seeded.showcase.posts).toBe(DEMO_SHOWCASE.length);
      expect((await free.app.inject({ method: 'GET', url: `/pub/h/${slug}` })).statusCode).toBe(200);
      const paused = await paid.app.inject({ method: 'GET', url: `/pub/h/${slug}` });
      expect(paused.statusCode).toBe(403);
      expect(paused.body).toContain('중지');
      const found = JSON.parse((await paid.app.inject({ method: 'GET', url: `/api/public/stores?q=${encodeURIComponent('시범매장')}` })).body).stores as { homeUrl: string }[];
      expect(found.some((s) => s.homeUrl.endsWith(`/pub/h/${slug}`))).toBe(false);
    } finally {
      await free.app.close();
      await paid.app.close();
    }
  }, 120_000);
});
