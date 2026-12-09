import { createHash, randomBytes } from 'node:crypto';
import { like, or } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { requestLimits } from '../src/db/schema/index.js';
import { applyOverrides, LIMIT_RULES } from '../src/http/rate-limit.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 외부 AI 요청 제한 수용시험 (WO-O4O-RETAIL-MCP-RATE-LIMIT-AND-DEPLOY-READINESS-V1).
 * 시험 요청은 모두 같은 IP(127.0.0.1)에서 온다 — ChatGPT 처럼 여러 사용자가 한 서버 IP 를 함께 쓰는 상황.
 */

const ENV = {
  RATE_LIMITS: 'on',
  RATE_LIMIT_OVERRIDES: 'mcp-connection=5,mcp-user=8,mcp-bad-token=3,mcp-unauth=6,mcp-instance=1000,oauth-register=40',
};
const REDIRECT = 'https://ai.example.test/callback';
const RESOURCE = 'http://localhost:3000/mcp';

type App = Awaited<ReturnType<typeof createTestApp>>;
let t: App;
let t2: App;
let t3: App;
let admin: Client;

async function clearMcpCounters() {
  await t.db.delete(requestLimits).where(or(like(requestLimits.key, 'mcp-%'), like(requestLimits.key, 'oauth-register:%')));
}

async function registerClient(app: App) {
  const res = await app.app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/register',
    payload: { redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_name: 'Test AI' },
  });
  return { status: res.statusCode, clientId: res.statusCode === 201 ? (JSON.parse(res.body).client_id as string) : '', headers: res.headers, body: res.body };
}

