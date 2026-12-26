import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { storeMessageEntries, storeMessages } from '../src/db/schema/index.js';
import { deleteSandboxOrgs } from '../src/purge.js';
import { MUSE_COUNTS, RETAIL_REVIEW, cleanupMuseReview, seedMuseReview, seedReviewDemo } from '../src/scripts/muse-seed.js';
import { seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { accountSession, checkIsolation } from '../src/scripts/review-seed.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 심사용 소비자 문의 격리(#45 12/22 결정): 시험용(심사) 계정은 시드가 지정한 시험·심사용 매장에만 문의·이어 쓰기를 한다.
 * 다른 심사 매장·공개 카카오 시범매장·실제 매장으로는 웹(API)·MCP 어느 쪽으로도 보낼 수 없고, 실제 회원은 심사 매장에 보낼 수 없다.
 * 문의·답변을 서로의 계정·매장에서 읽거나 고칠 수 없다. 일반 소비자의 실제 매장 문의는 그대로 된다. 메일·결제는 생기지 않는다.
 */
const ORIGIN = 'http://localhost:5173';
const password = randomBytes(18).toString('base64url');
const tag = randomUUID().slice(0, 6);
const muse = { owner: `iso-muse-owner-${tag}@example.test`, consumer: `iso-muse-consumer-${tag}@example.test` };
const kakao = { owner: `iso-kakao-owner-${tag}@example.test`, consumer: `iso-kakao-consumer-${tag}@example.test` };
const slugs = { muse: `iso-muse-${tag}`, kakao: `iso-demo-${tag}`, real: `iso-real-${tag}`, other: `iso-other-${tag}` };
const SCOPE = ['openid', 'profile', ...MCP_SCOPES].join(' ');

let t: Awaited<ReturnType<typeof createTestApp>>;
let seeded: Awaited<ReturnType<typeof seedMuseReview>>;
let demo: Awaited<ReturnType<typeof seedRetailtokDemo>>;
let leaksBefore: Record<string, number>;
let realStore: string;
let otherStore: string;
let realConsumer: Client;
/** 다른 심사의 시험용 소비자: 다른 시험·심사용 매장(otherStore)이 지정 매장 */
let otherReview: { userId: string; email: string };

async function login(email: string) {
  const r = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password } });
  expect(r.statusCode, r.body).toBe(200);
  const cookie = ([] as string[]).concat(r.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  const userId = JSON.parse(r.body).user.id as string;
  const request = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, opts: { org?: string; body?: unknown } = {}) => {
    const res = await t.app.inject({ method, url, headers: { cookie, origin: ORIGIN, ...(opts.org ? { 'x-org-id': opts.org } : {}) }, ...(opts.body ? { payload: opts.body as object } : {}) });
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
  return { userId, email, request, cookies: cookie } as Client;
}

/** 웹 화면이 쓰는 API 로 새 문의 */
const webSend = (c: Client, slug: string, body = '[시험] 문의') => c.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body } });
/** 웹 '이 매장에 문의하기' 화면의 매장 확인 */
const webStore = (c: Client, slug: string) => c.request('GET', `/api/me/store-messages/store?slug=${slug}`);

async function mcp(c: Client) {
  const ai = mcpClient(t);
  const token = (await ai.connect(c, SCOPE)).accessToken;
  return async (name: string, args: object = {}) => {
    const res = await ai.rpc(token, 'tools/call', { name, arguments: args });
    expect(res.status).toBe(200);
    const out = res.body.result as { isError?: boolean; structuredContent?: Record<string, any>; content?: { text?: string }[] };
    return { ok: !out.isError, data: out.structuredContent ?? {}, text: JSON.stringify(out) };
  };
}

const messageCount = async () => Number((await t.db.execute<{ n: number }>(sql`select count(*)::int as n from store_message_entries`)).rows[0]!.n);

