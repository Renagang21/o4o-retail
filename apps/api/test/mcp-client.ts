import { createHash, randomBytes } from 'node:crypto';
import { expect } from 'vitest';
import type { Client, createTestApp } from './helpers.js';

/**
 * 외부 AI(ChatGPT·Claude) 연결 시험용 도구: 동적 등록 → 로그인·동의(PKCE) → 토큰 → /mcp 호출.
 * 실제 HTTP 경로(app.inject)로만 움직인다.
 */
type App = Awaited<ReturnType<typeof createTestApp>>;

export const RESOURCE = 'http://localhost:3000/mcp';
export const ISSUER = 'http://localhost:3000/api/auth';

export function mcpClient(t: App, redirect = 'https://ai.example.test/callback') {
  async function register(redirectUris = [redirect]) {
    return t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/register',
      payload: {
        redirect_uris: redirectUris,
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        client_name: 'Test AI',
      },
    });
  }

  async function registerClient() {
    const res = await register();
    expect(res.statusCode).toBe(201);
    return JSON.parse(res.body).client_id as string;
  }

  /** 인가 요청을 보내고 302 위치를 돌려준다(동의 화면이거나 오류로 되돌아가는 주소). */
  async function authorize(user: Client, clientId: string, scope: string, verifier: string) {
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirect,
      scope,
      state: 'st',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: RESOURCE,
    });
    const res = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${query}`, headers: { cookie: user.cookies } });
    expect(res.statusCode).toBe(302);
    return new URL(String(res.headers.location));
  }

  async function consent(user: Client, consentPage: URL, accept: boolean) {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/consent',
      headers: { cookie: user.cookies, origin: 'http://localhost:5173' },
      payload: { accept, oauth_query: consentPage.search.slice(1) },
    });
    expect(res.statusCode).toBe(200);
    return new URL(JSON.parse(res.body).url);
  }

  async function token(params: Record<string, string>) {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/token',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams(params).toString(),
    });
    return { status: res.statusCode, body: JSON.parse(res.body) };
  }

  /** 사용자 동의를 거쳐 토큰을 받는다(offline_access 를 넣으면 갱신 토큰도). */
  async function connect(user: Client, scope: string) {
    const clientId = await registerClient();
    const verifier = randomBytes(32).toString('base64url');
    const page = await authorize(user, clientId, scope, verifier);
    expect(page.origin + page.pathname).toBe('http://localhost:5173/consent');
    const back = await consent(user, page, true);
    const code = back.searchParams.get('code')!;
    const res = await token({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: clientId, code_verifier: verifier, resource: RESOURCE });
    expect(res.status).toBe(200);
    return {
      clientId,
      accessToken: res.body.access_token as string,
      refreshToken: res.body.refresh_token as string | undefined,
      back,
    };
  }

  async function refresh(clientId: string, refreshToken: string) {
    return token({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, resource: RESOURCE });
  }

  async function revokeConsent(u: Client, clientId: string) {
    const list = await t.app.inject({ method: 'GET', url: '/api/auth/oauth2/get-consents', headers: { cookie: u.cookies } });
    const found = (JSON.parse(list.body) as { id: string; clientId: string }[]).find((c) => c.clientId === clientId);
    expect(found).toBeTruthy();
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/delete-consent',
      headers: { cookie: u.cookies, origin: 'http://localhost:5173' },
      payload: { id: found!.id },
    });
    expect(res.statusCode).toBe(200);
  }

  async function rpc(accessToken: string | null, method: string, params: object = {}) {
    const res = await t.app.inject({
      method: 'POST',
      url: '/mcp',
      headers: {
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      payload: { jsonrpc: '2.0', id: 1, method, params },
    });
    return { status: res.statusCode, headers: res.headers, body: res.body ? JSON.parse(res.body) : null };
  }

  /** 도구 호출: 글 결과와 structuredContent·_meta 를 함께 돌려준다. */
  async function call(accessToken: string, name: string, args: object = {}) {
    const res = await rpc(accessToken, 'tools/call', { name, arguments: args });
    expect(res.status).toBe(200);
    const result = res.body.result as {
      isError?: boolean;
      content: { text: string }[];
      structuredContent?: Record<string, unknown>;
      _meta?: Record<string, unknown>;
    };
    const data = JSON.parse(result.content[0]!.text);
    return { ok: !result.isError, data, error: result.isError ? data.error : undefined, structured: result.structuredContent, meta: result._meta };
  }

  return { register, registerClient, authorize, consent, token, connect, refresh, revokeConsent, rpc, call };
}
