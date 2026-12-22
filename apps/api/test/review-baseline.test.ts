import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { instructionsFor, mcpToolCatalog } from '../src/mcp.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 심사 기준본 대조(o4o-management #45, 2026-12-22): ChatGPT 신규 심사 후보와 Muse·PlayMCP 가 같은 업무·인증·도구를
 * 쓰는지, 역할(경영자·직원·소비자·비로그인)별 허용·거절이 플랫폼마다 같은지 실제 HTTP 경로로 확인한다.
 * 로컬 모의 검증이다(실제 ChatGPT·Muse·카카오 화면은 아님). 운영 설정은 바꾸지 않는다.
 * REVIEW_BASELINE_OUT 을 주면 측정값(도구 이름·해시·역할표)을 그 파일에 JSON 으로 남긴다.
 */
const root = new URL('../../../', import.meta.url);
const read = (p: string) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const sha = (v: unknown) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');
const testCaseTools = (plugin: any) =>
  [...plugin.extensions['com.openai'].review.test_cases.positive, ...plugin.extensions['com.openai'].review.test_cases.negative]
    .flatMap((c: { tools_triggered?: string }) => (c.tools_triggered ?? '').split(',').map((s) => s.trim()).filter(Boolean));

const CALLBACK = {
  chatgpt: 'https://chatgpt.com/connector_platform_oauth_redirect',
  // Muse 는 일반 OAuth 클라이언트(JWT, /mcp)로 붙는다. 주소는 미확정이라 일반 콜백으로 대신한다
  muse: 'https://muse-candidate.example.test/oauth/callback',
  play: 'https://playmcp.kakao.com/api/v1/applied-mcps/baseline-test/authorize/oauth:callback',
} as const;
type Platform = keyof typeof CALLBACK;
const URL_OF: Record<Platform, string> = { chatgpt: '/mcp', muse: '/mcp', play: '/mcp/play' };
const SCOPE = ['openid', 'profile', ...MCP_SCOPES].join(' ');
const out: Record<string, unknown> = {};

describe('ChatGPT 신규 심사 후보: 제출 묶음과 실제 도구 정의', () => {
  it('운영 기본(설정 없음)은 55개 묶음, 1.1.0 묶음 심사 사례는 그 안의 도구만 쓴다', () => {
    const legacy = mcpToolCatalog('chatgpt');
    const plugin = read('integrations/chatgpt-plugin/plugin.json');
    const names = new Set(legacy.map((t) => t.name));
    const missing = testCaseTools(plugin).filter((n) => !names.has(n));
    out.legacy = { version: plugin.version, count: legacy.length, catalogSha256: sha(legacy), instructionsSha256: sha(instructionsFor('chatgpt')), testCaseToolsMissing: missing };
    expect(legacy.length).toBe(55);
    expect(missing).toEqual([]);
  });

  it('공통 20개(unified) 후보: 2.0.0 묶음 심사 사례는 20개 안의 도구만 쓰고, 연결 범위가 20개가 쓰는 범위를 모두 요청한다(pc:use 는 동의 화면에서 선택)', () => {
    const unified = mcpToolCatalog('chatgpt', 'unified');
    const plugin = read('integrations/chatgpt-plugin-17/plugin.json');
    const mcp = read('integrations/chatgpt-plugin-17/mcp.json');
    const names = new Set(unified.map((t) => t.name));
    const missing = testCaseTools(plugin).filter((n) => !names.has(n));
    const base: string[] = mcp.mcpServers['o4o-retail'].extensions['com.openai'].auth.baseScopes;
    const needed = [...new Set(unified.map((t) => t.consent).filter(Boolean))].sort();
    const scopeGap = needed.filter((s) => !base.includes(s as string));
    out.unified = {
      version: plugin.version, count: unified.length, names: unified.map((t) => t.name),
      catalogSha256: sha(unified), instructionsSha256: sha(instructionsFor('chatgpt', 'unified')),
      sameAsPlay: sha(unified) === sha(mcpToolCatalog('play', 'unified')), sameAsGeneral: sha(unified) === sha(mcpToolCatalog('general', 'unified')),
      testCaseToolsMissing: missing, baseScopes: base, scopesNeeded: needed, scopeGap,
      pcTestCases: testCaseTools(plugin).filter((n) => n.includes('pc')),
    };
    expect(unified.length).toBe(20);
    expect(missing).toEqual([]);
    // 2.0.0 묶음을 20개 후보로 맞췄다(#45 7938058147): PC 동의 범위를 요청하고(동의 화면에서 선택·기본 꺼짐), PC 3개를 쓰는 심사 사례가 있다.
    // #216(main a6be036) 단독 시점에는 scopeGap ['pc:use']·PC 사례 없음이었다
    expect(scopeGap).toEqual([]);
    expect([...new Set(testCaseTools(plugin).filter((n: string) => n.includes("pc")))].sort()).toEqual(['get_pc_connection', 'get_pc_task', 'request_pc_task']);
  });
});

