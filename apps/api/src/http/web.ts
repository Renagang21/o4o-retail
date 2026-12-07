import type { FastifyReply, FastifyRequest } from 'fastify';

/** Better Auth 가 접속자 IP 를 읽는 헤더. 접속자가 보낸 같은 이름 헤더는 버린다. */
export const CLIENT_IP_HEADER = 'x-o4o-client-ip';
const SPOOFABLE_IP_HEADERS = new Set([CLIENT_IP_HEADER, 'x-forwarded-for', 'x-real-ip', 'forwarded', 'cf-connecting-ip', 'true-client-ip']);

/** Fastify 요청을 Web 표준 Request 로 바꾼다 (Better Auth·MCP SDK 연결용). 폼 본문은 원문 그대로 넘긴다. */
export function toWebRequest(request: FastifyRequest, baseUrl: string): Request {
  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers)) {
    if (value !== undefined && !SPOOFABLE_IP_HEADERS.has(key.toLowerCase())) headers.append(key, Array.isArray(value) ? value.join(', ') : String(value));
  }
  // 접속자 IP 는 Fastify 가 신뢰할 프록시 수(TRUST_PROXY_HOPS)로 판정한 값만 넘긴다 (Better Auth 로그인 시도 제한용).
  headers.set(CLIENT_IP_HEADER, request.ip);
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD' && request.body !== undefined;
  const body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
  return new Request(new URL(request.url, baseUrl), { method: request.method, headers, ...(hasBody ? { body } : {}) });
}

/** Web 표준 Response 를 Fastify 응답으로 보낸다. */
export async function sendWeb(reply: FastifyReply, pending: Promise<Response> | Response) {
  const response = await pending;
  reply.status(response.status);
  for (const [key, value] of response.headers) {
    const k = key.toLowerCase();
    if (k !== 'set-cookie' && k !== 'content-length') reply.header(key, value);
  }
  const cookies = response.headers.getSetCookie();
  if (cookies.length) reply.header('set-cookie', cookies);
  return reply.send(response.body ? Buffer.from(await response.arrayBuffer()) : null);
}
