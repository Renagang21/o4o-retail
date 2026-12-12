import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  checkIsolation,
  checkReviewEnvironment,
  resetReviewEnvironment,
  reviewGtin,
  reviewSiteSlug,
  REVIEW_COUNTS,
  REVIEW_NAMES,
  seedReviewEnvironment,
  type ReviewSeedResult,
} from '../src/scripts/review-seed.js';
import { normalizeGtin } from '@o4o-retail/shared';
import { eq } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { platformAdmins, policyAcceptances, subscriptions, user } from '../src/db/schema/index.js';
import { kstToday } from '../src/time.js';
import { activeOrg, createTestApp, makeAdmin, signUp } from './helpers.js';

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
const isolationEmail = `isolation-${randomUUID().slice(0, 8)}@example.test`;
const isolationPassword = randomBytes(18).toString('base64url');

async function signIn(email = reviewerEmail, pw = password) {
  const res = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password: pw } });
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

async function tool(token: string, name: string, args: object = {}): Promise<{ status: number; ok: true; data: any } | { status: number; ok: false; error: any }> {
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
  seeded = await seedReviewEnvironment(t.app, t.db, { reviewerEmail, reviewerPassword: password, origin: ORIGIN, internalDomain: 'example.test', isolationEmail, isolationPassword });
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
    // 보낸 발주 1 + 보내지 않은 초안 1 (심사 사례 2)
    expect(list.length).toBe(REVIEW_COUNTS.orders);
    expect(list.map((o: { status: string }) => o.status === 'draft').filter(Boolean).length).toBe(REVIEW_COUNTS.draftOrders);
    const order = await tool(access, 'get_order', { orgId: seeded.orgs.store, orderId: seeded.submittedOrderId });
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

/** 목록 도구의 글 결과는 배열 그대로, 감싼 결과는 items 로 온다 */
const itemsOf = (data: any): any[] => (Array.isArray(data) ? data : (data?.items ?? []));

describe('V2 심사 시나리오(새 도구, 심어 둔 가상 자료 기준)', () => {
  let rw: string;
  beforeAll(async () => {
    const cookie = await signIn();
    ({ access: rw } = await connect(cookie, 'retail:read retail:write ledger:read content:read content:write'));
  });

  it('양성 사례 1: 사업체 3곳(협업체 B 없음)과 매장의 오늘 할 일(보내지 않은 발주 초안·처리 전 직원 호출)', async () => {
    const ws = await tool(rw, 'workspace');
    const names = ws.ok ? (ws.data.memberships as { name: string }[]).map((m) => m.name).sort() : [];
    expect(names).toEqual([REVIEW_NAMES.coopA, REVIEW_NAMES.store, REVIEW_NAMES.supplier].sort());
    expect(JSON.stringify(ws.ok && ws.data)).not.toContain(REVIEW_NAMES.coopB);
    const r = await tool(rw, 'get_today_tasks', { orgId: seeded.orgs.store });
    expect(r.ok).toBe(true);
    const tasks = (r.ok ? r.data.tasks : []) as { key: string; count: number; screenUrl: string }[];
    expect(tasks.find((x) => x.key === 'orders.draft')?.count).toBe(REVIEW_COUNTS.draftOrders);
    expect(tasks.find((x) => x.key === 'consult.open')?.count).toBe(REVIEW_COUNTS.openStaffCalls);
    expect(tasks.find((x) => x.key === 'ledger.draft')?.count).toBe(REVIEW_COUNTS.draftTradeDocuments);
    for (const x of tasks) expect(x.screenUrl).toContain(`org=${seeded.orgs.store}`);
  });

  it('양성 사례 3: 보내지 않은 초안(라온 유통)을 읽고 보리차 수량을 10개로 바꾼다. 보내지는 않는다', async () => {
    const orders = await tool(rw, 'list_orders', { orgId: seeded.orgs.store });
    const draft = itemsOf(orders.ok && orders.data).find((o: { status: string }) => o.status === 'draft');
    expect(draft.id).toBe(seeded.draftOrderId);
    const cur = await tool(rw, 'get_order', { orgId: seeded.orgs.store, orderId: draft.id });
    expect(cur.ok).toBe(true);
    const order = cur.ok ? cur.data : null;
    expect(order.supplierOrgId).toBe(seeded.orgs.supplier);
    const listings = await tool(rw, 'list_listings', { orgId: seeded.orgs.store });
    const barley = itemsOf(listings.ok && listings.data).find((l: { product?: { name: string }; name?: string }) => (l.product?.name ?? l.name ?? '').includes('보리차'));
    const barleyId = barley.productId ?? barley.product.id;
    const items = order.items as { productId: string; quantity: number }[];
    expect(items.some((i) => i.productId === barleyId)).toBe(true);
    const up = await tool(rw, 'update_order_draft', {
      orgId: seeded.orgs.store,
      orderId: draft.id,
      items: items.map((i) => ({ productId: i.productId, quantity: i.productId === barleyId ? 10 : i.quantity })),
      expectedUpdatedAt: order.updatedAt,
    });
    expect(up.ok).toBe(true);
    expect(up.ok && up.data.nextAction).toContain('org=');
    const after = await tool(rw, 'get_order', { orgId: seeded.orgs.store, orderId: draft.id });
    expect(after.ok && after.data.status).toBe('draft');
    expect(after.ok && after.data.items.find((i: { productId: string }) => i.productId === barleyId).quantity).toBe(10);
  });

  it('양성 사례 4·5: 협업체 A 집계와 공급자 분석에는 보낸 발주 1건만, 상대는 심사 매장 하나', async () => {
    const sum = await tool(rw, 'get_coop_order_summary', { orgId: seeded.orgs.coopA });
    expect(sum.ok && sum.data.total.orders).toBe(REVIEW_COUNTS.submittedOrders);
    const orders = await tool(rw, 'list_supplier_orders', { orgId: seeded.orgs.supplier });
    const incoming = itemsOf(orders.ok && orders.data.orders);
    expect(incoming.map((o: { id: string }) => o.id)).toEqual([seeded.submittedOrderId]);
    expect(JSON.stringify(incoming)).toContain(seeded.orgs.store);
    const offers = await tool(rw, 'list_supplier_offers', { orgId: seeded.orgs.supplier });
    expect(offers.ok && offers.data.total).toBe(REVIEW_COUNTS.products);
    const a = await tool(rw, 'get_supplier_order_analysis', { orgId: seeded.orgs.supplier });
    expect(a.ok).toBe(true);
    const counterparts = (a.ok ? a.data.byCounterpart : []) as Record<string, unknown>[];
    expect(counterparts).toHaveLength(1);
    expect(JSON.stringify(counterparts[0])).toContain(seeded.orgs.store);
    expect(a.ok && a.data.totals.orders).toBe(REVIEW_COUNTS.submittedOrders);
    const mine = await tool(rw, 'get_order_analysis', { orgId: seeded.orgs.store });
    expect(mine.ok && mine.data.totals.orders).toBe(REVIEW_COUNTS.submittedOrders);
  });

  it('매장 채널: QR 1개·직원 호출 켠 화면 1개, 화면 키(/pub/s/)는 넘기지 않는다', async () => {
    const r = await tool(rw, 'list_store_channels', { orgId: seeded.orgs.store });
    expect(r.ok).toBe(true);
    const data = r.ok ? r.data : null;
    expect(data.qrCodes).toHaveLength(REVIEW_COUNTS.qrCodes);
    expect(data.qrCodes[0].label).toBe('[심사용] 쌀과자 안내 QR');
    expect(data.screens).toHaveLength(REVIEW_COUNTS.screens);
    expect(data.screens[0].consultEnabled).toBe(true);
    expect(JSON.stringify(data)).not.toContain('/pub/s/');
  });

  it('판매 분석: 최근 30일 날짜마다 POS 판매 기록이 있고 발주 추천이 나온다', async () => {
    const r = await tool(rw, 'get_store_sales', { orgId: seeded.orgs.store, days: 30 });
    expect(r.ok).toBe(true);
    const data = r.ok ? r.data : null;
    expect(data.summary.daysWithData).toBe(REVIEW_COUNTS.salesDays);
    expect(data.summary.total.qty).toBeGreaterThan(0);
    expect(data.summary.latestStockDay).toBeTruthy();
    expect(JSON.stringify(data.summary.top)).toContain('[심사용]');
    expect(data.recommendations).toBeTruthy();
  });

  it('거래장(ledger:read): 확정 전 2건 + 확정 1건, 거래 통계에 확정분이 잡힌다', async () => {
    const r = await tool(rw, 'list_trade_documents', { orgId: seeded.orgs.store });
    expect(r.ok).toBe(true);
    const docs = itemsOf(r.ok && r.data);
    expect(docs).toHaveLength(REVIEW_COUNTS.tradeDocuments);
    expect(docs.filter((d: { state: string }) => d.state === 'draft')).toHaveLength(REVIEW_COUNTS.draftTradeDocuments);
    expect(docs.filter((d: { state: string }) => d.state === 'confirmed')).toHaveLength(REVIEW_COUNTS.confirmedTradeDocuments);
    const stats = await tool(rw, 'get_trade_stats', { orgId: seeded.orgs.store });
    expect(stats.ok).toBe(true);
    expect(JSON.stringify(stats.ok && stats.data)).toContain(REVIEW_NAMES.supplier);
  });

  it('공급자 공유 콘텐츠(사용 가능)는 심사 매장 공유 목록에 보이고, 매장 콘텐츠 초안도 있다', async () => {
    const shared = await tool(rw, 'list_supplier_contents', { orgId: seeded.orgs.store });
    expect(shared.ok).toBe(true);
    const mine = itemsOf(shared.ok && shared.data).filter((x: { supplierName: string }) => x.supplierName === REVIEW_NAMES.supplier);
    // 공용 시험 DB 에는 다른 시험 파일이 만든 심사 자료(같은 이름)가 있을 수 있어 최소 수로 본다
    expect(mine.length).toBeGreaterThanOrEqual(REVIEW_COUNTS.supplierSharedContents);
    const contents = await tool(rw, 'list_contents', { orgId: seeded.orgs.store });
    expect(JSON.stringify(contents.ok && contents.data)).toContain('[심사용] 쌀과자 매장 안내문');
  });

  it('홈페이지 주소가 있어 초안 저장이 SITE_NOT_SET 으로 막히지 않는다(공개는 꺼 둠)', async () => {
    const [site] = (await t.db.execute<{ slug: string; enabled: boolean }>(sql`select slug, enabled from store_sites where org_id = ${seeded.orgs.store}`)).rows;
    expect(site).toEqual({ slug: reviewSiteSlug(seeded.orgs.store), enabled: false });
    const kit = await tool(rw, 'get_site_kit', { orgId: seeded.orgs.store });
    expect(kit.ok).toBe(true);
    const saved = await tool(rw, 'save_site_draft', {
      orgId: seeded.orgs.store,
      expectedVersion: kit.ok ? kit.data.draftVersion : -1,
      pages: [{ path: '', title: '첫 페이지', html: '<h1>{{store.name}}</h1><p>심사용 홈페이지 초안</p>' }],
    });
    expect(saved.ok).toBe(true);
    expect(saved.ok && saved.data.screenUrl).toContain('channel-site');
  });

  it('판매 매장 모집(모집 중): 매장은 내 신청(대기)을, 공급자는 신청 1건을 본다', async () => {
    const store = await tool(rw, 'list_recruitments', { orgId: seeded.orgs.store });
    const r = itemsOf(store.ok && store.data).find((x: { id: string }) => x.id === seeded.recruitmentId);
    expect(r.status).toBe('recruiting');
    expect(r.myApplication.status).toBe('pending');
    const apps = await tool(rw, 'list_recruitment_applications', { orgId: seeded.orgs.supplier });
    const list = itemsOf(apps.ok && apps.data);
    expect(list).toHaveLength(REVIEW_COUNTS.recruitmentApplications);
    expect(JSON.stringify(list)).toContain(seeded.orgs.store);
  });

  it('직원 호출 처리(마지막): 처리 전 호출을 완료하면 오늘 할 일에서 빠진다', async () => {
    const open = await tool(rw, 'list_consult_requests', { orgId: seeded.orgs.store, status: 'open' });
    expect(itemsOf(open.ok && open.data).map((x: { id: string }) => x.id)).toEqual([seeded.consultRequestId]);
    const done = await tool(rw, 'complete_consult_request', { orgId: seeded.orgs.store, consultRequestId: seeded.consultRequestId });
    expect(done.ok && done.data).toMatchObject({ id: seeded.consultRequestId, status: 'done', changed: true, org: { kind: 'store' } });
    const tasks = await tool(rw, 'get_today_tasks', { orgId: seeded.orgs.store });
    expect((tasks.ok ? tasks.data.tasks : []).some((x: { key: string }) => x.key === 'consult.open')).toBe(false);
  });
});

describe('실제 회원 매장(시험·심사용 아님)에는 심사 자료가 보이지 않는다', () => {
  it('공급자 공유 콘텐츠·모집 목록에 [심사용] 자료가 없다', async () => {
    const admin = await signUp(t, 'rv-real-admin');
    await makeAdmin(t, admin);
    const owner = await signUp(t, 'rv-real-owner');
    const store = await activeOrg(admin, owner, 'store', '실제 동네 가게');
    await t.db.insert(subscriptions).values({ orgId: store, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) });
    const shared = await owner.request('GET', '/api/org/shared-contents', { org: store });
    expect(shared.status).toBe(200);
    expect(JSON.stringify(shared.body)).not.toContain('[심사용]');
    const recruit = await owner.request('GET', '/api/org/recruitments', { org: store });
    expect(recruit.status).toBe(200);
    expect(JSON.stringify(recruit.body)).not.toContain('[심사용]');
    expect((await checkIsolation(t.db)).ok).toBe(true);
  });
});

