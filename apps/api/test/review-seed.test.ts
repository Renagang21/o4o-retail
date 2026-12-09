import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reviewGtin, REVIEW_NAMES, seedReviewEnvironment, type ReviewSeedResult } from '../src/scripts/review-seed.js';
import { normalizeGtin } from '@o4o-retail/shared';
import { eq } from 'drizzle-orm';
import { platformAdmins, subscriptions, user } from '../src/db/schema/index.js';
import { createTestApp } from './helpers.js';

/**
 * ChatGPT 심사용 환경 + 심사 시나리오(제출 양식의 양성 5·음성 3 사례와 같은 내용).
 * 심사 계정은 비밀번호 로그인 → OAuth 동의 → MCP 도구 호출만으로 모든 사례를 해 볼 수 있어야 한다.
 */
type App = Awaited<ReturnType<typeof createTestApp>>;
let t: App;
let seeded: ReviewSeedResult;
const ORIGIN = 'http://localhost:5173';
const REDIRECT = 'https://chatgpt.example.test/connector_platform_oauth_redirect';
const RESOURCE = 'http://localhost:3000/mcp';
const reviewerEmail = `reviewer-${randomUUID().slice(0, 8)}@example.test`;
const password = randomBytes(18).toString('base64url');

async function signIn() {
  const res = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email: reviewerEmail, password } });
  expect(res.statusCode).toBe(200);
  const set = res.headers['set-cookie'];
  return (Array.isArray(set) ? set : [set ?? '']).map((c) => c.split(';')[0]).join('; ');
}

