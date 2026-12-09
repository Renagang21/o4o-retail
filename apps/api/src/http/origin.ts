import type { FastifyInstance } from 'fastify';

/*
 * 상태를 바꾸는 업무 요청(POST·PATCH·DELETE)의 출처 확인.
 * 주소 공간끼리는 같은 사이트라 SameSite 쿠키만으로는 막히지 않으므로, 브라우저가 붙이는 Origin 이
 * 대표·공간 주소가 아니면 거절한다. Origin 이 없는 요청(서버·PC 연결 프로그램·외부 AI 토큰)은 쿠키가 아닌
 * 토큰으로 인증하므로 그대로 둔다. 공개 출처(pub.)의 직원 호출은 공개 페이지 경로라 대상이 아니다.
 */
export function originCheck(app: FastifyInstance, origins: string[]) {
  const allowed = new Set(origins.map((o) => o.replace(/\/$/, '').toLowerCase()));
  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') return;
    const path = request.url.split('?')[0]!;
    if (!path.startsWith('/api/') || path.startsWith('/api/auth/') || path.startsWith('/api/admin-auth/')) return;
    if (path === '/api/billing/toss/webhook') return;
    const origin = request.headers.origin;
    if (!origin || origin === 'null' ? false : allowed.has(origin.toLowerCase())) return;
    if (!origin) return;
    return reply.code(403).send({ error: { code: 'ORIGIN_NOT_ALLOWED', message: '허용되지 않은 출처의 요청입니다.' } });
  });
}
