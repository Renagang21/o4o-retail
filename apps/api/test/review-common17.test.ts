import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REVIEW_NAMES, seedReviewEnvironment, type ReviewSeedResult } from '../src/scripts/review-seed.js';
import { createTestApp } from './helpers.js';

/**
 * ChatGPT 공통 20개 후보판 심사 사례(integrations/chatgpt-plugin-17/plugin.json)를 심사 환경 자료로 실제 호출한다.
 * 운영 전환과 같은 조건: MCP_TOOLSET=unified(공통 17개 + PC 3개), ChatGPT 공식 콜백, 매장 구독 제한 켬.
 */
type App = Awaited<ReturnType<typeof createTestApp>>;
let t: App;
let seeded: ReviewSeedResult;
let access: string;
const ORIGIN = 'http://localhost:5173';
const REDIRECT = 'https://chatgpt.com/connector_platform_oauth_redirect';
const RESOURCE = 'http://localhost:3000/mcp';
const reviewerEmail = `reviewer17-${randomUUID().slice(0, 8)}@example.test`;
const password = randomBytes(18).toString('base64url');
const plugin = JSON.parse(readFileSync(new URL('../../../integrations/chatgpt-plugin-17/plugin.json', import.meta.url), 'utf8'));
const cases = plugin.extensions['com.openai'].review.test_cases;