beforeAll(async () => {
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok', MCP_TOOLSET: 'unified' } });
  leaksBefore = (await checkIsolation(t.db)).leaks;
  demo = await seedRetailtokDemo(t.app, t.db, { accounts: kakao, password, origin: ORIGIN, slug: slugs.kakao });
  seeded = await seedMuseReview(t.app, t.db, { accounts: muse, password, origin: ORIGIN, slug: slugs.muse });

  // 실제 매장(홈페이지 켬)과 실제 회원
  const admin = await signUp(t, 'iso-admin');
  await makeAdmin(t, admin);
  const realOwner = await signUp(t, 'iso-real-owner');
  realStore = await activeOrg(admin, realOwner, 'store', `실제 동네 가게 ${tag}`);
  expect((await realOwner.request('POST', '/api/org/site', { org: realStore, body: { slug: slugs.real, title: '실제 동네 가게', enabled: true } })).status).toBeLessThan(300);
  realConsumer = await signUp(t, 'iso-real-consumer');

  // 다른 심사의 시험·심사용 매장과 그 심사 소비자(시드가 남긴 첫 문의 = 지정 매장)
  const otherOwner = await signUp(t, 'iso-other-owner');
  otherStore = await activeOrg(admin, otherOwner, 'store', `[다른 심사] 시범매장 ${tag}`);
  expect((await otherOwner.request('POST', '/api/org/site', { org: otherStore, body: { slug: slugs.other, title: '다른 심사', enabled: true } })).status).toBeLessThan(300);
  await t.db.execute(sql`update organizations set sandbox = true where id = ${otherStore}`);
  const otherEmail = `iso-other-review-${tag}@example.test`;
  otherReview = { email: otherEmail, userId: (await accountSession(t.app, t.db, { email: otherEmail, password, name: '다른 심사 소비자', origin: ORIGIN, host: 'localhost:3000', sandbox: true })).userId };
  const [m] = await t.db.insert(storeMessages).values({ orgId: otherStore, userId: otherReview.userId, body: '[다른 심사] 첫 문의', kind: 'question', lastAt: new Date() }).returning({ id: storeMessages.id });
  await t.db.insert(storeMessageEntries).values({ messageId: m!.id, author: 'customer', authorUserId: otherReview.userId, body: '[다른 심사] 첫 문의' });
}, 180_000);
afterAll(async () => {
  // 시험 파일들이 한 DB 를 함께 쓴다: 이 파일이 만든 심사 자료를 남기지 않는다(남으면 다른 파일이 그 상품을 쓰고 Muse 정리가 막힌다)
  if (t && seeded) {
    await cleanupMuseReview(t.db, { accounts: muse, apply: true });
    if (otherStore) await t.db.transaction((tx) => deleteSandboxOrgs(tx, [otherStore]));
  }
  await t?.app.close();
});

