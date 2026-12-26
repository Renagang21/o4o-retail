import { serviceGateEnforced, storeServiceLimited } from '../http/service-gate.js';
import { RETAILTOK_BRAND_DIR, serviceNames, screenItemActive, screenVideoEmbed, coopIndustryLabel, collabTypeLabel, type CollabType, type CoopIndustry, consultTopicLabel, consultTopics, guideLangLabel, guideLangs, type ConsultTopic, type GuideLang } from '@o4o-retail/shared';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Article, ItemList, Organization, Product, Store, Thing, WebSite } from 'schema-dts';
import { z } from 'zod';
import { TOKEN_CSS } from '../design/tokens.js';
import type { Db } from '../db/client.js';
import {
  contentAssets,
  contentItems,
  contentProducts,
  organizations,
  productGuides,
  products,
  qrCodes,
  screens,
  storeListings,
  cooperativeProfiles,
  storeSites,
  publicViewsDaily,
  memberships,
} from '../db/schema/index.js';
import type { PreviewPage } from './content.js';
import { readAssetBytes } from '../storage.js';
import type { SiteDoc } from '../db/schema/content.js';
import { requestConsult } from './store-channels.js';
import { getActor, type RequestContext } from '../http/context.js';
import { serviceName } from '../service-name.js';
import { indexNowKey } from '../indexnow.js';

/*
 * 공개 페이지 (/pub/*): QR·TV/태블릿 화면·매장 홈페이지·콘텐츠·이미지.
 * 격리 (WO: 임의 HTML/JS 격리):
 * 1) 본문은 저장할 때 정제된다(content/sanitize.ts).
 * 2) 응답 CSP 가 스크립트·폼·외부 로딩·다른 사이트의 iframe 삽입을 막는다(default-src 'none').
 * 3) 화면(TV) 외 페이지는 CSP sandbox 로 고유하지 않은(opaque) 출처에서 연다. 로그인 쿠키·API 에 닿지 못한다.
 *    화면은 자동 넘김(meta refresh)이 sandbox 에서 막히므로 sandbox 없이 1)·2)로만 격리한다(스크립트 없음).
 * 꺼진 채널·정지된 매장은 410 을 돌려준다. 캐시하지 않아 끄면 바로 반영된다.
 */

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Schema.org JSON-LD (검색엔진·AI 가 읽는 구조화 정보). 실행되지 않는 자료 블록이라 CSP 에 막히지 않는다 */
export const jsonLd = (data: Exclude<Thing, string>) =>
  `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c')}</script>`;

const BASE_CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
const SANDBOX = 'sandbox allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation';

type Mode = 'public' | 'screen' | 'preview' | 'print';
/** 화면(TV)에 넣을 수 있는 영상 재생기 출처 */
const SCREEN_FRAME_SRC = 'https://www.youtube-nocookie.com https://player.vimeo.com';

function csp(mode: Mode, allowForm = false, frameSrc?: string) {
  const ancestors = mode === 'preview' ? "frame-ancestors 'self'" : "frame-ancestors 'none'";
  // 직원 호출 버튼이 있는 화면만 같은 출처로 폼을 보낼 수 있다(스크립트는 여전히 막힘)
  const base = allowForm ? BASE_CSP.replace("form-action 'none'", "form-action 'self'") : BASE_CSP;
  return [base, ancestors, ...(frameSrc ? [`frame-src ${frameSrc}`] : []), ...(mode === 'screen' ? [] : [SANDBOX])].join('; ');
}

const STYLE = `${TOKEN_CSS}
*{box-sizing:border-box}body{margin:0;font-family:var(--font-sans);color:var(--text);background:var(--surface);line-height:1.6;overflow-wrap:anywhere}
main{max-width:720px;margin:0 auto;padding:20px 16px 48px}h1{font-size:1.5rem;line-height:1.3;margin:.2em 0 .4em}
.summary{color:var(--muted);margin:0 0 1.2em;white-space:pre-line}.body img{max-width:100%;height:auto}.body table{border-collapse:collapse;max-width:100%}
.body td,.body th{border:1px solid var(--line);padding:4px 8px}a{color:var(--accent);text-underline-offset:2px}.store{font-size:.9rem;color:var(--muted)}
a:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.card{display:block;border:1px solid var(--line);border-radius:var(--radius);padding:14px 16px;margin:10px 0;text-decoration:none;color:inherit}
.card b{display:block}.price{font-size:1.3rem;font-weight:700;margin:.4em 0}.notice{color:var(--muted);padding:40px 0;text-align:center}
.state{text-align:center;padding:12vh 0 40px}.state h1{font-size:1.3rem;margin:0 0 .4em}.state p{color:var(--muted);margin:.3em 0}
.state .retry{display:inline-block;margin-top:1em;padding:10px 20px;border-radius:var(--radius-sm);background:var(--accent);color:var(--accent-ink);text-decoration:none;font-weight:600}
.visit{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:24px 0;padding:14px;border:1px solid var(--line);border-radius:var(--radius)}.visit dt{color:var(--muted)}.visit dd{margin:0}
hr.sep{border:0;border-top:1px solid var(--line);margin:28px 0}footer{margin-top:40px;font-size:.8rem;color:var(--muted)}
.screen{cursor:none}.screen .call{cursor:auto}.screen main{max-width:none;padding:4vh 5vw}.screen .state{padding-top:30vh}.screen .state h1{font-size:5vh}.screen .state p{font-size:3vh}.screen h1{font-size:5vh}.screen .summary{font-size:3vh}.screen .body{font-size:3vh}
.screen .dots{position:fixed;bottom:2vh;right:3vw;color:var(--muted);font-size:2vh}
.video-slide{position:fixed;inset:0;background:black}.has-call .video-slide{bottom:14vh}.video-slide iframe{width:100%;height:100%;border:0;display:block}
.langs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 1em}.langs a{border:1px solid var(--line-strong);border-radius:var(--radius-full);padding:2px 10px;text-decoration:none;font-size:.9rem}
.langs a.on{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}.guide{white-space:pre-wrap}.video{display:inline-block;margin:.6em 0;font-weight:600}
.call{position:fixed;left:0;right:0;bottom:0;background:var(--surface-2);border-top:1px solid var(--line);padding:1.5vh 3vw;display:flex;gap:1.5vw;align-items:center;flex-wrap:wrap}
.call form{display:flex;gap:1.5vw;flex-wrap:wrap;margin:0}.call button{font-size:2.6vh;padding:1.2vh 2.4vw;border-radius:1vh;border:0;background:var(--accent);color:var(--accent-ink)}
.call .done{font-size:2.8vh;font-weight:700;color:var(--ok)}.screen.has-call main{padding-bottom:16vh}
@media print{@page{margin:10mm}main{padding:0}}
.pop main{max-width:none}.pop.a4 main{width:190mm}.pop.a5 main{width:128mm}.pop.card main{width:85mm;font-size:.8rem}
.pop h1{font-size:2rem}.pop.card h1{font-size:1.2rem}.pop .qr{width:32mm;float:right;margin:0 0 4mm 6mm}.pop.card .qr{width:22mm}
.pop .pname{font-size:1.1rem;font-weight:600;margin:.2em 0 0}.pop .price{font-size:2.4rem;color:var(--bad);margin:0 0 .4em}.pop.card .price{font-size:1.4rem}
.tags main{max-width:none;width:190mm;padding:0}.tags .sheet{display:grid;gap:3mm}.tags.small .sheet{grid-template-columns:repeat(3,minmax(0,1fr))}.tags.large .sheet{grid-template-columns:repeat(2,minmax(0,1fr))}
.tag{border:1px dashed var(--line-strong);border-radius:var(--radius-sm);padding:3mm 4mm;break-inside:avoid;display:flex;flex-direction:column;justify-content:space-between}
.tags.small .tag{height:33mm}.tags.large .tag{height:64mm}.tag .tn{font-weight:600;line-height:1.3;margin:0}.tags.large .tag .tn{font-size:1.3rem}
.tag .ts{color:var(--muted);font-size:.75rem;margin:0}.tag .tp{font-size:1.5rem;font-weight:700;color:var(--bad);margin:0;text-align:right}.tags.large .tag .tp{font-size:2.6rem}
.tag .tp.none{color:var(--muted);font-size:.9rem;font-weight:400}.tags .hint{color:var(--muted);font-size:.85rem;margin:0 0 4mm}@media print{.tags .hint{display:none}}
`;

/*
 * 이미지 공개 판단: 자료함 이미지는 공개된 콘텐츠·게시된 홈페이지에서 쓰일 때만 누구에게나 낸다.
 * 미리보기·POP 인쇄(로그인 사용자)는 격리된 문서라 쿠키가 가지 않으므로, 1시간짜리 서명 주소(?pt=)로 낸다.
 */
let mediaKey: Buffer | null = null;
export function configureMediaSigning(secret: string) {
  mediaKey = createHash('sha256').update(`o4o-media:${secret}`).digest();
}
const PREVIEW_MEDIA_SECONDS = 3600;
const mediaSig = (id: string, exp: number) => createHmac('sha256', mediaKey!).update(`${id}.${exp}`).digest('base64url').slice(0, 22);
function signMedia(html: string) {
  if (!mediaKey) return html;
  const exp = Math.floor(Date.now() / 1000) + PREVIEW_MEDIA_SECONDS;
  return html.replace(/\/pub\/m\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?![?\w-])/g, (_m, id: string) => `/pub/m/${id}?pt=${exp}.${mediaSig(id, exp)}`);
}
function mediaTokenValid(id: string, pt: string | undefined) {
  if (!mediaKey || !pt) return false;
  const m = /^(\d{10})\.([A-Za-z0-9_-]{22})$/.exec(pt);
  if (!m || Number(m[1]) < Date.now() / 1000) return false;
  const want = Buffer.from(mediaSig(id, Number(m[1])));
  const got = Buffer.from(m[2]!);
  return want.length === got.length && timingSafeEqual(want, got);
}

/**
 * 공개 화면이 쓰는 서비스 이름: 이 화면을 낸 서버(앱)가 시작할 때 정한 이름.
 * 서버마다 서비스는 하나지만, 시험처럼 한 프로세스에 두 서비스 서버를 띄워도 섞이지 않게 앱에 기억해 둔다.
 */
const SERVICE_KEY = 'o4oPublicServiceName';
const nameOf = (reply: FastifyReply) => (reply.server as unknown as Record<string, string | undefined>)[SERVICE_KEY] ?? serviceName();