describe('R2-11 되돌리기(--reset): 사례를 해 본 뒤 심어 둔 상태로', () => {
  it('더 만든 초안·처리한 직원 호출·바뀐 수량·확인 대기를 되돌리고, 다시 보면 바꿀 것이 없다', async () => {
    const cookie = await signIn();
    const { access } = await connect(cookie, 'retail:read retail:write');
    // 부정 3 처럼 초안을 하나 더 만들고, 모집 신청 승인 확인 대기를 남긴다(양성 3·직원 호출 처리는 위에서 이미 함)
    const products = (await t.db.execute<{ id: string; name: string }>(sql`select id, name from products where name like '[심사용]%'`)).rows;
    const rice = products.find((p) => p.name.includes('쌀과자'))!;
    const extra = await tool(access, 'create_order_draft', {
      orgId: seeded.orgs.store,
      requestId: randomUUID(),
      supplierOrgId: seeded.orgs.supplier,
      items: [{ productId: rice.id, quantity: 10 }],
    });
    expect(extra.ok).toBe(true);
    const apps = await tool(access, 'list_recruitment_applications', { orgId: seeded.orgs.supplier });
    const application = itemsOf(apps.ok && apps.data)[0];
    const pending = await tool(access, 'decide_recruitment_application', { orgId: seeded.orgs.supplier, applicationId: application.id, decision: 'approve' });
    expect(pending.ok).toBe(true);

    const preview = await resetReviewEnvironment(t.db, { orgs: seeded.orgs });
    expect(preview.mode).toBe('reset-preview');
    expect(preview.changes).toMatchObject({ draftItemsRestored: 1, extraDraftOrdersDeleted: 1, staffCallsReopened: 1, siteDraftCleared: 1 });
    expect(preview.changes.pendingActionsDeleted).toBeGreaterThanOrEqual(1);
    expect(preview.notReset).toEqual([]);

    const applied = await resetReviewEnvironment(t.db, { apply: true, orgs: seeded.orgs });
    expect(applied.mode).toBe('reset-applied');
    const again = await resetReviewEnvironment(t.db, { orgs: seeded.orgs });
    expect(Object.values(again.changes).every((n) => n === 0)).toBe(true);

    const draft = await tool(access, 'get_order', { orgId: seeded.orgs.store, orderId: seeded.draftOrderId });
    expect(draft.ok && draft.data.items.map((i: { quantity: number }) => i.quantity).sort()).toEqual([4, 6]);
    const tasks = await tool(access, 'get_today_tasks', { orgId: seeded.orgs.store });
    const byKey = Object.fromEntries((tasks.ok ? tasks.data.tasks : []).map((x: { key: string; count: number }) => [x.key, x.count]));
    expect(byKey['orders.draft']).toBe(REVIEW_COUNTS.draftOrders);
    expect(byKey['consult.open']).toBe(REVIEW_COUNTS.openStaffCalls);
    const [{ n }] = (await t.db.execute<{ n: number }>(sql`select count(*)::int as n from ai_pending_actions where org_id = ${seeded.orgs.supplier}`)).rows as [{ n: number }];
    expect(n).toBe(0);
    // 되돌린 뒤 --check·격리 점검 통과
    expect((await checkReviewEnvironment(t.db)).notSandbox).toBe(0);
    expect((await checkIsolation(t.db)).ok).toBe(true);
  });
});

