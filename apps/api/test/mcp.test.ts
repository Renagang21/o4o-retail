import { and, eq } from 'drizzle-orm';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { normalizeGtin } from '@o4o-retail/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { auditLogs } from '../src/db/schema/index.js';
import { encodeToolResult, MCP_RESULT_MAX_CHARS, mcpToolCatalog, mcpToolPermissions } from '../src/mcp.js';
import { mcpTools } from '../src/mcp/tools/index.js';
import { MCP_SCOPES } from '../src/auth.js';
import { permissions } from '../src/http/permissions.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 외부 AI 연결 수용시험 (ARCH 3장·WO 4장 "AI 호출 권한·승인·멱등성").
 * 동적 등록 → 사용자 로그인·동의(PKCE) → 토큰 → /mcp 도구 호출을 실제 HTTP 경로로 확인한다.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let owner: Client;
let other: Client;
let storeId: string;
let otherStoreId: string;
let productId: string;
const REDIRECT = 'https://ai.example.test/callback';
const RESOURCE = 'http://localhost:3000/mcp';

async function registerClient() {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/register',
    payload: {
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      client_name: 'Test AI',
    },
  });
  expect(res.statusCode).toBe(201);
  return JSON.parse(res.body).client_id as string;
}

/** 사용자 동의를 거쳐 토큰을 받는다. */
async function connect(user: Client, scope: string, opts: { resource?: boolean } = {}) {
  const clientId = await registerClient();
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    scope,
    state: 'st',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    ...(opts.resource === false ? {} : { resource: RESOURCE }),
  });
  const authz = await t.app.inject({
    method: 'GET',
    url: `/api/auth/oauth2/authorize?${query}`,
    headers: { cookie: user.cookies },
  });
  expect(authz.statusCode).toBe(302);
  const consentPage = new URL(String(authz.headers.location));
  expect(consentPage.origin + consentPage.pathname).toBe('http://localhost:5173/consent');

  const consent = await t.app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/consent',
    headers: { cookie: user.cookies, origin: 'http://localhost:5173' },
    payload: { accept: true, oauth_query: consentPage.search.slice(1) },
  });
  expect(consent.statusCode).toBe(200);
  const code = new URL(JSON.parse(consent.body).url).searchParams.get('code')!;

  const token = await t.app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/token',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
      ...(opts.resource === false ? {} : { resource: RESOURCE }),
    }).toString(),
  });
  expect(token.statusCode).toBe(200);
  return { clientId, accessToken: JSON.parse(token.body).access_token as string };
}

/** 사용자의 ‘AI 연결’ 메뉴에서 그 AI 연결 하나를 해제한다. */
async function revokeConsent(u: Client, clientId: string) {
  const list = await t.app.inject({ method: 'GET', url: '/api/auth/oauth2/get-consents', headers: { cookie: u.cookies } });
  const consent = (JSON.parse(list.body) as { id: string; clientId: string }[]).find((c) => c.clientId === clientId);
  expect(consent).toBeTruthy();
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/delete-consent',
    headers: { cookie: u.cookies, origin: 'http://localhost:5173' },
    payload: { id: consent!.id },
  });
  expect(res.statusCode).toBe(200);
}

async function rpc(token: string | null, method: string, params: object = {}) {
  const res = await t.app.inject({
    method: 'POST',
    url: '/mcp',
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
    },
    payload: { jsonrpc: '2.0', id: 1, method, params },
  });
  return { status: res.statusCode, headers: res.headers, body: res.body ? JSON.parse(res.body) : null };
}

/** 도구 호출 결과: { ok, data } 또는 { ok:false, error } */
async function tool(token: string, name: string, args: object = {}) {
  const res = await rpc(token, 'tools/call', { name, arguments: args });
  expect(res.status).toBe(200);
  const result = res.body.result;
  const text: string = result.content[0].text;
  // 입력 형식 오류는 MCP SDK 가 글로 돌려준다.
  if (result.isError && !text.startsWith('{')) return { ok: false as const, error: { code: 'INVALID_INPUT', message: text } };
  const data = JSON.parse(text);
  return result.isError ? { ok: false as const, error: data.error } : { ok: true as const, data };
}

const codeOf = (r: Awaited<ReturnType<typeof tool>>) => (r.ok ? null : r.error.code);

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
  owner = await signUp(t, 'owner');
  other = await signUp(t, 'other');
  storeId = await activeOrg(admin, owner, 'store', 'AI 매장');
  otherStoreId = await activeOrg(admin, other, 'store', '다른 매장');
  const p = await owner.request('POST', '/api/org/products', {
    org: storeId,
    body: { name: '테스트 비타민', barcode: '8800000000046' },
  });
  expect(p.status).toBe(201);
  productId = p.body.id;
});
afterAll(async () => {
  await t.app.close();
});

describe('OAuth 발견 문서', () => {
  it('인가 서버·보호 리소스 메타데이터를 제공한다', async () => {
    const as = await t.app.inject({ method: 'GET', url: '/.well-known/oauth-authorization-server/api/auth' });
    expect(as.statusCode).toBe(200);
    const meta = JSON.parse(as.body);
    expect(meta.issuer).toBe('http://localhost:3000/api/auth');
    expect(meta.registration_endpoint).toBeTruthy();
    expect(meta.code_challenge_methods_supported).toContain('S256');

    const pr = await t.app.inject({ method: 'GET', url: '/.well-known/oauth-protected-resource/mcp' });
    expect(JSON.parse(pr.body)).toMatchObject({
      resource: RESOURCE,
      authorization_servers: ['http://localhost:3000/api/auth'],
      scopes_supported: ['retail:read', 'retail:write', 'ledger:read', 'ledger:write', 'content:read', 'content:write', 'pc:use', 'offline_access'],
    });
  });

  it('토큰 없는 호출은 401 과 리소스 메타데이터 위치를 알려준다', async () => {
    const res = await rpc(null, 'tools/list');
    expect(res.status).toBe(401);
    expect(String(res.headers['www-authenticate'])).toContain('resource_metadata=');
  });

  it('위조·다른 대상(audience) 토큰은 거부한다', async () => {
    expect((await rpc('not-a-token', 'tools/list')).status).toBe(401);
    // resource 없이 받은 토큰은 /mcp 용이 아니다.
    const { accessToken } = await connect(owner, 'retail:read', { resource: false });
    expect((await rpc(accessToken, 'tools/list')).status).toBe(401);
  });
});

