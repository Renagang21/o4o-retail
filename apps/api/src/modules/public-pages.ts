import { storeServiceLimited } from '../http/service-gate.js';
import { coopIndustryLabel, type CoopIndustry, consultTopicLabel, consultTopics, guideLangLabel, guideLangs, type ConsultTopic, type GuideLang } from '@o4o-retail/shared';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { Db } from '../db/client.js';
import {
  contentAssets,
  contentItems,
  contentProducts,
  organizations,
  productGuides,
  products,
  qrCodes,
  qrScanDaily,
  screens,
  storeListings,
  cooperativeProfiles,
  storeSites,
} from '../db/schema/index.js';
import { readAssetBytes, type PreviewPage } from './content.js';
import { requestConsult } from './store-channels.js';
import type { RequestContext } from '../http/context.js';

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
export const jsonLd = (data: Record<string, unknown>) =>
  `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c')}</script>`;

const BASE_CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
const SANDBOX = 'sandbox allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation';

type Mode = 'public' | 'screen' | 'preview' | 'print';
function csp(mode: Mode, allowForm = false) {
  const ancestors = mode === 'preview' ? "frame-ancestors 'self'" : "frame-ancestors 'none'";
  // 직원 호출 버튼이 있는 화면만 같은 출처로 폼을 보낼 수 있다(스크립트는 여전히 막힘)
  const base = allowForm ? BASE_CSP.replace("form-action 'none'", "form-action 'self'") : BASE_CSP;
  return [base, ancestors, ...(mode === 'screen' ? [] : [SANDBOX])].join('; ');
}

const STYLE = `
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;color:#1f2933;background:#fff;line-height:1.6}
main{max-width:720px;margin:0 auto;padding:20px 16px 48px}h1{font-size:1.5rem;line-height:1.3;margin:.2em 0 .4em}
.summary{color:#52606d;margin:0 0 1.2em}.body img{max-width:100%;height:auto}.body table{border-collapse:collapse;max-width:100%}
.body td,.body th{border:1px solid #d9e2ec;padding:4px 8px}a{color:#0b69a3}.store{font-size:.9rem;color:#52606d}
.card{display:block;border:1px solid #d9e2ec;border-radius:10px;padding:14px 16px;margin:10px 0;text-decoration:none;color:inherit}
.card b{display:block}.price{font-size:1.3rem;font-weight:700;margin:.4em 0}.notice{color:#52606d;padding:40px 0;text-align:center}
.visit{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:24px 0;padding:14px;border:1px solid #e4e7eb;border-radius:10px}.visit dt{color:#52606d}.visit dd{margin:0}
hr.sep{border:0;border-top:1px solid #e4e7eb;margin:28px 0}footer{margin-top:40px;font-size:.8rem;color:#9aa5b1}
.screen main{max-width:none;padding:4vh 5vw}.screen h1{font-size:5vh}.screen .summary{font-size:3vh}.screen .body{font-size:3vh}
.screen .dots{position:fixed;bottom:2vh;right:3vw;color:#9aa5b1;font-size:2vh}
.langs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 1em}.langs a{border:1px solid #d9e2ec;border-radius:999px;padding:2px 10px;text-decoration:none;font-size:.9rem}
.langs a.on{background:#1f2933;color:#fff;border-color:#1f2933}.guide{white-space:pre-wrap}.video{display:inline-block;margin:.6em 0;font-weight:600}
.call{position:fixed;left:0;right:0;bottom:0;background:#f5f7fa;border-top:1px solid #d9e2ec;padding:1.5vh 3vw;display:flex;gap:1.5vw;align-items:center;flex-wrap:wrap}
.call form{display:flex;gap:1.5vw;flex-wrap:wrap;margin:0}.call button{font-size:2.6vh;padding:1.2vh 2.4vw;border-radius:1vh;border:0;background:#0b69a3;color:#fff}
.call .done{font-size:2.8vh;font-weight:700;color:#0b7a4b}.screen.has-call main{padding-bottom:16vh}
@media print{@page{margin:10mm}main{padding:0}}
.pop main{max-width:none}.pop.a4 main{width:190mm}.pop.a5 main{width:128mm}.pop.card main{width:85mm;font-size:.8rem}
.pop h1{font-size:2rem}.pop.card h1{font-size:1.2rem}.pop .qr{width:32mm;float:right;margin:0 0 4mm 6mm}.pop.card .qr{width:22mm}
.pop .pname{font-size:1.1rem;font-weight:600;margin:.2em 0 0}.pop .price{font-size:2.4rem;color:#c2410c;margin:0 0 .4em}.pop.card .price{font-size:1.4rem}
`;