/**
 * 공개 화면 탭 아이콘. retailtok 은 대표자가 확정한 '공개 홈페이지' 아이콘(2026-12-16).
 * O4O Retail 공개 매장·조합 페이지는 매장 자체 브랜드라 O4O 파비콘을 쓰지 않는다(빈 아이콘, 2026-12-10 결정 유지).
 */
const publicIcons = (name: string) =>
  name === serviceNames.retailtok
    ? `<link rel="icon" href="${RETAILTOK_BRAND_DIR}/space/pub.ico" sizes="any"><link rel="icon" type="image/png" href="${RETAILTOK_BRAND_DIR}/space/pub-32.png" sizes="32x32"><link rel="apple-touch-icon" href="${RETAILTOK_BRAND_DIR}/space/pub-180.png">`
    : '<link rel="icon" href="data:,">';

function page(
  reply: FastifyReply,
  mode: Mode,
  opts: { title: string; html: string; status?: number; index?: boolean; bodyClass?: string; head?: string; lang?: string; allowForm?: boolean; bare?: boolean; style?: string; frameSrc?: string | undefined },
) {
  const html = mode === 'preview' || mode === 'print' ? signMedia(opts.html) : opts.html;
  const body = opts.bare ? html : `<main>${html}</main>`;
  const doc = `<!doctype html><html lang="${opts.lang ?? 'ko'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title)}</title>${publicIcons(nameOf(reply))}${opts.head ?? ''}<style>${STYLE}${opts.style ?? ''}</style></head><body class="${opts.bodyClass ?? ''}">${body}</body></html>`;
  return reply
    .status(opts.status ?? 200)
    .header('content-type', 'text/html; charset=utf-8')
    .header('content-security-policy', csp(mode, opts.allowForm, opts.frameSrc))
    .header('x-content-type-options', 'nosniff')
    .header('referrer-policy', 'no-referrer')
    .header('cache-control', mode === 'public' || mode === 'screen' ? 'no-store' : 'private, no-store')
    .header('x-robots-tag', opts.index ? 'all' : 'noindex, nofollow')
    .send(doc);
}

/**
 * 상태 화면(손님 휴대폰·매장 TV 공통 틀): 제목 한 줄 + 설명 + (휴대폰) 다시 시도 단추.
 * 404 찾을 수 없음 · 410 안내 종료 · 403 일시 중지 · 503/429 잠시 오류를 같은 모양으로 보인다.
 */
const stateHtml = (title: string, lines: string[], retryHref?: string) =>
  `<div class="state" role="status"><h1>${esc(title)}</h1>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}${retryHref != null ? `<a class="retry" href="${esc(retryHref)}">다시 시도</a>` : ''}</div>`;

// 화면(TV)이 꺼진 동안에도 5분마다 다시 확인해, 매장이 다시 켜면 사람 손 없이 돌아온다
const gone = (reply: FastifyReply, mode: Mode = 'public') =>
  page(reply, mode, {
    title: '안내 종료',
    status: 410,
    bodyClass: mode === 'screen' ? 'screen' : undefined,
    head: mode === 'screen' ? '<meta http-equiv="refresh" content="300">' : undefined,
    html: stateHtml('안내가 끝났습니다', ['이 안내는 더 이상 제공하지 않습니다.', '매장에 직접 문의해 주세요.']),
  });

/**
 * 매장 구독이 없거나 끝나 공개 화면을 멈춘 상태. 주소와 자료는 보관하며, 다시 구독하면 그대로 열린다.
 * 검색에 남지 않게 noindex, 화면(TV)은 5분마다 다시 확인한다.
 */
const paused = (reply: FastifyReply, mode: Mode = 'public') =>
  page(reply, mode, {
    title: '안내 일시 중지',
    status: 403,
    bodyClass: mode === 'screen' ? 'screen' : undefined,
    head: mode === 'screen' ? '<meta http-equiv="refresh" content="300">' : undefined,
    html: stateHtml('잠시 쉬고 있습니다', ['이 매장의 온라인 안내가 지금은 중지되어 있습니다.', '매장에 직접 문의해 주세요.']),
  });

/** 화면(TV) 재시도 간격: 처음 retrySeconds, 실패가 이어지면 두 배씩 늘려 5분까지(서버가 힘들 때 TV 들이 한꺼번에 몰리지 않게) */
export function screenRetrySeconds(base: number, attempt: number) {
  return Math.min(300, base * 2 ** Math.min(Math.max(attempt, 0), 8));
}

/**
 * 일시 오류(서버·DB·요청 제한). 화면(TV)은 스스로 다시 열고(간격을 늘려 가며), 휴대폰은 다시 시도 단추를 보인다.
 * url 은 요청 주소 전체(쿼리 포함). 화면은 ?retry=n 을 붙여 몇 번째 재시도인지 센다(성공하면 쿼리가 무시된다).
 */
export function temporaryErrorPage(reply: FastifyReply, url: string, status = 503, retrySeconds = 30) {
  const [raw, query = ''] = url.split('?') as [string, string?];
  // 직원 호출(POST …/call)이 실패하면 화면 주소로 돌아가 다시 연다
  const path = raw.replace(/^(\/pub\/s\/[^/]+)\/call$/, '$1');
  if (path.startsWith('/pub/m/')) return reply.status(status).header('retry-after', String(retrySeconds)).header('cache-control', 'no-store').send();
  const screen = path.startsWith('/pub/s/');
  const q = new URLSearchParams(query);
  const attempt = Number(q.get('retry') ?? 0) || 0;
  const wait = screen ? screenRetrySeconds(retrySeconds, attempt) : retrySeconds;
  q.set('retry', String(Math.min(attempt + 1, 99)));
  reply.header('retry-after', String(wait));
  return page(reply, screen ? 'screen' : 'public', {
    title: '잠시 후 다시 시도',
    status,
    bodyClass: screen ? 'screen' : undefined,
    head: screen ? `<meta http-equiv="refresh" content="${wait};url=${esc(`${path}?${q.toString()}`)}">` : undefined,
    html: screen
      ? stateHtml('잠시 연결이 원활하지 않습니다', ['곧 자동으로 다시 엽니다.'])
      : stateHtml('잠시 연결이 원활하지 않습니다', ['잠시 후 다시 시도해 주세요.'], ''),
  });
}
const missing = (reply: FastifyReply) =>
  page(reply, 'public', { title: '찾을 수 없음', status: 404, html: stateHtml('페이지를 찾을 수 없습니다', ['주소나 QR 코드를 다시 확인해 주세요.']) });

function contentBlock(c: { title: string; summary: string | null; body: string; attributionRequired?: boolean; attributionText?: string | null }, heading: 'h1' | 'h2' = 'h1') {
  // 원본이 출처 표시를 요구하면 공개 화면에 함께 보인다(콘텐츠 이용 권리)
  const credit = c.attributionRequired && c.attributionText ? `<p class="credit">출처: ${esc(c.attributionText)}</p>` : '';
  return `<${heading}>${esc(c.title)}</${heading}>${c.summary ? `<p class="summary">${esc(c.summary)}</p>` : ''}<div class="body">${c.body}</div>${credit}`;
}

/** 화면 미리보기·POP 인쇄 (로그인 사용자용, 같은 격리) */
export function renderPreview(reply: FastifyReply, p: PreviewPage) {
  if (p.kind === 'preview') return page(reply, 'preview', { title: p.title, html: contentBlock(p) });
  if (p.kind === 'tags') {
    // 가격표 여러 장: A4 한 장에 작은 표 24장(3×8) 또는 큰 표 8장(2×4), 자르는 선은 점선
    const tags = (p.tags ?? [])
      .map((t) => {
        const sub = [t.brand, t.spec].filter(Boolean).join(' · ');
        const price = t.priceWon != null ? `<p class="tp">${t.priceWon.toLocaleString('ko-KR')}원</p>` : '<p class="tp none">판매가 미입력</p>';
        return `<div class="tag"><div><p class="tn">${esc(t.name)}</p>${sub ? `<p class="ts">${esc(sub)}</p>` : ''}</div>${price}</div>`;
      })
      .join('');
    return page(reply, 'print', {
      title: p.title,
      bodyClass: `tags ${p.layout === 'large' ? 'large' : 'small'}`,
      html: `<p class="hint">브라우저 인쇄(Ctrl+P)로 A4 에 인쇄하세요. 여백은 '기본', 배율은 100%.</p><div class="sheet">${tags}</div>`,
    });
  }
  const price = p.price
    ? `<p class="pname">${esc(p.price.name)}</p>${p.price.priceWon != null ? `<p class="price">${p.price.priceWon.toLocaleString('ko-KR')}원</p>` : ''}`
    : '';
  const qr = p.qrSvg ? `<div class="qr">${p.qrSvg}</div>` : '';
  return page(reply, 'print', {
    title: p.title,
    bodyClass: `pop ${p.layout ?? 'a4'}`,
    html: `${qr}<h1>${esc(p.title)}</h1>${price}${p.summary ? `<p class="summary">${esc(p.summary)}</p>` : ''}<div class="body">${p.body}</div>`,
  });
}

/**
 * 매장 공개 콘텐츠 가운데 지금 홈페이지·콘텐츠 QR·TV 로 공개된 것(/pub/c 주소 공개 조건).
 * TV 는 켜진 화면에서 지금 편성 시간(요일·시각)에 든 항목만 친다. 상품 QR 은 자기 페이지 안에서 연결 콘텐츠를 따로 보인다.
 */
async function publishedIds(db: Db, orgId: string, items: { id: string; onHomepage: boolean }[]) {
  const ids = items.map((c) => c.id);
  const out = new Set<string>();
  if (!ids.length) return out;
  if (items.some((c) => c.onHomepage)) {
    const [site] = await db.select({ on: storeSites.enabled }).from(storeSites).where(eq(storeSites.orgId, orgId));
    if (site?.on) for (const c of items) if (c.onHomepage) out.add(c.id);
  }
  const qr = await db.select({ id: qrCodes.contentId }).from(qrCodes).where(and(eq(qrCodes.orgId, orgId), eq(qrCodes.active, true), inArray(qrCodes.contentId, ids)));
  for (const q of qr) if (q.id) out.add(q.id);
  const now = new Date();
  const tv = await db.select({ items: screens.items }).from(screens).where(and(eq(screens.orgId, orgId), eq(screens.enabled, true)));
  for (const s of tv) for (const x of s.items) if (x.contentId && ids.includes(x.contentId) && screenItemActive(x, now)) out.add(x.contentId);
  return out;
}