describe('MCP 도구', () => {
  let rw: string;
  let clientId: string;
  beforeAll(async () => {
    ({ accessToken: rw, clientId } = await connect(owner, 'retail:read retail:write'));
  });

  it('도구 목록과 사용 안내를 제공한다', async () => {
    const init = await rpc(rw, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    expect(init.body.result.instructions).toContain('workspace');
    const list = await rpc(rw, 'tools/list');
    expect(list.body.result.tools.map((x: { name: string }) => x.name).sort()).toEqual(
      ['add_listing', 'add_listings', 'update_listing_price', 'check_supplier_products', 'create_order_draft', 'get_content', 'get_trade_document', 'list_contents', 'list_supplier_contents', 'save_content_draft', 'list_trade_documents', 'list_recruitments', 'apply_recruitment', 'list_recruitment_applications', 'decide_recruitment_application', 'match_products', 'prepare_trade_document', 'submit_product_info', 'submit_supplier_products', 'get_order', 'list_listings', 'list_orders', 'search_products', 'workspace', 'get_pc_connection', 'request_pc_task', 'get_pc_task', 'get_trade_stats', 'get_work_guide', 'get_work_summary', 'list_supplier_offers', 'get_pc_run', 'run_pc_procedure', 'search_supply_offers', 'list_supplier_orders', 'get_supplier_order', 'update_supplier_offers', 'list_cooperative_notices', 'submit_improvement_request', 'list_consult_requests', 'get_product_guide', 'save_product_guide', 'list_improvement_requests', 'get_org_profile', 'get_site_kit', 'save_site_draft', 'get_store_sales', 'list_my_cooperatives', 'list_coop_members', 'list_coop_notices', 'list_coop_supply_proposals', 'get_coop_order_summary', 'get_today_tasks', 'update_order_draft', 'get_order_analysis', 'get_supplier_order_analysis', 'list_my_supply_proposals', 'list_store_channels', 'complete_consult_request', 'request_products', 'list_customer_messages', 'reply_customer_message'].sort(),
    );
  });

  it('도구별 권한 표가 실제 도구 목록과 같고, 모든 도구가 정의 계약(동의 범위·권한·표시)을 갖춘다', async () => {
    const list = await rpc(rw, 'tools/list');
    const names = list.body.result.tools.map((x: { name: string }) => x.name).filter((n: string) => n !== 'workspace').sort();
    expect(Object.keys(mcpToolPermissions).sort()).toEqual(names);
    for (const t of mcpTools) {
      expect(MCP_SCOPES, t.name).toContain(t.consent);
      expect(permissions[t.permission], t.name).toBeDefined();
      // 읽기 도구는 쓰기 동의 범위를 요구하지 않고, 쓰기 도구는 읽기 범위만으로 쓸 수 없다
      if (t.hints.readOnlyHint) expect(t.consent, t.name).not.toMatch(/:write$/);
      else expect(t.consent, t.name).toMatch(/:write$|^pc:use$/);
    }
    // 도구 파일이 권한을 직접 확인하지 않는다(공통 등록이 선언한 권한으로 확인한 범위만 넘긴다)
    const dir = new URL('../src/mcp/tools/', import.meta.url);
    for (const f of readdirSync(dir)) expect(readFileSync(new URL(f, dir), 'utf8'), f).not.toMatch(/resolveOrgScope|requireOrg\(/);
  });

  it('응답이 한도를 넘으면 잘라 보내지 않고 조건을 좁히라고 알린다', () => {
    expect(encodeToolResult({ a: 'x'.repeat(10) }, 100).isError).toBeUndefined();
    const big = encodeToolResult({ a: 'x'.repeat(200) }, 100);
    expect(big.isError).toBe(true);
    expect(JSON.parse(big.content[0]!.text).error).toMatchObject({ code: 'RESULT_TOO_LARGE' });
    expect(MCP_RESULT_MAX_CHARS).toBeGreaterThanOrEqual(1_000_000);
  });

  it('사용자 본인의 사업체만 보이고 그 범위에서 업무를 한다', async () => {
    const ws = await tool(rw, 'workspace');
    expect(ws.ok && ws.data.memberships.map((m: { orgId: string }) => m.orgId)).toEqual([storeId]);

    const found = await tool(rw, 'search_products', { orgId: storeId, barcode: '8800000000046' });
    expect(found.ok && found.data[0].id).toBe(productId);

    const listed = await tool(rw, 'add_listing', { orgId: storeId, productId, priceWon: 12000 });
    expect(listed.ok).toBe(true);
    const repriced = await tool(rw, 'update_listing_price', { orgId: storeId, listingId: listed.ok && listed.data.id, priceWon: 13500 });
    expect(repriced.ok && repriced.data.priceWon).toBe(13500);

    const requestId = randomUUID();
    const draft = { orgId: storeId, requestId, items: [{ productId, quantity: 3 }] };
    const first = await tool(rw, 'create_order_draft', draft);
    expect(first.ok && first.data.created).toBe(true);
    // 같은 requestId 재전송은 같은 초안 (AI 재시도 멱등성)
    const again = await tool(rw, 'create_order_draft', draft);
    expect(again.ok && again.data.created).toBe(false);
    expect(again.ok && again.data.order.id).toBe(first.ok && first.data.order.id);
    const changed = await tool(rw, 'create_order_draft', { ...draft, items: [{ productId, quantity: 4 }] });
    expect(!changed.ok && changed.error.code).toBe('REQUEST_ID_REUSED');

    const orders = await tool(rw, 'list_orders', { orgId: storeId });
    expect(orders.ok && orders.data).toHaveLength(1);

    // 감사로그에 외부 AI 경로가 남는다.
    const logs = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.orgId, storeId), eq(auditLogs.action, 'order.draft')));
    expect(logs[0]?.detail).toMatchObject({ channel: `mcp:${clientId}` });
  });

  it('다른 매장 자료에는 접근할 수 없다', async () => {
    const res = await tool(rw, 'list_listings', { orgId: otherStoreId });
    expect(!res.ok && res.error.code).toBe('FORBIDDEN');
    const order = await tool(rw, 'create_order_draft', {
      orgId: otherStoreId,
      requestId: randomUUID(),
      items: [{ productId, quantity: 1 }],
    });
    expect(order.ok).toBe(false);
  });

  it('잘못된 입력은 도구 오류로 돌려준다', async () => {
    const res = await rpc(rw, 'tools/call', {
      name: 'create_order_draft',
      arguments: { orgId: storeId, requestId: 'x', items: [] },
    });
    expect(res.body.result?.isError ?? Boolean(res.body.error)).toBe(true);
  });

  it('상품 자료 도구: 대조, AI 자료 제출, 공급자 확인·등록', async () => {
    const match = await tool(rw, 'match_products', {
      orgId: storeId,
      rows: [{ row: 1, barcode: '8800000000046' }, { row: 2, barcode: '8800000000047' }],
    });
    expect(match.ok && match.data.map((r: { status: string }) => r.status)).toEqual(['candidates', 'invalid']);

    const item = {
      name: '테스트 비타민',
      barcode: '8800000000046',
      sections: [{ title: '성분', kind: 'product-fact', text: '비타민C', referenceUrls: ['https://maker.example.test/v'] }],
      evidence: [{ url: 'https://maker.example.test/v', checkedOn: '2026-12-01' }],
    };
    const info = await tool(rw, 'submit_product_info', { orgId: storeId, items: [item] });
    expect(info.ok && info.data.results[0].outcome).toBe('submitted');
    const noEvidence = await tool(rw, 'submit_product_info', {
      orgId: storeId,
      items: [{ ...item, sections: [{ ...item.sections[0], referenceUrls: ['https://elsewhere.example.test/'] }] }],
    });
    expect(noEvidence.ok).toBe(false);

    // 매장으로는 공급자 도구를 쓸 수 없다
    const rows = [{ name: 'AI 공급 상품', supplierCode: 'M-1', supplyPriceWon: '1,500' }];
    expect((await tool(rw, 'check_supplier_products', { orgId: storeId, rows })).ok).toBe(false);

    const supplierId = await activeOrg(admin, owner, 'supplier', 'AI 공급자');
    const check = await tool(rw, 'check_supplier_products', { orgId: supplierId, rows });
    expect(check.ok && check.data.summary).toMatchObject({ create: 1, error: 0 });
    const requestId = randomUUID();
    const sub = await tool(rw, 'submit_supplier_products', { orgId: supplierId, requestId, rows });
    expect(sub.ok && sub.data.rows[0].outcome).toBe('created');
    const again = await tool(rw, 'submit_supplier_products', { orgId: supplierId, requestId, rows });
    expect(again.ok && again.data.replayed).toBe(true);
    const logs = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.orgId, supplierId), eq(auditLogs.action, 'supplier.import')));
    expect(logs).toHaveLength(1);
    expect(logs[0]?.detail).toMatchObject({ channel: `mcp:${clientId}` });
  });

  it('거래장 도구는 별도 범위로만 쓰고, 초안만 만든다', async () => {
    const document = {
      sellerName: 'AI 유통',
      issuedOn: '2026-12-01',
      rows: [{ id: 'r1', productName: '테스트 비타민', quantity: '2', unit: '병', unitPrice: '5000', amount: '10000' }],
      statedLineTotal: null,
      unresolved: ['statedLineTotal'],
    };
    const denied = await tool(rw, 'prepare_trade_document', { orgId: storeId, requestId: randomUUID(), document });
    expect(!denied.ok && denied.error.code).toBe('SCOPE_REQUIRED');

    const { accessToken: ledger } = await connect(owner, 'ledger:read ledger:write');
    const made = await tool(ledger, 'prepare_trade_document', { orgId: storeId, requestId: randomUUID(), document });
    expect(made.ok && made.data).toMatchObject({ state: 'draft', version: 1, photos: [] });
    expect(made.ok && made.data.inspection.issues).toEqual([]);
    const got = await tool(ledger, 'get_trade_document', { orgId: storeId, documentId: made.ok && made.data.id });
    expect(got.ok && got.data.document.sellerName).toBe('AI 유통');
    const list = await tool(ledger, 'list_trade_documents', { orgId: storeId, state: 'draft' });
    expect(list.ok && list.data.length).toBeGreaterThan(0);
    // 거래장 범위만으로는 일반 업무 도구를 쓸 수 없다
    expect((await tool(ledger, 'list_orders', { orgId: storeId })).ok).toBe(false);
    // 다른 매장의 거래장은 쓸 수 없다
    expect((await tool(ledger, 'list_trade_documents', { orgId: otherStoreId })).ok).toBe(false);

    // 정정(화면 전용) 뒤에도 외부 AI 응답 모양은 그대로이고, 정정 초안을 고쳐도 원본 연결이 남는다
    const keysBefore = Object.keys((got.ok && got.data) || {}).sort();
    const listKeys = Object.keys((list.ok && list.data[0]) || {}).sort();
    const draft = (await owner.request('GET', `/api/org/trade-documents/${made.ok && made.data.id}`, { org: storeId })).body as { id: string; version: number; revision: string };
    const done = await owner.request('POST', `/api/org/trade-documents/${draft!.id}/confirm`, { org: storeId, body: { expectedVersion: draft!.version, expectedRevision: draft!.revision, acknowledgeMissingOriginal: true } });
    expect(done.body).toMatchObject({ state: 'confirmed' });
    const fix = await owner.request('POST', `/api/org/trade-documents/${draft!.id}/correction`, { org: storeId });
    const viaAi = await tool(ledger, 'prepare_trade_document', { orgId: storeId, requestId: randomUUID(), documentId: fix.body.id, expectedVersion: 1, document: { ...document, sellerName: 'AI 유통 정정' } });
    expect(viaAi.ok && Object.keys(viaAi.data).sort()).toEqual(Object.keys((made.ok && made.data) || {}).sort());
    const fixed = await owner.request('POST', `/api/org/trade-documents/${fix.body.id}/confirm`, { org: storeId, body: { expectedVersion: 2, expectedRevision: (await owner.request('GET', `/api/org/trade-documents/${fix.body.id}`, { org: storeId })).body.revision, correctionReason: '거래처 이름 정정', acknowledgeMissingOriginal: true } });
    expect(fixed.body).toMatchObject({ state: 'confirmed', correction: { of: { id: draft!.id } } });
    for (const id of [draft!.id, fix.body.id]) {
      const r = await tool(ledger, 'get_trade_document', { orgId: storeId, documentId: id });
      expect(r.ok && Object.keys(r.data).sort()).toEqual(keysBefore);
    }
    const all = await tool(ledger, 'list_trade_documents', { orgId: storeId });
    expect(all.ok && all.data.every((r: object) => JSON.stringify(Object.keys(r).sort()) === JSON.stringify(listKeys))).toBe(true);
    const st = await tool(ledger, 'get_trade_stats', { orgId: storeId });
    expect(st.ok).toBe(true);
  });

  it('콘텐츠 도구는 별도 범위로 비공개 초안만 저장하고, 사용 중인 콘텐츠는 고치지 못한다', async () => {
    const draft = { orgId: storeId, requestId: randomUUID(), title: 'AI 안내문', body: '<p onclick="x()">안내</p><script>1</script>', productIds: [productId] };
    expect((await tool(rw, 'save_content_draft', draft)).ok).toBe(false);
    const { accessToken: content } = await connect(owner, 'content:read content:write');
    const made = await tool(content, 'save_content_draft', draft);
    expect(made.ok && made.data).toMatchObject({ status: 'draft', origin: 'own', body: '<p>안내</p>', productIds: [productId] });
    expect(made.ok && made.data.removed).toEqual(expect.arrayContaining(['<script>', '이벤트 속성(on…)']));
    expect(made.ok && made.data.nextAction).toBeTruthy();
    const id = made.ok && made.data.id;
    const edit = await tool(content, 'save_content_draft', { ...draft, requestId: randomUUID(), contentId: id, expectedVersion: 1, title: 'AI 안내문 2' });
    expect(edit.ok && edit.data.version).toBe(2);
    // 사람이 화면에서 사용(ready)으로 바꾸면 AI 는 고칠 수 없다
    await owner.request('POST', `/api/org/contents/${id}/status`, { org: storeId, body: { expectedVersion: 2, status: 'ready' } });
    const locked = await tool(content, 'save_content_draft', { ...draft, requestId: randomUUID(), contentId: id, expectedVersion: 3 });
    expect(!locked.ok && locked.error.code).toBe('CONTENT_NOT_DRAFT');
    const got = await tool(content, 'get_content', { orgId: storeId, contentId: id });
    expect(got.ok && got.data.title).toBe('AI 안내문 2');
    const list = await tool(content, 'list_contents', { orgId: storeId, status: 'ready' });
    expect(list.ok && list.data.items.some((i: { id: string }) => i.id === id)).toBe(true);
    expect((await tool(content, 'list_supplier_contents', { orgId: storeId })).ok).toBe(true);
    // 다른 매장 자료는 쓸 수 없다
    expect((await tool(content, 'get_content', { orgId: otherStoreId, contentId: id })).ok).toBe(false);
    // 감사 기록은 외부 AI 경로로 남는다
    // 연결 클라이언트 ID 는 외부 AI 에 보내지 않는다(R1-3). 기록에는 mcp:클라이언트로 남는다
    expect(made.ok && made.data.channel).toBe('외부 AI');
  });

  it('홈페이지 도구는 디자인 자료를 읽고 초안만 저장한다(게시는 사람이 화면에서)', async () => {
    const { accessToken: content } = await connect(owner, 'content:read content:write');
    const slug = `mcp-site-${randomUUID().slice(0, 6)}`;
    expect((await tool(content, 'get_site_kit', { orgId: storeId })).ok).toBe(false);
    await owner.request('POST', '/api/org/site', { org: storeId, body: { slug, title: 'AI 홈페이지', enabled: true } });
    const kit = await tool(content, 'get_site_kit', { orgId: storeId });
    expect(kit.ok && kit.data.rules).toContain('자리표시');
    expect(kit.ok && kit.data.draftVersion).toBe(0);
    const saved = await tool(content, 'save_site_draft', { orgId: storeId, expectedVersion: 0, css: 'body{color:#333}', pages: [{ path: '', title: '홈', html: '<h1>{{store.name}}</h1><script>1</script>' }] });
    expect(saved.ok && saved.data.version).toBe(1);
    expect(saved.ok && saved.data.removed[0].removed).toContain('<script>');
    expect(saved.ok && saved.data.nextAction).toBeTruthy();
    // 게시하지 않았으므로 공개 주소는 기본 모양 그대로
    const home = await t.app.inject({ method: 'GET', url: `/pub/h/${slug}` });
    expect(home.body).not.toContain('o4o-site');
    // 읽기 범위만으로는 저장 못 함
    const { accessToken: ro } = await connect(owner, 'content:read');
    expect((await tool(ro, 'save_site_draft', { orgId: storeId, pages: [{ path: '', title: '홈', html: '<p>x</p>' }] })).ok).toBe(false);
  });

  it('읽기 전용 연결로는 쓰기 도구를 쓸 수 없다', async () => {
    const { accessToken: ro } = await connect(owner, 'retail:read');
    expect((await tool(ro, 'list_listings', { orgId: storeId })).ok).toBe(true);
    const res = await tool(ro, 'add_listing', { orgId: storeId, productId });
    expect(!res.ok && res.error).toMatchObject({ code: 'SCOPE_REQUIRED' });
    expect(!res.ok && res.error.nextAction).toBeTruthy();
  });

  it('사업체 정지는 발급된 토큰에도 바로 반영된다', async () => {
    expect((await admin.request('POST', `/api/admin/organizations/${storeId}/suspend`)).status).toBe(200);
    const res = await tool(rw, 'list_orders', { orgId: storeId });
    expect(!res.ok && res.error.code).toBe('FORBIDDEN');
    expect((await admin.request('POST', `/api/admin/organizations/${storeId}/reactivate`)).status).toBe(200);
    expect((await tool(rw, 'list_orders', { orgId: storeId })).ok).toBe(true);
  });
});