async function connect(user: Client) {
  const { clientId } = await registerClient(t);
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    scope: 'retail:read offline_access',
    state: 'st',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    resource: RESOURCE,
  });
  const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${query}`, headers: { cookie: user.cookies } });
  const consentPage = new URL(String(authz.headers.location));
  const consent = await t.app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/consent',
    headers: { cookie: user.cookies, origin: 'http://localhost:5173' },
    payload: { accept: true, oauth_query: consentPage.search.slice(1) },
  });
  const code = new URL(JSON.parse(consent.body).url).searchParams.get('code')!;
  const token = await t.app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/token',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: RESOURCE }).toString(),
  });
  expect(token.statusCode).toBe(200);
  const body = JSON.parse(token.body);
  return { clientId, accessToken: body.access_token as string, refreshToken: body.refresh_token as string | undefined };
}

async function refresh(clientId: string, refreshToken: string) {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/token',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, resource: RESOURCE }).toString(),
  });
  expect(res.statusCode).toBe(200);
  return JSON.parse(res.body).access_token as string;
}

/** tools/call workspace 한 번 */
async function call(token: string | null, app: App = t) {
  return app.app.inject({
    method: 'POST',
    url: '/mcp',
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'workspace', arguments: {} } },
  });
}

beforeAll(async () => {
  t = await createTestApp({ env: ENV });
  t2 = await createTestApp({ env: ENV }); // 같은 DB 를 쓰는 두 번째 서버 인스턴스
  t3 = await createTestApp({ env: { ...ENV, RATE_LIMIT_OVERRIDES: `${ENV.RATE_LIMIT_OVERRIDES},mcp-instance=3` } }); // 서버 보호 상한이 작은 인스턴스
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
  await t2.app.close();
  await t3.app.close();
});

describe('외부 AI 요청 제한', () => {
  it('같은 IP 의 서로 다른 사용자는 따로 세고, 한 사용자의 초과가 다른 사용자를 막지 않는다', async () => {
    await clearMcpCounters();
    const a = await signUp(t, 'rl-a');
    const b = await signUp(t, 'rl-b');
    await activeOrg(admin, a, 'store', '제한 A 매장');
    await activeOrg(admin, b, 'cooperative', '제한 B 협업체');
    const ca = await connect(a);
    const cb = await connect(b);
    for (let i = 0; i < 5; i++) expect((await call(ca.accessToken)).statusCode).toBe(200);
    const over = await call(ca.accessToken);
    expect(over.statusCode).toBe(429);
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    const err = JSON.parse(over.body).error;
    expect(err).toMatchObject({ code: 'RATE_LIMITED', details: { rule: 'mcp-connection' } });
    expect(err.nextAction).toContain('뒤에 다시 시도하세요');
    // B 는 같은 IP 지만 영향 없음
    for (let i = 0; i < 5; i++) expect((await call(cb.accessToken)).statusCode).toBe(200);
  });

  it('토큰을 갱신해도 같은 연결로 이어서 센다', async () => {
    await clearMcpCounters();
    const u = await signUp(t, 'rl-refresh');
    await activeOrg(admin, u, 'store', '갱신 매장');
    const c = await connect(u);
    expect(c.refreshToken).toBeTruthy();
    for (let i = 0; i < 4; i++) expect((await call(c.accessToken)).statusCode).toBe(200);
    const renewed = await refresh(c.clientId, c.refreshToken!);
    expect(renewed).not.toBe(c.accessToken);
    expect((await call(renewed)).statusCode).toBe(200); // 5번째
    expect((await call(renewed)).statusCode).toBe(429); // 새 토큰이어도 초기화되지 않음
  });

  it('연결을 여러 개 만들어도 사용자 전체 한도로 막는다', async () => {
    await clearMcpCounters();
    const u = await signUp(t, 'rl-multi');
    await activeOrg(admin, u, 'store', '여러 연결 매장');
    const c1 = await connect(u);
    const c2 = await connect(u);
    for (let i = 0; i < 5; i++) expect((await call(c1.accessToken)).statusCode).toBe(200);
    for (let i = 0; i < 3; i++) expect((await call(c2.accessToken)).statusCode).toBe(200);
    const over = await call(c2.accessToken);
    expect(over.statusCode).toBe(429);
    expect(JSON.parse(over.body).error.details.rule).toBe('mcp-user');
  });

  it('같은 IP 의 많은 사용자가 동시에 써도 서로 막지 않는다(IP 한도 없음)', async () => {
    await clearMcpCounters();
    const conns = [];
    for (let i = 0; i < 10; i++) {
      const u = await signUp(t, `rl-many-${i}`);
      await activeOrg(admin, u, i % 2 ? 'supplier' : 'store', `다수 사용자 ${i}`);
      conns.push(await connect(u));
    }
    // 10명 × 5회 = 50회가 한 IP 에서 동시에 와도 모두 처리된다
    const results = await Promise.all(conns.flatMap((c) => Array.from({ length: 5 }, () => call(c.accessToken))));
    expect(results.map((r) => r.statusCode)).toEqual(Array(50).fill(200));
  });

  it('같은 잘못된 토큰의 반복은 빨리 막고, 틀린 요청 전체는 IP 로 막으며, 정상 토큰 사용자는 그대로 쓴다', async () => {
    await clearMcpCounters();
    const u = await signUp(t, 'rl-good');
    await activeOrg(admin, u, 'store', '정상 매장');
    const good = await connect(u);
    for (let i = 0; i < 3; i++) expect((await call('same-bad')).statusCode).toBe(401);
    const sameBad = await call('same-bad');
    expect(sameBad.statusCode).toBe(429);
    expect(JSON.parse(sameBad.body).error.details.rule).toBe('mcp-bad-token');
    // 다른 틀린 토큰은 IP 한도(시험 6회)까지 401
    expect((await call('other-1')).statusCode).toBe(401);
    expect((await call('other-2')).statusCode).toBe(401);
    const ipOver = await call(null);
    expect(ipOver.statusCode).toBe(429);
    expect(JSON.parse(ipOver.body).error.details.rule).toBe('mcp-unauth');
    // 같은 IP 의 정상 토큰은 영향 없음
    expect((await call(good.accessToken)).statusCode).toBe(200);
  });

  it('여러 서버 인스턴스가 같은 한도를 함께 센다', async () => {
    await clearMcpCounters();
    const u = await signUp(t, 'rl-inst');
    await activeOrg(admin, u, 'store', '인스턴스 매장');
    const c = await connect(u);
    for (let i = 0; i < 5; i++) expect((await call(c.accessToken, i % 2 ? t2 : t)).statusCode).toBe(200);
    expect((await call(c.accessToken, t2)).statusCode).toBe(429);
    expect((await call(c.accessToken, t)).statusCode).toBe(429);
  });

  it('서버 보호 상한은 인스턴스마다 메모리로 세고, 연결 등록 한도가 동작한다', async () => {
    await clearMcpCounters();
    const u = await signUp(t, 'rl-instance-cap');
    await activeOrg(admin, u, 'store', '보호 상한 매장');
    const c = await connect(u);
    for (let i = 0; i < 3; i++) expect((await call(c.accessToken, t3)).statusCode).toBe(200);
    const capped = await call(c.accessToken, t3);
    expect(capped.statusCode).toBe(429);
    expect(JSON.parse(capped.body).error.details.rule).toBe('mcp-instance');
    expect((await call(c.accessToken, t)).statusCode).toBe(200); // 다른 인스턴스는 영향 없음
    expect(await t.db.$count(requestLimits, like(requestLimits.key, 'mcp-instance%'))).toBe(0); // DB 에 쓰지 않는다
    await clearMcpCounters();
    // 연결 등록: IP 당 한도(운영 300/시간, 여기서는 40)
    for (let i = 0; i < 40; i++) expect((await registerClient(t)).status).toBe(201);
    const blocked = await registerClient(t);
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeTruthy();
    await clearMcpCounters();
  });
});

describe('요청 제한 운영 설정', () => {
  it('기본 한도와 바꾸기', () => {
    const base = Object.fromEntries(LIMIT_RULES.map((r) => [r.name, r.max]));
    expect(base).toMatchObject({ 'mcp-connection': 120, 'mcp-user': 300, 'mcp-bad-token': 10, 'mcp-unauth': 600, 'mcp-instance': 6000, 'oauth-register': 300 });
    expect(base).not.toHaveProperty('mcp-ip'); // 공용 IP 뒤 사용자들이 함께 막히지 않게 인증된 요청엔 IP 한도 없음
    const changed = applyOverrides(LIMIT_RULES, 'mcp-connection=200; oauth-register=500/7200');
    expect(changed.find((r) => r.name === 'mcp-connection')).toMatchObject({ max: 200, windowSeconds: 60 });
    expect(changed.find((r) => r.name === 'oauth-register')).toMatchObject({ max: 500, windowSeconds: 7200 });
    expect(LIMIT_RULES.find((r) => r.name === 'mcp-connection')!.max).toBe(120); // 원본은 그대로
    expect(() => applyOverrides(LIMIT_RULES, 'unknown=5')).toThrow('모르는 규칙');
    expect(() => applyOverrides(LIMIT_RULES, 'mcp-user=abc')).toThrow('형식 오류');
    expect(() => applyOverrides(LIMIT_RULES, 'mcp-user=0')).toThrow('1 이상');
  });
});