describe('심사용 소비자 문의 격리(웹·API)', () => {
  it('Muse 소비자는 지정 매장(Muse 시범매장)에만 새 문의·이어 쓰기를 한다', async () => {
    const c = await login(muse.consumer);
    expect((await webStore(c, slugs.muse)).body).toMatchObject({ name: seeded && expect.stringContaining('[Muse 심사]') });
    const sent = await webSend(c, slugs.muse, '[Muse 심사] 새 문의입니다');
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    // 매장(경영자)이 받고 답하면 소비자가 본다
    const owner = await login(muse.owner);
    const inbox = (await owner.request('GET', '/api/org/store-messages', { org: seeded.orgs.store })).body.items as { id: string }[];
    expect(inbox.map((x) => x.id)).toContain(sent.body.id);
    expect((await owner.request('POST', `/api/org/store-messages/${sent.body.id}/reply`, { org: seeded.orgs.store, body: { reply: '[Muse 심사] 답변' } })).status).toBe(200);
    const mine = (await c.request('GET', '/api/me/store-messages')).body.items as { id: string; reply?: string }[];
    expect(mine).toHaveLength(MUSE_COUNTS.messages + 1);
    expect(mine.find((x) => x.id === sent.body.id)?.reply).toContain('답변');
    // 이어 쓰기
    expect((await c.request('POST', '/api/me/store-messages', { body: { threadId: sent.body.id, body: '[Muse 심사] 고맙습니다' } })).status).toBe(200);
  });

  it('Muse 소비자는 공개 카카오 시범매장·실제 매장·다른 심사 매장에 보낼 수 없다(기록 없음)', async () => {
    const c = await login(muse.consumer);
    const before = await messageCount();
    for (const slug of [slugs.kakao, slugs.real, slugs.other]) {
      expect((await webStore(c, slug)).body.error.code, slug).toBe('STORE_NOT_FOUND');
      const r = await webSend(c, slug);
      expect(r.status, slug).toBe(404);
      expect(r.body.error.code, slug).toBe('STORE_NOT_FOUND');
    }
    expect(await messageCount()).toBe(before);
  });

  it('다른 심사 소비자·실제 회원은 Muse 매장에 보낼 수 없고, 다른 심사 소비자는 자기 지정 매장에만 보낸다', async () => {
    const other = await login(otherReview.email);
    expect((await webSend(other, slugs.muse)).body.error.code).toBe('STORE_NOT_FOUND');
    expect((await webSend(other, slugs.kakao)).body.error.code).toBe('STORE_NOT_FOUND');
    expect((await webSend(other, slugs.other, '[다른 심사] 두 번째 문의')).status).toBe(200);
    expect((await webSend(realConsumer, slugs.muse)).body.error.code).toBe('STORE_NOT_FOUND');
    expect((await webSend(realConsumer, slugs.other)).body.error.code).toBe('STORE_NOT_FOUND');
    expect((await webStore(realConsumer, slugs.muse)).body.error.code).toBe('STORE_NOT_FOUND');
  });

  it('일반 소비자는 그대로: 실제 매장·카카오 시범매장에 문의하고 매장이 받는다', async () => {
    expect((await webStore(realConsumer, slugs.real)).body).toMatchObject({ slug: slugs.real });
    expect((await webSend(realConsumer, slugs.real, '실제 매장 문의')).status).toBe(200);
    const kakaoConsumer = await login(kakao.consumer);
    expect((await webSend(kakaoConsumer, slugs.kakao, '시범매장 문의')).status).toBe(200);
    expect((await webSend(realConsumer, slugs.kakao, '시범매장 문의(일반 회원)')).status).toBe(200);
  });

  it('문의·답변을 다른 계정·다른 매장에서 읽거나 이어 쓰거나 답할 수 없다', async () => {
    const museConsumer = await login(muse.consumer);
    const museOwner = await login(muse.owner);
    const kakaoOwner = await login(kakao.owner);
    const realThread = ((await realConsumer.request('GET', '/api/me/store-messages')).body.items as { id: string; storeName: string }[])[0]!;
    const museThread = ((await museConsumer.request('GET', '/api/me/store-messages')).body.items as { id: string }[])[0]!;
    // 소비자 목록은 자기 문의만
    const museMine = (await museConsumer.request('GET', '/api/me/store-messages')).body.items as { id: string }[];
    expect(museMine.map((x) => x.id)).not.toContain(realThread.id);
    // 남의 문의에 이어 쓰기 불가
    expect((await museConsumer.request('POST', '/api/me/store-messages', { body: { threadId: realThread.id, body: '끼어들기' } })).body.error.code).toBe('MESSAGE_NOT_FOUND');
    expect((await realConsumer.request('POST', '/api/me/store-messages', { body: { threadId: museThread.id, body: '끼어들기' } })).body.error.code).toBe('MESSAGE_NOT_FOUND');
    // 매장 쪽: 다른 매장 문의함은 권한 없음, 다른 매장 문의에 답하기·닫기 불가
    expect((await kakaoOwner.request('GET', '/api/org/store-messages', { org: seeded.orgs.store })).status).toBeGreaterThanOrEqual(403);
    expect((await museOwner.request('GET', '/api/org/store-messages', { org: demo.orgs.store })).status).toBeGreaterThanOrEqual(403);
    expect((await museOwner.request('POST', `/api/org/store-messages/${realThread.id}/reply`, { org: seeded.orgs.store, body: { reply: '끼어들기' } })).status).toBe(404);
    expect((await kakaoOwner.request('POST', `/api/org/store-messages/${museThread.id}/close`, { org: demo.orgs.store })).status).toBe(404);
    // Muse 매장 문의함에는 Muse 소비자 문의만
    const inbox = (await museOwner.request('GET', '/api/org/store-messages', { org: seeded.orgs.store })).body.items as { id: string }[];
    const foreign = (await t.db.execute<{ n: number }>(sql`select count(*)::int as n from store_messages where org_id = ${seeded.orgs.store} and user_id <> ${seeded.accounts.consumer.userId}`)).rows[0]!.n;
    expect(Number(foreign)).toBe(0);
    expect(inbox.length).toBeGreaterThan(0);
  });
});

