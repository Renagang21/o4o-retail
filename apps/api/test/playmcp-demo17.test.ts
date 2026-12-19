import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { createTestApp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * PlayMCP 비공개 시험 리허설(PLAYMCP-SUBMISSION-V1 4장): retailtok 서비스 /mcp 에 시범 매장 자료를 넣고,
 * 카카오와 같은 연결(비밀값 있는 클라이언트·resource 없음·콘솔 Scope)로 4장 문장 순서대로 17개 도구를 모두 실제 호출한다.
 */
const ORIGIN = 'http://localhost:5173';
const CALLBACK = 'https://playmcp.kakao.com/api/v1/applied-mcps/demo17/authorize/oauth:callback';
const SCOPE = 'openid profile email offline_access retail:read retail:write ledger:write content:write';
const password = randomBytes(18).toString('base64url');
const tag = randomUUID().slice(0, 6);
const accounts = { owner: `demo17-owner-${tag}@example.test`, consumer: `demo17-consumer-${tag}@example.test` };
const slug = `o4o-demo17-${tag}`;
let t: Awaited<ReturnType<typeof createTestApp>>;
let seeded: Awaited<ReturnType<typeof seedRetailtokDemo>>;
const tokens: Record<'owner' | 'consumer', string> = { owner: '', consumer: '' };
const used = new Set<string>();

/** 콘솔에 넣는 클라이언트(client_secret_post)로 로그인·동의·토큰 */
async function connect(email: string) {
  const login = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password } });
  expect(login.statusCode, login.body).toBe(200);
  const cookies = ([] as string[]).concat(login.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  const c = mcpClient(t, CALLBACK);
  const reg = await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/register', payload: {
    client_name: 'O4O Retail PlayMCP', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'client_secret_post',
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
  expect(r.content[0]!.text.length).toBeLessThan(24_000);
  if (!r.isError) used.add(name);
  return { ok: !r.isError, data: r.structuredContent, text: r.content[0]!.text };
}
const rows = (d: any): any[] => (Array.isArray(d) ? d : (d?.items ?? d?.rows ?? []));

beforeAll(async () => {
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok' } });
  seeded = await seedRetailtokDemo(t.app, t.db, { accounts, password, origin: ORIGIN, slug });
  tokens.owner = await connect(accounts.owner);
  tokens.consumer = await connect(accounts.consumer);
}, 60_000);
afterAll(async () => {
  await t?.app.close();
});

