import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { instructionsFor, mcpToolCatalog, toolsetOf } from '../src/mcp.js';
import { AI_FILES_MAX, AI_PC_TASKS, AI_ROWS_MAX, aiResult, maskPii } from '../src/mcp/tools/pc-common.js';
import { brandFor } from '../src/mcp/define.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 공통 MCP 20개(대표자 결정 2026-12-19): 외부 AI 연결(ChatGPT·Claude 등 일반·PlayMCP)은 모두 공통 17개 + PC 3개.
 * 채널마다 도구 정의·이름·입출력·권한·업무 함수·AI 안내문이 같고, 인증·연결 주소만 다르다.
 * 전환 스위치(MCP_TOOLSET=unified) 뒤에 있으며, 기본값(설정 없음)은 지금 운영 그대로(ChatGPT 55·일반 62·PlayMCP 17).
 */
const COMMON_20 = [
  'workspace', 'get_today_tasks', 'search_products', 'list_listings', 'add_listings', 'update_listing_price', 'list_orders',
  'create_order_draft', 'prepare_trade_document', 'save_content_draft', 'list_customer_messages', 'reply_customer_message',
  'find_stores', 'get_store_homepage', 'search_public_products', 'send_store_message', 'list_my_store_messages',
  'get_pc_connection', 'request_pc_task', 'get_pc_task',
].sort();
const CHANNELS = ['chatgpt', 'general', 'play'] as const;
const CHATGPT = 'https://chatgpt.com/connector_platform_oauth_redirect';
const PLAY = 'https://playmcp.kakao.com/api/v1/applied-mcps/unified-test/authorize/oauth:callback';
const SCOPE = ['openid', 'profile', ...MCP_SCOPES].join(' ');

describe('공통 20개 정의(전환 스위치 뒤)', () => {
  it('모든 채널이 같은 20개 정의·같은 AI 안내문을 받는다(카카오 20개 한도 안)', () => {
    const shape = (ch: (typeof CHANNELS)[number]) => JSON.stringify(mcpToolCatalog(ch, 'unified'));
    expect(mcpToolCatalog('play', 'unified').map((t) => t.name).sort()).toEqual(COMMON_20);
    expect(COMMON_20.length).toBeLessThanOrEqual(20);
    for (const ch of CHANNELS) {
      expect(toolsetOf(ch, 'unified')).toBe('unified');
      expect(shape(ch)).toBe(shape('play'));
      expect(instructionsFor(ch, 'unified')).toBe(instructionsFor('play', 'unified'));
    }
    // PC 안내는 공통 PC 도구 이름만 쓴다(옛 PC 도구 이름이 섞이지 않는다)
    const text = instructionsFor('play', 'unified') + mcpToolCatalog('play', 'unified').map((t) => t.description).join('\n');
    for (const old of ['run_pc_procedure', 'get_pc_run']) expect(text).not.toContain(old);
  });

  it('기본값(설정 없음)은 지금 운영 그대로: ChatGPT 55·일반 62·PlayMCP 17', () => {
    expect(mcpToolCatalog('chatgpt').length).toBe(55);
    expect(mcpToolCatalog('general').length).toBe(62);
    expect(mcpToolCatalog('play').length).toBe(17);
    for (const ch of CHANNELS) expect(toolsetOf(ch)).toBe(ch === 'play' ? 'common' : 'legacy');
  });

  it('retailtok 은 서비스 이름만 다르고 도구 구성은 같다', () => {
    const tok = brandFor('retailtok');
    const tools = mcpToolCatalog('play', 'unified');
    expect(tools.map((t) => tok(t.name))).toEqual(tools.map((t) => t.name));
    expect(tok(instructionsFor('play', 'unified')).length).toBeGreaterThan(0);
  });
});

/**
 * 55·62개 → 공통 20개 전환 때 빠지는 업무와 웹 대체 경로(o4o-management #45 12:06 후속, 업무 대체표).
 * 도구를 더하지 않는다. 빠지는 업무는 웹 화면(업무공간 메뉴 id 또는 My Home 주소)에서 한다.
 * 도구가 늘거나 줄면 이 표와 _mcp-instructions.md 「공통 PC」의 웹 안내를 함께 고친다.
 */