async function connect(cookie: string, scope: string) {
  const reg = await t.app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/register',
    payload: { redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_name: 'ChatGPT' },
  });
  expect(reg.statusCode).toBe(201);
  const clientId = JSON.parse(reg.body).client_id as string;
  const verifier = randomBytes(32).toString('base64url');
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    scope,
    state: 'st',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    resource: RESOURCE,
  });
  const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${q}`, headers: { cookie } });
  const consentPage = new URL(String(authz.headers.location));
  const consent = await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/consent', headers: { cookie, origin: ORIGIN }, payload: { accept: true, oauth_query: consentPage.search.slice(1) } });
  const code = new URL(JSON.parse(consent.body).url).searchParams.get('code')!;
  const token = await t.app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/token',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: RESOURCE }).toString(),
  });
  expect(token.statusCode).toBe(200);
  const b = JSON.parse(token.body);
  return { clientId, access: b.access_token as string, refresh: b.refresh_token as string };
}

async function tool(token: string, name: string, args: object = {}) {
  const res = await t.app.inject({
    method: 'POST',
    url: '/mcp',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  });
  if (res.statusCode !== 200) return { status: res.statusCode, ok: false as const, error: { code: `HTTP_${res.statusCode}` } };
  const result = JSON.parse(res.body).result;
  if (result.isError && !result.content[0].text.startsWith('{')) return { status: 200, ok: false as const, error: { code: 'INVALID_INPUT', message: result.content[0].text } };
  const data = JSON.parse(result.content[0].text);
  return result.isError ? { status: 200, ok: false as const, error: data.error } : { status: 200, ok: true as const, data };
}

beforeAll(async () => {
  // 매장 구독 제한을 켠 운영과 같은 조건
  t = await createTestApp({ env: { SUBSCRIPTION_ENFORCEMENT: 'on' } });
  seeded = await seedReviewEnvironment(t.app, t.db, { reviewerEmail, reviewerPassword: password, origin: ORIGIN, internalDomain: 'example.test' });
});
afterAll(async () => {
  await t.app.close();
});

describe('심사용 환경', () => {
  it('가상 바코드는 GS1 사내용 범위이고 형식이 맞다', () => {
    for (let i = 1; i <= 4; i++) {
      expect(reviewGtin(i).startsWith('200')).toBe(true);
      expect(normalizeGtin(reviewGtin(i))).toBe(reviewGtin(i));
    }
  });

  it('만들고 나면 임시 운영자 권한은 남지 않고, 같은 계정으로 다시 만들지 않는다', async () => {
    const setupUsers = await t.db.select({ id: user.id }).from(user).where(eq(user.name, '심사 환경 준비'));
    expect(setupUsers.length).toBeGreaterThan(0);
    for (const u of setupUsers) expect(await t.db.$count(platformAdmins, eq(platformAdmins.userId, u.id))).toBe(0);
    await expect(seedReviewEnvironment(t.app, t.db, { reviewerEmail, reviewerPassword: password, origin: ORIGIN })).rejects.toThrow('이미 같은 이메일');
  });

  it('심사용 협업체는 조합 찾기에 보이지 않는다(실제 회원과 섞이지 않음)', async () => {
    const cookie = await signIn();
    const res = await t.app.inject({ method: 'GET', url: '/api/coop-directory?q=심사용', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(JSON.stringify(JSON.parse(res.body))).not.toContain('[심사용]');
  });
});

describe('심사 시나리오(비밀번호 로그인 → OAuth → MCP)', () => {
  let access: string;
  let refresh: string;
  let clientId: string;
  let cookie: string;

  beforeAll(async () => {
    cookie = await signIn(); // 메일 인증·추가 인증 없이 로그인된다
    ({ access, refresh, clientId } = await connect(cookie, 'retail:read retail:write content:read content:write offline_access'));
  });

  it('양성 1: workspace — 매장·공급자·협업체 A 가 보이고 협업체 B 는 없다', async () => {
    const ws = await tool(access, 'workspace');
    expect(ws.ok).toBe(true);
    const names = ws.ok && (ws.data.memberships as { orgName: string; orgId: string }[]).map((m) => m.orgId).sort();
    expect(names).toEqual([seeded.orgs.store, seeded.orgs.supplier, seeded.orgs.coopA].sort());
    const store = ws.ok && ws.data.memberships.find((m: { orgId: string }) => m.orgId === seeded.orgs.store);
    expect(store.serviceLimited).toBe(false); // 심사 기간 구독 활성
  });

  it('양성 2: 매장 취급상품·발주·가입 협업체별 공급 조건 조회', async () => {
    const listings = await tool(access, 'list_listings', { orgId: seeded.orgs.store });
    expect(listings.ok && listings.data.length).toBe(2);
    const orders = await tool(access, 'list_orders', { orgId: seeded.orgs.store });
    expect(orders.ok).toBe(true);
    const list = orders.ok ? (Array.isArray(orders.data) ? orders.data : orders.data.items) : [];
    expect(list.length).toBe(1);
    const order = await tool(access, 'get_order', { orgId: seeded.orgs.store, orderId: list[0].id });
    expect(order.ok).toBe(true);
    const coops = await tool(access, 'list_my_cooperatives', { orgId: seeded.orgs.store });
    expect(coops.ok && coops.data.memberships.length).toBe(2);
    expect(coops.ok && new Set(coops.data.supplyTerms.map((x: { cooperative?: { id: string }; cooperativeOrgId?: string }) => x.cooperative?.id ?? x.cooperativeOrgId)).size).toBe(2);
    const notices = await tool(access, 'list_cooperative_notices', { orgId: seeded.orgs.store });
    expect(notices.ok && notices.data.length).toBe(2);
  });

  it('양성 3: 콘텐츠 초안 저장 후 고치기', async () => {
    const products = await tool(access, 'search_products', { orgId: seeded.orgs.store, q: '보리차' });
    expect(products.ok).toBe(true);
    const saved = await tool(access, 'save_content_draft', { orgId: seeded.orgs.store, requestId: randomUUID(), title: '보리차 안내', body: '<p>따뜻하게 드세요.</p>' });
    expect(saved.ok).toBe(true);
    const id = saved.ok && (saved.data.id ?? saved.data.content?.id);
    const version = saved.ok && (saved.data.version ?? saved.data.content?.version);
    const edited = await tool(access, 'save_content_draft', { orgId: seeded.orgs.store, requestId: randomUUID(), contentId: id, expectedVersion: version, title: '보리차 안내(수정)', body: '<p>따뜻하게 드세요. 수정본</p>' });
    expect(edited.ok).toBe(true);
    const existing = await tool(access, 'list_contents', { orgId: seeded.orgs.store });
    expect(existing.ok && JSON.stringify(existing.data)).toContain('[심사용] 쌀과자 매장 안내문');
  });

  it('양성 4: 협업체 A 운영 — 회원 매장·조합 발주 집계', async () => {
    const members = await tool(access, 'list_coop_members', { orgId: seeded.orgs.coopA, status: 'approved' });
    expect(members.ok && members.data.map((m: { storeOrgId: string }) => m.storeOrgId)).toEqual([seeded.orgs.store]);
    const sum = await tool(access, 'get_coop_order_summary', { orgId: seeded.orgs.coopA });
    expect(sum.ok && sum.data.total.orders).toBe(1);
  });

  it('양성 5: 공급자 — 접수 대기 발주·공급 상품', async () => {
    const orders = await tool(access, 'list_supplier_orders', { orgId: seeded.orgs.supplier });
    expect(orders.ok).toBe(true);
    expect(JSON.stringify(orders.ok && orders.data)).toContain(seeded.orgs.store);
    const offers = await tool(access, 'list_supplier_offers', { orgId: seeded.orgs.supplier });
    expect(offers.ok && JSON.stringify(offers.data)).toContain('[심사용] 국산 쌀과자');
  });

  it('음성 1: 협업체 B(운영진 아님)의 회원·발주 자료는 FORBIDDEN', async () => {
    for (const name of ['list_coop_members', 'get_coop_order_summary', 'list_coop_notices']) {
      const r = await tool(access, name, { orgId: seeded.orgs.coopB });
      expect(r.ok ? null : r.error.code, name).toBe('FORBIDDEN');
    }
  });

  it('음성 2: 사업체 종류에 맞지 않는 업무는 FORBIDDEN(공급자 orgId 로 발주 초안)', async () => {
    const listings = await tool(access, 'list_listings', { orgId: seeded.orgs.store });
    const productId = listings.ok && (listings.data[0].productId ?? listings.data[0].product?.id);
    const r = await tool(access, 'create_order_draft', { orgId: seeded.orgs.supplier, requestId: randomUUID(), supplierOrgId: seeded.orgs.supplier, items: [{ productId, quantity: 1 }] });
    expect(r.ok ? null : r.error.code).toBe('FORBIDDEN');
  });

  it('음성 3: 동의하지 않은 범위(거래장)는 SCOPE_REQUIRED, 안내(nextAction)를 준다', async () => {
    const r = await tool(access, 'list_trade_documents', { orgId: seeded.orgs.store });
    expect(r.ok ? null : r.error.code).toBe('SCOPE_REQUIRED');
    expect(r.ok ? '' : r.error.nextAction).toContain('다시 연결');
  });

  it('이용 기간이 끝난 매장: 이유만 알리고 구독·결제를 권하지 않는다(OpenAI 지침 5.1)', async () => {
    await t.db.update(subscriptions).set({ status: 'expired' }).where(eq(subscriptions.orgId, seeded.orgs.store));
    try {
      const r = await tool(access, 'list_listings', { orgId: seeded.orgs.store });
      expect(r.ok ? null : r.error.code).toBe('SUBSCRIPTION_REQUIRED');
      const text = r.ok ? '' : `${r.error.message} ${r.error.nextAction}`;
      expect(text).not.toMatch(/구독하면|결제수단|결제하|업그레이드|구독·결제/);
      const ws = await tool(access, 'workspace');
      const store = ws.ok && ws.data.memberships.find((m: { orgId: string }) => m.orgId === seeded.orgs.store);
      expect(store.nextAction).not.toMatch(/구독하면|결제/);
      // 다른 사업체(공급자·협업체)는 그대로 쓴다
      expect((await tool(access, 'list_supplier_offers', { orgId: seeded.orgs.supplier })).ok).toBe(true);
    } finally {
      await t.db.update(subscriptions).set({ status: 'active' }).where(eq(subscriptions.orgId, seeded.orgs.store));
    }
  });

  it('토큰 갱신 뒤에도 쓰고, 연결 해제하면 401, 다시 연결하면 다시 쓴다', async () => {
    const renewed = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/token',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId, resource: RESOURCE }).toString(),
    });
    expect(renewed.statusCode).toBe(200);
    const fresh = JSON.parse(renewed.body).access_token as string;
    expect((await tool(fresh, 'workspace')).ok).toBe(true);
    const consents = JSON.parse((await t.app.inject({ method: 'GET', url: '/api/auth/oauth2/get-consents', headers: { cookie } })).body) as { id: string; clientId: string }[];
    const mine = consents.find((c) => c.clientId === clientId)!;
    expect((await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/delete-consent', headers: { cookie, origin: ORIGIN }, payload: { id: mine.id } })).statusCode).toBe(200);
    expect((await tool(fresh, 'workspace')).status).toBe(401);
    const again = await connect(cookie, 'retail:read');
    expect((await tool(again.access, 'workspace')).ok).toBe(true);
  });
});

it('이름 상수', () => {
  expect(Object.values(REVIEW_NAMES).every((n) => n.startsWith('[심사용]'))).toBe(true);
});