describe('AI 연결 해제와 리디렉션 주소 보호', () => {
  it('해제한 AI의 발급된 토큰은 즉시 막히고, 같은 사용자의 다른 AI 연결은 그대로 쓴다', async () => {
    const a = await connect(owner, 'retail:read');
    const b = await connect(owner, 'retail:read');
    const otherUser = await connect(other, 'retail:read');
    await revokeConsent(owner, a.clientId);

    const blocked = await rpc(a.accessToken, 'tools/list');
    expect(blocked.status).toBe(401);
    expect(String(blocked.headers['www-authenticate'])).toContain('invalid_token');

    expect((await tool(b.accessToken, 'list_listings', { orgId: storeId })).ok).toBe(true);
    expect((await tool(otherUser.accessToken, 'list_listings', { orgId: otherStoreId })).ok).toBe(true);
  });

  it('등록되지 않은 리디렉션 주소로는 코드를 보내지 않는다', async () => {
    const clientId = await registerClient();
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: 'https://evil.example.test/steal',
      scope: 'retail:read',
      state: 'st',
      code_challenge: createHash('sha256').update('v'.repeat(50)).digest('base64url'),
      code_challenge_method: 'S256',
      resource: RESOURCE,
    });
    const res = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${query}`, headers: { cookie: owner.cookies } });
    expect(String(res.headers.location ?? '')).not.toContain('evil.example.test');
  });

  it('동의 화면으로 넘긴 요청 값(리디렉션 주소)을 바꾸면 동의를 거부한다', async () => {
    const clientId = await registerClient();
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT,
      scope: 'retail:read',
      state: 'st',
      code_challenge: createHash('sha256').update('v'.repeat(50)).digest('base64url'),
      code_challenge_method: 'S256',
      resource: RESOURCE,
    });
    const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${query}`, headers: { cookie: owner.cookies } });
    const signed = new URL(String(authz.headers.location)).search.slice(1);
    const tampered = signed.replace(encodeURIComponent(REDIRECT), encodeURIComponent('https://evil.example.test/steal'));
    expect(tampered).not.toBe(signed);
    const consent = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/consent',
      headers: { cookie: owner.cookies, origin: 'http://localhost:5173' },
      payload: { accept: true, oauth_query: tampered },
    });
    expect(consent.statusCode).toBeGreaterThanOrEqual(400);
    expect(consent.body).not.toContain('evil.example.test/steal?code');
  });

  it('비암호화(http) 외부 주소로는 클라이언트를 등록할 수 없다', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/register',
      payload: { redirect_uris: ['http://evil.example.test/cb'], token_endpoint_auth_method: 'none', client_name: 'x' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('폼 형식 본문은 인증 경로에서만 받는다', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/org/products',
      headers: { cookie: owner.cookies, 'x-org-id': storeId, 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'name=x',
    });
    expect(res.statusCode).toBe(415);
  });
});

