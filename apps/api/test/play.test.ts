import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  });
});

describe('PlayMCP 지연 인증·토큰', () => {
  it('로그인 없이: 도구 목록과 공개 도구는 되고, 회원 도구 호출은 401 로 로그인을 요청한다', async () => {
    const list = await play(null, 'tools/list');
    expect(list.status).toBe(200);
    const names = list.body.result.tools.map((x: { name: string }) => x.name);
    expect(names).toEqual(expect.arrayContaining(['workspace', 'list_listings', 'create_order_draft', 'prepare_trade_document', 'find_stores']));
    // ChatGPT 와 달리 PC 도구·협업 도구는 PlayMCP 묶음에 없다
    expect(names).not.toContain('request_pc_task');
    expect(names).not.toContain('apply_recruitment');

    const denied = await play(null, 'tools/call', { name: 'workspace', arguments: {} });
    expect(denied.status).toBe(401);
    expect(String(denied.headers['www-authenticate'])).toContain('resource_metadata=');
    expect(result(await play(null, 'tools/call', { name: 'find_stores', arguments: { query: '시범' } })).isError).toBeFalsy();
  });

  it('resource 없이 받은 PlayMCP 토큰으로 회원 도구를 쓴다. 대표 주소 /mcp 는 그 토큰을 받지 않는다', async () => {
    const { accessToken, clientId, c } = await connectWithoutResource(owner, PLAY_CALLBACK, true);
    expect(accessToken.split('.').length).not.toBe(3);

    const ws = result(await play(accessToken, 'tools/call', { name: 'workspace', arguments: {} }));
    expect(ws.isError).toBeFalsy();
    expect(ws.structuredContent!.defaultOrgs).toMatchObject({ store: storeId });
    const listings = result(await play(accessToken, 'tools/call', { name: 'list_listings', arguments: { orgId: storeId } }));
    expect(listings.isError).toBeFalsy();
    // retailtok 이 없는 시험 환경에서도 같은 처리(대표 주소 /mcp/play)
    expect((await c.rpc(accessToken, 'tools/list')).status).toBe(401);

    // 다른 사업체는 권한 오류(사업체 범위 확인은 /mcp 와 같다)
    const other = result(await play(accessToken, 'tools/call', { name: 'list_listings', arguments: { orgId: '00000000-0000-4000-8000-000000000000' } }));
    expect(other.isError).toBe(true);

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
