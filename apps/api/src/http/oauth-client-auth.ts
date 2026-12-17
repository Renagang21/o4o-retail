import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { oauthClient } from '../db/schema/index.js';

/**
 * 토큰·폐기·조회 요청의 클라이언트 비밀값 전달 방식을 그 클라이언트가 등록한 방식으로 맞춘다.
 * OAuth 표준(RFC 6749 2.3.1)은 헤더(client_secret_basic)와 본문(client_secret_post) 두 방식을 둔다.
 * 인증 서버는 등록한 방식만 받아, 본문 방식으로 등록한 연결에 헤더로 보내면(또는 반대) 401 로 끊긴다(PlayMCP 연결, 2026-12-17).
 * 비밀값 확인은 그대로 인증 서버가 한다. 여기서는 같은 값을 다른 자리로 옮기기만 한다(값을 기록·비교하지 않음).
 */
export const CLIENT_AUTH_PATHS = new Set(['/api/auth/oauth2/token', '/api/auth/oauth2/revoke', '/api/auth/oauth2/introspect']);

const basicOf = (authorization: string | undefined) => {
  const m = /^Basic\s+(.+)$/i.exec(authorization ?? '');
  if (!m) return null;
  const decoded = Buffer.from(m[1]!, 'base64').toString('utf8');
  const i = decoded.indexOf(':');
  if (i < 1) return null;
  try {
    return { id: decodeURIComponent(decoded.slice(0, i)), secret: decodeURIComponent(decoded.slice(i + 1)) };
  } catch {
    return null;
  }
};

const paramsOf = (body: unknown) => {
  if (typeof body === 'string') return new URLSearchParams(body);
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(body)) if (typeof v === 'string') p.set(k, v);
    return p;
  }
  return null;
};

/** 바꿀 것이 없으면 null. 본문 모양(폼 문자열·JSON 객체)은 들어온 그대로 둔다 */
export async function alignClientAuth(db: Db, authorization: string | undefined, body: unknown): Promise<{ authorization?: string; body: unknown } | null> {
  const params = paramsOf(body);
  if (!params) return null;
  const basic = basicOf(authorization);
  const bodyId = params.get('client_id');
  const bodySecret = params.get('client_secret');
  if (!basic && !(bodyId && bodySecret)) return null;
  const id = basic?.id ?? bodyId!;
  const [client] = await db.select({ method: oauthClient.tokenEndpointAuthMethod }).from(oauthClient).where(eq(oauthClient.clientId, id)).limit(1);
  if (!client) return null;
  const method = client.method ?? 'client_secret_basic';
  const withParams = (p: URLSearchParams) => (typeof body === 'string' ? p.toString() : Object.fromEntries(p));

  // 헤더로 왔는데 본문 방식으로 등록한 연결: 본문으로 옮긴다
  if (basic && !bodySecret && method === 'client_secret_post') {
    params.set('client_id', basic.id);
    params.set('client_secret', basic.secret);
    return { body: withParams(params) };
  }
  // 본문으로 왔는데 헤더 방식으로 등록한 연결: 헤더로 옮긴다
  if (!basic && bodyId && bodySecret && method === 'client_secret_basic') {
    params.delete('client_secret');
    const encoded = Buffer.from(`${encodeURIComponent(bodyId)}:${encodeURIComponent(bodySecret)}`).toString('base64');
    return { authorization: `Basic ${encoded}`, body: withParams(params) };
  }
  return null;
}