describe('MCP 매장 PC 도구', () => {
  it('pc:use 동의가 있어야 쓰고, 위험 업무는 확인 대기로만 남는다 (AI 가 확인할 수 없다)', async () => {
    const { accessToken: noPc } = await connect(owner, 'retail:read');
    const denied = await tool(noPc, 'get_pc_connection', { orgId: storeId });
    expect(denied.ok).toBe(false);
    expect(!denied.ok && denied.error.code).toBe('SCOPE_REQUIRED');

    const { accessToken: pc } = await connect(owner, 'pc:use');
    const conn = await tool(pc, 'get_pc_connection', { orgId: storeId });
    expect(conn.ok && conn.data.designated).toBeNull();
    const noDevice = await tool(pc, 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'system.info' });
    expect(!noDevice.ok && noDevice.error.code).toBe('PC_NOT_DESIGNATED');

    // PC 연결 (화면에서 받은 코드 → 연결 프로그램)
    const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org: storeId });
    const pair = await t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code: code.body.code, name: 'MCP 시험 PC', platform: 'windows', agentVersion: '0.1.0' } });
    expect(pair.statusCode).toBe(200);

    const web = await tool(pc, 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'web.open', input: { url: 'https://example.com/' } });
    expect(web.ok && web.data).toMatchObject({ status: 'waiting_for_user', risk: 'confirm' });
    expect(web.ok && web.data.nextAction).toContain('화면');
    const list = await rpc(pc, 'tools/list');
    expect(list.body.result.tools.some((x: { name: string }) => /confirm/.test(x.name))).toBe(false);
    const got = await tool(pc, 'get_pc_task', { orgId: storeId, jobId: web.ok && web.data.id });
    expect(got.ok && got.data.status).toBe('waiting_for_user');
  });
});

