import { randomUUID } from 'node:crypto';
import { like, or } from 'drizzle-orm';
import { aiRestrictedRule, platformExcludedRule } from '@o4o-retail/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { products, requestLimits, storeListings } from '../src/db/schema/index.js';
import { OAUTH_PROVIDER_RATE_LIMIT } from '../src/auth.js';
import { LIMIT_RULES, oauthClientIdOf } from '../src/http/rate-limit.js';
import { scanExcludedProducts } from '../src/product-scan.js';
import { instructionsFor, mcpToolCatalog } from '../src/mcp.js';
import { aiChannelOf, isChatGptCallback } from '../src/mcp/channel.js';
import { findSensitiveKeys, sanitizeForAi } from '../src/mcp/sanitize.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * ChatGPT 심사 전 보완 R1 수용시험 (WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1).
 * - 플랫폼 취급 제외(담배·니코틴·의약품, 대표자 결정 2026-12-12): 웹·내장 AI·외부 AI 공통 업무 함수에서 막는다
 * - ChatGPT 연결: 등록 콜백(chatgpt.com)으로 판정, 범용 PC 도구 제외, 채널별 상품 제한(주류 등)
 * - 외부 AI 응답의 사용자 ID·이메일·내부 식별자 제거, 쓰기 결과의 사업체 표시, 알림 허용 목록
 * - OAuth: 갱신 토큰 재사용 간격, 같은 IP 토큰 요청 다발
 */

const CHATGPT_REDIRECT = 'https://chatgpt.com/connector_platform_oauth_redirect';
const ALL = 'retail:read retail:write ledger:read content:read content:write offline_access';
const PC_TOOLS = ['get_pc_connection', 'request_pc_task', 'get_pc_task', 'run_pc_procedure', 'get_pc_run'];

let t: Awaited<ReturnType<typeof createTestApp>>;
let gpt: ReturnType<typeof mcpClient>;
let claude: ReturnType<typeof mcpClient>;
let admin: Client;
let owner: Client;
let supplierOwner: Client;
let storeId: string;
let supplierId: string;
let alcoholId: string;
let teaId: string;

beforeAll(async () => {
  t = await createTestApp({ env: { RATE_LIMITS: 'on', RATE_LIMIT_OVERRIDES: 'auth-sensitive=1000;oauth-register=1000' } });
  gpt = mcpClient(t, CHATGPT_REDIRECT);
  claude = mcpClient(t);
  admin = await signUp(t, 'r1-admin');
  await makeAdmin(t, admin);
  owner = await signUp(t, 'r1-owner');
  supplierOwner = await signUp(t, 'r1-supplier');
  storeId = await activeOrg(admin, owner, 'store', 'R1 매장');
  supplierId = await activeOrg(admin, supplierOwner, 'supplier', 'R1 공급자');
  // 주류는 Retail 에서 취급한다(플랫폼 제외 아님). ChatGPT 채널에서만 다루지 않는다
  const a = await owner.request('POST', '/api/org/products', { org: storeId, body: { name: 'R1 시험 막걸리 750ml', barcode: '8800000000107' } });
  expect(a.status).toBe(201);
  alcoholId = a.body.id;
  const b = await owner.request('POST', '/api/org/products', { org: storeId, body: { name: 'R1 시험 보리차', barcode: '8800000000114' } });
  expect(b.status).toBe(201);
  teaId = b.body.id;
});
afterAll(async () => {
  await t.app.close();
});

