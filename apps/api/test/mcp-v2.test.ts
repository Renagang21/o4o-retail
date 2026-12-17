import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { and, eq } from 'drizzle-orm';
import { mcpScopeLabels, MCP_OFFLINE_SCOPE } from '@o4o-retail/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLogs, consultRequests, importRequests, notifications, orders } from '../src/db/schema/index.js';
import { bizTools } from '../src/ai/tools.js';
import type { OrgScope } from '../src/http/context.js';
import { encodeToolResult, mcpToolCatalog, structuredOf } from '../src/mcp.js';
import { mcpTools } from '../src/mcp/tools/index.js';
import { redirectAllowed } from '../src/auth.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { ISSUER, mcpClient } from './mcp-client.js';

/**
 * ChatGPT 플러그인 V2 수용시험(WO-O4O-RETAIL-CHATGPT-PLUGIN-V2 W1~W3).
 * W1 연결·인증: 갱신 토큰·연결 해제·iss·리디렉션 허용 목록
 * W2 도구 계약: outputSchema·structuredContent·securitySchemes·www_authenticate·requestId 재시도·다음 할 일
 * W3 새 도구 8개: 동작과 다른 사업체 차단
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let c: ReturnType<typeof mcpClient>;
let admin: Client;
let owner: Client;
let other: Client;
let storeId: string;
let otherStoreId: string;
let productId: string;
const ALL = 'retail:read retail:write ledger:read content:read content:write';

beforeAll(async () => {
  t = await createTestApp();
  c = mcpClient(t);
  admin = await signUp(t, 'v2-admin');
  await makeAdmin(t, admin);
  owner = await signUp(t, 'v2-owner');
  other = await signUp(t, 'v2-other');
  storeId = await activeOrg(admin, owner, 'store', 'V2 매장');
  otherStoreId = await activeOrg(admin, other, 'store', 'V2 다른 매장');
  const p = await owner.request('POST', '/api/org/products', { org: storeId, body: { name: 'V2 시험 상품', barcode: '8800000000053' } });
  expect(p.status).toBe(201);
  productId = p.body.id;
});
afterAll(async () => {
  await t.app.close();
});

describe('W1 연결·인증', () => {
  it('offline_access 동의로 갱신 토큰을 받고, 갱신한 토큰으로 계속 쓴다', async () => {
    const conn = await c.connect(owner, `retail:read ${MCP_OFFLINE_SCOPE}`);
    expect(conn.refreshToken).toBeTruthy();
    const next = await c.refresh(conn.clientId, conn.refreshToken!);
    expect(next.status).toBe(200);
    expect(next.body.access_token).toBeTruthy();
    expect((await c.rpc(next.body.access_token, 'tools/list')).status).toBe(200);
  });

  it('offline_access 없이 연결하면 갱신 토큰을 주지 않는다', async () => {
    const conn = await c.connect(owner, 'retail:read');
    expect(conn.refreshToken).toBeFalsy();
  });

  it('연결을 해제하면 접근 토큰과 갱신 토큰이 함께 막히고, 해제가 활동 기록에 남는다', async () => {
    const conn = await c.connect(owner, `retail:read ${MCP_OFFLINE_SCOPE}`);
    await c.revokeConsent(owner, conn.clientId);
    expect((await c.rpc(conn.accessToken, 'tools/list')).status).toBe(401);
    const again = await c.refresh(conn.clientId, conn.refreshToken!);
    expect(again.status).toBeGreaterThanOrEqual(400);
    const logs = await t.db.select().from(auditLogs).where(and(eq(auditLogs.action, 'ai.connection_revoked'), eq(auditLogs.actorUserId, owner.userId)));
    expect(logs.some((l) => l.targetId === conn.clientId)).toBe(true);
  });

  it('허용·거절·잘못된 범위 모두 되돌아가는 주소에 iss 가 붙는다(RFC 9207)', async () => {
    const ok = await c.connect(owner, 'retail:read');
    expect(ok.back.searchParams.get('iss')).toBe(ISSUER);

    const clientId = await c.registerClient();
    const page = await c.authorize(owner, clientId, 'retail:read', 'v'.repeat(43));
    const denied = await c.consent(owner, page, false);
    expect(denied.searchParams.get('error')).toBe('access_denied');
    expect(denied.searchParams.get('iss')).toBe(ISSUER);

    const bad = await c.authorize(owner, clientId, 'retail:everything', 'v'.repeat(43));
    expect(bad.searchParams.get('error')).toBe('invalid_scope');
    expect(bad.searchParams.get('iss')).toBe(ISSUER);
  });

  it('없는 사용자의 토큰은 401 과 리소스 메타데이터 위치를 알려 다시 연결하게 한다', async () => {
    const u = await signUp(t, 'v2-gone');
    const conn = await c.connect(u, 'retail:read');
    const { user } = await import('../src/db/schema/index.js');
    await t.db.delete(user).where(eq(user.id, u.userId));
    const res = await c.rpc(conn.accessToken, 'tools/list');
    expect(res.status).toBe(401);
    expect(String(res.headers['www-authenticate'])).toContain('resource_metadata=');
  });

  it('리디렉션 허용 목록: 정확한 주소와 * 접두어만 통과', () => {
    const allow = ['https://chatgpt.com/connector/oauth/*', 'https://claude.ai/api/mcp/auth_callback'];
    expect(redirectAllowed(allow, 'https://chatgpt.com/connector/oauth/abc123')).toBe(true);
    expect(redirectAllowed(allow, 'https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(redirectAllowed(allow, 'https://claude.ai/api/mcp/auth_callback/x')).toBe(false);
    expect(redirectAllowed(allow, 'https://evil.example/connector/oauth/abc')).toBe(false);
    expect(redirectAllowed(allow, 'https://chatgpt.com.evil.example/connector/oauth/x')).toBe(false);
  });

  it('허용 목록을 설정하면 목록 밖 주소로는 클라이언트를 등록할 수 없다(비우면 제한 없음)', async () => {
    const t2 = await createTestApp({ env: { OAUTH_REDIRECT_ALLOWLIST: 'https://chatgpt.com/connector/oauth/*' } });
    try {
      const c2 = mcpClient(t2);
      expect((await c2.register(['https://chatgpt.com/connector/oauth/zz9'])).statusCode).toBe(201);
      const bad = await c2.register(['https://ai.example.test/callback']);
      expect(bad.statusCode).toBe(400);
      expect(JSON.parse(bad.body).error).toBe('invalid_redirect_uri');
      const mixed = await c2.register(['https://chatgpt.com/connector/oauth/zz9', 'https://ai.example.test/callback']);
      expect(mixed.statusCode).toBe(400);
    } finally {
      await t2.app.close();
    }
    // 기본 설정(목록 비움)에서는 지금처럼 등록된다
    expect((await c.register(['https://ai.example.test/callback'])).statusCode).toBe(201);
  });

  it('정리 작업은 OAuth 클라이언트 등록 정보를 지우지 않는다(심사 연결이 끊기지 않게)', () => {
    const dir = new URL('../src/', import.meta.url);
    // 예외: 노출된 클라이언트를 사람이 client_id 로 골라 지우는 운영 명령(정리 작업 아님)
    const manual = new Set(['scripts/oauth-client-remove.ts']);
    const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.ts') && !manual.has(f.replaceAll('\\', '/')));
    for (const f of files) {
      const src = readFileSync(new URL(f, dir), 'utf8');
      expect(src, f).not.toMatch(/delete\(\s*oauthClient\s*\)/);
      expect(src, f).not.toMatch(/DELETE\s+FROM\s+"?oauth_client"?(\s|;|$)/i);
    }
  });
});

describe('W2 도구 계약', () => {
  let rw: string;
  beforeAll(async () => {
    ({ accessToken: rw } = await c.connect(owner, ALL));
  });

  it('모든 도구가 outputSchema 와 OAuth 보안 정보(securitySchemes)를 알린다', async () => {
    const list = await c.rpc(rw, 'tools/list');
    const tools = list.body.result.tools as { name: string; outputSchema?: { type: string }; _meta?: Record<string, unknown>; annotations?: Record<string, boolean> }[];
    expect(tools.length).toBe(mcpToolCatalog().length);
    for (const x of tools) {
      expect(x.outputSchema?.type, x.name).toBe('object');
      const schemes = x._meta?.securitySchemes as { type: string; scopes: string[] }[];
      expect(schemes?.[0]?.type, x.name).toBe('oauth2');
      const def = mcpToolCatalog().find((d) => d.name === x.name)!;
      expect(schemes[0]!.scopes, x.name).toEqual([def.consent]);
      // 표시 값 네 가지를 모두 명시한다(심사 기준)
      for (const k of ['readOnlyHint', 'destructiveHint', 'openWorldHint']) expect(typeof x.annotations?.[k], `${x.name}.${k}`).toBe('boolean');
    }
  });

  it('모든 동의 범위에 화면용 설명이 있고, 도구 설명에 금지 표현이 없다', () => {
    for (const d of mcpToolCatalog()) {
      expect(mcpScopeLabels[d.consent as keyof typeof mcpScopeLabels], d.name).toBeTruthy();
      expect(d.description, d.name).not.toMatch(/항상 이 도구|반드시 먼저 이 도구만|다른 도구.*쓰지 마|ignore previous|system prompt/i);
      expect(d.description.length, d.name).toBeLessThanOrEqual(2000);
      // 쓰기 표시와 동의 범위가 어긋나지 않는다
      if (d.annotations.readOnlyHint) expect(d.annotations.destructiveHint, d.name).toBe(false);
    }
  });

  it('결과는 글과 structuredContent 로 함께 오고, 목록은 items·count 로 감싼다', async () => {
    const ws = await c.call(rw, 'workspace');
    expect(ws.ok).toBe(true);
    expect(ws.structured).toEqual(ws.data);
    const m = (ws.data.memberships as { orgId: string; screenUrl: string }[]).find((x) => x.orgId === storeId)!;
    expect(m.screenUrl).toContain(`org=${storeId}`);

    const found = await c.call(rw, 'search_products', { orgId: storeId, barcode: '8800000000053' });
    expect(found.ok).toBe(true);
    expect(Array.isArray(found.data)).toBe(true);
    expect(found.structured).toMatchObject({ count: found.data.length, items: found.data });
  });

  it('목록이 한도만큼 차면 hasMore 와 좁히는 방법을 알린다', () => {
    const full = structuredOf(Array.from({ length: 3 }, (_, i) => ({ i })), 3) as { hasMore?: boolean; nextAction?: string };
    expect(full.hasMore).toBe(true);
    expect(full.nextAction).toBeTruthy();
    expect((structuredOf([{ i: 1 }], 3) as { hasMore?: boolean }).hasMore).toBeFalsy();
    expect(structuredOf('x')).toEqual({ value: 'x' });
    const enc = encodeToolResult([{ a: 1 }], 1000, 1);
    expect(enc.structuredContent).toMatchObject({ items: [{ a: 1 }], count: 1, hasMore: true });
  });

  it('잘못된 입력은 INVALID_TOOL_INPUT 과 다시 시도할 방법을 돌려준다', async () => {
    const r = await c.call(rw, 'create_order_draft', { orgId: storeId, requestId: 'x', items: [] });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe('INVALID_TOOL_INPUT');
    expect(r.error.nextAction).toBeTruthy();
    expect(r.structured).toEqual({ error: r.error });
  });

  it('모든 오류에 다음 할 일(nextAction)이 있다', async () => {
    const forbidden = await c.call(rw, 'list_listings', { orgId: otherStoreId });
    expect(forbidden.error.code).toBe('FORBIDDEN');
    expect(forbidden.error.nextAction).toBeTruthy();
    const missing = await c.call(rw, 'get_order', { orgId: storeId, orderId: randomUUID() });
    expect(missing.ok).toBe(false);
    expect(missing.error.nextAction).toBeTruthy();
  });

  it('동의하지 않은 범위의 도구는 mcp/www_authenticate 로 추가 동의를 요청한다', async () => {
    const { accessToken } = await c.connect(owner, 'retail:read');
    const r = await c.call(accessToken, 'create_order_draft', { orgId: storeId, requestId: randomUUID(), items: [{ productId, quantity: 1 }] });
    expect(r.error.code).toBe('SCOPE_REQUIRED');
    const www = (r.meta?.['mcp/www_authenticate'] as string[] | undefined)?.join(' ') ?? '';
    expect(www).toContain('Bearer');
    expect(www).toContain('scope="retail:write"');
    expect(www).toContain('resource_metadata=');
  });

  it('requestId 를 다시 보내면 같은 결과를 돌려주고 하나만 만든다', async () => {
    const requestId = randomUUID();
    const args = { orgId: storeId, requestId, productId, priceWon: 9900 };
    const first = await c.call(rw, 'add_listing', args);
    expect(first.ok).toBe(true);
    const again = await c.call(rw, 'add_listing', args);
    expect(again.ok).toBe(true);
    expect(again.data.id).toBe(first.data.id);
    const changed = await c.call(rw, 'add_listing', { ...args, priceWon: 100 });
    expect(changed.error.code).toBe('REQUEST_ID_REUSED');
    // 이미 취급상품이면 프로그램 안내 대신 업무 지식(products 오류 대응)의 안내를 쓰고, 성공 결과에는 다음 업무 안내가 붙는다
    expect(first.data.workGuide).toMatchObject({ topic: 'products' });
    const dup = await c.call(rw, 'add_listing', { ...args, requestId: randomUUID() });
    expect(dup.error.code).toBe('ALREADY_LISTED');
    expect(JSON.stringify(dup.error)).toContain('list_listings');
    const rows = await t.db.select().from(importRequests).where(and(eq(importRequests.orgId, storeId), eq(importRequests.requestId, requestId)));
    expect(rows).toHaveLength(1);
    // 재시도는 감사 기록을 두 번 남기지 않는다
    const logs = await t.db.select().from(auditLogs).where(and(eq(auditLogs.orgId, storeId), eq(auditLogs.action, 'mcp.add_listing')));
    expect(logs.filter((l) => (l.detail as { requestId?: string }).requestId === requestId).length).toBeLessThanOrEqual(1);

    const imp = { orgId: storeId, requestId: randomUUID(), category: 'improvement', title: 'V2 개선 요청', body: '같은 요청을 두 번 보내도 하나만' };
    const a = await c.call(rw, 'submit_improvement_request', imp);
    const b = await c.call(rw, 'submit_improvement_request', imp);
    expect(a.ok && b.ok).toBe(true);
    expect(b.data.id).toBe(a.data.id);
  });
});

describe('W3 새 도구', () => {
  let rw: string;
  let otherToken: string;
  beforeAll(async () => {
    ({ accessToken: rw } = await c.connect(owner, ALL));
    ({ accessToken: otherToken } = await c.connect(other, ALL));
  });

  it('get_today_tasks: 할 일마다 화면 주소를 주고, 보내지 않은 발주 초안이 보인다', async () => {
    const d = await c.call(rw, 'create_order_draft', { orgId: storeId, requestId: randomUUID(), items: [{ productId, quantity: 2 }] });
    expect(d.ok).toBe(true);
    const r = await c.call(rw, 'get_today_tasks', { orgId: storeId });
    expect(r.ok).toBe(true);
    expect(r.data.screenUrl).toContain(`org=${storeId}`);
    expect(Array.isArray(r.data.tasks)).toBe(true);
    for (const x of r.data.tasks as { screenUrl: string; count: number }[]) {
      expect(x.screenUrl).toContain(`org=${storeId}`);
      expect(x.count).toBeGreaterThan(0);
    }
    expect(r.data.notifications).toHaveProperty('unread');
  });

  it('get_order·오늘 할 일 알림: 상태와 단계 시각은 주되 택배사·송장번호·배송지는 AI 에 주지 않는다', async () => {
    const d = await c.call(rw, 'create_order_draft', { orgId: storeId, requestId: randomUUID(), items: [{ productId, quantity: 1 }] });
    const orderId = d.data.order.id as string;
    const shippedAt = new Date();
    await t.db.update(orders).set({ status: 'shipped', shippedAt, carrier: '시험택배', trackingNumber: 'TRK-555', shipTo: { name: '받는 곳' } as never }).where(eq(orders.id, orderId));
    await t.db.insert(notifications).values({ orgId: storeId, kind: 'order.shipped', message: '시험 공급이(가) 발주 물건을 보냈습니다 (시험택배 TRK-555).', targetType: 'order', targetId: orderId });
    const o = await c.call(rw, 'get_order', { orgId: storeId, orderId });
    expect(o.data).toMatchObject({ status: 'shipped' });
    expect(o.data.shippedAt).toBeTruthy();
    for (const k of ['carrier', 'trackingNumber', 'shipTo']) expect(o.data).not.toHaveProperty(k);
    const tasks = await c.call(rw, 'get_today_tasks', { orgId: storeId });
    const text = JSON.stringify(tasks.data.notifications);
    expect(text).toContain('발주 물건을 보냈습니다.');
    expect(text).not.toContain('TRK-555');
    expect(text).not.toContain('시험택배');
    // 내장 AI 도 같은 기준
    const internal = bizTools.find((x) => x.name === 'get_order')!;
    const scope = { org: { id: storeId, name: 'V2 매장', kind: 'store', sandbox: false }, role: 'owner', serviceLimited: false, actor: { userId: owner.userId } } as unknown as OrgScope;
    const r = (await internal.run(t.db, scope, { orderId } as never, 'internal')) as Record<string, unknown>;
    expect(r.status).toBe('shipped');
    for (const k of ['carrier', 'trackingNumber', 'shipTo']) expect(r).not.toHaveProperty(k);
  });

  it('update_order_draft: 품목을 바꾸고, 그사이 바뀌었으면 막고, 다른 매장 초안은 못 고친다', async () => {
    const d = await c.call(rw, 'create_order_draft', { orgId: storeId, requestId: randomUUID(), items: [{ productId, quantity: 1 }] });
    const orderId = d.data.order.id as string;
    const cur = await c.call(rw, 'get_order', { orgId: storeId, orderId });
    const updatedAt = cur.data.updatedAt as string;
    const up = await c.call(rw, 'update_order_draft', { orgId: storeId, orderId, items: [{ productId, quantity: 5 }], memo: '수량 조정', expectedUpdatedAt: updatedAt });
    expect(up.ok).toBe(true);
    expect(up.data.nextAction).toContain('org=');
    const after = await c.call(rw, 'get_order', { orgId: storeId, orderId });
    expect(after.data.items[0].quantity).toBe(5);
    // 예전 updatedAt 으로 다시 보내면 막는다
    const stale = await c.call(rw, 'update_order_draft', { orgId: storeId, orderId, items: [{ productId, quantity: 7 }], expectedUpdatedAt: updatedAt });
    expect(stale.error.code).toBe('ORDER_CHANGED');
    expect(stale.error.nextAction).toContain('get_order');
    // 다른 매장 사용자는 자기 사업체로도, 이 매장 orgId 로도 못 고친다
    expect((await c.call(otherToken, 'update_order_draft', { orgId: storeId, orderId, items: [{ productId, quantity: 1 }], expectedUpdatedAt: updatedAt })).error.code).toBe('FORBIDDEN');
    expect((await c.call(otherToken, 'update_order_draft', { orgId: otherStoreId, orderId, items: [{ productId, quantity: 1 }], expectedUpdatedAt: updatedAt })).ok).toBe(false);
  });

  it('get_order_analysis: 기간을 검사하고 매장 범위만 본다', async () => {
    const r = await c.call(rw, 'get_order_analysis', { orgId: storeId });
    expect(r.ok).toBe(true);
    expect(r.data).toHaveProperty('totals');
    const bad = await c.call(rw, 'get_order_analysis', { orgId: storeId, from: '2026-12-10', to: '2026-12-01' });
    expect(bad.error.code).toBe('INVALID_PERIOD');
    expect(bad.error.nextAction).toBeTruthy();
    expect((await c.call(rw, 'get_order_analysis', { orgId: otherStoreId })).error.code).toBe('FORBIDDEN');
  });

  it('get_supplier_order_analysis·list_my_supply_proposals: 공급자만 쓰고 매장은 역할 오류', async () => {
    const su = await signUp(t, 'v2-sup');
    const supOrg = await activeOrg(admin, su, 'supplier', 'V2 공급자');
    const { accessToken } = await c.connect(su, 'retail:read');
    const a = await c.call(accessToken, 'get_supplier_order_analysis', { orgId: supOrg });
    expect(a.ok).toBe(true);
    expect(a.data).toHaveProperty('byCounterpart');
    const p = await c.call(accessToken, 'list_my_supply_proposals', { orgId: supOrg });
    expect(p.ok).toBe(true);
    expect(p.structured).toMatchObject({ items: [], count: 0 });
    expect((await c.call(rw, 'get_supplier_order_analysis', { orgId: storeId })).ok).toBe(false);
    expect((await c.call(rw, 'list_my_supply_proposals', { orgId: supOrg })).error.code).toBe('FORBIDDEN');
  });

  it('list_store_channels: QR·화면·방문 수를 주되 직원 호출용 화면 키는 넘기지 않는다', async () => {
    const s = await owner.request('POST', '/api/org/screens', { org: storeId, body: { name: 'V2 입구 태블릿', items: [], enabled: true, consultEnabled: true } });
    expect([200, 201]).toContain(s.status);
    const r = await c.call(rw, 'list_store_channels', { orgId: storeId });
    expect(r.ok).toBe(true);
    const screen = (r.data.screens as Record<string, unknown>[]).find((x) => x.name === 'V2 입구 태블릿')!;
    expect(screen).toBeTruthy();
    expect(screen).not.toHaveProperty('path');
    expect(screen).not.toHaveProperty('key');
    expect(JSON.stringify(r.data)).not.toContain('/pub/s/');
    expect(r.data.views30d).toHaveProperty('totals');
    expect(r.data.screenUrl).toContain(`org=${storeId}`);
    // QR·화면 관리 화면으로(직원 호출 화면이 아니라)
    expect(r.data.screenUrl).toContain('item=channels');
    expect((await c.call(otherToken, 'list_store_channels', { orgId: storeId })).error.code).toBe('FORBIDDEN');
  });

  it('complete_consult_request: 처리하고, 다시 불러도 오류 없이 상태를 알리며, 다른 매장 호출은 못 건드린다', async () => {
    const [row] = await t.db.insert(consultRequests).values({ orgId: storeId, topic: 'find' }).returning();
    const listed = await c.call(rw, 'list_consult_requests', { orgId: storeId, status: 'open' });
    expect((listed.data as { id: string }[]).some((x) => x.id === row!.id)).toBe(true);
    // 다른 매장 사용자가 자기 사업체로 이 호출 ID 를 보내도 찾지 못한다
    expect((await c.call(otherToken, 'complete_consult_request', { orgId: otherStoreId, consultRequestId: row!.id })).ok).toBe(false);
    const done = await c.call(rw, 'complete_consult_request', { orgId: storeId, consultRequestId: row!.id });
    // 쓰기 결과에는 반영된 사업체(org)를 붙인다(R1-8)
    expect(done.data).toEqual({ id: row!.id, status: 'done', changed: true, org: { name: 'V2 매장', kind: 'store' }, workGuide: expect.objectContaining({ topic: 'channels' }) });
    const again = await c.call(rw, 'complete_consult_request', { orgId: storeId, consultRequestId: row!.id });
    expect(again.data).toMatchObject({ status: 'done', changed: false });
  });

  it('request_products: 공통 상품 등록을 요청하고, 다른 사업체로는 못 보낸다', async () => {
    const r = await c.call(rw, 'request_products', { orgId: storeId, items: [{ name: 'V2 새 상품', barcode: '8800000000060' }] });
    expect(r.ok).toBe(true);
    expect(Array.isArray(r.data)).toBe(true);
    expect(r.data[0]).toMatchObject({ outcome: 'requested' });
    // 다시 보내도 새로 만들지 않는다
    const again = await c.call(rw, 'request_products', { orgId: storeId, items: [{ name: 'V2 새 상품', barcode: '8800000000060' }] });
    expect(again.data[0]).toMatchObject({ outcome: 'exists', productId: r.data[0].productId });
    expect((await c.call(rw, 'request_products', { orgId: otherStoreId, items: [{ name: 'x', barcode: '8800000000077' }] })).error.code).toBe('FORBIDDEN');
  });
});