describe('PlayMCP 4장 문장 리허설(시범 매장, 17개 도구)', () => {
  it('도구 목록은 17개다', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/mcp', headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } });
    expect(JSON.parse(res.body).result.tools).toHaveLength(17);
  });

  it('1·2 로그인 없이: 매장 찾기 → 홈페이지 → 공개 상품', async () => {
    const stores = await call(null, 'find_stores', { query: '시범' });
    expect(JSON.stringify(stores.data)).toContain(slug);
    expect((await call(null, 'get_store_homepage', { slug })).ok).toBe(true);
    const products = await call(null, 'search_public_products', { slug, query: '차' });
    expect(products.text).toContain('보리차 1L');
    // "어떤 상품이 있어?"를 AI 가 query '상품'으로 넘겨도 공개 상품이 나온다(운영 비공개 시험 2026-12-17)
    const all = await call(null, 'search_public_products', { slug, query: '상품' });
    expect(all.text).toContain('보리차 1L');
  });

  it('3·4 소비자: 상품 구비 요청 → 내 문의(시범 답 포함)', async () => {
    const sent = await call('consumer', 'send_store_message', { storeSlug: slug, kind: 'stock_request', productName: '유기농 보리차', body: '유기농 보리차도 들여 주실 수 있나요?' });
    expect(sent.ok, sent.text).toBe(true);
    const mine = await call('consumer', 'list_my_store_messages');
    expect(rows(mine.data).length).toBe(5);
    expect(rows(mine.data).some((m: any) => m.storeReplied)).toBe(true);
  });

  it('5·6 경영자: 내 매장 → 오늘 할 일 → 고객 문의 → 답하기', async () => {
    const ws = await call('owner', 'workspace');
    expect(JSON.stringify(ws.data)).toContain(seeded.orgs.store);
    const today = await call('owner', 'get_today_tasks', { orgId: seeded.orgs.store });
    expect(today.ok, today.text).toBe(true);
    const open = await call('owner', 'list_customer_messages', { orgId: seeded.orgs.store, open: true });
    const first = rows(open.data)[0];
    expect(first?.id).toBeTruthy();
    expect((await call('owner', 'reply_customer_message', { orgId: seeded.orgs.store, messageId: first.id, reply: '다음 주 입고됩니다.' })).ok).toBe(true);
  });

  it('7 경영자: 판매 상품 → 판매가 바꾸기, 발주 목록 → 발주 초안(보내지 않음)', async () => {
    const listings = await call('owner', 'list_listings', { orgId: seeded.orgs.store });
    const barley = rows(listings.data).find((l: any) => JSON.stringify(l).includes('보리차 1L'));
    const price = await call('owner', 'update_listing_price', { orgId: seeded.orgs.store, listingId: barley.id, priceWon: 1600 });
    expect(price.data.priceWon).toBe(1600);
    const orders = await call('owner', 'list_orders', { orgId: seeded.orgs.store });
    expect(rows(orders.data).some((o: any) => o.status === 'draft')).toBe(true);
    const water = rows(listings.data).find((l: any) => JSON.stringify(l).includes('생수 2L'));
    const draft = await call('owner', 'create_order_draft', { orgId: seeded.orgs.store, requestId: randomUUID(), supplierOrgId: seeded.orgs.supplier, items: [{ productId: water.product.id, quantity: 10 }] });
    expect(draft.ok, draft.text).toBe(true);
    expect(JSON.stringify(draft.data)).toContain('draft');
  });

  it('8 경영자: 공통 상품 찾기 → 판매 상품 추가(이미 취급 중이면 already)', async () => {
    const found = await call('owner', 'search_products', { orgId: seeded.orgs.store, q: '종이컵' });
    const cup = rows(found.data).find((p: any) => p.name === '종이컵 50개입');
    expect(cup?.id).toBeTruthy();
    const added = await call('owner', 'add_listings', { orgId: seeded.orgs.store, requestId: randomUUID(), items: [{ productId: cup.id }] });
    expect(added.data.summary).toMatchObject({ already: 1, failed: 0 });
  });

  it('9 경영자: 매장 글 초안(공개 안 함)', async () => {
    const r = await call('owner', 'save_content_draft', { orgId: seeded.orgs.store, requestId: randomUUID(), title: '이번 주 차 할인 안내', body: '<p>보리차·옥수수차를 이번 주 할인합니다.</p>' });
    expect(r.ok, r.text).toBe(true);
    expect(JSON.stringify(r.data)).toContain('draft');
  });

  it('10 경영자: 거래명세서 내용으로 거래장 초안(확정 안 함)', async () => {
    const document = {
      sellerName: 'retailtok 시범 공급자', issuedOn: '2026-12-16',
      rows: [
        { id: 'r1', productName: '보리차 1L', quantity: '24', unit: '개', unitPrice: '900', amount: '21600' },
        { id: 'r2', productName: '생수 2L', quantity: '12', unit: '개', unitPrice: '500', amount: '6000' },
      ],
      statedLineTotal: '27600', unresolved: [],
    };
    const r = await call('owner', 'prepare_trade_document', { orgId: seeded.orgs.store, requestId: randomUUID(), document });
    expect(r.ok, r.text).toBe(true);
    expect(r.data).toMatchObject({ state: 'draft' });
  });

  it('17개 도구를 모두 실제로 썼다', () => {
    expect([...used].sort()).toEqual([
      'add_listings', 'create_order_draft', 'find_stores', 'get_store_homepage', 'get_today_tasks', 'list_customer_messages', 'list_listings',
      'list_my_store_messages', 'list_orders', 'prepare_trade_document', 'reply_customer_message', 'save_content_draft', 'search_products',
      'search_public_products', 'send_store_message', 'update_listing_price', 'workspace',
    ]);
  });
});