describe('상품 취급 규칙(공용)', () => {
  it('담배·니코틴·의약품은 플랫폼 제외, 비슷한 이름의 일반 상품은 아니다', () => {
    for (const name of ['말보로 레드', '전자담배 액상 니코틴 30ml', '아이코스 일루마', '타이레놀정 500mg', '처방약 보관함 아님 일반의약품', '니코틴 파우치']) {
      expect(platformExcludedRule({ name }), name).toBeTruthy();
    }
    for (const name of ['수분 에센스', '담배냄새 제거 탈취제', 'KF94 마스크(의약외품)', '보리차', '종이컵', '건강기능식품 비타민C']) {
      expect(platformExcludedRule({ name }), name).toBeNull();
    }
    // 브랜드·규격 칸으로도 판정한다(분류를 바꿔 우회하지 못함)
    expect(platformExcludedRule({ name: '레드 20개비', brand: '말보로' })).toBeTruthy();
  });

  it('주류·건강기능식품은 플랫폼 제외가 아니고, 주류는 ChatGPT 채널에서만 제한한다', () => {
    expect(platformExcludedRule({ name: '참이슬 소주 360ml' })).toBeNull();
    expect(aiRestrictedRule('chatgpt', { name: '참이슬 소주 360ml' })?.id).toBe('alcohol');
    expect(aiRestrictedRule('general', { name: '참이슬 소주 360ml' })).toBeNull();
    expect(aiRestrictedRule('chatgpt', { name: '무알콜 맥주 355ml' })).toBeNull();
    expect(aiRestrictedRule('chatgpt', { name: '와인 글라스 2개' })).toBeNull();
    // 플랫폼 제외는 모든 채널에서 제한
    expect(aiRestrictedRule('general', { name: '말보로 레드' })?.id).toBe('tobacco_nicotine');
  });
});

describe('플랫폼 취급 제외: 모든 등록 경로', () => {
  it('웹 공통 상품 등록·공급자 일괄 등록·등록 요청에서 막는다', async () => {
    const p = await owner.request('POST', '/api/org/products', { org: storeId, body: { name: '말보로 골드', barcode: '8800000000121' } });
    expect(p.status).toBe(422);
    expect(p.body.error.code).toBe('PRODUCT_EXCLUDED');
    const med = await owner.request('POST', '/api/org/products', { org: storeId, body: { name: '타이레놀 8시간 이알서방정' } });
    expect(med.body.error.code).toBe('PRODUCT_EXCLUDED');

    const check = await supplierOwner.request('POST', '/api/org/supplier-import/check', {
      org: supplierId,
      body: { rows: [{ name: '전자담배 액상', supplyPriceWon: 1000 }, { name: 'R1 공급 보리차', supplyPriceWon: 900 }] },
    });
    expect(check.status).toBe(200);
    expect(check.body.rows[0]).toMatchObject({ status: 'error', issues: [{ code: 'PRODUCT_EXCLUDED' }] });
    expect(check.body.rows[1].status).toBe('ok');
  });

  it('이미 DB 에 있는 제외 상품(지우지 않음)은 취급상품·일괄 취급·발주 초안에 쓸 수 없다', async () => {
    // 정책 전 자료를 흉내: 직접 넣은 행(삭제하지 않고 그대로 둔다)
    const [legacy] = await t.db
      .insert(products)
      .values({ name: 'R1 옛 자료 담배', status: 'unverified', submittedByOrgId: storeId, submittedBy: owner.userId })
      .returning({ id: products.id });
    const one = await owner.request('POST', '/api/org/listings', { org: storeId, body: { productId: legacy!.id } });
    expect(one.status).toBe(422);
    expect(one.body.error.code).toBe('PRODUCT_EXCLUDED');
    const bulk = await owner.request('POST', '/api/org/listings/bulk', { org: storeId, body: { items: [{ productId: legacy!.id }, { productId: teaId }] } });
    expect(bulk.status).toBe(200);
    const rows = bulk.body.results ?? bulk.body;
    expect(rows.find((r: { productId: string }) => r.productId === legacy!.id)).toMatchObject({ outcome: 'failed', code: 'PRODUCT_EXCLUDED' });
    // 정책 전에 이미 취급상품이었던 경우도 발주에는 담지 못한다
    await t.db.insert(storeListings).values({ storeOrgId: storeId, productId: legacy!.id, createdBy: owner.userId });
    const draft = await owner.request('POST', '/api/org/orders', { org: storeId, body: { requestId: randomUUID(), items: [{ productId: legacy!.id, quantity: 1 }] } });
    expect(draft.status).toBe(422);
    expect(draft.body.error.code).toBe('PRODUCT_EXCLUDED');
    // 자료는 그대로 남아 있다
    expect(await t.db.query.products.findFirst({ where: (p, { eq }) => eq(p.id, legacy!.id) })).toBeTruthy();
  });

  it('기존 자료 조사(읽기 전용)는 제외 상품과 딸린 취급상품 수를 알려 주고 아무것도 바꾸지 않는다', async () => {
    const before = await t.db.select().from(products);
    const r = await scanExcludedProducts(t.db);
    const legacy = r.items.find((i) => i.name === 'R1 옛 자료 담배');
    expect(legacy).toMatchObject({ rule: 'tobacco_nicotine', listings: 1 });
    expect(r.items.some((i) => i.id === teaId || i.id === alcoholId)).toBe(false);
    expect((await t.db.select().from(products)).length).toBe(before.length);
  });
});

