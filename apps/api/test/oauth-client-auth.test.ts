import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, signUp } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 비밀값 있는 OAuth 클라이언트는 비밀값을 헤더(Basic)·본문 어느 쪽으로 보내도 토큰을 받는다(등록 방식과 달라도).
 * PlayMCP 연결(2026-12-17): 본문 방식으로 등록한 클라이언트에 헤더로 보내 토큰 교환이 401 로 끊겼다.
 * retailtok(PlayMCP) 서비스에서만 켠다. o4o-retail(ChatGPT)의 OAuth 계약은 그대로(마지막 시험).
 */
const CALLBACK = 'https://playmcp.kakao.com/api/v1/applied-mcps/auth-method/authorize/oauth:callback';
let t: Awaited<ReturnType<typeof createTestApp>>;
let retail: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok' } });
  retail = await createTestApp();
});
afterAll(async () => {
  await t.app.close();
  await retail.app.close();
});

/** 토큰 응답의 접근 토큰 수명(초). resource 없이 받는 토큰은 불투명 토큰이라 expires_in 으로 본다 */
const ttlOf = (body: Record<string, unknown>) => Number(body.expires_in);

const basic = (id: string, secret: string) => `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString('base64')}`;

async function codeFor(method: 'client_secret_post' | 'client_secret_basic', label: string, app = t) {
  const t = app;
  let userRef: Awaited<ReturnType<typeof signUp>>;
  const reg = await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/register', payload: {
    client_name: 'auth-method', redirect_uris: [CALLBACK], token_endpoint_auth_method: method,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] } });
  expect(reg.statusCode, reg.body).toBe(201);
  const { client_id: id, client_secret: secret } = JSON.parse(reg.body) as { client_id: string; client_secret: string };
  const user = await signUp(t, label);
  userRef = user;
  const verifier = randomBytes(32).toString('base64url');
  const q = new URLSearchParams({ response_type: 'code', client_id: id, redirect_uri: CALLBACK, scope: 'openid offline_access retail:read', state: 's',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
  const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${q}`, headers: { cookie: user.cookies } });
  const back = await mcpClient(t, CALLBACK).consent(user, new URL(String(authz.headers.location)), true);
  return { id, secret, verifier, code: back.searchParams.get('code')!, user: userRef };
}

async function token(form: Record<string, string>, authorization?: string, app = t) {
  const res = await app.app.inject({
    method: 'POST', url: '/api/auth/oauth2/token',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...(authorization ? { authorization } : {}) },
    payload: new URLSearchParams(form).toString(),
  });
  return { status: res.statusCode, body: JSON.parse(res.body) as Record<string, string> };
}

describe('OAuth 클라이언트 비밀값 전달 방식', () => {
  it('본문 방식으로 등록 → 헤더로 보내도 토큰·갱신', async () => {
    const c = await codeFor('client_secret_post', 'auth-post');
    const tok = await token({ grant_type: 'authorization_code', code: c.code, redirect_uri: CALLBACK, code_verifier: c.verifier }, basic(c.id, c.secret));
    expect(tok.status, JSON.stringify(tok.body)).toBe(200);
    expect(tok.body.access_token).toBeTruthy();
    // retailtok(PlayMCP)는 접근 토큰 1년(PlayMCP 가 갱신하지 않음, 운영 시험 2026-12-17)
    expect(ttlOf(tok.body)).toBeGreaterThan(364 * 24 * 3600);
    const refreshed = await token({ grant_type: 'refresh_token', refresh_token: tok.body.refresh_token! }, basic(c.id, c.secret));
    expect(refreshed.status, JSON.stringify(refreshed.body)).toBe(200);
  });

  it('헤더 방식으로 등록 → 본문으로 보내도 토큰', async () => {
    const c = await codeFor('client_secret_basic', 'auth-basic');
    const tok = await token({ grant_type: 'authorization_code', code: c.code, redirect_uri: CALLBACK, code_verifier: c.verifier, client_id: c.id, client_secret: c.secret });
    expect(tok.status, JSON.stringify(tok.body)).toBe(200);
  });

  it('틀린 비밀값은 어느 방식이든 거절', async () => {
    const c = await codeFor('client_secret_post', 'auth-wrong');
    const viaHeader = await token({ grant_type: 'authorization_code', code: c.code, redirect_uri: CALLBACK, code_verifier: c.verifier }, basic(c.id, 'wrong-secret'));
    expect([400, 401]).toContain(viaHeader.status);
    expect(viaHeader.body.error).toBe('invalid_client');
    const viaBody = await token({ grant_type: 'authorization_code', code: c.code, redirect_uri: CALLBACK, code_verifier: c.verifier, client_id: c.id, client_secret: 'wrong-secret' });
    expect([400, 401]).toContain(viaBody.status);
    expect(viaBody.body.error).toBe('invalid_client');
  });

  it('o4o-retail(ChatGPT 쪽)에서는 옮기지 않는다: 본문 방식 클라이언트에 헤더로 보내면 그대로 거절', async () => {
    const c = await codeFor('client_secret_post', 'auth-o4o', retail);
    const tok = await token({ grant_type: 'authorization_code', code: c.code, redirect_uri: CALLBACK, code_verifier: c.verifier }, basic(c.id, c.secret), retail);
    expect(tok.status).toBe(401);
    expect(tok.body.error).toBe('invalid_client');
  });

  it('o4o-retail(ChatGPT 쪽) 접근 토큰은 1시간 그대로', async () => {
    const c = await codeFor('client_secret_post', 'auth-o4o-ttl', retail);
    const tok = await token({ grant_type: 'authorization_code', code: c.code, redirect_uri: CALLBACK, code_verifier: c.verifier, client_id: c.id, client_secret: c.secret }, undefined, retail);
    expect(tok.status, JSON.stringify(tok.body)).toBe(200);
    expect(ttlOf(tok.body)).toBeLessThanOrEqual(3600);
  });

  it('긴 토큰이어도 연결 해제·탈퇴하면 /mcp 회원 도구가 바로 막힌다', async () => {
    const mcp = (token: string) => t.app.inject({
      method: 'POST', url: '/mcp',
      headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'workspace', arguments: {} } },
    });
    const connectToken = async (label: string) => {
      const c = await codeFor('client_secret_post', label);
      const tok = await token({ grant_type: 'authorization_code', code: c.code, redirect_uri: CALLBACK, code_verifier: c.verifier }, basic(c.id, c.secret));
      expect(tok.status).toBe(200);
      expect((await mcp(tok.body.access_token!)).statusCode).toBe(200);
      return { ...c, access: tok.body.access_token! };
    };
    // 연결 해제(My Home → AI 연결 해제와 같은 요청)
    const a = await connectToken('ttl-revoke');
    const consents = await t.app.inject({ method: 'GET', url: '/api/auth/oauth2/get-consents', headers: { cookie: a.user.cookies } });
    const consentId = (JSON.parse(consents.body) as { id: string; clientId: string }[]).find((x) => x.clientId === a.id)!.id;
    const del = await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/delete-consent', headers: { cookie: a.user.cookies, origin: 'http://localhost:5173' }, payload: { id: consentId } });
    expect(del.statusCode, del.body).toBe(200);
    expect((await mcp(a.access)).statusCode).toBe(401);
    // 회원 탈퇴
    const b = await connectToken('ttl-withdraw');
    const w = await b.user.request('POST', '/api/me/withdraw', { body: { confirm: '탈퇴' } });
    expect(w.status, JSON.stringify(w.body)).toBe(200);
    expect((await mcp(b.access)).statusCode).toBe(401);
  });
});