describe('협업체 B 전용 격리 확인 계정', () => {
  let iso: string;
  beforeAll(async () => {
    const cookie = await signIn(isolationEmail, isolationPassword);
    ({ access: iso } = await connect(cookie, 'retail:read retail:write content:read'));
  });

  it('자기 매장만 보이고, B 공지는 보되 A 공지는 보지 않는다', async () => {
    const ws = await tool(iso, 'workspace');
    expect(ws.ok && ws.data.memberships.map((m: { orgId: string }) => m.orgId)).toEqual([seeded.isolation!.store]);
    const notices = await tool(iso, 'list_cooperative_notices', { orgId: seeded.isolation!.store });
    expect(notices.ok).toBe(true);
    const titles = itemsOf(notices.ok && notices.data).map((n: { title: string }) => n.title);
    expect(titles).toEqual(['[심사용] B 상인회 연말 행사 안내']);
    const coops = await tool(iso, 'list_my_cooperatives', { orgId: seeded.isolation!.store });
    expect(coops.ok && coops.data.memberships.length).toBe(1);
    expect(JSON.stringify(coops.ok && coops.data)).not.toContain(REVIEW_NAMES.coopA);
  });

  it('협업체 A·심사 매장·공급자 자료는 FORBIDDEN', async () => {
    const cases: [string, object][] = [
      ['list_coop_members', { orgId: seeded.orgs.coopA }],
      ['list_coop_notices', { orgId: seeded.orgs.coopA }],
      ['get_coop_order_summary', { orgId: seeded.orgs.coopA }],
      ['list_coop_members', { orgId: seeded.orgs.coopB }],
      ['list_listings', { orgId: seeded.orgs.store }],
      ['list_orders', { orgId: seeded.orgs.store }],
      ['get_order', { orgId: seeded.orgs.store, orderId: seeded.draftOrderId }],
      ['get_today_tasks', { orgId: seeded.orgs.store }],
      ['list_store_channels', { orgId: seeded.orgs.store }],
      ['list_supplier_offers', { orgId: seeded.orgs.supplier }],
      ['list_supplier_orders', { orgId: seeded.orgs.supplier }],
      ['get_supplier_order_analysis', { orgId: seeded.orgs.supplier }],
      ['update_order_draft', { orgId: seeded.orgs.store, orderId: seeded.draftOrderId, items: [{ productId: randomUUID(), quantity: 1 }], expectedUpdatedAt: new Date().toISOString() }],
    ];
    for (const [name, args] of cases) {
      const r = await tool(iso, name, args);
      expect(r.ok ? null : r.error.code, name).toBe('FORBIDDEN');
    }
    // 자기 매장 orgId 로 남의 발주 ID 를 보내도 찾지 못한다
    expect((await tool(iso, 'get_order', { orgId: seeded.isolation!.store, orderId: seeded.draftOrderId })).ok).toBe(false);
  });
});