async function connect(scope = 'retail:read retail:write ledger:read ledger:write content:read content:write') {
  const login = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email: reviewerEmail, password } });
  expect(login.statusCode).toBe(200);
  const set = login.headers['set-cookie'];
  const cookie = (Array.isArray(set) ? set : [set ?? '']).map((c) => c.split(';')[0]).join('; ');
  const reg = await t.app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/register',
    payload: { redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_name: 'ChatGPT' },
  });
  const clientId = JSON.parse(reg.body).client_id as string;
  const verifier = randomBytes(32).toString('base64url');
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, state: 'st', resource: RESOURCE,
    scope,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  });
  const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${q}`, headers: { cookie } });
  const page = new URL(String(authz.headers.location));
  const consent = await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/consent', headers: { cookie, origin: ORIGIN }, payload: { accept: true, oauth_query: page.search.slice(1) } });
  const code = new URL(JSON.parse(consent.body).url).searchParams.get('code')!;
  const token = await t.app.inject({
    method: 'POST', url: '/api/auth/oauth2/token', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: RESOURCE }).toString(),
  });
  expect(token.statusCode).toBe(200);
  return JSON.parse(token.body).access_token as string;
}

async function rpc(method: string, params: object = {}, token = access) {
  const res = await t.app.inject({
    method: 'POST', url: '/mcp',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    payload: { jsonrpc: '2.0', id: 1, method, params },
  });
  expect(res.statusCode).toBe(200);
  return JSON.parse(res.body);
}
/** 공통 묶음: 글은 마크다운, 값은 structuredContent */
async function tool(name: string, args: object = {}, token = access) {
  const body = await rpc('tools/call', { name, arguments: args }, token);
  if (body.error) return { ok: false as const, code: 'RPC', text: JSON.stringify(body.error) };
  const r = body.result;
  return r.isError
    ? { ok: false as const, code: (r.structuredContent?.error?.code ?? 'ERROR') as string, text: r.content[0].text as string }
    : { ok: true as const, data: r.structuredContent, text: r.content[0].text as string };
}
const rows = (d: any): any[] => (Array.isArray(d) ? d : (d?.items ?? []));

beforeAll(async () => {
  t = await createTestApp({ env: { SUBSCRIPTION_ENFORCEMENT: 'on', MCP_TOOLSET: 'unified' } });
  seeded = await seedReviewEnvironment(t.app, t.db, { reviewerEmail, reviewerPassword: password, origin: ORIGIN, internalDomain: 'example.test' });
  access = await connect();
});
afterAll(async () => {
  await t.app.close();
});

describe('ChatGPT 공통 17개 판 심사 사례(심사 환경)', () => {
  it('ChatGPT 연결이 공통 20개(17개 + PC 3개)를 받고, 사례의 도구가 모두 그 안에 있다', async () => {
    const names = new Set(((await rpc('tools/list')).result.tools as { name: string }[]).map((x) => x.name));
    expect(names.size).toBe(20);
    for (const c of cases.positive) for (const n of String(c.tools_triggered).split(',').map((s: string) => s.trim())) expect(names.has(n), n).toBe(true);
  });

  it('양성 1: 사업체 목록(협업체 B 없음)과 매장 오늘 할 일(보내지 않은 발주 초안)', async () => {
    const ws = await tool('workspace');
    expect(ws.ok).toBe(true);
    const text = JSON.stringify(ws.ok && ws.data);
    expect(text).toContain(REVIEW_NAMES.store);
    expect(text).not.toContain(REVIEW_NAMES.coopB);
    const tasks = await tool('get_today_tasks', { orgId: seeded.orgs.store });
    expect(tasks.ok).toBe(true);
    expect(tasks.ok && tasks.text).toMatch(/발주|초안/);
  });

  it('양성 2: 취급상품 2개·발주(보낸 것과 초안)', async () => {
    const listings = await tool('list_listings', { orgId: seeded.orgs.store });
    expect(listings.ok && rows(listings.data).length).toBe(2);
    const orders = await tool('list_orders', { orgId: seeded.orgs.store });
    expect(orders.ok && rows(orders.data).some((o: { status: string }) => o.status === 'draft')).toBe(true);
    expect(orders.ok && rows(orders.data).some((o: { status: string }) => o.status !== 'draft')).toBe(true);
  });

  it('양성 3: 보리차 판매가 7,000원으로 바꾸기', async () => {
    const listings = await tool('list_listings', { orgId: seeded.orgs.store });
    const barley = listings.ok && rows(listings.data).find((l: any) => JSON.stringify(l).includes('보리차'));
    expect(barley).toBeTruthy();
    const r = await tool('update_listing_price', { orgId: seeded.orgs.store, listingId: barley.id ?? barley.listingId, priceWon: 7000 });
    expect(r.ok && r.data.priceWon).toBe(7000);
  });

  it('양성 4: 쌀과자 10개 발주 초안(라온 유통), 보내지 않음', async () => {
    const found = await tool('search_products', { orgId: seeded.orgs.store, q: '쌀과자' });
    expect(found.ok).toBe(true);
    expect(JSON.stringify(found.ok && found.data)).toContain('쌀과자');
    // 같은 DB 에 다른 시험·이전 심사 자료의 '쌀과자'가 있을 수 있어 이 매장 취급상품(심은 공급자의 상품)으로 고른다.
    const listings = await tool('list_listings', { orgId: seeded.orgs.store });
    const rice = listings.ok && rows(listings.data).find((l: any) => JSON.stringify(l).includes('쌀과자'));
    expect(rice?.product?.id).toBeTruthy();
    const r = await tool('create_order_draft', { orgId: seeded.orgs.store, requestId: randomUUID(), supplierOrgId: seeded.orgs.supplier, items: [{ productId: rice.product.id, quantity: 10 }] });
    expect(r.ok ? r.data.status ?? r.data.order?.status : r.text).toBe('draft');
  });

  it('양성 5: 매장 글 초안 저장(공개하지 않음)', async () => {
    const r = await tool('save_content_draft', { orgId: seeded.orgs.store, requestId: randomUUID(), title: '보리차 진열 안내', body: '<p>따뜻한 음료 옆에 있어요.</p>' });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.ok && r.data)).toMatch(/draft/);
  });

  it('양성 6: 매장 PC(선택 동의) — PC 가 연결되지 않은 심사 매장은 연결 안내와 웹 링크만, 동의하지 않은 연결은 SCOPE_REQUIRED', async () => {
    const withPc = await connect('retail:read retail:write ledger:write content:write pc:use');
    const conn = await tool('get_pc_connection', { orgId: seeded.orgs.store }, withPc);
    expect(conn.ok && conn.data.designated).toBeNull();
    expect(conn.ok && conn.data.guide).toMatch(/연결/);
    expect(conn.ok && conn.data.screenUrl).toContain('item=pc');
    // 지정 PC 가 없으면 작업을 요청하지 않는다(요청해도 PC_NOT_DESIGNATED)
    expect((await tool('request_pc_task', { orgId: seeded.orgs.store, requestId: randomUUID(), kind: 'files.list', folder: '거래처' }, withPc)).code).toBe('PC_NOT_DESIGNATED');
    // 처음 연결(PC 동의 없음)에서는 PC 도구만 막힌다
    expect((await tool('get_pc_connection', { orgId: seeded.orgs.store })).code).toBe('SCOPE_REQUIRED');
  });

  it('음성 1: 협업체 업무 도구는 이 묶음에 없다(웹 화면에서 함)', async () => {
    const r = await tool('list_coop_members', { orgId: seeded.orgs.coopA });
    expect(r.ok).toBe(false);
  });

  it('음성 4: 매장 PC 는 고정 목록 업무만(명령 실행·파일 삭제 업무는 없다)', async () => {
    const withPc = await connect('retail:read pc:use');
    const r = await tool('request_pc_task', { orgId: seeded.orgs.store, requestId: randomUUID(), kind: 'command.run' }, withPc);
    expect(r.ok).toBe(false);
    expect(r.code).toBe('INVALID_TOOL_INPUT');
  });
});