/** 공개해도 되는 매장 콘텐츠 조건: 매장 소유(원본 아님)·ready·매장 활성 */
const publicContent = and(eq(contentItems.status, 'ready'), ne(contentItems.origin, 'original'), eq(organizations.status, 'active'), eq(organizations.kind, 'store'));

/* ───────────── 매장 홈페이지(게시본) ───────────── */

/** O4O 가 붙이는 영역(머리·바닥글·목록 묶음) 기본 모양. 사용자 CSS 는 .o4o-site 안에만 적용된다 */
const SITE_STYLE = `
.o4o-head{border-bottom:1px solid var(--line);padding:10px 16px;display:flex;flex-wrap:wrap;gap:6px 20px;align-items:center}
.o4o-brand{font-weight:700;color:inherit;text-decoration:none;font-size:1.05rem}
.o4o-head ul{list-style:none;display:flex;flex-wrap:wrap;gap:4px 14px;margin:0;padding:0}.o4o-head a[aria-current]{font-weight:700;text-decoration:underline}
.o4o-frame{contain:layout paint}
.o4o-site{max-width:960px;margin:0 auto;padding:16px 16px 32px}
.o4o-site img{max-width:100%;height:auto}
.o4o-products ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}
.o4o-product{border:1px solid var(--line);border-radius:var(--radius);padding:10px 12px}.o4o-product b{display:block}.o4o-price{font-weight:700}
.o4o-news a{display:block;border:1px solid var(--line);border-radius:var(--radius);padding:10px 14px;margin:8px 0;text-decoration:none;color:inherit}
.o4o-visit{display:grid;grid-template-columns:auto 1fr;gap:4px 12px}.o4o-visit dt{color:var(--muted)}.o4o-visit dd{margin:0}
.o4o-foot{border-top:1px solid var(--line);margin-top:24px;padding:16px;font-size:.8rem;color:var(--muted)}.o4o-foot p{margin:.2em 0}
.o4o-ask{font-size:.85rem;margin-left:4px}.o4o-stock{color:var(--muted);font-size:.85rem;margin:.6em 0}
.o4o-pages{display:flex;flex-wrap:wrap;gap:4px;margin:12px 0}.o4o-pages a,.o4o-pages span{min-width:2.4em;padding:6px 8px;text-align:center;border-radius:var(--radius-sm)}
.o4o-pages a{border:1px solid var(--line);text-decoration:none}.o4o-pages a[aria-current]{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.o4o-ask-store{display:inline-block;margin:0 8px 6px 0;padding:8px 14px;border-radius:var(--radius-sm);background:var(--accent);color:var(--accent-ink);text-decoration:none;font-weight:600;font-size:.9rem}
`;

export interface SiteStoreRow {
  orgId: string;
  slug: string;
  title: string;
  intro: string;
  storeName: string;
  address: string | null;
  phone: string | null;
  hours: string | null;
  ceoName: string | null;
  bizNo: string | null;
  /** 시험·심사용 사업체: 주소를 아는 사람에게만 보이고 검색 색인·사이트맵에서 빠진다 */
  sandbox: boolean;
}

const siteRowColumns = {
  orgId: storeSites.orgId,
  slug: storeSites.slug,
  title: storeSites.title,
  intro: storeSites.intro,
  storeName: organizations.name,
  address: organizations.address,
  phone: organizations.phone,
  hours: organizations.businessHours,
  ceoName: organizations.ceoName,
  bizNo: organizations.bizNo,
  sandbox: organizations.sandbox,
};

export async function siteStoreRow(db: Db, orgId: string): Promise<SiteStoreRow | null> {
  const [row] = await db.select(siteRowColumns).from(storeSites).innerJoin(organizations, eq(organizations.id, storeSites.orgId)).where(eq(storeSites.orgId, orgId));
  return row ?? null;
}

/** 홈페이지 상품 목록 한 쪽에 보이는 수. 상품이 많으면 쪽 링크(?p=)로 나눈다(한 번에 다 읽지 않음, 로봇도 링크를 따라감) */
export const SITE_PRODUCTS_PER_PAGE = 60;
/** 쪽 번호 상한(60 × 500 = 3만 개). 그 뒤 쪽은 없는 쪽으로 본다 */
const SITE_PRODUCT_PAGES_MAX = 500;

/** 홈페이지 상품 목록 한 쪽: 매장 판매 상품(이름·판매가·브랜드, 검증된 상품의 바코드)과 전체 수 */
async function siteProducts(db: Db, orgId: string, pageNo = 1) {
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      priceWon: storeListings.priceWon,
      brand: products.brand,
      gtin: sql<string | null>`case when ${products.status} = 'verified' and ${products.barcode} ~ '^[0-9]{8,14}$' then ${products.barcode} end`,
      total: sql<number>`count(*) over ()::int`,
    })
    .from(storeListings)
    .innerJoin(products, eq(products.id, storeListings.productId))
    .where(eq(storeListings.storeOrgId, orgId))
    .orderBy(products.name, products.id)
    .limit(SITE_PRODUCTS_PER_PAGE)
    .offset((pageNo - 1) * SITE_PRODUCTS_PER_PAGE);
  let total = rows[0]?.total ?? 0;
  if (!rows.length && pageNo > 1) {
    // 없는 쪽: 전체 수만 알려 준다(쪽 링크를 그릴 수 있게)
    const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(storeListings).where(eq(storeListings.storeOrgId, orgId));
    total = c?.n ?? 0;
  }
  return { items: rows, total };
}

/** PlayMCP에는 검색을 허용한 공개 홈페이지 제목과 링크만 반환한다. */
/**
 * 공개로 보는 매장의 범위. 기본은 실제 쪽(시험 아님) 매장.
 * 시험·심사용 계정이면 그 계정의 지정 매장(sandboxStores, store-messages 의 designatedStores)만 본다:
 * 그 계정이 문의할 수 있는 매장과 찾는 매장이 같아야 '찾기 → 문의' 가 이어진다. 실제 회원·비회원 결과는 그대로.
 */
const visibleSite = (view?: { sandboxStores: string[] }) =>
  view ? and(eq(organizations.sandbox, true), view.sandboxStores.length ? inArray(storeSites.orgId, view.sandboxStores) : sql`false`) : eq(organizations.sandbox, false);

export async function publicDirectory(db: Db, origin: string, filter: { query: string } | { slug: string }, view?: { sandboxStores: string[] }) {
  const sites = await db.select({ slug: storeSites.slug, title: storeSites.title, orgId: storeSites.orgId })
    .from(storeSites).innerJoin(organizations, eq(organizations.id, storeSites.orgId))
    .where(and(eq(storeSites.enabled, true), eq(organizations.status, 'active'), visibleSite(view),
      'slug' in filter ? eq(storeSites.slug, filter.slug) : sql`strpos(lower(${storeSites.title}), lower(${filter.query})) > 0`))
    .orderBy(storeSites.slug).limit(12);
  const result = [];
  for (const site of sites) {
    if (await storeServiceLimited(db, site.orgId)) continue;
    result.push({ slug: site.slug, title: site.title.slice(0, 150), url: siteUrl(origin, site.slug, '') });
  }
  return result;
}

/** '상품'·'전체'처럼 상품 이름이 아닌 말로 찾으면 거르지 않고 공개 상품을 보여 준다(AI 가 "어떤 상품이 있어?"를 그대로 넘김) */
const ALL_PRODUCTS_WORDS = new Set(['상품', '제품', '전체', '전체 상품', '모든 상품', '상품 목록', '목록', '판매 상품', '취급 상품', '물건', '*', 'all', 'products', 'product']);

export async function publicProductSearch(db: Db, origin: string, slug: string, query: string, view?: { sandboxStores: string[] }) {
  const words = ALL_PRODUCTS_WORDS.has(query.trim().toLowerCase()) ? '' : query.trim();
  const [site] = await db.select({ orgId: storeSites.orgId, published: storeSites.published })
    .from(storeSites).innerJoin(organizations, eq(organizations.id, storeSites.orgId))
    .where(and(eq(storeSites.slug, slug), eq(storeSites.enabled, true), eq(organizations.status, 'active'), visibleSite(view)));
  const page = site?.published?.pages.find(p => /\{\{\s*block:products\s*\}\}/.test(p.html));
  if (!site || !page || await storeServiceLimited(db, site.orgId)) return [];
  // 상품이 많아도 빠지지 않게 DB 에서 이름으로 찾는다(이름순 최대 12개, 결과 모양은 그대로)
  const items = await db
    .select({ name: products.name })
    .from(storeListings)
    .innerJoin(products, eq(products.id, storeListings.productId))
    .where(and(eq(storeListings.storeOrgId, site.orgId), words ? sql`strpos(lower(${products.name}), lower(${words})) > 0` : undefined))
    .orderBy(products.name)
    .limit(12);
  return items.map((p) => ({ name: p.name.slice(0, 160), url: siteUrl(origin, slug, page.path) }));
}

/* ───────────── 공동 매장 찾기(O4O Retail·retailtok, IR-O4O-RETAIL-JOINT-STORE-SEARCH-V1 2안) ───────────── */

/** 매장 찾기 결과 한 줄: 홈페이지에 이미 공개한 값만(내부 ID·전화·회원 정보 없음) */
export interface StoreHit {
  service: string;
  name: string;
  title: string;
  intro: string;
  address: string;
  /** 검색어에 맞은 홈페이지 공개 상품 이름(재고 보유를 뜻하지 않는다) */
  products: string[];
  homeUrl: string;
  inquiryUrl: string;
}

export const STORE_SEARCH_LIMIT = 20;
const STORE_HIT_PRODUCTS = 3;
const HAS_PRODUCTS_BLOCK = '\\{\\{\\s*block:products\\s*\\}\\}';

/**
 * 이 서비스의 공개 매장 찾기: 매장명·홈페이지 제목·소개·공개 주소·공개 상품명(상품 목록을 게시한 홈페이지만).
 * 띄어 쓴 낱말은 모두 맞아야 한다. 공개 기준은 sitemap 의 listedSites 와 같다(켜짐·운영 중·시험 아님·이용 제한 아님).
 * 상대 서비스를 부르지 않는다(공동 결과 합치기는 /api/public/find 만 한다: 서로 부르는 순환 없음).
 */
