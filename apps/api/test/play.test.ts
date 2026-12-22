import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { outcomeOf } from '../src/mcp.js';
import { aiChannelOf } from '../src/mcp/channel.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 카카오 PlayMCP 연결(K1·K3·지연 인증). 카카오는 인가·토큰 요청에 resource 를 넣지 않는다.
 * 그 토큰(audience 없는 불투명 토큰)은 PlayMCP 연결 주소에서만, PlayMCP 콜백 클라이언트의 것만 받는다.
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let owner: Client;
let storeId: string;
const PLAY_CALLBACK = 'https://playmcp.kakao.com/api/v1/applied-mcps/test-mcp/authorize/oauth:callback';
const SCOPE = 'openid profile retail:read retail:write';

beforeAll(async () => {
  t = await createTestApp();
  const admin = await signUp(t, 'play-admin');
  await makeAdmin(t, admin);
  owner = await signUp(t, 'play-owner');
  storeId = await activeOrg(admin, owner, 'store', '시범 매장');
});
afterAll(async () => {
  await t.app.close();
});

/** 카카오와 같은 흐름: resource 없이 인가 → 동의 → 토큰. secret: 카카오 콘솔에 넣는 비밀값 있는 클라이언트(K4) */
async function connectWithoutResource(user: Client, redirect: string, secret = false) {
  const c = mcpClient(t, redirect);
  const reg = secret
    ? await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/register', payload: {
        redirect_uris: [redirect], token_endpoint_auth_method: 'client_secret_post', grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'], client_name: 'O4O Retail PlayMCP' } })
    : await c.register([redirect]);
  expect(reg.statusCode).toBe(201);
  const clientId = JSON.parse(reg.body).client_id as string;
  const clientSecret = JSON.parse(reg.body).client_secret as string | undefined;
  if (secret) expect(clientSecret).toBeTruthy();
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: redirect, scope: SCOPE, state: 'st',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  });
  const res = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${query}`, headers: { cookie: user.cookies } });
  expect(res.statusCode).toBe(302);
  const back = await c.consent(user, new URL(String(res.headers.location)), true);
  const tok = await c.token({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: redirect, client_id: clientId, code_verifier: verifier, ...(clientSecret ? { client_secret: clientSecret } : {}) });
  expect(tok.status).toBe(200);
  return { clientId, accessToken: tok.body.access_token as string, c };
}

async function play(token: string | null, method: string, params: object = {}, url = '/mcp/play') {
  const res = await t.app.inject({
    method: 'POST', url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
    payload: { jsonrpc: '2.0', id: 1, method, params },
  });
  return { status: res.statusCode, headers: res.headers, body: res.body ? JSON.parse(res.body) : null };
}
const result = (r: Awaited<ReturnType<typeof play>>) => {
  expect(r.status).toBe(200);
  const out = r.body.result as { isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, any> };
  expect(out.content[0]!.text.length).toBeLessThan(24000);
  return out;
};

describe('PlayMCP 연결 종류', () => {
  it('콜백이 모두 PlayMCP 이면 play, ChatGPT 콜백이 섞이면 chatgpt, 그 밖은 general', () => {
    expect(aiChannelOf({ clientId: 'x', redirectUris: [PLAY_CALLBACK] })).toBe('play');
    expect(aiChannelOf({ clientId: 'x', redirectUris: [PLAY_CALLBACK, 'https://ai.example.test/cb'] })).toBe('general');
    expect(aiChannelOf({ clientId: 'x', redirectUris: [PLAY_CALLBACK, 'https://chatgpt.com/connector_platform_oauth_redirect'] })).toBe('chatgpt');
    expect(aiChannelOf({ clientId: 'x', redirectUris: ['http://playmcp.kakao.com/api/v1/applied-mcps/a/authorize/oauth:callback'] })).toBe('general');
    // 콘솔 임시 등록용 클라이언트(mcpId 를 받기 전 임시 콜백)도 처음부터 play (PLAYMCP-SUBMISSION-V1 5-1)
    expect(aiChannelOf({ clientId: 'x', redirectUris: ['https://playmcp.kakao.com/api/v1/applied-mcps/pending/authorize/oauth:callback'] })).toBe('play');
  });
});

describe('PlayMCP 지연 인증·토큰', () => {
  it('로그인 없이: 도구 목록과 공개 도구는 되고, 회원 도구 호출은 401 로 로그인을 요청한다', async () => {
    const list = await play(null, 'tools/list');
    expect(list.status).toBe(200);
    const names = list.body.result.tools.map((x: { name: string }) => x.name);
    expect(names).toEqual(expect.arrayContaining(['workspace', 'list_listings', 'create_order_draft', 'prepare_trade_document', 'find_stores',
      'send_store_message', 'list_my_store_messages', 'list_customer_messages', 'reply_customer_message']));
    // 합의한 전체: 공개 3 + 소비자 문의 2 + workspace + 매장 11 = 17 (카카오 한도 20)
    expect(names.length).toBe(17);
    // ChatGPT 와 달리 PC 도구·협업 도구는 PlayMCP 묶음에 없다
    expect(names).not.toContain('request_pc_task');
    expect(names).not.toContain('apply_recruitment');

    const denied = await play(null, 'tools/call', { name: 'workspace', arguments: {} });
    expect(denied.status).toBe(401);
    expect(String(denied.headers['www-authenticate'])).toContain('resource_metadata=');
    expect(result(await play(null, 'tools/call', { name: 'find_stores', arguments: { query: '시범' } })).isError).toBeFalsy();
    // 입력이 틀리면 ChatGPT 안내가 아닌 PlayMCP 안내를 낸다
    const bad = result(await play(null, 'tools/call', { name: 'find_stores', arguments: {} }));
    expect(bad.structuredContent?.error).toMatchObject({ code: 'INVALID_TOOL_INPUT' });
    expect(bad.structuredContent?.error.nextAction).not.toContain('ChatGPT');
  });

  it('resource 없이 받은 PlayMCP 토큰으로 회원 도구를 쓴다. 대표 주소 /mcp 는 그 토큰을 받지 않는다', async () => {
    const { accessToken, clientId, c } = await connectWithoutResource(owner, PLAY_CALLBACK, true);
    expect(accessToken.split('.').length).not.toBe(3);

    const ws = result(await play(accessToken, 'tools/call', { name: 'workspace', arguments: {} }));
    expect(ws.isError).toBeFalsy();
    // 지연 인증을 끈 PlayMCP(AI 채팅)는 처음부터 토큰과 함께 목록·공개 도구를 부른다
    const listed = await play(accessToken, 'tools/list');
    expect(listed.status).toBe(200);
    expect(listed.body.result.tools.length).toBe(17);
    expect(result(await play(accessToken, 'tools/call', { name: 'find_stores', arguments: { query: '시범' } })).isError).toBeFalsy();
    expect(ws.structuredContent!.defaultOrgs).toMatchObject({ store: storeId });
    const listings = result(await play(accessToken, 'tools/call', { name: 'list_listings', arguments: { orgId: storeId } }));
    expect(listings.isError).toBeFalsy();
    // retailtok 이 없는 시험 환경에서도 같은 처리(대표 주소 /mcp/play)
    expect((await c.rpc(accessToken, 'tools/list')).status).toBe(401);

    // 다른 사업체는 권한 오류(사업체 범위 확인은 /mcp 와 같다)
    const other = result(await play(accessToken, 'tools/call', { name: 'list_listings', arguments: { orgId: '00000000-0000-4000-8000-000000000000' } }));
    expect(other.isError).toBe(true);

    // 이 묶음에 없는 도구(옛 목록·다른 묶음의 PC 도구)는 서버 오류·재시도 안내가 아니라 입력 오류로 돌려준다
    const unknown = result(await play(accessToken, 'tools/call', { name: 'request_pc_task', arguments: { orgId: storeId } }));
    expect(unknown.isError).toBe(true);
    expect(unknown.structuredContent?.error).toMatchObject({ code: 'INVALID_TOOL_INPUT', message: '이 연결에 없는 도구입니다.' });
    expect(outcomeOf(unknown)).toEqual({ ok: false, code: 'INVALID_TOOL_INPUT', kind: 'request' });

    // 연결을 해제하면 다음 호출부터 401
    await c.revokeConsent(owner, clientId);
    expect((await play(accessToken, 'tools/call', { name: 'workspace', arguments: {} })).status).toBe(401);
  });

  it('PlayMCP 가 아닌 클라이언트의 resource 없는 토큰, 틀린 토큰은 401. /mcp 용 JWT 는 받는다', async () => {
    const general = await connectWithoutResource(owner, 'https://ai.example.test/callback');
    expect((await play(general.accessToken, 'tools/call', { name: 'workspace', arguments: {} })).status).toBe(401);
    expect((await play('not-a-real-token', 'tools/list')).status).toBe(401);

    const jwt = await mcpClient(t).connect(owner, SCOPE);
    expect(result(await play(jwt.accessToken, 'tools/call', { name: 'workspace', arguments: {} })).isError).toBeFalsy();
  });
});

describe('PlayMCP 문의 도구(소비자 ↔ 매장)', () => {
  it('소비자가 매장에 묻고, 매장이 PlayMCP 로 확인·답하면 소비자가 답을 본다', async () => {
    const slugName = 'play-demo-store';
    expect((await owner.request('POST', '/api/org/site', { org: storeId, body: { slug: slugName, title: '시범 매장 홈페이지', enabled: true } })).status).toBe(200);
    const consumer = await signUp(t, 'play-consumer');
    const c = await connectWithoutResource(consumer, PLAY_CALLBACK);
    const o = await connectWithoutResource(owner, PLAY_CALLBACK, true);
    const call = async (token: string, name: string, args: object) => result(await play(token, 'tools/call', { name, arguments: args }));

    // 로그인 없이는 401
    expect((await play(null, 'tools/call', { name: 'send_store_message', arguments: { storeSlug: slugName, body: '내일 문 여나요?' } })).status).toBe(401);
    const sent = await call(c.accessToken, 'send_store_message', { storeSlug: slugName, body: '내일 문 여나요?' });
    expect(sent.isError).toBeFalsy();
    // 긴 숫자(계좌·전화 꼴)는 거절
    const bad = await call(c.accessToken, 'send_store_message', { storeSlug: slugName, body: '010-1234-5678 로 연락 주세요' });
    expect(bad.isError).toBe(true);
    expect(bad.structuredContent!.error.code).toBe('SENSITIVE_NUMBER');

    const open = await call(o.accessToken, 'list_customer_messages', { orgId: storeId, open: true });
    const items = open.structuredContent!.items as { id: string; body: string }[];
    expect(items.map((x) => x.body)).toContain('내일 문 여나요?');
    // 고객 식별 정보는 넘기지 않는다
    expect(JSON.stringify(open.structuredContent)).not.toContain(consumer.email);
    const msg = items.find((x) => x.body === '내일 문 여나요?')!;
    expect((await call(o.accessToken, 'reply_customer_message', { orgId: storeId, messageId: msg.id, reply: '네, 10시에 엽니다.' })).isError).toBeFalsy();
    // 같은 문의에 매장은 여러 번 답할 수 있다(대화방). 고객에게는 마지막 답과 주고받은 글이 보인다
    expect((await call(o.accessToken, 'reply_customer_message', { orgId: storeId, messageId: msg.id, reply: '주차도 됩니다.' })).isError).toBeFalsy();

    const mine = await call(c.accessToken, 'list_my_store_messages', {});
    expect(mine.structuredContent!.items).toContainEqual(expect.objectContaining({ body: '내일 문 여나요?', reply: '주차도 됩니다.', storeReplied: true, store: { name: '시범 매장', slug: slugName } }));
    // 사업체가 없는 소비자는 매장 도구를 쓸 수 없다
    expect((await call(c.accessToken, 'list_customer_messages', { orgId: storeId })).isError).toBe(true);
  });
});
