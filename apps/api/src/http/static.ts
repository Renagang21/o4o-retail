import type { FastifyInstance } from 'fastify';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

/*
 * 빌드한 웹 앱(SPA)을 API 서버가 같은 출처로 낸다 (ADR-0003: 앱·API·MCP 한 출처).
 * 시작할 때 폴더의 파일 목록을 메모리에 올려 두고 목록에 있는 경로만 낸다(경로 조작 불가).
 * 목록에 없는 화면 경로는 index.html 을 낸다. API·공개 페이지·MCP 경로는 여기로 오지 않는다(JSON 404 유지).
 */
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const NOT_SPA = /^\/(api|pub|mcp|\.well-known|health)(\/|$)/;

// 앱 화면 보안 헤더. 다른 사이트의 iframe 삽입을 막는다.
// 스크립트 출처 제한(토스 결제창 포함)은 통합 시험 때 실제 결제 흐름으로 확인한 뒤 강화한다.
const APP_HEADERS = {
  'content-security-policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

interface StaticFile {
  body: Buffer;
  type: string;
  immutable: boolean;
}

function walk(dir: string, root: string, out: Map<string, StaticFile>) {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) walk(abs, root, out);
    else {
      const url = '/' + relative(root, abs).split(sep).join('/');
      out.set(url, {
        body: readFileSync(abs),
        type: TYPES[extname(name).toLowerCase()] ?? 'application/octet-stream',
        // vite 가 내용 해시를 붙인 파일
        immutable: url.startsWith('/assets/'),
      });
    }
  }
}

/** 서비스별 브랜드: 로고·파비콘 폴더와 첫 화면 머리글 (자산은 scripts/brand/generate.py 가 만든다) */
const BRANDS: Record<string, { dir: string; name: string; description: string; tagline: string }> = {
  retailtok: {
    dir: '/brand/retailtok/v1',
    name: 'retailtok',
    description: 'retailtok — 모두의 AI 에서 매장과 대화하는 오프라인 매장 서비스',
    tagline: '모두의 AI 매장 서비스',
  },
};

/**
 * index.html 을 서비스 브랜드로 바꾼다. 웹 빌드는 하나(O4O Retail)이고 retailtok 은 서버가 시작할 때
 * 아이콘 주소·제목·공유 정보를 바꿔 낸다. 화면 안의 로고는 웹이 /api/site 의 service 로 고른다.
 */
export function brandIndexHtml(html: string, service: string, origin: string): string {
  const b = BRANDS[service];
  if (!b) return html;
  return html
    .replaceAll('/brand/v1/', `${b.dir}/`)
    .replaceAll('https://o4o-retail.co.kr/', `${origin.replace(/\/$/, '')}/`)
    .replace(/<title>[^<]*<\/title>/, `<title>${b.name}</title>`)
    .replace(/(<meta name="description" content=")[^"]*"/, `$1${b.description}"`)
    .replace(/(<meta property="og:site_name" content=")[^"]*"/, `$1${b.name}"`)
    .replace(/(<meta property="og:title" content=")[^"]*"/, `$1${b.name}"`)
    .replace(/(<meta property="og:description" content=")[^"]*"/, `$1${b.tagline}"`)
    .replaceAll('O4O Retail 화면은', `${b.name} 화면은`);
}

export function serveWebApp(app: FastifyInstance, dir: string, brand: { service: string; origin: string } = { service: 'o4o-retail', origin: '' }) {
  const files = new Map<string, StaticFile>();
  walk(dir, dir, files);
  const index = files.get('/index.html');
  if (!index) throw new Error(`WEB_DIST_DIR 에 index.html 이 없습니다: ${dir}`);
  const b = BRANDS[brand.service];
  if (b) {
    index.body = Buffer.from(brandIndexHtml(index.body.toString('utf8'), brand.service, brand.origin));
    // 브라우저가 주소 없이 찾는 /favicon.ico 도 그 서비스의 것
    const icon = files.get(`${b.dir}/favicon.ico`);
    if (icon) files.set('/favicon.ico', icon);
  }

  app.setNotFoundHandler((request, reply) => {
    let path: string;
    try {
      path = decodeURIComponent(request.url.split('?')[0]!);
    } catch {
      return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: '주소 형식이 올바르지 않습니다.' } });
    }
    if ((request.method !== 'GET' && request.method !== 'HEAD') || NOT_SPA.test(path)) {
      return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '요청한 주소가 없습니다.' } });
    }
    const file = files.get(path);
    if (!file && path.startsWith('/assets/')) {
      // 지난 배포의 파일: index.html 로 대신하면 스크립트 자리에 HTML 이 들어간다
      return reply.code(404).type('text/plain; charset=utf-8').send('Not Found');
    }
    const f = file ?? index;
    return reply
      .headers(APP_HEADERS)
      .header('cache-control', f.immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
      .type(f.type)
      .send(f.body);
  });
}