const WEB_FALLBACK: Record<string, string> = {
  get_order: 'orders', update_order_draft: 'orders', search_supply_offers: 'orders', get_order_analysis: 'orders',
  add_listing: 'products', match_products: 'excel', request_products: 'excel', submit_product_info: 'excel',
  list_trade_documents: 'ledger', get_trade_document: 'ledger', get_trade_stats: 'ledger', get_store_sales: 'sales',
  list_contents: 'contents', get_content: 'contents', list_supplier_contents: 'contents-shared',
  get_site_kit: 'channel-site', save_site_draft: 'channel-site', list_store_channels: 'channels',
  get_product_guide: 'products', save_product_guide: 'products',
  list_consult_requests: 'channel-calls', complete_consult_request: 'channel-calls',
  list_recruitments: 'recruitments', apply_recruitment: 'recruitments',
  list_cooperative_notices: 'coops', list_my_cooperatives: 'coops',
  check_supplier_products: 'offers', submit_supplier_products: 'offers', update_supplier_offers: 'offers', list_supplier_offers: 'offers',
  list_supplier_orders: 'supplier-orders', get_supplier_order: 'supplier-orders', get_supplier_order_analysis: 'supplier-orders',
  list_recruitment_applications: 'supplier-recruitments', decide_recruitment_application: 'supplier-recruitments',
  list_my_supply_proposals: 'supply-proposals',
  list_coop_members: 'coop-members', list_coop_notices: 'coop-notices', list_coop_supply_proposals: 'coop-proposals', get_coop_order_summary: 'coop-orders',
  get_work_summary: 'assistant', get_org_profile: 'profile', get_work_guide: 'assistant',
  run_pc_procedure: 'pc', get_pc_run: 'pc',
  submit_improvement_request: '/my/support', list_improvement_requests: '/my/support',
};