describe('심사용 소비자 문의 격리(MCP)', () => {
  it('send_store_message 도 같은 규칙: 지정 매장만 되고 다른 매장은 STORE_NOT_FOUND', async () => {
    const museCall = await mcp(await login(muse.consumer));
    const ok = await museCall('send_store_message', { storeSlug: slugs.muse, body: '[Muse 심사] AI 로 보낸 문의' });
    expect(ok.ok, ok.text).toBe(true);
    for (const slug of [slugs.kakao, slugs.real, slugs.other]) {
      const no = await museCall('send_store_message', { storeSlug: slug, body: '문의' });
      expect(no.ok, slug).toBe(false);
      expect(no.text, slug).toContain('STORE_NOT_FOUND');
    }
    const mine = await museCall('list_my_store_messages');
    expect(mine.ok).toBe(true);
    const items = mine.data.items as { store: { name: string } }[];
    expect(items.every((x) => x.store.name.startsWith('[Muse 심사]'))).toBe(true);

    const realCall = await mcp(realConsumer);
    expect((await realCall('send_store_message', { storeSlug: slugs.muse, body: '문의' })).text).toContain('STORE_NOT_FOUND');
    expect((await realCall('send_store_message', { storeSlug: slugs.real, body: 'AI 로 보낸 실제 매장 문의' })).ok).toBe(true);
    const realMine = (await realCall('list_my_store_messages')).data.items as { store: { name: string } }[];
    expect(realMine.some((x) => x.store.name.startsWith('[Muse 심사]'))).toBe(false);
  });

  it('매장 쪽 MCP 도구도 자기 매장 문의만 본다', async () => {
    const ownerCall = await mcp(await login(muse.owner));
    const own = await ownerCall('list_customer_messages', { orgId: seeded.orgs.store });
    expect(own.ok, own.text).toBe(true);
    const other = await ownerCall('list_customer_messages', { orgId: demo.orgs.store });
    expect(other.ok).toBe(false);
  });
});