describe('연결 종류 판정', () => {
  it('등록 콜백이 ChatGPT 공식 콜백이면 chatgpt, 이름은 보지 않는다', () => {
    expect(isChatGptCallback('https://chatgpt.com/connector_platform_oauth_redirect')).toBe(true);
    expect(isChatGptCallback('https://chatgpt.com/connector/oauth/abc123')).toBe(true);
    expect(isChatGptCallback('http://chatgpt.com/connector_platform_oauth_redirect')).toBe(false);
    expect(isChatGptCallback('https://chatgpt.com.evil.test/connector_platform_oauth_redirect')).toBe(false);
    expect(isChatGptCallback('https://claude.ai/api/mcp/auth_callback')).toBe(false);
    expect(aiChannelOf({ redirectUris: ['https://claude.ai/api/mcp/auth_callback'] })).toBe('general');
    expect(aiChannelOf({ clientId: 'https://chatgpt.com/oauth/client.json', redirectUris: [] })).toBe('chatgpt');
    expect(aiChannelOf(null)).toBe('general');
  });

  it('문서 목록·안내도 연결 종류별로 다르다', () => {
    const g = mcpToolCatalog('chatgpt').map((x) => x.name);
    const all = mcpToolCatalog().map((x) => x.name);
    for (const name of PC_TOOLS) {
      expect(g).not.toContain(name);
      expect(all).toContain(name);
    }
    expect(instructionsFor('chatgpt')).not.toContain('get_pc_connection');
    expect(instructionsFor('general')).toContain('get_pc_connection');
    // 안내 번호는 연결 종류마다 빠짐없이 이어진다(ChatGPT 는 PC 안내가 빠져도 11 다음 12 가 비지 않음)
    for (const ch of ['chatgpt', 'general'] as const) {
      const nums = [...instructionsFor(ch).matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
      expect(nums, ch).toEqual(nums.map((_, i) => i + 1));
    }
  });
});

describe('ChatGPT 연결: 도구 묶음·상품 제한', () => {
  it('tools/list 와 호출 모두 PC 도구가 없고, 다른 연결에는 있다', async () => {
    const g = await gpt.connect(owner, `${ALL} pc:use`);
    const names = (await gpt.rpc(g.accessToken, 'tools/list')).body.result.tools.map((x: { name: string }) => x.name);
    for (const n of PC_TOOLS) expect(names).not.toContain(n);
    const called = await gpt.rpc(g.accessToken, 'tools/call', { name: 'get_pc_connection', arguments: { orgId: storeId } });
    expect(JSON.stringify(called.body)).toMatch(/not found|error/i);
    const ws = await gpt.call(g.accessToken, 'workspace');
    const mine = ws.data.memberships.find((m: { orgId: string }) => m.orgId === storeId);
    for (const n of PC_TOOLS) expect(mine.tools).not.toContain(n);

    const c = await claude.connect(owner, `${ALL} pc:use`);
    const cnames = (await claude.rpc(c.accessToken, 'tools/list')).body.result.tools.map((x: { name: string }) => x.name);
    for (const n of PC_TOOLS) expect(cnames).toContain(n);
  });

  it('주류는 ChatGPT 검색에서 빠지고 쓰기는 거부되며, 다른 연결·웹은 그대로다', async () => {
    const g = await gpt.connect(owner, ALL);
    const c = await claude.connect(owner, ALL);
    const gs = await gpt.call(g.accessToken, 'search_products', { orgId: storeId, q: 'R1 시험' });
    const cs = await claude.call(c.accessToken, 'search_products', { orgId: storeId, q: 'R1 시험' });
    const ids = (r: { data: { id: string }[] }) => r.data.map((p) => p.id);
    expect(ids(gs)).toContain(teaId);
    expect(ids(gs)).not.toContain(alcoholId);
    expect(ids(cs)).toContain(alcoholId);

    const add = await gpt.call(g.accessToken, 'add_listing', { orgId: storeId, productId: alcoholId });
    expect(add.ok).toBe(false);
    expect(add.error.code).toBe('AI_PRODUCT_RESTRICTED');
    const req = await gpt.call(g.accessToken, 'request_products', { orgId: storeId, items: [{ name: 'R1 새 위스키 700ml' }] });
    expect(req.error.code).toBe('AI_PRODUCT_RESTRICTED');
    const draft = await gpt.call(g.accessToken, 'create_order_draft', { orgId: storeId, requestId: randomUUID(), items: [{ productId: alcoholId, quantity: 1 }] });
    expect(draft.error.code).toBe('AI_PRODUCT_RESTRICTED');
    // 플랫폼 제외는 모든 연결에서 막힌다
    const tob = await claude.call(c.accessToken, 'request_products', { orgId: storeId, items: [{ name: '말보로 블루' }] });
    expect(tob.error.code).toBe('PRODUCT_EXCLUDED');

    // 다른 연결은 주류 취급상품을 등록할 수 있다
    const ok = await claude.call(c.accessToken, 'add_listing', { orgId: storeId, productId: alcoholId, requestId: randomUUID() });
    expect(ok.ok).toBe(true);
    // 쓰기 결과: 선언대로 id·priceWon·product + 반영된 사업체
    expect(ok.data).toMatchObject({ priceWon: null, product: { id: alcoholId }, org: { name: 'R1 매장', kind: 'store' } });
    const gl = await gpt.call(g.accessToken, 'list_listings', { orgId: storeId });
    expect(gl.data.some((l: { product: { id: string } }) => l.product.id === alcoholId)).toBe(false);
  });
});

describe('외부 AI 응답 개인정보', () => {
  it('정리 층은 사람·내부 식별자를 빼고 업무 ID 는 남긴다', () => {
    const out = sanitizeForAi({
      id: 'o1',
      productId: 'p1',
      userId: 'u1',
      email: 'x@example.test',
      createdBy: 'u2',
      answeredBy: null,
      channel: 'mcp:client-123',
      photo: { sha256: 'abc', size: 10, key: 'k' },
      items: [{ id: 'i1', submittedBy: 'u3', name: '보리차' }],
    }) as Record<string, unknown>;
    expect(out).toEqual({ id: 'o1', productId: 'p1', channel: '외부 AI', photo: { key: 'k' }, items: [{ id: 'i1', name: '보리차' }] });
    expect(findSensitiveKeys(out)).toEqual([]);
  });

  it('workspace 와 입력이 필요 없는 모든 도구 결과에 사용자 ID·이메일이 없다(ChatGPT·일반 연결)', async () => {
    for (const cl of [gpt, claude]) {
      const conn = await cl.connect(owner, ALL);
      const ws = await cl.call(conn.accessToken, 'workspace');
      expect(ws.data.user).toEqual({ name: expect.any(String) });
      const listed = (await cl.rpc(conn.accessToken, 'tools/list')).body.result.tools as { name: string; inputSchema: { required?: string[] } }[];
      const simple = listed.filter((x) => x.name !== 'workspace' && (x.inputSchema.required ?? []).every((r) => r === 'orgId'));
      expect(simple.length).toBeGreaterThan(15);
      for (const tool of [{ name: 'workspace' }, ...simple]) {
        const res = await cl.rpc(conn.accessToken, 'tools/call', { name: tool.name, arguments: tool.name === 'workspace' ? {} : { orgId: storeId } });
        const text = JSON.stringify(res.body);
        expect(text, tool.name).not.toContain(owner.email);
        expect(text, tool.name).not.toContain(owner.userId);
        const sc = res.body.result?.structuredContent;
        expect(findSensitiveKeys(sc), tool.name).toEqual([]);
      }
    }
  });

  it('오늘 할 일의 알림은 허용 종류만, 결제·구독 문구 없이 보낸다', async () => {
    const conn = await gpt.connect(owner, ALL);
    const r = await gpt.call(conn.accessToken, 'get_today_tasks', { orgId: storeId });
    for (const n of r.data.notifications.items) expect(Object.keys(n).sort()).toEqual(['date', 'kind', 'message', 'unread']);
    expect(JSON.stringify(r.data.notifications)).not.toMatch(/billing|결제|구독/);
  });
});

describe('OAuth 연결 유지', () => {
  it('같은 갱신 토큰을 연속·동시에 다시 보내도(응답 유실·재시도) 30초 안에는 연결이 끊기지 않는다', async () => {
    const conn = await gpt.connect(owner, ALL);
    const first = await gpt.refresh(conn.clientId, conn.refreshToken!);
    expect(first.status).toBe(200);
    const retry = await gpt.refresh(conn.clientId, conn.refreshToken!);
    expect(retry.status).toBe(200);
    const [a, b] = await Promise.all([gpt.refresh(conn.clientId, first.body.refresh_token), gpt.refresh(conn.clientId, first.body.refresh_token)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await gpt.rpc(a.body.access_token, 'tools/list')).status).toBe(200);
  });

  it('연결을 해제하면 갱신도 호출도 막힌다', async () => {
    const conn = await gpt.connect(owner, ALL);
    await gpt.revokeConsent(owner, conn.clientId);
    expect((await gpt.rpc(conn.accessToken, 'tools/list')).status).toBe(401);
    expect((await gpt.refresh(conn.clientId, conn.refreshToken!)).status).not.toBe(200);
  });

  it('같은 IP 에서 토큰 요청이 몰려도(ChatGPT 공용 IP) 21번째 요청이 막히지 않고, 한 연결의 폭주만 막힌다', async () => {
    await t.db.delete(requestLimits).where(or(like(requestLimits.key, 'oauth-token%'), like(requestLimits.key, 'mcp-%')));
    const conns = await Promise.all(Array.from({ length: 3 }, () => gpt.connect(owner, ALL)));
    let token = conns.map((x) => x.refreshToken!);
    for (let round = 0; round < 8; round++) {
      const res = await Promise.all(conns.map((x, i) => gpt.refresh(x.clientId, token[i]!)));
      for (const r of res) expect(r.status).toBe(200);
      token = res.map((r) => r.body.refresh_token);
    }
    expect(oauthClientIdOf(undefined, 'grant_type=refresh_token&client_id=abc')).toBe('abc');
    // OAuth 제공자 자체 한도(운영에서 켜짐, 인스턴스·IP 기준)는 공용 IP 를 견디게 넉넉하되 없애지 않는다
    expect(OAUTH_PROVIDER_RATE_LIMIT.token.max).toBeGreaterThanOrEqual(300);
    expect(OAUTH_PROVIDER_RATE_LIMIT.register.max).toBeGreaterThanOrEqual(30);
    expect(LIMIT_RULES.find((r) => r.name === 'oauth-token-client')?.max).toBeGreaterThan(0);
    expect(oauthClientIdOf(`Basic ${Buffer.from('cid:secret').toString('base64')}`, '')).toBe('cid');
  });
});