describe('55·62개에서 공통 20개로 바꿀 때 빠지는 업무(웹 대체 경로)', () => {
  const web = (f: string) => readFileSync(new URL(`../../web/src/${f}`, import.meta.url), 'utf8');
  it('빠지는 도구마다 웹 화면이 있고, 표가 실제로 빠지는 도구와 같다', () => {
    const dropped = (ch: 'chatgpt' | 'general') => mcpToolCatalog(ch).map((t) => t.name).filter((n) => !COMMON_20.includes(n));
    expect(dropped('general').sort()).toEqual(Object.keys(WEB_FALLBACK).sort());
    for (const n of dropped('chatgpt')) expect(WEB_FALLBACK[n], n).toBeDefined();
    const menu = web('shell/workspaceMenu.tsx');
    const my = web('pages/MyNavigation.tsx');
    for (const [name, to] of Object.entries(WEB_FALLBACK)) {
      expect(to.startsWith('/') ? my.includes(`path: '${to}'`) : menu.includes(`id: '${to}'`), `${name} → ${to}`).toBe(true);
    }
  });

  it('공통 20개 안내만 웹 화면 안내를 더하고, PlayMCP 17개·기존 55·62개 안내는 그대로다', () => {
    const line = '이 연결에 도구가 없는 업무는';
    for (const ch of CHANNELS) expect(instructionsFor(ch, 'unified')).toContain(line);
    expect(instructionsFor('play')).not.toContain(line);
    expect(instructionsFor('chatgpt')).not.toContain(line);
    expect(instructionsFor('general')).not.toContain(line);
    const text = instructionsFor('play', 'unified');
    for (const w of ['초안 다시 보기', '거래장', '공급자 업무', '협업체', '매장 홈페이지', 'screenUrl', 'get_today_tasks']) expect(text).toContain(w);
    // 번호가 비지 않는다(내보낼 때 다시 매김)
    const nums = [...text.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
    expect(nums).toEqual(nums.map((_, i) => i + 1));
  });
});

describe('공통 20개 실제 호출(MCP_TOOLSET=unified)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let owner: Client;
  let storeId: string;
  const tokens: Record<string, string> = {};

  async function rpc(url: string, token: string, method: string, params: object = {}) {
    const res = await t.app.inject({
      method: 'POST', url,
      headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
      payload: { jsonrpc: '2.0', id: 1, method, params },
    });
    expect(res.statusCode).toBe(200);
    return JSON.parse(res.body);
  }
  async function call(ch: 'chatgpt' | 'play', name: string, args: object = {}) {
    const body = await rpc(ch === 'play' ? '/mcp/play' : '/mcp', tokens[ch]!, 'tools/call', { name, arguments: args });
    const out = body.result as { isError?: boolean; structuredContent?: Record<string, any> };
    return { ok: !out.isError, data: out.structuredContent ?? {}, code: out.structuredContent?.error?.code as string | undefined };
  }

  beforeAll(async () => {
    t = await createTestApp({ env: { MCP_TOOLSET: 'unified' } });
    const admin = await signUp(t, 'u20-admin');
    await makeAdmin(t, admin);
    owner = await signUp(t, 'u20-owner');
    storeId = await activeOrg(admin, owner, 'store', '공통 20 시험 매장');
    tokens.chatgpt = (await mcpClient(t, CHATGPT).connect(owner, SCOPE)).accessToken;
    tokens.play = (await mcpClient(t, PLAY).connect(owner, SCOPE)).accessToken;
  });
  afterAll(async () => {
    await t.app.close();
  });

  it('ChatGPT(/mcp)와 PlayMCP(/mcp/play)가 같은 20개 목록과 같은 안내문을 받는다', async () => {
    const chatgpt = await rpc('/mcp', tokens.chatgpt!, 'tools/list');
    const play = await rpc('/mcp/play', tokens.play!, 'tools/list');
    expect(chatgpt.result.tools.map((x: { name: string }) => x.name).sort()).toEqual(COMMON_20);
    expect(JSON.stringify(chatgpt.result.tools)).toBe(JSON.stringify(play.result.tools));
    const init = (url: string, token: string) => rpc(url, token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    expect((await init('/mcp', tokens.chatgpt!)).result.instructions).toBe((await init('/mcp/play', tokens.play!)).result.instructions);
  });

  it('ChatGPT 연결도 pc:use 동의로 PC 도구를 쓴다: 정해진 업무·칸만, 저장된 절차, 결과 보기', async () => {
    const conn = await call('chatgpt', 'get_pc_connection', { orgId: storeId });
    expect(conn.ok && conn.data.designated).toBeNull();
    expect(conn.data.screenUrl).toContain('pc');
    expect((conn.data.tasks as { kind: string }[]).map((x) => x.kind)).toEqual([...AI_PC_TASKS]);
    // kind 와 procedureId 는 하나만
    expect((await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID() })).code).toBe('PC_REQUEST_INVALID');
    expect((await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'files.list', procedureId: randomUUID() })).code).toBe('PC_REQUEST_INVALID');
    // 고정 목록 밖 업무·자유 입력 객체·업무에 없는 칸은 입력 오류
    expect((await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'system.info' })).code).toBe('INVALID_TOOL_INPUT');
    expect((await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'files.list', input: { folder: '거래처' } })).ok).toBe(false);
    expect((await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'excel.read', folder: '거래처', file: 'a.csv', maxRows: 500 })).code).toBe('INVALID_TOOL_INPUT');
    // PC 프로그램이 읽지 못하는 xls 는 고를 수 없다
    expect((await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'files.list', folder: '거래처', extension: 'xls' })).code).toBe('INVALID_TOOL_INPUT');
    expect((await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'files.list', folder: '거래처' })).code).toBe('PC_NOT_DESIGNATED');

    const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org: storeId });
    const pair = await t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code: code.body.code, name: '공통 20 시험 PC', platform: 'windows', agentVersion: '0.4.0' } });
    expect(pair.statusCode).toBe(200);
    const agentAuth = { authorization: `Bearer ${pair.json().credential}` };
    const heartbeat = async () => (await t.app.inject({ method: 'POST', url: '/api/pc-agent/heartbeat', headers: agentAuth, payload: { agentVersion: '0.4.0', folders: ['거래처'] } })).json().job as { id: string; input: Record<string, unknown> } | null;
    const finish = (id: string, result: object) => t.app.inject({ method: 'POST', url: `/api/pc-agent/jobs/${id}/result`, headers: agentAuth, payload: { status: 'completed', result } });
    expect(await heartbeat()).toBeNull();
    // 업무에 없는 칸(웹 주소를 파일 목록에)은 업무별 규칙에서 거절
    expect((await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'files.list', folder: '거래처', url: 'https://example.com/' })).ok).toBe(false);

    // 파일 목록: 엑셀·CSV 이름·수정일만, 최근 20개
    const list = await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'files.list', folder: '거래처' });
    expect(list.ok && list.data).toMatchObject({ type: 'task', kind: 'files.list', status: 'queued' });
    const lj = (await heartbeat())!;
    const files = [
      { name: '메모.docx', size: 10, modifiedAt: '2026-12-19T00:00:00Z' },
      // xls 는 PC 프로그램이 읽지 못해 빼고, txt(CSV) 는 읽으므로 넣는다
      { name: '옛양식.xls', size: 10, modifiedAt: '2026-12-19T00:00:00Z' },
      { name: '매출.txt', size: 10, modifiedAt: '2026-12-19T01:00:00Z' },
      ...Array.from({ length: 30 }, (_, i) => ({ name: `발주${i}.xlsx`, size: 100, modifiedAt: `2026-12-${String(18 - (i % 9)).padStart(2, '0')}T00:00:00Z` }))];
    expect((await finish(lj.id, { folder: '거래처', files, total: files.length })).statusCode).toBe(200);
    const listed = await call('chatgpt', 'get_pc_task', { orgId: storeId, id: list.data.id });
    expect(listed.data.result).toMatchObject({ total: 31, onlySpreadsheets: true });
    expect(listed.data.result.files).toHaveLength(AI_FILES_MAX);
    expect(JSON.stringify(listed.data.result)).not.toMatch(/메모\.docx|옛양식\.xls|"size"/);
    expect(listed.data.result.files.map((f: { name: string }) => f.name)).toContain('매출.txt');

    // 엑셀: 최대 100행(기본), 개인정보 모양은 가림
    const read = await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'excel.read', folder: '거래처', file: '발주0.xlsx' });
    const rj = (await heartbeat())!;
    expect(rj.input).toMatchObject({ maxRows: AI_ROWS_MAX });
    const rows = Array.from({ length: 150 }, (_, i) => [`상품${i}`, String(i), '010-1234-5678', 'kim@example.test']);
    await finish(rj.id, { file: '발주0.xlsx', header: ['상품명', '수량', '연락처', '메일'], rows, totalRows: 150, truncated: false });
    const table = (await call('chatgpt', 'get_pc_task', { orgId: storeId, id: read.data.id, type: 'task' })).data.result;
    expect(table.rows).toHaveLength(AI_ROWS_MAX);
    expect(table).toMatchObject({ truncated: true, totalRows: 150, personalInfoMasked: true });
    expect(table.rows[0]).toEqual(['상품0', '0', '[가림]', '[가림]']);
    // 웹 화면은 PC 결과 그대로(바뀌지 않음)
    expect((await owner.request('GET', `/api/org/pc/jobs/${read.data.id}`, { org: storeId })).body.result.rows[0][2]).toBe('010-1234-5678');

    // 위험 업무는 사람 확인 대기로만 남는다
    const web = await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'web.open', url: 'https://example.com/' });
    expect(web.ok && web.data).toMatchObject({ type: 'task', status: 'waiting_for_user' });
    const got = await call('chatgpt', 'get_pc_task', { orgId: storeId, id: web.data.id });
    expect(got.ok && got.data).toMatchObject({ type: 'task', status: 'waiting_for_user' });

    // 저장된 절차: 같은 도구로 요청하고(procedureId 만), 같은 결과 도구로 본다(PlayMCP 에서도 같다)
    const saved = await owner.request('POST', '/api/org/pc/procedures', { org: storeId, body: { name: '공통 20 PC 정보', steps: [{ kind: 'system.info' }] } });
    expect(saved.status).toBe(200);
    expect((await call('play', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), procedureId: saved.body.id, folder: '거래처' })).code).toBe('PC_REQUEST_INVALID');
    const run = await call('play', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), procedureId: saved.body.id });
    expect(run.ok && run.data).toMatchObject({ type: 'procedure', stepCount: 1 });
    const sj = (await heartbeat())!;
    await finish(sj.id, { agentVersion: '0.4.0', platform: 'windows', osRelease: '10.0.1', arch: 'x64', node: 'v22', folders: ['거래처'], tasks: [] });
    const seen = await call('chatgpt', 'get_pc_task', { orgId: storeId, id: run.data.id });
    expect(seen.ok && seen.data).toMatchObject({ type: 'procedure', id: run.data.id, status: 'completed' });
    expect(seen.data.steps[0].result).toEqual({ agentVersion: '0.4.0', platform: 'windows', folders: ['거래처'] });
    expect((await call('chatgpt', 'get_pc_task', { orgId: storeId, id: run.data.id, type: 'task' })).ok).toBe(false);
    expect((await call('chatgpt', 'get_pc_task', { orgId: storeId, id: randomUUID() })).ok).toBe(false);
  });

  it('PC 동의(pc:use)는 따로: 빼고 연결하면 PC 도구만 막히고 나머지는 그대로', async () => {
    const noPc = (await mcpClient(t, CHATGPT).connect(owner, ['openid', 'profile', ...MCP_SCOPES.filter((x) => x !== 'pc:use')].join(' '))).accessToken;
    const body = await rpc('/mcp', noPc, 'tools/call', { name: 'get_pc_connection', arguments: { orgId: storeId } });
    expect(body.result.structuredContent.error.code).toBe('SCOPE_REQUIRED');
    const ws = await rpc('/mcp', noPc, 'tools/call', { name: 'workspace', arguments: {} });
    expect(ws.result.isError).toBeFalsy();
  });
});

describe('외부 AI 결과 줄이기(aiResult)', () => {
  it('개인정보 모양을 가리고 업무별로 필요한 칸만 남긴다', () => {
    expect(maskPii('주민 900101-1234567 카드 1234-5678-9012-3456 전화 02-123-4567 메일 a.b@shop.co.kr 수량 12')).toBe('주민 [가림] 카드 [가림] 전화 [가림] 메일 [가림] 수량 12');
    expect(maskPii('8801234567893')).toBe('8801234567893'); // 바코드는 그대로
    expect(maskPii(15000)).toBe(15000);
    expect(aiResult('web.open', { opened: 'https://example.com' })).toEqual({ opened: 'https://example.com' });
    expect(aiResult('unknown.kind', { a: 1 })).toBeNull();
  });
});
