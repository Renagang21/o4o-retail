import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, gte, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureDemo, designateDemo } from '../src/demo.js';
import { mailOutbox, organizations, storeMessages, storeSites, supplierOffers, user } from '../src/db/schema/index.js';
import { publicDirectory, publicProductSearch } from '../src/modules/public-pages.js';
import { seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 기존 공개 시범매장을 그대로 공용 Demo 로 쓰기(o4o-management #36 8035862313 1번 개발 1).
 * 격리 시험 DB 에 retailtok 시범 자료(seedRetailtokDemo)를 합성 계정으로 만들고, 지정 전후로
 * 같은 계정·매장 ID·공개 주소에서 검색·홈·상품·문의·답변(웹 API·MCP)이 이어지는지와 보호·격리를 본다.
 * 운영·심사 계정·실제 인증값은 쓰지 않는다.
 */
const ORIGIN = 'http://localhost:5173';
const CALLBACK = 'https://playmcp.kakao.com/api/v1/applied-mcps/demo-public/authorize/oauth:callback';
const SCOPE = 'openid profile email offline_access retail:read retail:write ledger:write content:write';
const password = randomBytes(18).toString('base64url');
const tag = randomUUID().slice(0, 6);
const accounts = { owner: `dp-owner-${tag}@example.test`, consumer: `dp-consumer-${tag}@example.test` };
const slug = `retailtok-demo-${tag}`;
let t: Awaited<ReturnType<typeof createTestApp>>;
let seeded: Awaited<ReturnType<typeof seedRetailtokDemo>>;
let admin: Client;
let realCustomer: Client; // 지정 전부터 이 매장에 문의한 일반 회원(실제 고객 역할의 합성 계정)
let realOwner: Client; // 다른 일반 매장 경영자
let realStore: string;
let realThread: string;
let before: { storeId: string; supplierId: string; ownerId: string; consumerId: string; siteSlug: string };
const tokens: Record<'owner' | 'consumer', string> = { owner: '', consumer: '' };
let sent: string[] = [];
const mailer = { async send(m: { to: string }) { sent.push(m.to); } };

async function session(email: string) {
  const r = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password } });
  expect(r.statusCode, r.body).toBe(200);
  const cookies = ([] as string[]).concat(r.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  const request = async (method: 'GET' | 'POST' | 'PATCH', url: string, body?: object) => {
    const res = await t.app.inject({ method, url, headers: { cookie: cookies, origin: ORIGIN, 'x-org-id': seeded.orgs.store }, ...(body ? { payload: body } : {}) });
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
  return { cookies, request };
}

/** 카카오와 같은 연결(비밀값 있는 클라이언트·콘솔 Scope)로 토큰을 받는다 */
async function connect(email: string) {
  const { cookies } = await session(email);
  const c = mcpClient(t, CALLBACK);
  const reg = await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/register', payload: {
    client_name: 'Demo public store', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'client_secret_post',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] } });
  expect(reg.statusCode).toBe(201);
  const { client_id: clientId, client_secret: clientSecret } = JSON.parse(reg.body) as { client_id: string; client_secret: string };
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, scope: SCOPE, state: 'st',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  });
  const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${query}`, headers: { cookie: cookies } });
  expect(authz.statusCode).toBe(302);
  const back = await c.consent({ cookies } as Client, new URL(String(authz.headers.location)), true);
  const tok = await c.token({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: CALLBACK, client_id: clientId, client_secret: clientSecret, code_verifier: verifier });
  expect(tok.status).toBe(200);
  return tok.body.access_token as string;
}

async function call(who: 'owner' | 'consumer' | null, name: string, args: object = {}) {
  const res = await t.app.inject({
    method: 'POST', url: '/mcp',
    headers: { ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}), accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  });
  expect(res.statusCode, `${name}: ${res.body}`).toBe(200);
  const r = JSON.parse(res.body).result as { isError?: boolean; content: { text: string }[]; structuredContent?: any };
  return { ok: !r.isError, data: r.structuredContent, text: r.content[0]!.text };
}
const rows = (d: any): any[] => (Array.isArray(d) ? d : (d?.items ?? d?.rows ?? []));
const ids = async () => {
  const [site] = await t.db.select({ slug: storeSites.slug }).from(storeSites).where(eq(storeSites.orgId, seeded.orgs.store));
  return { storeId: seeded.orgs.store, supplierId: seeded.orgs.supplier, ownerId: seeded.accounts.owner.userId, consumerId: seeded.accounts.consumer.userId, siteSlug: site!.slug };
};

beforeAll(async () => {
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok', DEMO_PROTECT: 'on' }, mailer });
  configureDemo({ on: true, mailAllow: [] });
  seeded = await seedRetailtokDemo(t.app, t.db, { accounts, password, origin: ORIGIN, slug });
  admin = await signUp(t, 'dp-admin');
  await makeAdmin(t, admin);
  realCustomer = await signUp(t, 'dp-real-cust');
  realOwner = await signUp(t, 'dp-real-owner');
  realStore = await activeOrg(admin, realOwner, 'store', '합성 일반 매장');
  // 지정 전: 일반 회원이 공개 시범매장에 남긴 문의(운영의 '기존 실제 문의' 역할)
  const r = await realCustomer.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '합성 일반 회원 문의(지정 전)' } });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  realThread = r.body.id;
  before = await ids();
  tokens.owner = await connect(accounts.owner);
  tokens.consumer = await connect(accounts.consumer);
}, 90_000);
afterAll(async () => {
  configureDemo({ on: false, mailAllow: [] });
  await t?.app.close();
});

describe('지정: 기존 공개 시범매장을 그대로', () => {
  it('공개 매장은 구성원 계정이 공용(Demo·내부)일 때만 지정된다', async () => {
    // 경영자 계정을 함께 지정하지 않으면 실제 직원으로 본다
    await expect(designateDemo(t.db, { orgIds: [seeded.orgs.store], on: true, apply: true })).rejects.toMatchObject({ code: 'REAL_MEMBERS' });
    // 다른 일반 매장은 그 경영자를 같이 넣지 않는 한 지정되지 않는다
    await expect(designateDemo(t.db, { userEmails: [accounts.owner], orgIds: [realStore], on: true, apply: true })).rejects.toMatchObject({ code: 'REAL_MEMBERS' });
    const preview = await designateDemo(t.db, { userEmails: [accounts.owner, accounts.consumer], orgIds: [seeded.orgs.store, seeded.orgs.supplier], on: true, apply: false });
    expect(preview.orgs.every((o) => !o.demo)).toBe(true);
    const done = await designateDemo(t.db, { userEmails: [accounts.owner, accounts.consumer], orgIds: [seeded.orgs.store, seeded.orgs.supplier], on: true, apply: true });
    expect(done.orgs.every((o) => o.demo) && done.users.every((u) => u.demo)).toBe(true);
  });

  it('지정 뒤에도 계정·매장 ID·공개 주소가 같고, 공개 표시(sandbox 아님)도 그대로다', async () => {
    expect(await ids()).toEqual(before);
    const orgs = await t.db.select({ sandbox: organizations.sandbox }).from(organizations).where(inArray(organizations.id, [before.storeId, before.supplierId]));
    expect(orgs.every((o) => !o.sandbox)).toBe(true);
  });
});

describe('보호 ON: 검색·홈·상품·문의·답변 유지', () => {
  it('로그인 없이(웹·MCP): 매장 찾기 → 홈페이지 → 공개 상품', async () => {
    expect((await publicDirectory(t.db, ORIGIN, { slug })).map((s) => s.slug)).toEqual([slug]);
    expect((await publicProductSearch(t.db, ORIGIN, slug, '보리차')).map((p) => p.name)).toEqual(['보리차 1L']);
    expect((await t.app.inject({ method: 'GET', url: `/pub/h/${slug}` })).statusCode).toBe(200);
    expect(JSON.stringify((await call(null, 'find_stores', { query: '시범' })).data)).toContain(slug);
    expect((await call(null, 'get_store_homepage', { slug })).ok).toBe(true);
    expect((await call(null, 'search_public_products', { slug, query: '차' })).text).toContain('보리차 1L');
  });

  it('공용 소비자: 웹·MCP 로 문의하고 내 문의(시범 답 포함)를 본다', async () => {
    const consumer = await session(accounts.consumer);
    expect((await consumer.request('GET', `/api/me/store-messages/store?slug=${slug}`)).status).toBe(200);
    expect((await consumer.request('POST', '/api/me/store-messages', { storeSlug: slug, body: '공용 체험 문의(웹)' })).status).toBe(200);
    const mcp = await call('consumer', 'send_store_message', { storeSlug: slug, kind: 'stock_request', productName: '현미차', body: '현미차도 들여 주실 수 있나요?' });
    expect(mcp.ok, mcp.text).toBe(true);
    const mine = rows((await call('consumer', 'list_my_store_messages')).data);
    expect(mine.length).toBe(6);
    expect(mine.some((m: any) => m.storeReplied)).toBe(true);
  });

  it('공용 경영자: 체험 문의만 보고 답한다. 지정 전 일반 회원 문의는 목록·열기·답변 모두 안 된다', async () => {
    const open = rows((await call('owner', 'list_customer_messages', { orgId: before.storeId })).data);
    expect(open.length).toBeGreaterThan(0);
    expect(open.map((m: any) => m.id)).not.toContain(realThread);
    const web = await (await session(accounts.owner)).request('GET', '/api/org/store-messages');
    expect(JSON.stringify(web.body)).not.toContain(realThread);
    expect(JSON.stringify(web.body)).not.toContain(realCustomer.email);
    sent = []; // 지정 전(시드) 메일은 빼고 본다
    const since = new Date();
    const reply = await call('owner', 'reply_customer_message', { orgId: before.storeId, messageId: open[0].id, reply: '다음 주 입고됩니다.' });
    expect(reply.ok, reply.text).toBe(true);
    expect((await call('owner', 'reply_customer_message', { orgId: before.storeId, messageId: realThread, reply: '보이면 안 됨' })).ok).toBe(false);
    // 체험 계정에 가는 답변 알림 메일은 보내지 않는다
    await new Promise((r) => setTimeout(r, 50));
    expect(sent).not.toContain(accounts.consumer);
    const queued = await t.db.select({ status: mailOutbox.status }).from(mailOutbox).where(and(eq(mailOutbox.toEmail, accounts.consumer), gte(mailOutbox.createdAt, since)));
    expect(queued.every((m) => m.status !== 'sent')).toBe(true);
  });

  it('공용 경영자: 판매가 수정·발주 초안은 되고, 실제 발주·매장 정보·초대·비밀번호 변경은 막힌다', async () => {
    const listings = rows((await call('owner', 'list_listings', { orgId: before.storeId })).data);
    const barley = listings.find((l: any) => JSON.stringify(l).includes('보리차 1L'));
    expect((await call('owner', 'update_listing_price', { orgId: before.storeId, listingId: barley.id, priceWon: 1700 })).data.priceWon).toBe(1700);
    const water = listings.find((l: any) => JSON.stringify(l).includes('생수 2L'));
    const draft = await call('owner', 'create_order_draft', { orgId: before.storeId, requestId: randomUUID(), supplierOrgId: before.supplierId, items: [{ productId: water.product.id, quantity: 3 }] });
    expect(draft.ok, draft.text).toBe(true);
    const owner = await session(accounts.owner);
    const draftId = draft.data.id ?? draft.data.order?.id;
    expect((await owner.request('POST', `/api/org/orders/${draftId}/submit`, {})).body.error.code).toBe('DEMO_PROTECTED');
    expect((await owner.request('POST', '/api/org/profile', { name: '바꾸면 안 됨' })).body.error.code).toBe('DEMO_PROTECTED');
    expect((await owner.request('POST', '/api/org/invitations', { email: `x-${tag}@example.test`, role: 'staff' })).body.error.code).toBe('DEMO_PROTECTED');
    const pw = await t.app.inject({ method: 'POST', url: '/api/auth/change-password', headers: { cookie: owner.cookies, origin: ORIGIN }, payload: { currentPassword: password, newPassword: 'another-password-123' } });
    expect(pw.statusCode).toBe(403);
    const [org] = await t.db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, before.storeId));
    expect(org!.name).toBe('retailtok 시범매장');
  });
});

describe('보호 ON: 일반 회원·다른 매장과 격리', () => {
  it('일반 회원은 공용 체험 매장에 새 문의·이어 쓰기를 못 하고, 자기 지난 문의만 본다', async () => {
    const r = await realCustomer.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '지정 뒤 일반 문의' } });
    expect(r.body.error.code).toBe('DEMO_STORE');
    expect((await realCustomer.request('POST', '/api/me/store-messages', { body: { threadId: realThread, body: '이어 쓰기' } })).body.error.code).toBe('DEMO_STORE');
    const mine = await realCustomer.request('GET', '/api/me/store-messages');
    expect(mine.body.items.map((m: any) => m.id)).toEqual([realThread]);
    const n = await t.db.select({ id: storeMessages.id }).from(storeMessages).where(eq(storeMessages.userId, realCustomer.userId));
    expect(n).toHaveLength(1);
  });

  it('공용 계정은 일반 매장에 문의하지 못하고, 일반 매장은 공용 공급자에게 실제 발주를 보내지 못한다', async () => {
    await t.db.insert(storeSites).values({ orgId: realStore, slug: `real-${tag}`, title: '합성 일반 매장', enabled: true, updatedBy: realOwner.userId });
    expect((await call('consumer', 'send_store_message', { storeSlug: `real-${tag}`, body: '체험 계정 문의' })).ok).toBe(false);
    expect((await realCustomer.request('POST', '/api/me/store-messages', { body: { storeSlug: `real-${tag}`, body: '일반 문의' } })).status).toBe(200);
    const [offer] = await t.db.select({ productId: supplierOffers.productId }).from(supplierOffers).where(eq(supplierOffers.supplierOrgId, before.supplierId)).limit(1);
    const made = await realOwner.request('POST', '/api/org/orders', { org: realStore, body: { requestId: randomUUID(), supplierOrgId: before.supplierId, items: [{ productId: offer!.productId, quantity: 1 }] } });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const submit = await realOwner.request('POST', `/api/org/orders/${made.body.id}/submit`, { org: realStore, body: {} });
    expect(submit.body.error.code).toBe('DEMO_PROTECTED');
  });
});

describe('보호 OFF(심사 중 기준): 지정 표시가 있어도 지금과 같다', () => {
  it('일반 회원 문의를 받고, 경영자는 모든 문의를 본다. 해제하면 표시도 사라진다', async () => {
    configureDemo({ on: false, mailAllow: [] });
    try {
      expect((await realCustomer.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: 'OFF 일반 문의' } })).status).toBe(200);
      const all = rows((await call('owner', 'list_customer_messages', { orgId: before.storeId })).data);
      expect(all.map((m: any) => m.id)).toContain(realThread);
      const me = await (await session(accounts.owner)).request('GET', '/api/me');
      expect(me.body.demo).toBe(false);
    } finally {
      configureDemo({ on: true, mailAllow: [] });
    }
    await designateDemo(t.db, { userEmails: [accounts.owner, accounts.consumer], orgIds: [before.storeId, before.supplierId], on: false, apply: true });
    const flags = await t.db.select({ demo: user.demo }).from(user).where(inArray(user.id, [before.ownerId, before.consumerId]));
    expect(flags.every((f) => !f.demo)).toBe(true);
    expect(await ids()).toEqual(before);
    expect((await realCustomer.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '해제 뒤 일반 문의' } })).status).toBe(200);
  });
});