function page(reply: FastifyReply, mode: Mode, opts: { title: string; html: string; status?: number; index?: boolean; bodyClass?: string; head?: string; lang?: string; allowForm?: boolean }) {
  const doc = `<!doctype html><html lang="${opts.lang ?? 'ko'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title)}</title>${opts.head ?? ''}<style>${STYLE}</style></head><body class="${opts.bodyClass ?? ''}"><main>${opts.html}</main></body></html>`;
  return reply
    .status(opts.status ?? 200)
    .header('content-type', 'text/html; charset=utf-8')
    .header('content-security-policy', csp(mode, opts.allowForm))
    .header('x-content-type-options', 'nosniff')
    .header('referrer-policy', 'no-referrer')
    .header('cache-control', mode === 'public' || mode === 'screen' ? 'no-store' : 'private, no-store')
    .header('x-robots-tag', opts.index ? 'all' : 'noindex, nofollow')
    .send(doc);
}

// 화면(TV)이 꺼진 동안에도 5분마다 다시 확인해, 매장이 다시 켜면 사람 손 없이 돌아온다
const gone = (reply: FastifyReply, mode: Mode = 'public') =>
  page(reply, mode, {
    title: '안내 종료',
    status: 410,
    head: mode === 'screen' ? '<meta http-equiv="refresh" content="300">' : undefined,
    html: '<p class="notice">이 안내는 더 이상 제공하지 않습니다.</p>',
  });

/**
 * 매장 구독이 없거나 끝나 공개 화면을 멈춘 상태. 주소와 자료는 보관하며, 다시 구독하면 그대로 열린다.
 * 검색에 남지 않게 noindex, 화면(TV)은 5분마다 다시 확인한다.
 */
const paused = (reply: FastifyReply, mode: Mode = 'public') =>
  page(reply, mode, {
    title: '안내 일시 중지',
    status: 403,
    head: mode === 'screen' ? '<meta http-equiv="refresh" content="300">' : undefined,
    html: '<p class="notice">이 매장의 온라인 안내가 지금은 중지되어 있습니다. 매장에 직접 문의해 주세요.</p>',
  });

/** 일시 오류(서버·DB). 화면은 30초 뒤 스스로 다시 열고, 휴대폰은 다시 시도 링크를 보인다 */
export function temporaryErrorPage(reply: FastifyReply, path: string, status = 503, retrySeconds = 30) {
  if (path.startsWith('/pub/m/')) return reply.status(status).header('retry-after', String(retrySeconds)).header('cache-control', 'no-store').send();
  const screen = path.startsWith('/pub/s/');
  reply.header('retry-after', String(retrySeconds));
  return page(reply, screen ? 'screen' : 'public', {
    title: '잠시 후 다시 시도',
    status,
    head: screen ? `<meta http-equiv="refresh" content="${retrySeconds}">` : undefined,
    html: `<p class="notice">잠시 연결이 원활하지 않습니다.${screen ? ' 곧 자동으로 다시 엽니다.' : ' <a href="">다시 시도</a>'}</p>`,
  });
}
const missing = (reply: FastifyReply) =>
  page(reply, 'public', { title: '찾을 수 없음', status: 404, html: '<p class="notice">페이지를 찾을 수 없습니다.</p>' });

function contentBlock(c: { title: string; summary: string | null; body: string }, heading: 'h1' | 'h2' = 'h1') {
  return `<${heading}>${esc(c.title)}</${heading}>${c.summary ? `<p class="summary">${esc(c.summary)}</p>` : ''}<div class="body">${c.body}</div>`;
}

