import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { instructionsFor, mcpToolCatalog, toolsetOf } from '../src/mcp.js';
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

  it('ChatGPT 연결도 pc:use 동의로 PC 도구를 쓴다: 한 업무·저장된 절차 요청, 결과 보기', async () => {
    const conn = await call('chatgpt', 'get_pc_connection', { orgId: storeId });
    expect(conn.ok && conn.data.designated).toBeNull();
    expect(conn.data.screenUrl).toContain('pc');
    // kind 와 procedureId 는 하나만
    expect((await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID() })).code).toBe('PC_REQUEST_INVALID');
    expect((await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'system.info', procedureId: randomUUID() })).code).toBe('PC_REQUEST_INVALID');
    expect((await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'system.info' })).code).toBe('PC_NOT_DESIGNATED');

    const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org: storeId });
    const pair = await t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code: code.body.code, name: '공통 20 시험 PC', platform: 'windows', agentVersion: '0.4.0' } });
    expect(pair.statusCode).toBe(200);

    // 위험 업무는 사람 확인 대기로만 남는다
    const web = await call('chatgpt', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'web.open', input: { url: 'https://example.com/' } });
    expect(web.ok && web.data).toMatchObject({ type: 'task', status: 'waiting_for_user' });
    const got = await call('chatgpt', 'get_pc_task', { orgId: storeId, id: web.data.id });
    expect(got.ok && got.data).toMatchObject({ type: 'task', status: 'waiting_for_user' });

    // 저장된 절차: 같은 도구로 요청하고, 같은 결과 도구로 본다(PlayMCP 에서도 같다)
    const saved = await owner.request('POST', '/api/org/pc/procedures', { org: storeId, body: { name: '공통 20 PC 정보', steps: [{ kind: 'system.info' }] } });
    expect(saved.status).toBe(200);
    const run = await call('play', 'request_pc_task', { orgId: storeId, requestId: randomUUID(), procedureId: saved.body.id });
    expect(run.ok && run.data).toMatchObject({ type: 'procedure', stepCount: 1 });
    const seen = await call('chatgpt', 'get_pc_task', { orgId: storeId, id: run.data.id });
    expect(seen.ok && seen.data).toMatchObject({ type: 'procedure', id: run.data.id });
    expect((await call('chatgpt', 'get_pc_task', { orgId: storeId, id: run.data.id, type: 'task' })).ok).toBe(false);
    expect((await call('chatgpt', 'get_pc_task', { orgId: storeId, id: randomUUID() })).ok).toBe(false);
  });
});