describe('약관이 게시된 운영 조건(가입 약관·사업 참여 약관)', () => {
  let seeded2: ReviewSeedResult;
  const email2 = `reviewer-${randomUUID().slice(0, 8)}@example.test`;
  const admin = { cookie: '' };
  afterAll(async () => {
    // 게시 판은 트리거로 지울 수 없으므로 TRUNCATE 로 비운다(다른 시험 파일이 빈 상태를 가정)
    await t.db.execute(sql`truncate policy_notices, policy_acceptances, policy_documents`);
  });

  it('게시된 약관에 동의한 기록을 남기며 만들고, 심사 계정에 남은 필수 동의가 없다', async () => {
    const a = await signUp(t, 'review-policy-admin');
    await makeAdmin(t, a);
    admin.cookie = a.cookies;
    const docs = [
      { kind: 'terms', audience: 'all' },
      { kind: 'participation', audience: 'store' },
      { kind: 'participation', audience: 'supplier' },
      { kind: 'participation', audience: 'cooperative' },
    ];
    for (const d of docs) {
      const c = await a.request('POST', '/api/admin/policies', {
        body: { ...d, title: `${d.kind} 심사 시험 문서`, content: `제1조 목적\n시험용 가상 ${d.kind} 본문입니다.`, effectiveDate: kstToday() },
      });
      expect(c.status).toBe(201);
      expect((await a.request('POST', `/api/admin/policies/${c.body.id}/publish`)).status).toBe(200);
    }
    seeded2 = await seedReviewEnvironment(t.app, t.db, { reviewerEmail: email2, reviewerPassword: password, origin: ORIGIN, internalDomain: 'example.test' });
    const cookie = await signIn(email2, password);
    const me = await t.app.inject({ method: 'GET', url: '/api/me/policies', headers: { cookie } });
    const state = JSON.parse(me.body);
    expect(state.required).toEqual([]);
    expect(state.ageConfirmRequired).toBe(false);
    const [u] = await t.db.select({ id: user.id }).from(user).where(eq(user.email, email2));
    const rows = await t.db.select().from(policyAcceptances).where(eq(policyAcceptances.userId, u!.id));
    // 가입 약관 1 + 사업 참여 약관(매장·공급자·협업체 A) 3
    expect(rows.filter((r) => r.method === 'signup')).toHaveLength(1);
    expect(new Set(rows.filter((r) => r.method === 'participation').map((r) => r.orgId))).toEqual(new Set([seeded2.orgs.store, seeded2.orgs.supplier, seeded2.orgs.coopA]));
  });
});

it('이름 상수', () => {
  expect(Object.values(REVIEW_NAMES).every((n) => n.startsWith('[심사용]'))).toBe(true);
});
