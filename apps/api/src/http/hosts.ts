import type { FastifyInstance } from 'fastify';

/*
 * 앱 출처와 공개 출처 분리 (ADR-0003 4장).
 * - 공개 HTML(/pub/q·c·s·h)과 직원 호출 POST 는 공개 호스트에서만 낸다.
 *   앱 호스트로 온 GET 은 공개 호스트로 301 이동, 그 밖의 방법은 404.
 * - 이미지 /pub/m/* 는 두 호스트 모두에서 낸다(본문이 상대경로로 저장되어 있다).
 * - 공개 호스트에서는 공개 페이지·이미지·상태 확인 외에는 404.
 * - 두 출처가 같으면(개발·시험) 아무것도 하지 않는다.
 * 호스트는 Host 헤더만 본다(X-Forwarded-Host 는 접속자가 꾸밀 수 있다).
 */
const PUBLIC_HTML = /^\/pub\/(q|c|s|h)\//;
const BOTH = /^\/(pub\/m\/|health(\/|$))/;

export function hostRouting(app: FastifyInstance, opts: { appOrigin: string; publicOrigin: string }) {
  const appHost = new URL(opts.appOrigin).host.toLowerCase();
  const pubHost = new URL(opts.publicOrigin).host.toLowerCase();
  if (appHost === pubHost) return;
  const pubBase = opts.publicOrigin.replace(/\/$/, '');

  app.addHook('onRequest', async (request, reply) => {
    const host = (request.headers.host ?? '').toLowerCase();
    const path = request.url.split('?')[0]!;
    if (BOTH.test(path)) return;
    if (host === pubHost) {
      if (PUBLIC_HTML.test(path)) return;
      return reply.code(404).type('text/plain; charset=utf-8').send('Not Found');
    }
    if (PUBLIC_HTML.test(path)) {
      if (request.method === 'GET' || request.method === 'HEAD') return reply.redirect(`${pubBase}${request.url}`, 301);
      return reply.code(404).type('text/plain; charset=utf-8').send('Not Found');
    }
    // 앱 호스트가 아닌 주소(Cloud Run 기본 주소 등)는 상태 확인만 받는다.
    if (host !== appHost) return reply.code(404).type('text/plain; charset=utf-8').send('Not Found');
  });
}
