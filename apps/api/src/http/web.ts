import type { FastifyReply, FastifyRequest } from 'fastify';

/** Fastify 요청을 Web 표준 Request 로 바꾼다 (Better Auth·MCP SDK 연결용). 폼 본문은 원문 그대로 넘긴다. */
export function toWebRequest(request: FastifyRequest, baseUrl: string): Request {
  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers)) {
    if (value !== undefined) headers.append(key, Array.isArray(value) ? value.join(', ') : String(value));
  }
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