describe('플랫폼 공통 권한(MCP_TOOLSET=unified, 로컬 모의)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let owner: Client, staff: Client, consumer: Client, otherOwner: Client;
  let storeId: string, otherStoreId: string;
  const slug = `baseline-${randomUUID().slice(0, 6)}`;
  const tokens: Record<string, Record<Platform, string>> = {};

  async function rpc(p: Platform, token: string | null, method: string, params: object = {}) {
    const res = await t.app.inject({
      method: 'POST', url: URL_OF[p],
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
      payload: { jsonrpc: '2.0', id: 1, method, params },
    });
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null, headers: res.headers };
  }
  /** 한 번의 도구 호출 결과를 'ok' · 오류 코드 · 'HTTP 401' 중 하나로 줄인다 */
  async function outcome(p: Platform, who: string | null, name: string, args: object = {}) {
    const r = await rpc(p, who ? tokens[who]![p] : null, 'tools/call', { name, arguments: args });
    if (r.status !== 200) return `HTTP ${r.status}`;
    const res = r.body.result as { isError?: boolean; structuredContent?: { error?: { code?: string } } };
    return res.isError ? (res.structuredContent?.error?.code ?? 'ERROR') : 'ok';
  }

  beforeAll(async () => {
    t = await createTestApp({ env: { MCP_TOOLSET: 'unified' } });
    const admin = await signUp(t, 'bl-admin');
    await makeAdmin(t, admin);
    owner = await signUp(t, 'bl-owner');
    staff = await signUp(t, 'bl-staff');
    consumer = await signUp(t, 'bl-consumer');
    otherOwner = await signUp(t, 'bl-other');
    storeId = await activeOrg(admin, owner, 'store', '기준본 시험 매장');
    otherStoreId = await activeOrg(admin, otherOwner, 'store', '기준본 다른 매장');
    const inv = await owner.request('POST', '/api/org/invitations', { org: storeId, body: { email: staff.email, role: 'staff' } });
    const acc = await staff.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org: storeId });
    expect((await owner.request('POST', '/api/org/site', { org: storeId, body: { slug, title: '기준본 시험 매장 홈페이지', enabled: true } })).status).toBe(200);
    for (const [k, u] of Object.entries({ owner, staff, consumer, otherOwner })) {
      tokens[k] = {} as Record<Platform, string>;
      for (const p of Object.keys(CALLBACK) as Platform[]) tokens[k]![p] = (await mcpClient(t, CALLBACK[p]).connect(u, SCOPE)).accessToken;
    }
  }, 120_000);
  afterAll(async () => {
    if (process.env.REVIEW_BASELINE_OUT) writeFileSync(process.env.REVIEW_BASELINE_OUT, JSON.stringify(out, null, 2));
    await t?.app.close();
  });

  it('세 플랫폼이 같은 tools/list·안내문을 받는다(인증 방식과 주소만 다르다)', async () => {
    const lists: Record<string, string> = {};
    const inits: Record<string, string> = {};
    for (const p of Object.keys(CALLBACK) as Platform[]) {
      const list = await rpc(p, tokens.owner![p], 'tools/list');
      expect(list.status).toBe(200);
      lists[p] = sha(list.body.result.tools);
      const init = await rpc(p, tokens.owner![p], 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
      inits[p] = sha(init.body.result.instructions);
    }
    out.liveToolsListSha256 = lists;
    out.liveInstructionsSha256 = inits;
    expect(new Set(Object.values(lists)).size).toBe(1);
    expect(new Set(Object.values(inits)).size).toBe(1);
  });

  it('역할별 허용·거절이 플랫폼마다 같다', async () => {
    const draft = () => ({ orgId: storeId, requestId: randomUUID(), title: '이번 주 안내', body: '<p>새로 들어온 상품입니다.</p>' });
    const cases: [string, string | null, string, () => object][] = [
      ['내 사업체 보기', 'owner', 'workspace', () => ({})],
      ['내 사업체 보기', 'staff', 'workspace', () => ({})],
      ['내 사업체 보기', 'consumer', 'workspace', () => ({})],
      ['내 사업체 보기', null, 'workspace', () => ({})],
      ['취급상품 보기', 'owner', 'list_listings', () => ({ orgId: storeId })],
      ['취급상품 보기', 'staff', 'list_listings', () => ({ orgId: storeId })],
      ['취급상품 보기', 'consumer', 'list_listings', () => ({ orgId: storeId })],
      ['다른 매장 취급상품', 'otherOwner', 'list_listings', () => ({ orgId: storeId })],
      ['안내문 비공개 초안', 'owner', 'save_content_draft', draft],
      ['안내문 비공개 초안', 'staff', 'save_content_draft', draft],
      ['안내문 비공개 초안', 'consumer', 'save_content_draft', draft],
      ['고객 문의 보기', 'owner', 'list_customer_messages', () => ({ orgId: storeId })],
      ['고객 문의 보기', 'staff', 'list_customer_messages', () => ({ orgId: storeId })],
      ['고객 문의 보기', 'consumer', 'list_customer_messages', () => ({ orgId: storeId })],
      ['다른 매장 고객 문의', 'otherOwner', 'list_customer_messages', () => ({ orgId: storeId })],
      ['매장 PC 보기', 'owner', 'get_pc_connection', () => ({ orgId: storeId })],
      ['매장 PC 보기', 'consumer', 'get_pc_connection', () => ({ orgId: storeId })],
      ['공개 매장 찾기', 'consumer', 'find_stores', () => ({ query: '기준본' })],
      ['공개 매장 찾기', null, 'find_stores', () => ({ query: '기준본' })],
      ['내 문의 보기', 'consumer', 'list_my_store_messages', () => ({})],
      ['내 문의 보기', null, 'list_my_store_messages', () => ({})],
    ];
    const table: Record<string, Record<Platform, string>> = {};
    for (const [label, who, name, args] of cases) {
      const key = `${label} | ${who ?? '비로그인'} | ${name}`;
      table[key] = {} as Record<Platform, string>;
      for (const p of Object.keys(CALLBACK) as Platform[]) table[key]![p] = await outcome(p, who, name, args());
    }
    out.roleMatrix = table;
    const row = (k: string) => table[k]!;
    // 비로그인: ChatGPT·Muse(/mcp)는 모든 호출에 로그인이 필요하고, PlayMCP 는 공개 조회 도구만 로그인 없이 된다(플랫폼 인증 방식 차이)
    expect(row('공개 매장 찾기 | 비로그인 | find_stores')).toEqual({ chatgpt: 'HTTP 401', muse: 'HTTP 401', play: 'ok' });
    for (const k of ['내 사업체 보기 | 비로그인 | workspace', '내 문의 보기 | 비로그인 | list_my_store_messages']) expect(row(k)).toEqual({ chatgpt: 'HTTP 401', muse: 'HTTP 401', play: 'HTTP 401' });
    // 로그인한 호출은 세 플랫폼 결과가 같다
    for (const [k, r] of Object.entries(table)) if (!k.includes('비로그인')) expect(new Set(Object.values(r)).size, k).toBe(1);
    const same = (k: string) => row(k).chatgpt;
    expect(same('취급상품 보기 | owner | list_listings')).toBe('ok');
    expect(same('취급상품 보기 | staff | list_listings')).toBe('ok');
    expect(same('취급상품 보기 | consumer | list_listings')).not.toBe('ok');
    expect(same('다른 매장 취급상품 | otherOwner | list_listings')).not.toBe('ok');
    expect(same('안내문 비공개 초안 | owner | save_content_draft')).toBe('ok');
    expect(same('안내문 비공개 초안 | staff | save_content_draft')).not.toBe('ok');
    expect(same('안내문 비공개 초안 | consumer | save_content_draft')).not.toBe('ok');
    expect(same('고객 문의 보기 | staff | list_customer_messages')).toBe('ok');
    expect(same('고객 문의 보기 | consumer | list_customer_messages')).not.toBe('ok');
    expect(same('다른 매장 고객 문의 | otherOwner | list_customer_messages')).not.toBe('ok');
    expect(same('매장 PC 보기 | owner | get_pc_connection')).toBe('ok');
    expect(same('매장 PC 보기 | consumer | get_pc_connection')).not.toBe('ok');
    expect(same('공개 매장 찾기 | consumer | find_stores')).toBe('ok');
    expect(same('내 문의 보기 | consumer | list_my_store_messages')).toBe('ok');
  });

  it('PC 동의(pc:use)를 빼고 연결하면 PC 도구만 막히고 나머지 업무는 그대로다', async () => {
    const noPc = ['openid', 'profile', ...MCP_SCOPES.filter((s) => s !== 'pc:use')].join(' ');
    const token = (await mcpClient(t, CALLBACK.chatgpt).connect(owner, noPc)).accessToken;
    const call = async (name: string, args: object) => {
      const r = await rpc('chatgpt', token, 'tools/call', { name, arguments: args });
      const res = r.body.result as { isError?: boolean; structuredContent?: { error?: { code?: string } } };
      return res.isError ? res.structuredContent?.error?.code : 'ok';
    };
    const pc = await call('get_pc_connection', { orgId: storeId });
    const listings = await call('list_listings', { orgId: storeId });
    out.withoutPcScope = { get_pc_connection: pc, list_listings: listings };
    expect(pc).toBe('SCOPE_REQUIRED');
    expect(listings).toBe('ok');
  });
});