describe('Muse 두 역할 종단: 보리차 검색 → 구비 요청 → 매장 회신(MCP 공통 20개)', () => {
  it('Muse 소비자는 자기 지정 매장만 찾고, 보리차를 찾아 구비 요청을 보내고, Muse 경영자가 회신하면 본인만 본다', async () => {
    const consumer = await mcp(await login(muse.consumer));
    const owner = await mcp(await login(muse.owner));
    // 1) 매장 찾기: 지정 매장(Muse 시범매장)만 보이고 공개 카카오 시범매장·실제·다른 심사 매장은 보이지 않는다
    const found = await consumer('find_stores', { query: '시범매장' });
    expect(found.ok, found.text).toBe(true);
    expect((found.data.stores as { slug: string }[]).map((s) => s.slug)).toEqual([slugs.muse]);
    for (const slug of [slugs.kakao, slugs.real, slugs.other]) {
      expect((await consumer('get_store_homepage', { slug })).data.stores, slug).toEqual([]);
    }
    // 2) 상품 찾기: Muse 매장의 보리차만. 공개 시범매장의 보리차는 보이지 않는다
    const barley = await consumer('search_public_products', { slug: slugs.muse, query: '보리차' });
    expect(barley.ok, barley.text).toBe(true);
    const names = (barley.data.products as { name: string }[]).map((p) => p.name);
    expect(names).toEqual(['[Muse 심사] 보리차 1L']);
    expect((await consumer('search_public_products', { slug: slugs.kakao, query: '보리차' })).data.products).toEqual([]);
    // 3) 구비 요청
    const before = await messageCount();
    const req = await consumer('send_store_message', { storeSlug: slugs.muse, kind: 'stock_request', productName: names[0], body: '[Muse 심사] 보리차 1L 을 2묶음 들여 주실 수 있나요?' });
    expect(req.ok, req.text).toBe(true);
    expect(req.data).toMatchObject({ kind: 'stock_request', storeName: '[Muse 심사] 시범매장' });
    expect(await messageCount()).toBe(before + 1);
    // 3-1) 접수 상태 조회: 회신 전에는 접수됨(매장 회신 없음)으로 본인에게 보인다
    const pending = ((await consumer('list_my_store_messages')).data.items as { id: string; storeReplied: boolean; entries: { author: string }[] }[]).find((m) => m.id === req.data.id)!;
    expect(pending.storeReplied).toBe(false);
    expect(pending.entries.map((e) => e.author)).toEqual(['customer']);
    // 4) 매장(Muse 경영자)이 받고 회신
    const inbox = await owner('list_customer_messages', { orgId: seeded.orgs.store });
    const got = (inbox.data.items as { id: string; kind: string; productName?: string }[]).find((m) => m.id === req.data.id);
    expect(got).toMatchObject({ kind: 'stock_request', productName: names[0] });
    const reply = await owner('reply_customer_message', { orgId: seeded.orgs.store, messageId: req.data.id, reply: '[Muse 심사] 다음 주 화요일에 들여 놓겠습니다.' });
    expect(reply.ok, reply.text).toBe(true);
    // 5) 소비자 본인만 회신을 본다. 공개 시범매장 경영자·실제 회원에게는 없다
    const mine = (await consumer('list_my_store_messages')).data.items as { id: string; storeReplied: boolean; entries: { author: string; body: string }[] }[];
    const thread = mine.find((m) => m.id === req.data.id)!;
    expect(thread.storeReplied).toBe(true);
    expect(thread.entries.map((e) => e.author)).toEqual(['customer', 'store']);
    expect(thread.entries[1]!.body).toContain('화요일');
    const kakaoOwner = await mcp(await login(kakao.owner));
    const kakaoInbox = await kakaoOwner('list_customer_messages', { orgId: demo.orgs.store });
    expect(JSON.stringify(kakaoInbox.data)).not.toContain(req.data.id);
    const realMine = await (await mcp(realConsumer))('list_my_store_messages');
    expect(JSON.stringify(realMine.data)).not.toContain(req.data.id);
  });

  it('Muse 소비자(사업체 없음)의 workspace 는 기존 공개 참여 안내 경로를 준다', async () => {
    const consumer = await mcp(await login(muse.consumer));
    const ws = await consumer('workspace');
    expect(ws.ok, ws.text).toBe(true);
    expect(ws.data.memberships).toEqual([]);
    expect(ws.data.nextAction).toContain('/my/services#apply');
  });

  it('실제 회원·비회원 검색에는 Muse 매장이 나오지 않는다(공개 기준 그대로)', async () => {
    const real = await mcp(realConsumer);
    const found = await real('find_stores', { query: '시범매장' });
    expect((found.data.stores as { slug: string }[]).map((s) => s.slug)).not.toContain(slugs.muse);
    expect((await real('search_public_products', { slug: slugs.muse, query: '보리차' })).data.products).toEqual([]);
  });
});

describe('운영 자료·외부 발송 영향 없음', () => {
  it('O4O Retail 프로필은 retailtok 서버에서 만들지 않는다(서비스 혼동 방지)', async () => {
    await expect(seedReviewDemo(RETAIL_REVIEW, t.app, t.db, { accounts: { owner: `x-${tag}@example.test`, consumer: `y-${tag}@example.test` }, password, origin: ORIGIN })).rejects.toThrow(/o4o-retail/);
    expect(Number((await t.db.execute<{ n: number }>(sql`select count(*)::int as n from organizations where left(name, 12) = '[Retail 심사]'`)).rows[0]!.n)).toBe(0);
  });

  it('Muse 쪽 메일은 보내거나 대기하지 않고, 결제·카드가 없으며, 실제↔시험 섞인 자료가 늘지 않는다', async () => {
    const pendingOrSent = await t.db.execute<{ n: number }>(sql`
      select count(*)::int as n from mail_outbox where status in ('pending', 'sent')
        and (org_id in (${seeded.orgs.store}, ${seeded.orgs.supplier}) or user_id in (${seeded.accounts.owner.userId}, ${seeded.accounts.consumer.userId}, ${otherReview.userId}))`);
    expect(Number(pendingOrSent.rows[0]!.n)).toBe(0);
    const payments = await t.db.execute<{ n: number }>(sql`select count(*)::int as n from payments where org_id in (${seeded.orgs.store}, ${seeded.orgs.supplier})`);
    expect(Number(payments.rows[0]!.n)).toBe(0);
    const leaks = (await checkIsolation(t.db)).leaks;
    for (const [k, v] of Object.entries(leaks)) expect(v, k).toBeLessThanOrEqual(leaksBefore[k] ?? 0);
  });
});