describe('MCP 공용 업무 도구 (MCP SDK 클라이언트로 확인)', () => {
  it('실제 MCP 클라이언트로 연결해 운영 요약·업무 안내·매입 분석을 쓰고, 역할 밖 도구는 오류로 돌려준다', async () => {
    const { Client: McpClient } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
    const base = await t.app.listen({ port: 0, host: '127.0.0.1' });
    const { accessToken } = await connect(owner, 'retail:read ledger:read');
    const client = new McpClient({ name: 'o4o-test-client', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base), { requestInit: { headers: { authorization: `Bearer ${accessToken}` } } }));
    const tools = await client.listTools();
    // 문서·시험용 목록(mcpToolCatalog)이 실제 등록과 같다: 이름·설명·표시
    expect(tools.tools.map((x) => [x.name, x.description, x.annotations])).toEqual(mcpToolCatalog().map((x) => [x.name, x.description, x.annotations]));
    expect(tools.tools.find((x) => x.name === 'get_work_summary')?.inputSchema.properties).toHaveProperty('orgId');
    const text = (r: unknown) => JSON.parse(((r as { content: { text: string }[] }).content[0]!).text);
    const summary = text(await client.callTool({ name: 'get_work_summary', arguments: { orgId: storeId } }));
    expect(summary).toMatchObject({ kind: 'store', role: 'owner' });
    expect(summary).toHaveProperty('tradeThisMonth');
    const guide = text(await client.callTool({ name: 'get_work_guide', arguments: { orgId: storeId, topic: 'ledger' } }));
    expect(guide.title).toContain('거래장');
    const stats = text(await client.callTool({ name: 'get_trade_stats', arguments: { orgId: storeId } }));
    expect(stats).toHaveProperty('bySeller');
    // 공급자 전용 도구는 매장 범위에서 권한 오류와 다음 조치
    const offers = await client.callTool({ name: 'list_supplier_offers', arguments: { orgId: storeId } });
    expect(offers.isError).toBe(true);
    // 쓰기 동의(retail:write) 없이 개선 요청은 거부
    const denied = await client.callTool({ name: 'submit_improvement_request', arguments: { orgId: storeId, category: 'improvement', title: '요청', body: '거부되어야 합니다' } });
    expect(denied.isError).toBe(true);
    await client.close();

    const { accessToken: writeToken } = await connect(owner, 'retail:read retail:write');
    const writer = new McpClient({ name: 'o4o-test-client', version: '1.0.0' });
    await writer.connect(new StreamableHTTPClientTransport(new URL('/mcp', base), { requestInit: { headers: { authorization: `Bearer ${writeToken}` } } }));
    const req = text(await writer.callTool({ name: 'submit_improvement_request', arguments: { orgId: storeId, category: 'improvement', title: 'AI 개선 요청', body: '외부 AI 로 남긴 개선 요청입니다.' } }));
    expect(req).toMatchObject({ category: 'improvement', orgId: storeId, status: 'open' });
    const notices = text(await writer.callTool({ name: 'list_cooperative_notices', arguments: { orgId: storeId } }));
    expect(Array.isArray(notices)).toBe(true);
    await writer.close();
    const mine = await owner.request('GET', '/api/inquiries');
    expect(mine.body.some((x: { title: string }) => x.title === 'AI 개선 요청')).toBe(true);
  });
});

