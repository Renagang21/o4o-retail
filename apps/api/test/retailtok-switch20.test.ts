import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { createTestApp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * retailtok PlayMCP 17 → 공통 20 전환·원복 격리 검증(o4o-management #45 8054587511, 개발 1).
 * 같은 DB·같은 인증 비밀값(시험 실행 공용 TEST_AUTH_SECRET)으로 서비스를 세 번 띄운다(새 Cloud Run 판과 같은 상황):
 *   ① 지금 운영(MCP_TOOLSET 없음, 17) → ② 전환(MCP_TOOLSET=unified, 20) → ③ 원복(다시 없음, 17).
 * ①에서 카카오 콘솔과 같은 방식(비밀값 클라이언트·콘솔 Scope, pc:use 없음)으로 받은 토큰이 ②·③에서도 그대로 쓰이는지,
 * 도구 정의·OAuth 메타데이터·공개 도구가 바뀌지 않는지, PC 3개의 동의·권한을 확인한다. 새 경로(/mcp/unified)는 만들지 않는다.
 */
const ORIGIN = 'http://localhost:5173';
const CALLBACK = 'https://playmcp.kakao.com/api/v1/applied-mcps/switch20/authorize/oauth:callback';
/** 지금 카카오 콘솔 Scope(playmcp-demo17 과 같음, pc:use 없음) */
const SCOPE17 = 'openid profile email offline_access retail:read retail:write ledger:write content:write';
const SCOPE20 = `${SCOPE17} pc:use`;
const password = randomBytes(18).toString('base64url');
const tag = randomUUID().slice(0, 6);
const accounts = { owner: `sw20-owner-${tag}@example.test`, consumer: `sw20-consumer-${tag}@example.test` };

type App = Awaited<ReturnType<typeof createTestApp>>;
const boot = (toolset?: 'unified') =>
  createTestApp({ env: { APP_SERVICE: 'retailtok', ...(toolset ? { MCP_TOOLSET: toolset } : {}) } });

async function connect(t: App, email: string, scope: string) {
  const login = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password } });
  expect(login.statusCode, login.body).toBe(200);
  const cookies = ([] as string[]).concat(login.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  const c = mcpClient(t, CALLBACK);
  const reg = await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/register', payload: {
    client_name: 'O4O Retail PlayMCP', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'client_secret_post',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] } });
  expect(reg.statusCode).toBe(201);
  const { client_id: clientId, client_secret: clientSecret } = JSON.parse(reg.body) as { client_id: string; client_secret: string };
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, scope, state: 'st',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  });
  const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${query}`, headers: { cookie: cookies } });
  expect(authz.statusCode).toBe(302);
  const back = await c.consent({ cookies } as Client, new URL(String(authz.headers.location)), true);
  const tok = await c.token({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: CALLBACK, client_id: clientId, client_secret: clientSecret, code_verifier: verifier });
  expect(tok.status).toBe(200);
  return { access: tok.body.access_token as string, refresh: tok.body.refresh_token as string, clientId, clientSecret };
}

async function rpc(t: App, token: string | null, method: string, params: object = {}) {
  const res = await t.app.inject({
    method: 'POST', url: '/mcp',
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
    payload: { jsonrpc: '2.0', id: 1, method, params },
  });
  return res;
}
async function call(t: App, token: string | null, name: string, args: object = {}) {
  const res = await rpc(t, token, 'tools/call', { name, arguments: args });
  expect(res.statusCode, `${name}: ${res.body}`).toBe(200);
  const body = JSON.parse(res.body) as { result?: { isError?: boolean; structuredContent?: any }; error?: { message: string } };
  const r = body.result;
  return { ok: !!r && !r.isError, data: r?.structuredContent ?? {}, code: (r?.structuredContent?.error?.code ?? (body.error ? 'RPC_ERROR' : undefined)) as string | undefined };
}
async function tools(t: App) {
  const res = await rpc(t, null, 'tools/list');
  expect(res.statusCode, res.body).toBe(200);
  return (JSON.parse(res.body).result.tools as { name: string }[]);
}
const hashOf = (list: object[]) => createHash('sha256').update(JSON.stringify(list)).digest('hex').slice(0, 16);
async function metadata(t: App) {
  const get = async (url: string) => {
    const r = await t.app.inject({ method: 'GET', url });
    return { status: r.statusCode, body: r.statusCode === 200 ? JSON.parse(r.body) : null };
  };
  const unauth = await t.app.inject({ method: 'POST', url: '/mcp', headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'workspace', arguments: {} } } });
  return {
    resource: await get('/.well-known/oauth-protected-resource/mcp'),
    authServer: await get('/.well-known/oauth-authorization-server'),
    unauth: { status: unauth.statusCode, wwwAuthenticate: unauth.headers['www-authenticate'] ?? null },
  };
}

const PC = ['get_pc_connection', 'request_pc_task', 'get_pc_task'];
let a17: App;
let seeded: Awaited<ReturnType<typeof seedRetailtokDemo>>;
let before: { list: { name: string }[]; meta: Awaited<ReturnType<typeof metadata>> };
const old: Record<'owner' | 'consumer', Awaited<ReturnType<typeof connect>>> = {} as never;
let store: string;

beforeAll(async () => {
  a17 = await boot();
  seeded = await seedRetailtokDemo(a17.app, a17.db, { accounts, password, origin: ORIGIN, slug: `retailtok-sw20-${tag}` });
  store = seeded.orgs.store;
  old.owner = await connect(a17, accounts.owner, SCOPE17);
  old.consumer = await connect(a17, accounts.consumer, SCOPE17);
  before = { list: await tools(a17), meta: await metadata(a17) };
}, 90_000);
afterAll(async () => { await a17?.app.close(); });

describe('① 지금 운영(설정 없음)', () => {
  it('17개, PC 도구 없음, 콘솔 Scope 토큰으로 업무 호출', async () => {
    expect(before.list).toHaveLength(17);
    expect(before.list.some((t) => PC.includes(t.name))).toBe(false);
    expect((await call(a17, old.owner.access, 'workspace')).ok).toBe(true);
    expect((await call(a17, old.owner.access, 'list_customer_messages', { orgId: store })).ok).toBe(true);
    expect((await call(a17, null, 'find_stores', { query: '시범' })).ok).toBe(true);
  });
});

describe('② 전환(MCP_TOOLSET=unified) → ③ 원복', () => {
  let a20: App;
  let fresh: Awaited<ReturnType<typeof connect>>;
  beforeAll(async () => { a20 = await boot('unified'); }, 60_000);
  afterAll(async () => { await a20?.app.close(); });

  it('20개 = 기존 17개 정의 그대로 + PC 3개(이름·설명·입력·출력·주석 동일)', async () => {
    const list = await tools(a20);
    expect(list).toHaveLength(20);
    expect(list.filter((t) => PC.includes(t.name)).map((t) => t.name).sort()).toEqual([...PC].sort());
    const same = list.filter((t) => !PC.includes(t.name));
    expect(hashOf(same)).toBe(hashOf(before.list));
  });

  it('OAuth: resource·인가 서버 메타데이터·401 안내가 전환 전과 같다', async () => {
    expect(await metadata(a20)).toEqual(before.meta);
    expect(before.meta.resource.status).toBe(200);
    expect(before.meta.resource.body.scopes_supported ?? before.meta.authServer.body.scopes_supported).toContain('pc:use');
  });

  it('전환 전에 받은 토큰(pc:use 없음)이 그대로 된다: 17개 업무 정상, PC 3개만 SCOPE_REQUIRED, 로그인 없는 공개 도구 정상', async () => {
    expect((await call(a20, old.owner.access, 'workspace')).ok).toBe(true);
    expect((await call(a20, old.owner.access, 'list_customer_messages', { orgId: store })).ok).toBe(true);
    expect((await call(a20, old.consumer.access, 'list_my_store_messages')).ok).toBe(true);
    expect((await call(a20, null, 'find_stores', { query: '시범' })).ok).toBe(true);
    for (const name of PC) {
      const args = name === 'get_pc_connection' ? { orgId: store } : name === 'request_pc_task' ? { orgId: store, requestId: randomUUID(), kind: 'files.list', input: { folder: 'x' } } : { orgId: store, id: randomUUID() };
      expect((await call(a20, old.owner.access, name, args)).code, name).toBe('SCOPE_REQUIRED');
    }
    // 새로 고침 토큰도 같은 비밀값·DB 에서 이어진다
    const c = mcpClient(a20, CALLBACK);
    const r = await c.token({ grant_type: 'refresh_token', refresh_token: old.owner.refresh, client_id: old.owner.clientId, client_secret: old.owner.clientSecret });
    expect(r.status).toBe(200);
    expect((await call(a20, r.body.access_token as string, 'workspace')).ok).toBe(true);
  });

  it('pc:use 를 더해 다시 동의하면 경영자는 PC 정상 경로(가상 아님·지정 PC 없음), 소비자는 역할로 거절', async () => {
    fresh = await connect(a20, accounts.owner, SCOPE20);
    const conn = await call(a20, fresh.access, 'get_pc_connection', { orgId: store });
    expect(conn.ok, JSON.stringify(conn.data)).toBe(true);
    expect(conn.data.virtual).toBeUndefined();
    expect(conn.data.designated).toBeNull();
    const consumer = await connect(a20, accounts.consumer, SCOPE20);
    expect((await call(a20, consumer.access, 'get_pc_connection', { orgId: store })).code).toBe('FORBIDDEN');
  });

  it('③ 원복(설정 지움): 다시 17개·정의 그대로, 전환 중 받은 토큰도 17개 업무에 쓰인다', async () => {
    const a17b = await boot();
    try {
      const list = await tools(a17b);
      expect(hashOf(list)).toBe(hashOf(before.list));
      expect(await metadata(a17b)).toEqual(before.meta);
      expect((await call(a17b, fresh.access, 'workspace')).ok).toBe(true);
      expect((await call(a17b, old.owner.access, 'list_customer_messages', { orgId: store })).ok).toBe(true);
      expect((await call(a17b, fresh.access, 'get_pc_connection', { orgId: store })).ok).toBe(false);
    } finally {
      await a17b.app.close();
    }
  });
});