/** 화면 미리보기·POP 인쇄 (로그인 사용자용, 같은 격리) */
export function renderPreview(reply: FastifyReply, p: PreviewPage) {
  if (p.kind === 'preview') return page(reply, 'preview', { title: p.title, html: contentBlock(p) });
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

/** 매장 공개 콘텐츠가 지금 어느 채널로든 공개되어 있는가 */
async function isPublished(db: Db, c: { id: string; orgId: string; onHomepage: boolean }) {
  const [row] = await db.execute<{ ok: boolean }>(sql`
    select (
      (${c.onHomepage} and exists (select 1 from ${storeSites} where ${storeSites.orgId} = ${c.orgId} and ${storeSites.enabled}))
      or exists (select 1 from ${qrCodes} where ${qrCodes.contentId} = ${c.id} and ${qrCodes.active})
      or exists (select 1 from ${screens} where ${screens.orgId} = ${c.orgId} and ${screens.enabled}
                 and ${screens.items} @> ${JSON.stringify([{ contentId: c.id }])}::jsonb)
    ) as ok`).then((r) => r.rows);
  return Boolean(row?.ok);
}

/** 공개해도 되는 매장 콘텐츠 조건: 매장 소유(원본 아님)·ready·매장 활성 */
const publicContent = and(eq(contentItems.status, 'ready'), ne(contentItems.origin, 'original'), eq(organizations.status, 'active'), eq(organizations.kind, 'store'));

/** 공개 경로의 오류는 JSON 대신 사람이 읽는 HTML 로(손님 휴대폰·매장 TV) */
export function publicRoutes(app: FastifyInstance, ctx: RequestContext) {
  app.register(async (pub) => {
    pub.setErrorHandler((err, request, reply) => {
      const status = (err as { statusCode?: number }).statusCode;
      if (status && status >= 400 && status < 500) return missing(reply);
      request.log.error({ err }, 'public page error');
      return temporaryErrorPage(reply, request.url.split('?')[0]!);
    });
    registerPublicRoutes(pub, ctx);
  });
}

function registerPublicRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;
  const key = z.string().regex(/^[A-Za-z0-9_-]{8,40}$/);

  app.get('/pub/m/:id', async (request, reply) => {
    const parsed = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!parsed.success) return reply.status(404).send();
    const [a] = await db
      .select({ bytes: contentAssets.bytes, storageKey: contentAssets.storageKey, mimeType: contentAssets.mimeType })
      .from(contentAssets)
      .where(eq(contentAssets.id, parsed.data.id));
    if (!a) return reply.status(404).send();
    const bytes = await readAssetBytes(ctx.files, a);
    if (!bytes) return reply.status(404).send();
    // 이미지 ID 는 내용이 바뀌지 않으므로 오래 캐시한다
    return reply
      .header('content-type', a.mimeType)
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'")
      // 격리된(opaque 출처) 공개·미리보기 문서에서도 불러야 하므로 cross-origin 으로 둔다
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('cache-control', 'public, max-age=31536000, immutable')
      .send(bytes);
  });

  app.get('/pub/c/:key', async (request, reply) => {
    const parsed = z.object({ key }).safeParse(request.params);
    if (!parsed.success) return missing(reply);
    const [row] = await db
      .select({ c: contentItems, storeName: organizations.name })
      .from(contentItems)
      .innerJoin(organizations, eq(organizations.id, contentItems.orgId))
      .where(and(eq(contentItems.publicKey, parsed.data.key), publicContent));
    if (!row || !(await isPublished(db, row.c))) return gone(reply);
    if (await storeServiceLimited(db, row.c.orgId)) return paused(reply);
    return page(reply, 'public', {
      title: row.c.title,
      index: row.c.onHomepage,
      html: `<p class="store">${esc(row.storeName)}</p>${contentBlock(row.c)}`,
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
    // 익명 스캔 수 (하루 합계). 방문자 정보는 남기지 않는다. 세기가 실패해도 안내는 보인다.
    try {
      await db
        .insert(qrScanDaily)
        .values({ qrId: q.id, day: sql`(now() at time zone 'Asia/Seoul')::date`, count: 1 })
        .onConflictDoUpdate({ target: [qrScanDaily.qrId, qrScanDaily.day], set: { count: sql`${qrScanDaily.count} + 1` } });
    } catch (err) {
      request.log.warn({ err }, 'qr scan count failed');
    }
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
    const ids = row.s.items.map((x) => x.contentId);
    const ready = ids.length
      ? await db
          .select({ id: contentItems.id, title: contentItems.title, summary: contentItems.summary, body: contentItems.body })
          .from(contentItems)
          .innerJoin(organizations, eq(organizations.id, contentItems.orgId))
          .where(and(eq(contentItems.orgId, row.s.orgId), inArray(contentItems.id, ids), publicContent))
      : [];
    const byId = new Map(ready.map((c) => [c.id, c]));
    const slides = row.s.items.filter((x) => byId.has(x.contentId));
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
        html: `${consult ? '<p class="notice">도움이 필요하시면 아래 버튼을 눌러 주세요.</p>' : '<p class="notice">표시할 콘텐츠가 없습니다.</p>'}${call}`,
      });
    }
    const n = i % slides.length;
    const slide = slides[n]!;
    return page(reply, 'screen', {
      title: row.s.name,
      bodyClass,
      allowForm: consult,
      head: `<meta http-equiv="refresh" content="${called ? Math.max(slide.seconds, 10) : slide.seconds};url=?i=${(n + 1) % slides.length}">`,
      html: `${contentBlock(byId.get(slide.contentId)!)}<div class="dots">${n + 1} / ${slides.length}</div>${call}`,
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

  app.get('/pub/h/:slug', async (request, reply) => {
    const parsed = z.object({ slug: z.string().regex(/^[a-z0-9-]{3,40}$/) }).safeParse(request.params);
    if (!parsed.success) return missing(reply);
    const [row] = await db
      .select({ site: storeSites, orgStatus: organizations.status, storeName: organizations.name, address: organizations.address, phone: organizations.phone, hours: organizations.businessHours })
      .from(storeSites)
      .innerJoin(organizations, eq(organizations.id, storeSites.orgId))
      .where(eq(storeSites.slug, parsed.data.slug));
    if (!row) return missing(reply);
    if (!row.site.enabled || row.orgStatus !== 'active') return gone(reply);
    if (await storeServiceLimited(db, row.site.orgId)) return paused(reply);
    const items = await db
      .select({ title: contentItems.title, summary: contentItems.summary, publicKey: contentItems.publicKey })
      .from(contentItems)
      .innerJoin(organizations, eq(organizations.id, contentItems.orgId))
      .where(and(eq(contentItems.orgId, row.site.orgId), eq(contentItems.onHomepage, true), publicContent))
      .orderBy(desc(contentItems.updatedAt))
      .limit(100);
    const list = items.length
      ? items
          .map((c) => `<a class="card" href="/pub/c/${esc(c.publicKey)}"><b>${esc(c.title)}</b>${c.summary ? `<span>${esc(c.summary)}</span>` : ''}</a>`)
          .join('')
      : '<p class="notice">아직 올린 소식이 없습니다.</p>';
    // 매장 찾아오는 길: 사업체 정보에 적은 주소·전화·영업시간(적은 것만)
    const visit = [
      row.address ? `<dt>주소</dt><dd>${esc(row.address)}</dd>` : '',
      row.phone ? `<dt>전화</dt><dd><a href="tel:${esc(row.phone.replace(/[^\d+]/g, ''))}">${esc(row.phone)}</a></dd>` : '',
      row.hours ? `<dt>영업시간</dt><dd>${esc(row.hours)}</dd>` : '',
    ].join('');
    const visitBlock = visit ? `<dl class="visit">${visit}</dl>` : '';
    return page(reply, 'public', {
      title: row.site.title,
      index: true,
      html: `<p class="store">${esc(row.storeName)}</p><h1>${esc(row.site.title)}</h1>${row.site.intro ? `<p class="summary">${esc(row.site.intro)}</p>` : ''}${list}${visitBlock}<footer>O4O Retail</footer>`,
    });
  });

  /** 협동조합 공개 소개: 공개로 둔 조합만. 가입은 로그인한 매장 경영자가 업무 화면에서 신청한다 */
  app.get('/pub/coop/:slug', async (request, reply) => {
    const parsed = z.object({ slug: z.string().regex(/^[a-z0-9-]{3,40}$/) }).safeParse(request.params);
    if (!parsed.success) return missing(reply);
    const [row] = await db
      .select({ p: cooperativeProfiles, name: organizations.name, status: organizations.status })
      .from(cooperativeProfiles)
      .innerJoin(organizations, eq(organizations.id, cooperativeProfiles.orgId))
      .where(eq(cooperativeProfiles.slug, parsed.data.slug));
    if (!row) return missing(reply);
    if (!row.p.published || row.status !== 'active') return gone(reply);
    const industry = coopIndustryLabel[row.p.industry as CoopIndustry] ?? row.p.industry;
    const section = (title: string, body: string) => (body ? `<h2>${esc(title)}</h2><p class="guide">${esc(body)}</p>` : '');
    return page(reply, 'public', {
      title: `${row.name} — 협동조합`,
      index: true,
      head: jsonLd({ '@type': 'Organization', name: row.name, description: row.p.intro || undefined, areaServed: row.p.region, knowsAbout: industry }),
      html: `<p class="store">협동조합 · ${esc(industry)} · ${esc(row.p.region)}</p><h1>${esc(row.name)}</h1>${row.p.intro ? `<p class="summary guide">${esc(row.p.intro)}</p>` : ''}${section(`가입기준 (${row.p.version}판)`, row.p.eligibility)}${section('운영 규칙', row.p.policyText)}${row.p.contact ? `<dl class="visit"><dt>연락</dt><dd>${esc(row.p.contact)}</dd></dl>` : ''}<p class="summary">가입 신청은 O4O Retail 매장 업무 화면의 ‘협동조합’에서 할 수 있습니다. 회비는 조합에 직접 냅니다.</p><footer>O4O Retail</footer>`,
    });
  });
}