describe('외부 AI 위험 업무는 화면 확인 후 실행', () => {
  it('판매 매장 신청 결정은 확인 대기로만 만들고, 본인이 화면에서 실행·거절한다. 쓰기 도구 호출은 감사 기록에 남는다', async () => {
    const supOwner = await signUp(t, 'mcp-sup');
    const supId = await activeOrg(admin, supOwner, 'supplier', 'MCP 공급');
    const base = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
    const barcode = Array.from({ length: 10 }, (_, d) => base + d).find((b) => normalizeGtin(b))!;
    const prod = await supOwner.request('POST', '/api/org/products', { org: supId, body: { name: 'MCP 모집 크림', barcode } });
    expect((await admin.request('POST', `/api/admin/products/${prod.body.id}/review`, { body: { decision: 'verified' } })).status).toBe(200);
    const sub = await supOwner.request('POST', '/api/org/supplier-import/submit', {
      org: supId,
      body: { requestId: randomUUID(), rows: [{ name: 'MCP 모집 크림', barcode, supplierCode: `M-${barcode.slice(-5)}`, supplyPriceWon: 5000 }] },
    });
    expect(sub.status).toBe(200);
    const r = await supOwner.request('POST', '/api/org/recruitments', { org: supId, body: { productId: prod.body.id, title: 'MCP 크림 모집', supplyPriceWon: 4000 } });
    expect(r.status).toBe(201);
    const a1 = await owner.request('POST', `/api/org/recruitments/${r.body.id}/apply`, { org: storeId, body: {} });
    expect(a1.status).toBe(201);

    const { accessToken } = await connect(supOwner, 'retail:read retail:write');
    const req = await tool(accessToken, 'decide_recruitment_application', { orgId: supId, applicationId: a1.body.id, decision: 'approve' });
    expect(req.ok && req.data).toMatchObject({ status: 'pending_confirmation' });
    const pendingId = req.ok ? (req.data.pendingId as string) : '';
    expect(req.ok && req.data.summary).toContain('승인');
    // 아직 실행되지 않았다
    const apps = await supOwner.request('GET', '/api/org/recruitment-applications', { org: supId });
    expect(apps.body.find((x: { id: string }) => x.id === a1.body.id).status).toBe('pending');
    // 다른 사업체 신청 ID 는 요청도 만들 수 없다
    expect((await tool(accessToken, 'decide_recruitment_application', { orgId: supId, applicationId: randomUUID(), decision: 'approve' })).ok).toBe(false);

    // 회원 화면 목록: 본인 것만
    const mine = await supOwner.request('GET', '/api/me/ai-pending');
    expect(mine.body.map((x: { id: string }) => x.id)).toContain(pendingId);
    expect((await other.request('GET', '/api/me/ai-pending')).body.map((x: { id: string }) => x.id)).not.toContain(pendingId);
    // 다른 회원은 실행할 수 없다
    const foreign = await other.request('POST', `/api/me/ai-pending/${pendingId}`, { body: { decision: 'run' } });
    expect(foreign.status).toBe(409);
    expect(foreign.body.error.code).toBe('PENDING_NOT_AVAILABLE');

    const run = await supOwner.request('POST', `/api/me/ai-pending/${pendingId}`, { body: { decision: 'run' } });
    expect(run.status).toBe(200);
    expect(run.body).toMatchObject({ status: 'done', result: { status: 'approved' } });
    expect((await supOwner.request('POST', `/api/me/ai-pending/${pendingId}`, { body: { decision: 'run' } })).status).toBe(409);

    // 거래 종료 요청 → 거절하면 바뀌지 않는다
    const req2 = await tool(accessToken, 'decide_recruitment_application', { orgId: supId, applicationId: a1.body.id, decision: 'terminate', reason: '공급 중단' });
    const p2 = req2.ok ? (req2.data.pendingId as string) : '';
    expect((await supOwner.request('POST', `/api/me/ai-pending/${p2}`, { body: { decision: 'reject' } })).body.status).toBe('rejected');
    const after = await supOwner.request('GET', '/api/org/recruitment-applications', { org: supId });
    expect(after.body.find((x: { id: string }) => x.id === a1.body.id).status).toBe('approved');

    const logs = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.actorUserId, supOwner.userId), eq(auditLogs.action, 'mcp.write')));
    expect(logs.map((l) => l.targetId)).toContain('decide_recruitment_application');
    const exec = await t.db.select().from(auditLogs).where(and(eq(auditLogs.targetId, pendingId), eq(auditLogs.action, 'ai_pending.execute')));
    expect(exec).toHaveLength(1);
  });
});

/*
 * 다중 협업체(협동조합·상인회·세미프랜차이즈) 수용시험.
 * 하나의 연결·같은 공통 도구로 여러 협업체를 쓰고, 협업체 사이 자료는 막히며,
 * 새 협업체(새 유형 포함)를 등록하면 도구·범위를 바꾸지 않고 바로 쓸 수 있는지 본다.
 */