export async function publicStoreSearch(db: Db, opts: { publicOrigin: string; apexOrigin: string; service: string }, q: string): Promise<StoreHit[]> {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5);
  if (!words.length) return [];
  const listsProducts = sql`${storeSites.published}::text ~ ${HAS_PRODUCTS_BLOCK}`;
  const productMatch = (w: string) =>
    sql`exists (select 1 from store_listings sl join products p on p.id = sl.product_id where sl.store_org_id = ${storeSites.orgId} and strpos(lower(p.name), ${w}) > 0)`;
  const wordMatch = (w: string) =>
    sql`(strpos(lower(${organizations.name}), ${w}) > 0 or strpos(lower(${storeSites.title}), ${w}) > 0 or strpos(lower(${storeSites.intro}), ${w}) > 0 or strpos(lower(coalesce(${organizations.address}, '')), ${w}) > 0 or (${listsProducts} and ${productMatch(w)}))`;
  const limited = serviceGateEnforced(db);
  const rows = await db
    .select({ orgId: storeSites.orgId, slug: storeSites.slug, title: storeSites.title, intro: storeSites.intro, name: organizations.name, address: organizations.address, listsProducts: sql<boolean>`${listsProducts}` })
    .from(storeSites)
    .innerJoin(organizations, eq(organizations.id, storeSites.orgId))
    .where(
      and(
        eq(storeSites.enabled, true),
        eq(organizations.status, 'active'),
        eq(organizations.sandbox, false),
        limited ? sql`exists (select 1 from subscriptions s where s.org_id = ${storeSites.orgId} and s.status in ('active','past_due','canceled'))` : undefined,
        ...words.map(wordMatch),
      ),
    )
    .orderBy(organizations.name, storeSites.slug)
    .limit(STORE_SEARCH_LIMIT);
  const hits: StoreHit[] = [];
  for (const r of rows) {
    // 검색어에 맞은 공개 상품 이름 몇 개(상품 목록을 게시한 홈페이지만)
    const matched = r.listsProducts
      ? await db
          .select({ name: products.name })
          .from(storeListings)
          .innerJoin(products, eq(products.id, storeListings.productId))
          .where(and(eq(storeListings.storeOrgId, r.orgId), sql`(${sql.join(words.map((w) => sql`strpos(lower(${products.name}), ${w}) > 0`), sql` or `)})`))
          .orderBy(products.name)
          .limit(STORE_HIT_PRODUCTS)
      : [];
    hits.push({
      service: opts.service,
      name: r.name.slice(0, 200),
      title: r.title.slice(0, 200),
      intro: r.intro.slice(0, 160),
      address: (r.address ?? '').slice(0, 300),
      products: matched.map((p) => p.name.slice(0, 160)),
      homeUrl: siteUrl(opts.publicOrigin, r.slug, ''),
      inquiryUrl: inquiryUrl(opts.apexOrigin, r.slug),
    });
  }
  return hits;
}

