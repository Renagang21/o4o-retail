import type { SiteInfo } from '@o4o-retail/shared';
import type { FastifyInstance } from 'fastify';
import { legacySpaceOrigin, spaceOfHost } from './spaces.js';

/*
 * 호스트별 요청 나누기 (ADR-0003 4장 + 서비스별 주소 공간).
 * - 공개 HTML(/pub/q·c·s·h·…)과 직원 호출 POST 는 공개 호스트에서만 낸다.
 *   앱 호스트로 온 GET 은 공개 호스트로 301 이동, 그 밖의 방법은 404.
 * - 이미지 /pub/m/* 와 검색 안내(/robots.txt, /sitemap*.xml, /llms.txt, IndexNow 키)·탭 아이콘(/brand/*)은 공개 호스트에서도 낸다.
 * - 공개 호스트에서는 공개 페이지·이미지·상태 확인 외에는 404.
 * - 주소 공간이 켜져 있으면
 *   · 운영 API(/api/admin/*)·관리자 로그인(/api/admin-auth/*)은 admin. 에서만, admin. 에서는 그 밖의 업무 API 가 404.
 *   · 회원가입은 대표 주소에서만 받는다.
 *   · 외부 AI(OAuth·/mcp)·결제 웹훅·카카오 연결 해제 웹훅은 대표 주소에서만 받는다.
 * - 모두의 AI용 매장 서비스 호스트(retailtok.co.kr)는 PlayMCP 연결(/mcp)·소개 첫 화면·개인정보·약관 안내·상태 확인만 낸다.
 *   회원 로그인·업무 API·공개 페이지는 이 호스트에서 열지 않는다(쿠키·인증은 대표 주소 하나만).
 * - 대표·공간·공개 주소가 아닌 호스트(Cloud Run 기본 주소 등)는 상태 확인만 받는다.
 * 호스트는 Host 헤더만 본다(X-Forwarded-Host 는 접속자가 꾸밀 수 있다).
 */
const PUBLIC_HTML = /^\/pub\/(?!m\/)[a-z]+\//;
const BOTH = /^\/(pub\/m\/|health(\/|$))/;
/** 공개 호스트에서도 내는 파일: 검색 안내(robots·사이트맵·llms.txt·IndexNow 키)와 공개 화면 탭 아이콘(/brand, /favicon.ico) */
const PUBLIC_FILES = /^\/(robots\.txt|sitemap[a-z0-9-]*\.xml|llms\.txt|[0-9a-f]{32}\.txt|favicon\.ico|brand\/[a-z0-9/._-]+)$/;
const ADMIN_API = /^\/api\/(admin|admin-auth)(\/|$)/;
/** admin. 에서도 받는 공용 API: 주소 체계 안내 */
const ADMIN_SHARED = /^\/api\/site$/;
const SIGN_UP = /^\/api\/auth\/sign-up(\/|$)/;
/** 대표 주소 전용: 외부 AI 연결·결제 웹훅·PC 연결 프로그램 */
const APEX_ONLY = /^\/(mcp|\.well-known|api\/auth\/oauth2|api\/billing\/toss\/webhook|api\/kakao\/unlink)(\/|$)/;

/** retailtok 호스트에서 받는 경로 */
const RETAILTOK_PATHS = /^\/(|mcp|privacy|terms|health(\/ready)?)$/;

export function hostRouting(app: FastifyInstance, site: SiteInfo, retailtok: string | null = null) {
  const retailtokHost = retailtok ? new URL(retailtok).host.toLowerCase() : null;
  const pubHost = new URL(site.publicOrigin).host.toLowerCase();
  const apexHost = new URL(site.apex).host.toLowerCase();
  const separatePublic = pubHost !== apexHost;
  const notFound = (reply: import('fastify').FastifyReply) => reply.code(404).type('text/plain; charset=utf-8').send('Not Found');

  app.addHook('onRequest', async (request, reply) => {
    const host = (request.headers.host ?? '').toLowerCase();
    const path = request.url.split('?')[0]!;
    if (retailtokHost && host === retailtokHost) return RETAILTOK_PATHS.test(path) ? undefined : notFound(reply);
    if (BOTH.test(path)) return;
    if (separatePublic && host === pubHost) {
      if (PUBLIC_HTML.test(path) || PUBLIC_FILES.test(path)) return;
      return notFound(reply);
    }
    if (separatePublic && PUBLIC_HTML.test(path)) {
      if (request.method === 'GET' || request.method === 'HEAD') return reply.redirect(`${site.publicOrigin}${request.url}`, 301);
      return notFound(reply);
    }
    if (!site.spaces) {
      // 한 주소 체계: 앱 호스트가 아닌 주소는 상태 확인만 받는다(공개 출처를 따로 두지 않으면 검사하지 않는다)
      if (separatePublic && host !== apexHost) return notFound(reply);
      return;
    }
    const space = spaceOfHost(site, host);
    if (!space) {
      // 옛 공간 주소(funding.)는 같은 경로로 새 주소(launch.)에 보낸다
      const moved = legacySpaceOrigin(site, host);
      if (moved) return reply.redirect(`${moved}${request.url}`, request.method === 'GET' || request.method === 'HEAD' ? 301 : 308);
      return notFound(reply);
    }
    if (space === 'admin') {
      if (path.startsWith('/api/') && !ADMIN_API.test(path) && !ADMIN_SHARED.test(path)) return notFound(reply);
      if (/^\/(mcp|\.well-known)(\/|$)/.test(path)) return notFound(reply);
      return;
    }
    if (ADMIN_API.test(path)) return notFound(reply);
    if (space !== 'apex' && (SIGN_UP.test(path) || APEX_ONLY.test(path))) return notFound(reply);
  });
}