describe('외부 AI: 다중 협업체 공통 도구와 격리', () => {
  const gtin = () => {
    const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
    for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
    throw new Error('unreachable');
  };
  const collab = async (label: string, collabType: string) => {
    const u = await signUp(t, label);
    const org = await activeOrg(admin, u, 'cooperative', `${label} 협업체`);
    const res = await u.request('POST', '/api/org/coop-profile', {
      org,
      body: {
        slug: `mc-${label}`,
        collabType,
        industry: 'food',
        region: '서울',
        eligibility: '소매 매장',
        features: { notices: true, materials: true, community: false, supply: true },
        published: true,
      },
    });
    expect(res.status).toBe(200);
    return { u, org };
  };
  const join = async (store: { u: Client; org: string }, c: { u: Client; org: string }) => {
    const p = await store.u.request('GET', `/api/coop-directory/${c.org}`);
    expect((await store.u.request('POST', '/api/org/cooperatives', { org: store.org, body: { cooperativeOrgId: c.org, agreedVersion: p.body.version } })).status).toBe(201);
    expect((await c.u.request('POST', `/api/org/cooperative-members/${store.org}/approve`, { org: c.org })).status).toBe(200);
  };

  it('한 연결로 여러 협업체를 쓰고, 협업체 사이 자료는 서버가 막는다', async () => {
    const a = await collab('mca', 'cooperative');
    const b = await collab('mcb', 'merchant_association');
    // 공급자 + 검수 상품
    const su = await signUp(t, 'mc-sup');
    const supOrg = await activeOrg(admin, su, 'supplier', 'mc 유통');
    const sub = await su.request('POST', '/api/org/supplier-import/submit', {
      org: supOrg,
      body: { requestId: randomUUID(), rows: [{ name: 'mc 쌀과자', barcode: gtin(), supplierCode: 'MC-A', supplyPriceWon: 1000 }] },
    });
    for (const r of sub.body.rows) await admin.request('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } });
    const offer = (await su.request('GET', '/api/org/offers', { org: supOrg })).body[0] as { id: string; product: { id: string } };
    const proposed = await su.request('POST', '/api/org/supply-proposals', {
      org: supOrg,
      body: {
        requestKey: randomUUID(),
        items: [{ offerId: offer.id, unitPriceWon: 900 }],
        terms: { minOrderWon: 0, shippingFeeWon: 0, freeShippingOverWon: null },
        cooperatives: [{ cooperativeOrgId: a.org }, { cooperativeOrgId: b.org, prices: { [offer.id]: 800 } }],
      },
    });
    for (const r of proposed.body.results as { cooperativeOrgId: string; proposalId: string }[]) {
      const c = r.cooperativeOrgId === a.org ? a : b;
      expect((await c.u.request('POST', `/api/org/coop-proposals/${r.proposalId}/approve`, { org: c.org })).status).toBe(200);
    }

    // 한 사람이 매장과 다른 협업체를 함께 운영(사업체 여러 곳)
    const mu = await signUp(t, 'mc-multi');
    const store = { u: mu, org: await activeOrg(admin, mu, 'store', 'mc 매장') };
    const own = await activeOrg(admin, mu, 'cooperative', 'mc 세미프랜차이즈');
    await join(store, a);
    await join(store, b);
    // 매장이 A 조건으로 발주
    const draft = await mu.request('POST', '/api/org/orders', { org: store.org, body: { requestId: randomUUID(), supplierOrgId: supOrg, items: [{ productId: offer.product.id, quantity: 3 }] } });
    expect((await mu.request('POST', `/api/org/orders/${draft.body.id}/submit`, { org: store.org, body: { cooperativeOrgId: a.org } })).body.totalWon).toBe(2700);

    const { accessToken: multi } = await connect(mu, 'retail:read');
    const { accessToken: ta } = await connect(a.u, 'retail:read');
    const { accessToken: tb } = await connect(b.u, 'retail:read');

    // 한 연결: workspace 에 매장·협업체가 함께 보이고 orgId 로 골라 쓴다
    const ws = await tool(multi, 'workspace');
    expect(ws.ok && ws.data.memberships.map((m: { orgId: string }) => m.orgId).sort()).toEqual([store.org, own].sort());
    // 사업체마다 그 역할로 쓸 수 있는 도구를 알려 준다(도구 목록 자체는 같다)
    const wsStore = ws.ok && ws.data.memberships.find((m: { orgId: string }) => m.orgId === store.org);
    const wsCoop = ws.ok && ws.data.memberships.find((m: { orgId: string }) => m.orgId === own);
    expect(wsStore.tools).toContain('list_my_cooperatives');
    expect(wsStore.tools).not.toContain('list_coop_members');
    expect(wsCoop.tools).toContain('list_coop_members');
    expect(wsCoop.tools).not.toContain('create_order_draft');
    const mine = await tool(multi, 'list_my_cooperatives', { orgId: store.org });
    expect(mine.ok && mine.data.memberships.map((m: { cooperativeOrgId: string }) => m.cooperativeOrgId).sort()).toEqual([a.org, b.org].sort());
    expect(mine.ok && mine.data.memberships.find((m: { cooperativeOrgId: string }) => m.cooperativeOrgId === b.org).collabType).toBe('merchant_association');
    expect(mine.ok && mine.data.supplyTerms.map((x: { items: { unitPriceWon: number }[] }) => x.items[0]!.unitPriceWon).sort()).toEqual([800, 900]);
    // 같은 사람이 자기 협업체 orgId 로 바꾸면 그 협업체 자료만(A 발주는 보이지 않는다)
    const ownSummary = await tool(multi, 'get_coop_order_summary', { orgId: own });
    expect(ownSummary.ok && ownSummary.data.total.orders).toBe(0);
    // 매장 orgId 로 협업체 운영 도구는 쓸 수 없다
    const notCoop = await tool(multi, 'list_coop_members', { orgId: store.org });
    expect(!notCoop.ok && notCoop.error.code).toBe('FORBIDDEN');

    // A 운영진: 자기 발주·회원만
    const sa = await tool(ta, 'get_coop_order_summary', { orgId: a.org, by: 'store' });
    expect(sa.ok && sa.data.total).toMatchObject({ orders: 1, stores: 1, amountWon: 2700 });
    expect(sa.ok && sa.data.rows[0]).toMatchObject({ id: store.org, name: 'mc 매장', quantity: 3 });
    const ma = await tool(ta, 'list_coop_members', { orgId: a.org, status: 'approved' });
    expect(ma.ok && ma.data.map((m: { storeOrgId: string }) => m.storeOrgId)).toEqual([store.org]);
    // A 운영진이 B 의 orgId 를 넣어도 막힌다
    for (const name of ['get_coop_order_summary', 'list_coop_members', 'list_coop_notices', 'list_coop_supply_proposals']) {
      const denied = await tool(ta, name, { orgId: b.org });
      expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    }
    // B(상인회, 새 유형): 같은 도구가 그대로 동작하고 A 발주는 들어가지 않는다
    const sb = await tool(tb, 'get_coop_order_summary', { orgId: b.org });
    expect(sb.ok && sb.data.total.orders).toBe(0);
    const pb = await tool(tb, 'list_coop_supply_proposals', { orgId: b.org });
    expect(pb.ok && pb.data.map((p: { cooperative: { id: string } }) => p.cooperative.id)).toEqual([b.org]);
    expect(pb.ok && pb.data[0].items[0].unitPriceWon).toBe(800);

    // 회원이 아닌 매장은 어느 협업체 조건도 보지 못한다
    const { accessToken: outsider } = await connect(other, 'retail:read');
    const none = await tool(outsider, 'list_my_cooperatives', { orgId: otherStoreId });
    expect(none.ok && none.data).toEqual({ memberships: [], supplyTerms: [], workGuide: expect.objectContaining({ topic: 'cooperative' }) });

    // 새 협업체를 등록하면 도구·연결 범위를 바꾸지 않고 바로 쓴다(이미 받은 토큰 그대로)
    const c = await collab('mcc', 'semi_franchise');
    await join(store, c);
    const after = await tool(multi, 'list_my_cooperatives', { orgId: store.org });
    expect(after.ok && after.data.memberships.length).toBe(3);
    const { accessToken: tc } = await connect(c.u, 'retail:read');
    const mc = await tool(tc, 'list_coop_members', { orgId: c.org });
    expect(mc.ok && mc.data.map((m: { storeOrgId: string }) => m.storeOrgId)).toEqual([store.org]);
  });

  it('서로 다른 협업체 매장은 자기 협업체 자료만 보고, 탈퇴하면 그 협업체 자료가 바로 막힌다', async () => {
    const a = await collab('mcx', 'cooperative');
    const b = await collab('mcy', 'semi_franchise');
    const notice = async (c: { u: Client; org: string }, title: string) =>
      expect((await c.u.request('POST', '/api/org/coop-notices', { org: c.org, body: { title, body: `${title} 본문` } })).status).toBe(201);
    await notice(a, 'A 조합 비공개 공지');
    await notice(b, 'B 가맹 비공개 공지');
    // 매장 1 은 A, 매장 2 는 B, 매장 3 은 A·B 둘 다
    const mk = async (label: string) => {
      const u = await signUp(t, label);
      return { u, org: await activeOrg(admin, u, 'store', `${label} 매장`) };
    };
    const s1 = await mk('mcx-s1');
    const s2 = await mk('mcx-s2');
    const s3 = await mk('mcx-s3');
    await join(s1, a);
    await join(s2, b);
    await join(s3, a);
    await join(s3, b);
    const [t1, t2, t3] = await Promise.all([s1, s2, s3].map(async (x) => (await connect(x.u, 'retail:read')).accessToken));
    const titles = async (tok: string, orgId: string) => {
      const r = await tool(tok, 'list_cooperative_notices', { orgId });
      expect(r.ok).toBe(true);
      return (r.data as { title: string }[]).map((n) => n.title).sort();
    };
    const coops = async (tok: string, orgId: string) => {
      const r = await tool(tok, 'list_my_cooperatives', { orgId });
      // 내 매장의 가입 이력은 상태와 함께 나온다(탈퇴한 곳은 left). 자료 접근은 승인(approved)된 곳만
      return Object.fromEntries((r.data.memberships as { cooperativeOrgId: string; status: string }[]).map((m) => [m.cooperativeOrgId, m.status]));
    };
    expect(await titles(t1!, s1.org)).toEqual(['A 조합 비공개 공지']);
    expect(await titles(t2!, s2.org)).toEqual(['B 가맹 비공개 공지']);
    expect(await titles(t3!, s3.org)).toEqual(['A 조합 비공개 공지', 'B 가맹 비공개 공지']);
    // 다른 매장의 orgId 를 넣으면 막힌다(같은 협업체 회원끼리도)
    expect(codeOf(await tool(t1!, 'list_cooperative_notices', { orgId: s3.org }))).toBe('FORBIDDEN');
    // 매장 사용자는 협업체 운영 도구를 협업체 orgId 로도 쓸 수 없다(회원이지 운영진이 아니다)
    expect(codeOf(await tool(t1!, 'list_coop_members', { orgId: a.org }))).toBe('FORBIDDEN');

    // 매장 3 이 B 에서 탈퇴: 같은 토큰으로 다음 호출부터 B 자료가 사라진다
    expect((await s3.u.request('POST', `/api/org/cooperatives/${b.org}/leave`, { org: s3.org })).status).toBe(200);
    expect(await coops(t3!, s3.org)).toEqual({ [a.org]: 'approved', [b.org]: 'left' });
    expect(await titles(t3!, s3.org)).toEqual(['A 조합 비공개 공지']);
    // B 운영진의 회원 목록에서도 빠진다
    const { accessToken: tb } = await connect(b.u, 'retail:read');
    const mb = await tool(tb, 'list_coop_members', { orgId: b.org, status: 'approved' });
    expect(mb.ok && mb.data.map((m: { storeOrgId: string }) => m.storeOrgId)).toEqual([s2.org]);
  });
});

describe('OpenAI 제출 도메인 확인', () => {
  it('설정한 토큰만 글로 돌려주고, 없으면 404', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/.well-known/openai-apps-challenge' })).statusCode).toBe(404);
    const t2 = await createTestApp({ env: { OPENAI_APPS_CHALLENGE: 'test-challenge-token-1234' } });
    const res = await t2.app.inject({ method: 'GET', url: '/.well-known/openai-apps-challenge' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body).toBe('test-challenge-token-1234');
    // 값을 바꾼 뒤 옛 값이 중간 캐시에 남으면 확인이 실패한다
    expect(res.headers['cache-control']).toBe('no-store');
    await t2.app.close();
  });
});
