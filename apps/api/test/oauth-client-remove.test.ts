import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { oauthClient, oauthConsent, oauthRefreshToken } from '../src/db/schema/index.js';
import { oauthClientRemoval } from '../src/scripts/oauth-client-remove.js';
import { createTestApp, signUp } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/** 노출된 OAuth 클라이언트 폐기: 미리보기는 지우지 않고 비밀값을 내지 않으며, 적용하면 딸린 토큰·동의까지 지워지고 다른 클라이언트는 남는다 */
const CALLBACK = 'https://playmcp.kakao.com/api/v1/applied-mcps/pending/authorize/oauth:callback';
let t: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.app.close();
});

async function register() {
  const r = await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/register', payload: {
    client_name: 'O4O Retail PlayMCP', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'client_secret_post',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] } });
  expect(r.statusCode).toBe(201);
  return JSON.parse(r.body) as { client_id: string; client_secret: string };
}

describe('oauth-client-remove', () => {
  it('미리보기 → 적용, 딸린 토큰·동의 삭제, 다른 클라이언트는 그대로', async () => {
    const exposed = await register();
    const other = await register();
    // 노출된 클라이언트로 한 번 연결해 동의·갱신 토큰을 만든다
    const user = await signUp(t, 'oauth-remove');
    const c = mcpClient(t, CALLBACK);
    const verifier = randomBytes(32).toString('base64url');
    const q = new URLSearchParams({ response_type: 'code', client_id: exposed.client_id, redirect_uri: CALLBACK, scope: 'openid offline_access retail:read', state: 's',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${q}`, headers: { cookie: user.cookies } });
    const back = await c.consent(user, new URL(String(authz.headers.location)), true);
    const tok = await c.token({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: CALLBACK, client_id: exposed.client_id, client_secret: exposed.client_secret, code_verifier: verifier });
    expect(tok.status).toBe(200);

    const preview = await oauthClientRemoval(t.db, exposed.client_id, false);
    expect(preview).toMatchObject({ found: true, removed: false, name: 'O4O Retail PlayMCP', redirectUris: [CALLBACK], linked: { consents: 1 } });
    expect(preview.found && preview.linked.refreshTokens).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(preview)).not.toContain(exposed.client_secret);
    expect(await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, exposed.client_id))).toHaveLength(1);

    expect(await oauthClientRemoval(t.db, exposed.client_id, true)).toMatchObject({ found: true, removed: true });
    expect(await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, exposed.client_id))).toHaveLength(0);
    expect(await t.db.select().from(oauthConsent).where(eq(oauthConsent.clientId, exposed.client_id))).toHaveLength(0);
    expect(await t.db.select().from(oauthRefreshToken).where(eq(oauthRefreshToken.clientId, exposed.client_id))).toHaveLength(0);
    expect(await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, other.client_id))).toHaveLength(1);

    // 지운 클라이언트의 갱신 토큰은 더 쓰이지 않는다
    const refreshed = await c.token({ grant_type: 'refresh_token', refresh_token: tok.body.refresh_token, client_id: exposed.client_id, client_secret: exposed.client_secret });
    expect(refreshed.status).not.toBe(200);
    expect(await oauthClientRemoval(t.db, exposed.client_id, true)).toEqual({ found: false, clientId: exposed.client_id });
  });
});