const webUrl = z.url().max(500).refine((u) => /^https?:\/\//.test(u));
const peerHit = z.object({
  service: z.string().min(1).max(40),
  name: z.string().max(200),
  title: z.string().max(200),
  intro: z.string().max(200),
  address: z.string().max(300),
  products: z.array(z.string().max(160)).max(STORE_HIT_PRODUCTS),
  homeUrl: webUrl,
  inquiryUrl: webUrl,
});
export const PEER_TIMEOUT_MS = 1500;

/** 상대 서비스의 자기 매장 찾기(/api/public/stores)를 한 번 부른다. 늦거나 실패하면 null(이쪽 검색은 그대로) */
async function peerStoreSearch(peerOrigin: string, q: string): Promise<StoreHit[] | null> {
  try {
    const res = await fetch(`${peerOrigin}/api/public/stores?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(PEER_TIMEOUT_MS), headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    const body = z.object({ stores: z.array(z.unknown()).max(STORE_SEARCH_LIMIT) }).safeParse(await res.json());
    if (!body.success) return null;
    return body.data.stores.flatMap((s) => {
      const p = peerHit.safeParse(s);
      return p.success ? [p.data] : [];
    });
  } catch {
    return null;
  }
}

const storeQuery = z.object({ q: z.string().trim().min(2).max(50) });

function storeSearchRoutes(app: FastifyInstance, db: Db, opts: { publicOrigin: string; apexOrigin: string; peerOrigin?: string | undefined }) {
  const service = (app as unknown as Record<string, string | undefined>)[SERVICE_KEY] ?? serviceName();
  const search = (q: string) => publicStoreSearch(db, { ...opts, service }, q);
  /** 이 서비스의 공개 매장만(상대 서비스가 부르는 주소). 상대를 다시 부르지 않는다 */
  app.get('/api/public/stores', async (request, reply) => {
    const parsed = storeQuery.safeParse(request.query);
    if (!parsed.success) return reply.status(400).send({ error: { code: 'BAD_QUERY', message: '검색어는 2~50자로 적어 주세요.' } });
    return reply.header('cache-control', 'public, max-age=60').send({ stores: await search(parsed.data.q) });
  });
  /** 공동 매장 찾기 화면용: 이 서비스 결과 + 상대 서비스 결과(1.5초 안에 온 것만). peerFailed 면 '일부를 불러오지 못함' 안내 */
  app.get('/api/public/find', async (request, reply) => {
    const parsed = storeQuery.safeParse(request.query);
    if (!parsed.success) return reply.status(400).send({ error: { code: 'BAD_QUERY', message: '검색어는 2~50자로 적어 주세요.' } });
    const [own, peer] = await Promise.all([search(parsed.data.q), opts.peerOrigin ? peerStoreSearch(opts.peerOrigin, parsed.data.q) : Promise.resolve([])]);
    const stores = [...own, ...(peer ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'ko') || a.service.localeCompare(b.service));
    return reply.header('cache-control', 'no-store').send({ stores, peerFailed: peer === null });
  });
}

async function siteNews(db: Db, orgId: string) {
  return db
    .select({ title: contentItems.title, summary: contentItems.summary, publicKey: contentItems.publicKey })
    .from(contentItems)
    .innerJoin(organizations, eq(organizations.id, contentItems.orgId))
    .where(and(eq(contentItems.orgId, orgId), eq(contentItems.onHomepage, true), publicContent))
    .orderBy(desc(contentItems.updatedAt))
    .limit(100);
}

const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

function visitList(row: Pick<SiteStoreRow, 'address' | 'phone' | 'hours'>, cls: string) {
  const visit = [
    row.address ? `<dt>주소</dt><dd>${esc(row.address)}</dd>` : '',
    row.phone ? `<dt>전화</dt><dd><a href="${esc(telHref(row.phone))}">${esc(row.phone)}</a></dd>` : '',
    row.hours ? `<dt>영업시간</dt><dd>${esc(row.hours)}</dd>` : '',
  ].join('');
  return visit ? `<dl class="${cls}">${visit}</dl>` : '';
}

/** 매장 구조화 정보(Schema.org Store = LocalBusiness 의 한 종류). @id 로 상품·콘텐츠가 같은 매장을 가리킨다 */
const storeId = (homeUrl: string) => `${homeUrl}#store`;
function storeLd(row: SiteStoreRow, url: string): Exclude<Store, string> {
  return {
    '@type': 'Store',
    '@id': storeId(url),
    name: row.storeName,
    url,
    description: row.intro || undefined,
    telephone: row.phone || undefined,
    address: row.address ? { '@type': 'PostalAddress', streetAddress: row.address, addressCountry: 'KR' } : undefined,
  };
}
const storeJsonLd = (row: SiteStoreRow, url: string) => jsonLd(storeLd(row, url));

/**
 * 손님이 매장에 문의하는 주소(대표 주소의 내 문의 화면). 로그인하지 않았으면 로그인 뒤 돌아온다.
 * 문의는 기존 문의 대화방(매장 알림·답변 알림)을 그대로 쓴다.
 */
export const inquiryUrl = (apexOrigin: string, slug: string, product?: string) =>
  `${apexOrigin}/my/messages?store=${encodeURIComponent(slug)}${product ? `&product=${encodeURIComponent(product.slice(0, 100))}` : ''}`;

const PLACEHOLDER = /\{\{\s*(block:[a-z]+|link:[a-z0-9-]*|[a-z]+\.[a-z]+)\s*\}\}/g;

/** 공동 매장 찾기 화면(대표 주소) */
export const findUrl = (apexOrigin: string) => `${apexOrigin}/find`;

export const siteUrl = (origin: string, slug: string, path: string) => `${origin}/pub/h/${slug}${path ? `/${path}` : ''}`;

/** 상품 목록 쪽 링크: 처음·이전·현재 앞뒤 2쪽·다음·끝. 로봇은 이 링크를 따라 모든 상품에 닿는다 */
function productPager(base: string, current: number, pages: number) {
  if (pages <= 1) return '';
  const href = (n: number) => esc(n === 1 ? base : `${base}?p=${n}`);
  const nums = [...new Set([1, current - 2, current - 1, current, current + 1, current + 2, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const parts: string[] = [];
  if (current > 1) parts.push(`<a href="${href(current - 1)}" rel="prev">이전</a>`);
  nums.forEach((n, i) => {
    if (i && n - nums[i - 1]! > 1) parts.push('<span>…</span>');
    parts.push(n === current ? `<a href="${href(n)}" aria-current="page">${n}</a>` : `<a href="${href(n)}">${n}</a>`);
  });
  if (current < pages) parts.push(`<a href="${href(current + 1)}" rel="next">다음</a>`);
  return `<nav class="o4o-pages" aria-label="상품 목록 쪽">${parts.join('')}</nav>`;
}

/**
 * 게시본(또는 미리보기 초안) 한 페이지를 그린다.
 * 매장 정보·상품·소식은 그릴 때마다 지금 자료로 채운다(디자인과 자료를 나눠 보관).
 * 상품은 쪽(productPage)마다 SITE_PRODUCTS_PER_PAGE 개씩. 없는 쪽은 404.
 */
export async function renderSitePage(
  db: Db,
  reply: FastifyReply,
  mode: 'public' | 'preview',
  row: SiteStoreRow,
  doc: SiteDoc,
  path: string,
  publicOrigin: string,
  opts: { productPage?: number; apexOrigin?: string } = {},
) {
  const pg = doc.pages.find((p) => p.path === path);
  if (!pg) return missing(reply);
  const uses = (name: string) => new RegExp(`\\{\\{\\s*block:${name}\\s*\\}\\}`).test(pg.html);
  const productPage = uses('products') ? (opts.productPage ?? 1) : 1;
  const { items, total } = uses('products') ? await siteProducts(db, row.orgId, productPage) : { items: [], total: 0 };
  const pages = Math.max(1, Math.ceil(total / SITE_PRODUCTS_PER_PAGE));
  if (productPage > pages) return missing(reply);
  const news = uses('news') ? await siteNews(db, row.orgId) : [];
  const link = (p: string) => (mode === 'preview' ? '#' : `/pub/h/${row.slug}${p ? `/${p}` : ''}`);
  // 문의 받는 매장(시험 사업체 아님)만 문의 링크를 단다. 미리보기는 모양만
  const ask = (product?: string) =>
    mode === 'preview' ? '#' : !row.sandbox && opts.apexOrigin ? inquiryUrl(opts.apexOrigin, row.slug, product) : null;
  const fields: Record<string, string> = {
    'store.name': row.storeName,
    'store.address': row.address ?? '',
    'store.phone': row.phone ?? '',
    'store.hours': row.hours ?? '',
    'site.title': row.title,
    'site.intro': row.intro,
  };
  const blocks: Record<string, () => string> = {
    products: () =>
      `<section class="o4o-products"><ul>${items
        .map((p) => {
          const a = ask(p.name);
          return `<li class="o4o-product"><b>${esc(p.name)}</b>${p.priceWon != null ? `<span class="o4o-price">${p.priceWon.toLocaleString('ko-KR')}원</span>` : ''}${a ? ` <a class="o4o-ask" href="${esc(a)}">문의</a>` : ''}</li>`;
        })
        .join('')}</ul>${items.length ? '<p class="o4o-stock">재고·품절은 매장에 문의해 주세요.</p>' : '<p>준비 중입니다.</p>'}${productPager(link(path), productPage, pages)}</section>`,
    news: () =>
      `<section class="o4o-news">${
        news.length
          ? news.map((c) => `<a href="/pub/c/${esc(c.publicKey)}"><b>${esc(c.title)}</b>${c.summary ? `<br><span>${esc(c.summary)}</span>` : ''}</a>`).join('')
          : '<p>아직 올린 소식이 없습니다.</p>'
      }</section>`,
    visit: () => visitList(row, 'o4o-visit'),
  };
  const html = pg.html.replace(PLACEHOLDER, (m, key: string) => {
    if (key.startsWith('block:')) return blocks[key.slice(6)]?.() ?? '';
    if (key.startsWith('link:')) return esc(link(key.slice(5)));
    return key in fields ? esc(fields[key]!) : m;
  });
  const nav = doc.pages
    .filter((p) => p.inNav)
    .map((p) => `<li><a href="${esc(link(p.path))}"${p.path === path ? ' aria-current="page"' : ''}>${esc(p.title)}</a></li>`)
    .join('');
  // 사업자 정보: 사용자 디자인과 무관하게 항상 보인다(전자상거래 표시 사항)
  const biz = [
    `상호 ${esc(row.storeName)}`,
    row.ceoName ? `대표 ${esc(row.ceoName)}` : '',
    row.bizNo ? `사업자등록번호 ${esc(row.bizNo)}` : '',
  ].filter(Boolean).join(' · ');
  const contact = [row.address ? esc(row.address) : '', row.phone ? `전화 <a href="${esc(telHref(row.phone))}">${esc(row.phone)}</a>` : '']
    .filter(Boolean)
    .join(' · ');
  const storeAsk = ask();
  const pageUrl = siteUrl(publicOrigin, row.slug, path);
  const url = productPage > 1 ? `${pageUrl}?p=${productPage}` : pageUrl;
  const homeUrl = siteUrl(publicOrigin, row.slug, '');
  const productLd =
    items.length > 0
      ? jsonLd({
          '@type': 'ItemList',
          name: `${row.storeName} 판매 상품`,
          numberOfItems: total,
          itemListElement: items.map((p, i) => ({
            '@type': 'ListItem',
            position: (productPage - 1) * SITE_PRODUCTS_PER_PAGE + i + 1,
            item: {
              '@type': 'Product',
              name: p.name,
              brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined,
              gtin: p.gtin ?? undefined,
              // 가격만 낸다. 재고는 실시간으로 알 수 없어 availability 를 적지 않는다(재고는 매장에 문의)
              offers: p.priceWon != null ? { '@type': 'Offer', price: p.priceWon, priceCurrency: 'KRW', seller: { '@id': storeId(homeUrl) } } : undefined,
            } satisfies Product,
          })),
        } satisfies ItemList)
      : '';
  const baseTitle = path ? `${pg.title} — ${row.title}` : row.title;
  const title = productPage > 1 ? `${baseTitle} (상품 ${productPage}쪽)` : baseTitle;
  const description = pg.description || row.intro;
  const head = [
    description ? `<meta name="description" content="${esc(description)}">` : '',
    mode === 'public' ? `<link rel="canonical" href="${esc(url)}">` : '',
    `<meta property="og:title" content="${esc(title)}"><meta property="og:type" content="website"><meta property="og:url" content="${esc(url)}"><meta property="og:site_name" content="${esc(row.title)}">`,
    description ? `<meta property="og:description" content="${esc(description)}">` : '',
    storeJsonLd(row, homeUrl),
    productLd,
  ].join('');
  return page(reply, mode, {
    title,
    index: mode === 'public' && !row.sandbox,
    bare: true,
    head,
    style: SITE_STYLE + doc.css,
    bodyClass: 'o4o-page',
    html: `<header class="o4o-head"><a class="o4o-brand" href="${esc(link(''))}">${esc(row.title)}</a>${nav ? `<nav aria-label="홈페이지 메뉴"><ul>${nav}</ul></nav>` : ''}</header><div class="o4o-frame"><main class="o4o-site" id="content">${html}</main></div><footer class="o4o-foot">${
      storeAsk ? `<p><a class="o4o-ask-store" href="${esc(storeAsk)}">이 매장에 문의하기</a><br>재고 확인·상품 구비 요청</p>` : ''
    }<p>${biz}</p>${contact ? `<p>${contact}</p>` : ''}<p>이 홈페이지는 ${esc(nameOf(reply))} 에서 운영합니다.${mode === 'public' && opts.apexOrigin ? ` <a href="${esc(findUrl(opts.apexOrigin))}">다른 매장 찾기</a>` : ''}</p></footer>`,
  });
}

/** 검색 로봇·미리보기 수집기는 세지 않는다 */
const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse|python|curl|wget/i;

/** 익명 방문 수(하루 합계). 방문자 정보는 남기지 않는다. 세기가 실패해도 페이지는 보인다 */
async function countView(db: Db, request: FastifyRequest, orgId: string, targetType: 'site' | 'content', targetKey: string) {
  if (BOT_UA.test(String(request.headers['user-agent'] ?? ''))) return;
  try {
    await db
      .insert(publicViewsDaily)
      .values({ orgId, targetType, targetKey, day: sql`(now() at time zone 'Asia/Seoul')::date`, count: 1 })
      .onConflictDoUpdate({
        target: [publicViewsDaily.orgId, publicViewsDaily.targetType, publicViewsDaily.targetKey, publicViewsDaily.day],
        set: { count: sql`${publicViewsDaily.count} + 1` },
      });
  } catch (err) {
    request.log.warn({ err }, 'public view count failed');
  }
}

/** 이 이미지가 지금 공개된 곳(사용 중인 매장 콘텐츠·켜진 홈페이지 게시본)에서 쓰이는가. 5분간 기억한다 */
const publicMediaCache = new Map<string, number>();
async function mediaIsPublic(db: Db, id: string) {
  const hit = publicMediaCache.get(id);
  if (hit && hit > Date.now()) return true;
  const path = `/pub/m/${id}`;
  const [row] = await db.execute<{ ok: boolean }>(sql`
    select (
      exists (select 1 from ${contentItems} c join ${organizations} o on o.id = c.org_id
              where c.status = 'ready' and c.origin <> 'original' and o.status = 'active' and o.kind = 'store' and strpos(c.body, ${path}) > 0)
      or exists (select 1 from ${storeSites} s join ${organizations} o on o.id = s.org_id
              where s.enabled and o.status = 'active' and strpos(coalesce(s.published::text, ''), ${path}) > 0)
    ) as ok`).then((r) => r.rows);
  if (!row?.ok) return false;
  if (publicMediaCache.size > 5000) publicMediaCache.clear();
  publicMediaCache.set(id, Date.now() + 5 * 60_000);
  return true;
}

/** 공개 경로의 오류는 JSON 대신 사람이 읽는 HTML 로(손님 휴대폰·매장 TV) */
export function publicRoutes(app: FastifyInstance, ctx: RequestContext, opts: { publicOrigin: string; apexOrigin: string; peerOrigin?: string | undefined }) {
  if (!app.hasDecorator(SERVICE_KEY)) app.decorate(SERVICE_KEY, serviceName());
  app.register(async (pub) => {
    pub.setErrorHandler((err, request, reply) => {
      const status = (err as { statusCode?: number }).statusCode;
      if (status && status >= 400 && status < 500) return missing(reply);
      request.log.error({ err }, 'public page error');
      return temporaryErrorPage(reply, request.url);
    });
    registerPublicRoutes(pub, ctx, opts);
  });
  searchRoutes(app, ctx.db, opts);
  storeSearchRoutes(app, ctx.db, opts);
}

function registerPublicRoutes(app: FastifyInstance, ctx: RequestContext, { publicOrigin, apexOrigin }: { publicOrigin: string; apexOrigin: string }) {
  const { db } = ctx;
  /** 상품 목록 쪽 번호(?p=). 범위 밖·잘못된 값은 첫 쪽 */
  const productPageOf = (query: unknown) => z.object({ p: z.coerce.number().int().min(1).max(SITE_PRODUCT_PAGES_MAX).catch(1).default(1) }).parse(query ?? {}).p;
  const key = z.string().regex(/^[A-Za-z0-9_-]{8,40}$/);

  app.get('/pub/m/:id', async (request, reply) => {
    const parsed = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!parsed.success) return reply.status(404).send();
    const { pt } = z.object({ pt: z.string().max(64).optional().catch(undefined) }).parse(request.query);
    const [a] = await db
      .select({ orgId: contentAssets.orgId, bytes: contentAssets.bytes, storageKey: contentAssets.storageKey, mimeType: contentAssets.mimeType })
      .from(contentAssets)
      .where(eq(contentAssets.id, parsed.data.id));
    if (!a) return reply.status(404).send();
    // 공개되지 않은 이미지: 서명 주소(미리보기·인쇄)나 그 사업체 구성원(자료함 화면)에게만
    let restricted = mediaTokenValid(parsed.data.id, pt);
    if (!restricted && !(await mediaIsPublic(db, parsed.data.id))) {
      const actor = request.headers.cookie ? await getActor(ctx, request) : null;
      const member = actor
        ? await db
            .select({ id: memberships.id })
            .from(memberships)
            .where(and(eq(memberships.orgId, a.orgId), eq(memberships.userId, actor.userId), eq(memberships.status, 'active')))
            .limit(1)
        : [];
      if (!member.length) return reply.status(404).header('cache-control', 'no-store').send();
      restricted = true;
    }
    const bytes = await readAssetBytes(ctx.files, a);
    if (!bytes) return reply.status(404).send();
    // 이미지 ID 의 내용은 바뀌지 않는다. 공개를 거두면 하루 안에 캐시에서도 사라지도록 하루만 캐시한다
    return reply
      .header('content-type', a.mimeType)
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'")
      // 격리된(opaque 출처) 공개·미리보기 문서에서도 불러야 하므로 cross-origin 으로 둔다
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('cache-control', restricted ? 'private, max-age=600' : 'public, max-age=86400')
      .send(bytes);
  });

  app.get('/pub/c/:key', async (request, reply) => {
    const parsed = z.object({ key }).safeParse(request.params);
    if (!parsed.success) return missing(reply);
    const [row] = await db
      .select({ c: contentItems, storeName: organizations.name, sandbox: organizations.sandbox, siteSlug: storeSites.slug, siteOn: storeSites.enabled })
      .from(contentItems)
      .innerJoin(organizations, eq(organizations.id, contentItems.orgId))
      .leftJoin(storeSites, eq(storeSites.orgId, contentItems.orgId))
      .where(and(eq(contentItems.publicKey, parsed.data.key), publicContent));
    if (!row || !(await publishedIds(db, row.c.orgId, [row.c])).has(row.c.id)) return gone(reply);
    if (await storeServiceLimited(db, row.c.orgId)) return paused(reply);
    await countView(db, request, row.c.orgId, 'content', row.c.id);
    const url = `${publicOrigin}/pub/c/${row.c.publicKey}`;
    const homeUrl = row.siteSlug && row.siteOn ? siteUrl(publicOrigin, row.siteSlug, '') : null;
    // 검색 색인: 홈페이지에 낸 매장 자체 글만. 공급자 글의 매장 사본은 매장마다 같은 글이라 보이기만 하고 색인하지 않는다
    const index = row.c.onHomepage && !row.sandbox && row.c.origin === 'own';
    const article: Article = {
      '@type': 'Article',
      headline: row.c.title.slice(0, 110),
      description: row.c.summary || undefined,
      url,
      dateModified: row.c.updatedAt.toISOString(),
      publisher: homeUrl ? { '@type': 'Store', '@id': storeId(homeUrl), name: row.storeName, url: homeUrl } : { '@type': 'Store', name: row.storeName },
    };
    return page(reply, 'public', {
      title: row.c.title,
      index,
      head: [
        row.c.summary ? `<meta name="description" content="${esc(row.c.summary)}">` : '',
        `<link rel="canonical" href="${esc(url)}">`,
        `<meta property="og:title" content="${esc(row.c.title)}"><meta property="og:type" content="article"><meta property="og:url" content="${esc(url)}">`,
        jsonLd(article),
      ].join(''),
      html: `<p class="store">${homeUrl ? `<a href="/pub/h/${esc(row.siteSlug!)}">${esc(row.storeName)}</a>` : esc(row.storeName)}</p>${contentBlock(row.c)}`,
    });
  });

  app.get('/pub/q/:code', async (request, reply) => {
    const parsed = z.object({ code: key }).safeParse(request.params);
    if (!parsed.success) return missing(reply);
    const [row] = await db
      .select({ q: qrCodes, storeName: organizations.name, orgStatus: organizations.status })
      .from(qrCodes)
      .innerJoin(organizations, eq(organizations.id, qrCodes.orgId))
      .where(eq(qrCodes.code, parsed.data.code));
    if (!row) return missing(reply);
    if (!row.q.active || row.q.blockedAt || row.orgStatus !== 'active') return gone(reply);
    if (await storeServiceLimited(db, row.q.orgId)) return paused(reply);
    const q = row.q;
    // QR 스캔 수는 세지 않는다(QR 통계 제외, 2026-12-09)
    const store = `<p class="store">${esc(row.storeName)}</p>`;

    if (q.targetType === 'link' && q.url) {
      return reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer').redirect(q.url, 302);
    }
    if (q.targetType === 'content' && q.contentId) {
      const [c] = await db
        .select({ c: contentItems })
        .from(contentItems)
        .innerJoin(organizations, eq(organizations.id, contentItems.orgId))
        .where(and(eq(contentItems.id, q.contentId), eq(contentItems.orgId, q.orgId), publicContent));
      if (!c) return gone(reply);
      return page(reply, 'public', { title: c.c.title, html: store + contentBlock(c.c) });
    }
    if (q.targetType === 'product' && q.productId) {
      const [p] = await db
        .select({ name: products.name, info: products.info, priceWon: storeListings.priceWon, videoUrl: storeListings.videoUrl })
        .from(storeListings)
        .innerJoin(products, eq(products.id, storeListings.productId))
        .where(and(eq(storeListings.storeOrgId, q.orgId), eq(storeListings.productId, q.productId)));
      if (!p) return gone(reply);
      // 언어별 안내: ?lang= 이 있으면 그 언어, 없으면 브라우저 언어, 안내가 없으면 한국어 본문
      const guides = await db
        .select({ lang: productGuides.lang, body: productGuides.body })
        .from(productGuides)
        .where(and(eq(productGuides.storeOrgId, q.orgId), eq(productGuides.productId, q.productId)));
      const have = new Map(guides.map((g) => [g.lang as GuideLang, g.body]));
      const asked = z.object({ lang: z.enum(guideLangs).optional().catch(undefined) }).parse(request.query).lang;
      const browser = String(request.headers['accept-language'] ?? '').split(',').map((x) => x.trim().slice(0, 2).toLowerCase()).find((x) => have.has(x as GuideLang)) as GuideLang | undefined;
      const lang: GuideLang = asked ?? browser ?? 'ko';
      const langLinks = have.size
        ? `<nav class="langs">${guideLangs
            .filter((l) => l === 'ko' || have.has(l))
            .map((l) => `<a href="?lang=${l}" class="${l === lang ? 'on' : ''}" hreflang="${l}">${esc(guideLangLabel[l])}</a>`)
            .join('')}</nav>`
        : '';
      const videoLabel: Record<GuideLang, string> = { ko: '▶ 상품 영상 보기', en: '▶ Watch video', zh: '▶ 观看视频', ja: '▶ 動画を見る', vi: '▶ Xem video' };
      const video = p.videoUrl ? `<p><a class="video" href="${esc(p.videoUrl)}" target="_blank" rel="noopener noreferrer">${videoLabel[lang]}</a></p>` : '';
      const guide = have.get(lang);
      if (lang !== 'ko' && guide) {
        const head = `${store}<h1>${esc(p.name)}</h1>${p.priceWon != null ? `<p class="price">${p.priceWon.toLocaleString('ko-KR')}원</p>` : ''}`;
        return page(reply, 'public', { title: p.name, lang, html: head + langLinks + video + `<div class="guide">${esc(guide)}</div>` });
      }
      // 표시 순서: 매장이 연결한 콘텐츠 → 승인된 상품 자료 요약 → 없음 (약국 정책)
      const linked = await db
        .select({ title: contentItems.title, summary: contentItems.summary, body: contentItems.body })
        .from(contentItems)
        .innerJoin(organizations, eq(organizations.id, contentItems.orgId))
        .where(
          and(
            eq(contentItems.orgId, q.orgId),
            publicContent,
            inArray(contentItems.id, db.select({ id: contentProducts.contentId }).from(contentProducts).where(eq(contentProducts.productId, q.productId))),
          ),
        )
        .orderBy(desc(contentItems.updatedAt))
        .limit(5);
      const head = `${store}<h1>${esc(p.name)}</h1>${p.priceWon != null ? `<p class="price">${p.priceWon.toLocaleString('ko-KR')}원</p>` : ''}`;
      const koGuide = have.get('ko');
      const body = koGuide
        ? `<div class="guide">${esc(koGuide)}</div>${linked.length ? '<hr class="sep">' + linked.map((c) => contentBlock(c, 'h2')).join('<hr class="sep">') : ''}`
        : linked.length
        ? linked.map((c) => contentBlock(c, 'h2')).join('<hr class="sep">')
        : p.info?.summary
          ? `<h2>상품 정보</h2><p>${esc(p.info.summary)}</p>`
          : '<p class="notice">준비된 상품 안내가 없습니다. 매장 직원에게 문의해 주세요.</p>';
      return page(reply, 'public', { title: p.name, html: head + langLinks + video + body });
    }
    return gone(reply);
  });

  app.get('/pub/s/:key', async (request, reply) => {
    const parsed = z.object({ key }).safeParse(request.params);
    const { i, called } = z
      .object({ i: z.coerce.number().int().min(0).max(1000).catch(0).default(0), called: z.literal('1').optional().catch(undefined) })
      .parse(request.query);
    if (!parsed.success) return missing(reply);
    const [row] = await db
      .select({ s: screens, orgStatus: organizations.status })
      .from(screens)
      .innerJoin(organizations, eq(organizations.id, screens.orgId))
      .where(eq(screens.key, parsed.data.key));
    if (!row) return missing(reply);
    if (!row.s.enabled || row.orgStatus !== 'active') return gone(reply, 'screen');
    if (await storeServiceLimited(db, row.s.orgId)) return paused(reply, 'screen');
    // 화면 기기 연결 확인: 1분에 한 번만 기록한다. 실패해도 화면은 보인다
    try {
      await db
        .update(screens)
        .set({ lastSeenAt: sql`now()` })
        .where(and(eq(screens.id, row.s.id), sql`(${screens.lastSeenAt} is null or ${screens.lastSeenAt} < now() - interval '1 minute')`));
    } catch (err) {
      request.log.warn({ err }, 'screen last seen failed');
    }
    const now = ctx.now?.() ?? new Date();
    const scheduled = row.s.items.filter((x) => screenItemActive(x, now));
    const ids = scheduled.flatMap((x) => (x.contentId ? [x.contentId] : []));
    const ready = ids.length
      ? await db
          .select({ id: contentItems.id, title: contentItems.title, summary: contentItems.summary, body: contentItems.body })
          .from(contentItems)
          .innerJoin(organizations, eq(organizations.id, contentItems.orgId))
          .where(and(eq(contentItems.orgId, row.s.orgId), inArray(contentItems.id, ids), publicContent))
      : [];
    const byId = new Map(ready.map((c) => [c.id, c]));
    const slides = scheduled.filter((x) => (x.contentId ? byId.has(x.contentId) : x.videoUrl && screenVideoEmbed(x.videoUrl)));
    const consult = row.s.consultEnabled;
    // 직원 호출 버튼(스크립트 없는 폼). 부른 뒤에는 안내 문구를 잠시 보인다
    const call = consult
      ? `<div class="call">${called ? '<span class="done">직원을 불렀습니다. 잠시만 기다려 주세요.</span>' : ''}<form method="post" action="/pub/s/${esc(parsed.data.key)}/call">${consultTopics
          .map((t) => `<button name="topic" value="${t}">${esc(consultTopicLabel[t])}</button>`)
          .join('')}</form></div>`
      : '';
    const bodyClass = consult ? 'screen has-call' : 'screen';
    if (!slides.length) {
      return page(reply, 'screen', {
        title: row.s.name,
        bodyClass,
        allowForm: consult,
        head: '<meta http-equiv="refresh" content="60;url=?">',
        html: `${consult ? '<p class="notice">도움이 필요하시면 아래 버튼을 눌러 주세요.</p>' : '<p class="notice">지금 표시할 콘텐츠가 없습니다.</p>'}${call}`,
      });
    }
    const n = i % slides.length;
    const slide = slides[n]!;
    const embed = slide.videoUrl ? screenVideoEmbed(slide.videoUrl) : null;
    // 외부 영상: 영상 사이트 재생기만 화면 안에 넣는다(소리 끔·자동 재생). 그 밖의 외부 로딩은 계속 막는다
    const body = embed
      ? `<div class="video-slide"><iframe src="${esc(embed)}" title="${esc(slide.title || '영상')}" allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`
      : contentBlock(byId.get(slide.contentId!)!);
    return page(reply, 'screen', {
      title: row.s.name,
      bodyClass,
      allowForm: consult,
      frameSrc: embed ? SCREEN_FRAME_SRC : undefined,
      head: `<meta http-equiv="refresh" content="${called ? Math.max(slide.seconds, 10) : slide.seconds};url=?i=${(n + 1) % slides.length}">`,
      html: `${body}<div class="dots">${n + 1} / ${slides.length}</div>${call}`,
    });
  });

  // 화면의 직원 호출 (스크립트 없는 폼 → 303 으로 화면에 돌아감). 이 경로에서만 폼 본문을 받는다
  app.register(async (scope) => {
    scope.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 1024 }, (_req, body, done) =>
      done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );
    scope.post('/pub/s/:key/call', async (request, reply) => {
      const parsed = z.object({ key }).safeParse(request.params);
      const topic = z.object({ topic: z.enum(consultTopics) }).safeParse(request.body);
      if (!parsed.success) return missing(reply);
      // 잘못된 버튼 값은 화면으로 돌려보낸다(꺼진 화면으로 오인하지 않게)
      if (!topic.success) return reply.header('cache-control', 'no-store').redirect(`/pub/s/${parsed.data.key}`, 303);
      const res = await requestConsult(db, parsed.data.key, topic.data.topic as ConsultTopic);
      if (!res) return gone(reply, 'screen');
      return reply.header('cache-control', 'no-store').redirect(`/pub/s/${parsed.data.key}?called=1`, 303);
    });
  });

  const siteSlugParam = z.string().regex(/^[a-z0-9-]{3,40}$/);
  /** 공개 가능한 홈페이지인가. 아니면 응답을 대신 보낸다 */
  async function openSite(slug: string, reply: FastifyReply) {
    const [row] = await db
      .select({ site: storeSites, orgStatus: organizations.status })
      .from(storeSites)
      .innerJoin(organizations, eq(organizations.id, storeSites.orgId))
      .where(eq(storeSites.slug, slug));
    if (!row) return { done: missing(reply) };
    if (!row.site.enabled || row.orgStatus !== 'active') return { done: gone(reply) };
    if (await storeServiceLimited(db, row.site.orgId)) return { done: paused(reply) };
    const store = await siteStoreRow(db, row.site.orgId);
    if (!store) return { done: missing(reply) };
    return { site: row.site, store };
  }

  app.get('/pub/h/:slug', async (request, reply) => {
    const parsed = z.object({ slug: siteSlugParam }).safeParse(request.params);
    if (!parsed.success) return missing(reply);
    const opened = await openSite(parsed.data.slug, reply);
    if ('done' in opened) return opened.done;
    const { site, store } = opened;
    await countView(db, request, site.orgId, 'site', '');
    if (site.published) return renderSitePage(db, reply, 'public', store, site.published, '', publicOrigin, { productPage: productPageOf(request.query), apexOrigin });
    // 디자인을 아직 게시하지 않은 매장: 기본 모양(제목·소개·소식·찾아오는 길)
    const items = await siteNews(db, site.orgId);
    const list = items.length
      ? items
          .map((c) => `<a class="card" href="/pub/c/${esc(c.publicKey)}"><b>${esc(c.title)}</b>${c.summary ? `<span>${esc(c.summary)}</span>` : ''}</a>`)
          .join('')
      : '<p class="notice">아직 올린 소식이 없습니다.</p>';
    const homeUrl = siteUrl(publicOrigin, site.slug, '');
    const ask = store.sandbox ? '' : `<p><a class="card" href="${esc(inquiryUrl(apexOrigin, site.slug))}"><b>이 매장에 문의하기</b><span>재고 확인·상품 구비 요청</span></a></p>`;
    return page(reply, 'public', {
      title: site.title,
      index: !store.sandbox,
      head: `${site.intro ? `<meta name="description" content="${esc(site.intro)}">` : ''}<link rel="canonical" href="${esc(homeUrl)}">${storeJsonLd(store, homeUrl)}`,
      html: `<p class="store">${esc(store.storeName)}</p><h1>${esc(site.title)}</h1>${site.intro ? `<p class="summary">${esc(site.intro)}</p>` : ''}${list}${visitList(store, 'visit')}${ask}<footer>${[
        `상호 ${esc(store.storeName)}`,
        store.ceoName ? `대표 ${esc(store.ceoName)}` : '',
        store.bizNo ? `사업자등록번호 ${esc(store.bizNo)}` : '',
      ]
        .filter(Boolean)
        .join(' · ')}<br>${esc(nameOf(reply))} · <a href="${esc(findUrl(apexOrigin))}">다른 매장 찾기</a></footer>`,
    });
  });

  app.get('/pub/h/:slug/:page', async (request, reply) => {
    const parsed = z.object({ slug: siteSlugParam, page: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/) }).safeParse(request.params);
    if (!parsed.success) return missing(reply);
    const opened = await openSite(parsed.data.slug, reply);
    if ('done' in opened) return opened.done;
    if (!opened.site.published?.pages.some((p) => p.path === parsed.data.page)) return missing(reply);
    await countView(db, request, opened.site.orgId, 'site', parsed.data.page);
    return renderSitePage(db, reply, 'public', opened.store, opened.site.published, parsed.data.page, publicOrigin, { productPage: productPageOf(request.query), apexOrigin });
  });

  /** 협동조합 공개 소개: 공개로 둔 조합만. 가입은 로그인한 매장 경영자가 업무 화면에서 신청한다 */
  app.get('/pub/coop/:slug', async (request, reply) => {
    const parsed = z.object({ slug: z.string().regex(/^[a-z0-9-]{3,40}$/) }).safeParse(request.params);
    if (!parsed.success) return missing(reply);
    const [row] = await db
      .select({ p: cooperativeProfiles, name: organizations.name, status: organizations.status, sandbox: organizations.sandbox })
      .from(cooperativeProfiles)
      .innerJoin(organizations, eq(organizations.id, cooperativeProfiles.orgId))
      .where(eq(cooperativeProfiles.slug, parsed.data.slug));
    if (!row) return missing(reply);
    if (!row.p.published || row.status !== 'active') return gone(reply);
    const industry = coopIndustryLabel[row.p.industry as CoopIndustry] ?? row.p.industry;
    const section = (title: string, body: string) => (body ? `<h2>${esc(title)}</h2><p class="guide">${esc(body)}</p>` : '');
    const collab = collabTypeLabel[row.p.collabType as CollabType] ?? '협업체';
    return page(reply, 'public', {
      title: `${row.name} — ${collab}`,
      index: !row.sandbox,
      head: `<link rel="canonical" href="${esc(`${publicOrigin}/pub/coop/${row.p.slug}`)}">${row.p.intro ? `<meta name="description" content="${esc(row.p.intro.slice(0, 300))}">` : ''}${jsonLd({ '@type': 'Organization', name: row.name, description: row.p.intro || undefined, areaServed: row.p.region, knowsAbout: industry } satisfies Organization)}`,
      html: `<p class="store">${esc(collab)} · ${esc(industry)} · ${esc(row.p.region)}</p><h1>${esc(row.name)}</h1>${row.p.intro ? `<p class="summary guide">${esc(row.p.intro)}</p>` : ''}${section(`가입기준 (${row.p.version}판)`, row.p.eligibility)}${section('운영 규칙', row.p.policyText)}${row.p.contact ? `<dl class="visit"><dt>연락</dt><dd>${esc(row.p.contact)}</dd></dl>` : ''}<p class="summary">가입 신청은 ${esc(nameOf(reply))} 매장 업무 화면의 ‘협업체’에서 할 수 있습니다. 회비는 협업체에 직접 냅니다.</p><footer>${esc(nameOf(reply))}</footer>`,
    });
  });
}

/* ───────────── 검색엔진 안내 (robots.txt · sitemap.xml · llms.txt · IndexNow 키) ───────────── */

const xmlEsc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

/**
 * AI 학습 전용 수집기: 매장 공개 정보를 모델 학습에 쓰는 수집은 막는다.
 * 검색·AI 검색(답변에 출처로 연결) 수집기는 막지 않는다: Googlebot·Bingbot·Yeti(네이버)·OAI-SearchBot·ChatGPT-User·
 * Claude-SearchBot·PerplexityBot 등은 아래 '*' 규칙을 따른다. robots.txt 는 접근 통제가 아니다(공개 범위는 페이지가 정한다).
 */
export const AI_TRAINING_BOTS = ['GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'meta-externalagent', 'Bytespider'];

/** 사이트맵에 쪽(?p=)까지 넣는 상품 목록 쪽 수 상한(매장마다) */
const SITEMAP_PRODUCT_PAGES = 50;
const maxDate = (...ds: (Date | null | undefined)[]) =>
  ds.reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null);

function searchRoutes(app: FastifyInstance, db: Db, opts: { publicOrigin: string; apexOrigin: string }) {
  const separate = new URL(opts.publicOrigin).host !== new URL(opts.apexOrigin).host;
  const pubHost = new URL(opts.publicOrigin).host.toLowerCase();
  const usesBlock = (html: string, name: string) => new RegExp(`\\{\\{\\s*block:${name}\\s*\\}\\}`).test(html);

  app.get('/robots.txt', async (request, reply) => {
    const host = (request.headers.host ?? '').toLowerCase();
    const onPublic = !separate || host === pubHost;
    // 공개 주소: 매장 홈페이지·조합 소개·홈페이지 소식만 검색에 연다. 앱 주소: 안내 화면만 열고 업무 API 는 닫는다.
    const lines = [
      '# AI 학습 전용 수집 제외(검색·AI 검색 수집은 아래 규칙대로 허용)',
      ...AI_TRAINING_BOTS.map((b) => `User-agent: ${b}`),
      'Disallow: /',
      '',
      ...(onPublic
        ? ['User-agent: *', 'Allow: /pub/h/', 'Allow: /pub/coop/', 'Allow: /pub/c/', 'Allow: /pub/m/', 'Allow: /llms.txt', 'Disallow: /pub/', ...(separate ? ['Disallow: /'] : ['Disallow: /api/', 'Disallow: /mcp'])]
        : ['User-agent: *', 'Disallow: /api/', 'Disallow: /mcp', 'Disallow: /pub/']),
    ];
    lines.push('', `Sitemap: ${opts.publicOrigin}/sitemap.xml`);
    return reply.header('content-type', 'text/plain; charset=utf-8').header('cache-control', 'public, max-age=3600').send(lines.join('\n') + '\n');
  });

  /** 검색에 내는 매장 홈페이지(켜짐·운영 중·시험 아님·이용 제한 아님) */
  const listedSites = () => {
    const limited = serviceGateEnforced(db);
    return db
      .select({ orgId: storeSites.orgId, slug: storeSites.slug, title: storeSites.title, intro: storeSites.intro, published: storeSites.published, publishedAt: storeSites.publishedAt, updatedAt: storeSites.updatedAt })
      .from(storeSites)
      .innerJoin(organizations, eq(organizations.id, storeSites.orgId))
      .where(
        and(
          eq(storeSites.enabled, true),
          eq(organizations.status, 'active'),
          eq(organizations.sandbox, false),
          limited ? sql`exists (select 1 from subscriptions s where s.org_id = ${storeSites.orgId} and s.status in ('active','past_due','canceled'))` : undefined,
        ),
      );
  };

  app.get('/sitemap.xml', async (_request, reply) => {
    const urls: { loc: string; lastmod?: Date | null }[] = [];
    const sites = await listedSites().orderBy(storeSites.slug).limit(20000);
    if (sites.length) {
      const orgIds = sites.map((s) => s.orgId);
      // 쪽 lastmod: 게시 시각과 그 쪽이 보여 주는 상품·소식의 마지막 변경 중 늦은 것(매장마다 한 줄씩 묶어 읽는다)
      const listingStats = await db
        .select({ orgId: storeListings.storeOrgId, n: sql<number>`count(*)::int`, at: sql<Date>`max(${storeListings.updatedAt})` })
        .from(storeListings)
        .where(inArray(storeListings.storeOrgId, orgIds))
        .groupBy(storeListings.storeOrgId);
      const listing = new Map(listingStats.map((r) => [r.orgId, { n: r.n, at: r.at ? new Date(r.at) : null }]));
      const news = await db
        .select({ orgId: contentItems.orgId, key: contentItems.publicKey, updatedAt: contentItems.updatedAt, origin: contentItems.origin })
        .from(contentItems)
        .innerJoin(organizations, eq(organizations.id, contentItems.orgId))
        .where(and(eq(contentItems.onHomepage, true), publicContent, inArray(contentItems.orgId, orgIds)))
        .limit(20000);
      const newsAt = new Map<string, Date>();
      for (const n of news) newsAt.set(n.orgId, maxDate(newsAt.get(n.orgId), n.updatedAt)!);
      for (const s of sites) {
        const base = s.publishedAt ?? s.updatedAt;
        const l = listing.get(s.orgId);
        const pages = s.published?.pages ?? [{ path: '', html: '{{block:news}}' }];
        for (const p of pages) {
          const withProducts = usesBlock(p.html, 'products');
          const lastmod = maxDate(base, withProducts ? l?.at : null, usesBlock(p.html, 'news') ? newsAt.get(s.orgId) : null);
          const loc = siteUrl(opts.publicOrigin, s.slug, p.path);
          urls.push({ loc, lastmod });
          if (withProducts && l) {
            const productPages = Math.min(Math.ceil(l.n / SITE_PRODUCTS_PER_PAGE), SITEMAP_PRODUCT_PAGES);
            for (let i = 2; i <= productPages; i++) urls.push({ loc: `${loc}?p=${i}`, lastmod });
          }
        }
      }
      // 소식: 매장 자체 글만(공급자 글의 매장 사본은 색인하지 않는다)
      for (const n of news) if (n.origin === 'own') urls.push({ loc: `${opts.publicOrigin}/pub/c/${n.key}`, lastmod: n.updatedAt });
    }
    const coops = await db
      .select({ slug: cooperativeProfiles.slug, updatedAt: cooperativeProfiles.updatedAt })
      .from(cooperativeProfiles)
      .innerJoin(organizations, eq(organizations.id, cooperativeProfiles.orgId))
      .where(and(eq(cooperativeProfiles.published, true), eq(organizations.status, 'active'), eq(organizations.sandbox, false)))
      .limit(5000);
    for (const c of coops) urls.push({ loc: `${opts.publicOrigin}/pub/coop/${c.slug}`, lastmod: c.updatedAt });
    const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .slice(0, 50000)
      .map((u) => `<url><loc>${xmlEsc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod.toISOString()}</lastmod>` : ''}</url>`)
      .join('\n')}\n</urlset>\n`;
    return reply.header('content-type', 'application/xml; charset=utf-8').header('cache-control', 'public, max-age=3600').send(body);
  });

  /**
   * llms.txt 시범(llmstxt.org 형식): AI 가 이 서비스를 빨리 이해하도록 공개 자료만으로 만든 안내.
   * 매장 홈페이지 목록(최근 게시 순 200곳)·사이트맵·문의 방법. 저장하지 않고 요청마다 만든다(1시간 캐시).
   */
  app.get('/llms.txt', async (_request, reply) => {
    const sites = await listedSites().orderBy(desc(sql`coalesce(${storeSites.publishedAt}, ${storeSites.updatedAt})`)).limit(200);
    const line = (v: string) => v.replace(/\s+/g, ' ').trim();
    const body = [
      `# ${nameOf(reply)}`,
      '',
      `> 동네 매장이 운영하는 공개 홈페이지 모음입니다. 각 매장의 소개·판매 상품(이름·판매가)·소식·찾아오는 길을 로그인 없이 볼 수 있습니다.`,
      '',
      '- 상품 목록은 매장이 판매하는 상품입니다. 재고·품절은 실시간이 아니므로 매장에 문의하세요.',
      `- 매장 문의(재고 확인·상품 구비 요청): ${opts.apexOrigin}/my/messages?store=<매장 slug> (회원 로그인 후)`,
      `- 전체 공개 주소: ${opts.publicOrigin}/sitemap.xml`,
      '',
      '## 매장 홈페이지',
      '',
      ...sites.map((s) => `- [${line(s.title).slice(0, 100)}](${siteUrl(opts.publicOrigin, s.slug, '')})${s.intro ? `: ${line(s.intro).slice(0, 160)}` : ''}`),
      '',
    ].join('\n');
    return reply.header('content-type', 'text/plain; charset=utf-8').header('cache-control', 'public, max-age=3600').send(body);
  });

  // IndexNow 키 파일(운영에서만 켜짐). 키는 비밀이 아니다(엔진이 소유 확인에 쓰는 공개 값)
  app.get('/:key(^[0-9a-f]{32}).txt', async (request, reply) => {
    const key = indexNowKey();
    if (!key || (request.params as { key: string }).key !== key) return reply.callNotFound();
    return reply.header('content-type', 'text/plain; charset=utf-8').header('cache-control', 'public, max-age=86400').send(key);
  });
}

/* ───────────── 모두의 AI용 매장 서비스 첫 화면 (retailtok 호스트) ───────────── */

/**
 * 카카오 PlayMCP 등록 대표 주소의 첫 화면. 서비스 소개·AI 연결 주소·운영자 안내만 둔다(로그인·업무 화면 없음).
 * 개인정보처리방침·이용약관은 대표 주소(O4O Retail) 화면으로 보낸다.
 */
export function retailtokRoutes(app: FastifyInstance, opts: { retailtok: string; apexOrigin: string }) {
  const constraints = { host: new URL(opts.retailtok).host };
  const mcpUrl = `${opts.retailtok}/mcp`;
  app.get('/', { constraints }, async (_request, reply) =>
    page(reply, 'public', {
      title: 'retailtok — 모두의 AI 매장 찾기',
      index: true,
      head: jsonLd({ '@type': 'WebSite', name: 'retailtok', url: `${opts.retailtok}/`, publisher: { '@type': 'Organization', name: 'O4O Retail', url: `${opts.apexOrigin}/` } }),
      html: `<h1>retailtok</h1>
<p class="summary">AI 대화에서 동네 매장의 홈페이지와 공개 상품을 찾아 주는 O4O Retail(오포오 리테일) 서비스입니다.</p>
<div class="card"><b>AI 연결 주소 (MCP)</b><span>${esc(mcpUrl)}</span></div>
<p>매장 이름으로 찾기, 매장 홈페이지 확인, 매장이 홈페이지에 올린 상품 찾기를 할 수 있습니다. 재고·품절은 매장에 직접 확인하세요.</p>
<footer>운영: <a href="${esc(opts.apexOrigin)}/">O4O Retail</a> · <a href="/privacy">개인정보처리방침</a> · <a href="/terms">이용약관</a></footer>`,
    }),
  );
  for (const p of ['/privacy', '/terms']) app.get(p, { constraints }, async (_request, reply) => reply.redirect(`${opts.apexOrigin}${p}`, 301));
}
