import { SITE_HTML_RULES, siteBlocks, siteDraftInput, siteFields, sitePreviewQuery, sitePublishInput, type SiteDraftInput } from '@o4o-retail/shared';
import { announceStore } from '../indexnow.js';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { sanitizeSiteCss, sanitizeSiteHtml } from '../content/site-sanitize.js';
import { SITE_TEMPLATES } from '../content/site-templates.js';
import type { Db } from '../db/client.js';
import { contentAssets, contentItems, publicViewsDaily, storeSites, type SiteDoc } from '../db/schema/index.js';
import { orgFromQuery, requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { AppError } from '../http/errors.js';
import { ownedAssets } from './content.js';
import { renderSitePage, siteStoreRow, siteUrl } from './public-pages.js';

/*
 * 매장 홈페이지 디자인: 초안 저장 → 미리보기 → 매장 확인 후 게시 → 직전 게시본으로 되돌리기.
 * 외부 AI(MCP)는 디자인 자료(kit)를 읽고 초안을 저장하는 데까지만 한다. 게시는 사람이 화면에서 한다.
 */

const SITE_DOC_MAX_BYTES = 1_000_000;

const siteNotSet = () =>
  new AppError(409, 'SITE_NOT_SET', '홈페이지 주소를 먼저 정해야 합니다.', "화면의 '홈페이지'에서 주소(영문)와 제목을 먼저 저장하세요.");

export async function siteDesignState(db: Db, orgId: string) {
  const [s] = await db.select().from(storeSites).where(eq(storeSites.orgId, orgId));
  if (!s) return null;
  return {
    slug: s.slug,
    enabled: s.enabled,
    draft: s.draft,
    draftVersion: s.draftVersion,
    draftUpdatedAt: s.draftUpdatedAt,
    publishedAt: s.publishedAt,
    publishedPages: s.published?.pages.map((p) => ({ path: p.path, title: p.title })) ?? [],
    previousPublishedAt: s.previous ? s.previousPublishedAt : null,
    hasPrevious: Boolean(s.previous),
    /** 게시본과 초안이 다른가 (게시할 것이 있는가) */
    unpublishedChanges: Boolean(s.draft) && JSON.stringify(s.draft) !== JSON.stringify(s.published),
  };
}

/** 초안 저장: 페이지마다 정제하고 무엇이 지워졌는지 돌려준다 */
export async function saveSiteDraft(db: Db, scope: OrgScope, input: SiteDraftInput, channel?: 'mcp') {
  const allHtml = input.pages.map((p) => p.html).join('\n');
  const owned = await ownedAssets(db, scope.org.id, allHtml);
  const removed: { path: string; removed: string[] }[] = [];
  const pages = input.pages.map((p) => {
    const r = sanitizeSiteHtml(p.html, owned);
    if (r.removed.length) removed.push({ path: p.path, removed: r.removed });
    return { path: p.path, title: p.title, description: p.description, inNav: p.inNav, html: r.html };
  });
  const css = sanitizeSiteCss(input.css);
  const doc: SiteDoc = { css: css.css, pages };
  if (Buffer.byteLength(JSON.stringify(doc)) > SITE_DOC_MAX_BYTES) {
    throw new AppError(413, 'SITE_TOO_LARGE', '홈페이지가 너무 큽니다(1MB 이하).', '페이지 수나 본문 길이를 줄이세요. 이미지는 자료함에 올려 주소로 넣으세요.');
  }
  return db.transaction(async (tx) => {
    const [s] = await tx.select({ v: storeSites.draftVersion }).from(storeSites).where(eq(storeSites.orgId, scope.org.id)).for('update');
    if (!s) throw siteNotSet();
    if (input.expectedVersion !== undefined && input.expectedVersion !== s.v) {
      throw new AppError(409, 'DRAFT_CONFLICT', '그사이 다른 곳에서 초안을 저장했습니다.', '초안을 다시 불러온 뒤 고쳐 저장하세요.', { version: s.v });
    }
    const version = s.v + 1;
    await tx.update(storeSites).set({ draft: doc, draftVersion: version, draftUpdatedAt: new Date() }).where(eq(storeSites.orgId, scope.org.id));
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: 'site.draft',
      targetType: 'site',
      targetId: scope.org.id,
      detail: { version, pages: pages.length, ...(channel ? { channel } : {}) },
    });
    return { version, pages: pages.map((p) => ({ path: p.path, title: p.title })), removed, cssRemoved: css.removed };
  });
}

/** 외부 AI·사용자에게 주는 디자인 자료: 규칙·자리표시·매장 정보·이미지·현재 초안·기본 틀 */
export async function siteKit(db: Db, scope: OrgScope, publicOrigin: string) {
  const store = await siteStoreRow(db, scope.org.id);
  if (!store) throw siteNotSet();
  const state = await siteDesignState(db, scope.org.id);
  const assets = await db
    .select({ id: contentAssets.id, name: contentAssets.name, mimeType: contentAssets.mimeType })
    .from(contentAssets)
    .where(eq(contentAssets.orgId, scope.org.id))
    .orderBy(desc(contentAssets.createdAt))
    .limit(100);
  return {
    rules: SITE_HTML_RULES,
    fields: Object.entries(siteFields).map(([key, label]) => ({ placeholder: `{{${key}}}`, label })),
    blocks: Object.entries(siteBlocks).map(([key, label]) => ({ placeholder: `{{block:${key}}}`, label })),
    blockClasses: 'o4o-products(목록) · o4o-product(상품 하나) · o4o-price(가격) · o4o-news(소식) · o4o-visit(찾아오는 길). CSS 에서 .o4o-product 처럼 꾸밀 수 있습니다.',
    store: { name: store.storeName, address: store.address, phone: store.phone, hours: store.hours, siteTitle: store.title, siteIntro: store.intro },
    url: siteUrl(publicOrigin, store.slug, ''),
    images: assets.map((a) => ({ src: `/pub/m/${a.id}`, name: a.name, mimeType: a.mimeType })),
    draft: state?.draft ?? null,
    draftVersion: state?.draftVersion ?? 0,
    templates: SITE_TEMPLATES.map((t) => ({ id: t.id, name: t.name, description: t.description })),
    limits: { pages: 30, pageHtmlChars: 200_000, cssChars: 100_000, totalBytes: SITE_DOC_MAX_BYTES },
  };
}

export function siteRoutes(app: FastifyInstance, ctx: RequestContext, opts: { publicOrigin: string }) {
  const { db } = ctx;

  app.get('/api/org/site/design', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.read');
    const state = await siteDesignState(db, scope.org.id);
    return { design: state, publicOrigin: opts.publicOrigin };
  });

  app.get('/api/org/site/templates', async (request) => {
    await requireOrg(ctx, request, 'channels.read');
    return { items: SITE_TEMPLATES };
  });

  app.get('/api/org/site/kit', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.read');
    return siteKit(db, scope, opts.publicOrigin);
  });

  app.post('/api/org/site/draft', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    return saveSiteDraft(db, scope, siteDraftInput.parse(request.body));
  });

  /** 미리보기: 초안이나 게시본을 공개 화면과 같은 모양·격리로 그린다(검색 제외, 링크 비활성) */
  app.get('/api/org/site/preview', async (request, reply) => {
    // iframe 주소로 열기 때문에 사업체는 ?org= 로 받는다
    const scope = await orgFromQuery(ctx, request, 'channels.read');
    const q = sitePreviewQuery.parse(request.query);
    const [s] = await db.select({ draft: storeSites.draft, published: storeSites.published }).from(storeSites).where(eq(storeSites.orgId, scope.org.id));
    const store = await siteStoreRow(db, scope.org.id);
    const doc = q.v === 'draft' ? s?.draft : s?.published;
    if (!s || !store || !doc) throw new AppError(404, 'NOT_FOUND', q.v === 'draft' ? '저장된 초안이 없습니다.' : '게시한 홈페이지가 없습니다.');
    return renderSitePage(db, reply, 'preview', store, doc, q.path, opts.publicOrigin);
  });

  /** 게시: 매장이 미리보기로 확인한 그 초안(version)만 게시한다. 지금 게시본은 직전 게시본으로 남긴다 */
  app.post('/api/org/site/publish', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    const input = sitePublishInput.parse(request.body);
    return db.transaction(async (tx) => {
      const [s] = await tx.select().from(storeSites).where(eq(storeSites.orgId, scope.org.id)).for('update');
      if (!s) throw siteNotSet();
      if (!s.draft) throw new AppError(409, 'NO_DRAFT', '게시할 초안이 없습니다.', '초안을 먼저 저장하세요.');
      if (s.draftVersion !== input.expectedVersion) {
        throw new AppError(409, 'DRAFT_CONFLICT', '확인한 뒤에 초안이 바뀌었습니다.', '미리보기로 다시 확인한 뒤 게시하세요.', { version: s.draftVersion });
      }
      const now = new Date();
      await tx
        .update(storeSites)
        .set({ published: s.draft, publishedAt: now, publishedBy: scope.actor.userId, previous: s.published, previousPublishedAt: s.publishedAt })
        .where(eq(storeSites.orgId, scope.org.id));
      announceStore(scope.org.id);
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'site.publish', targetType: 'site', targetId: scope.org.id, detail: { version: s.draftVersion } });
      return { publishedAt: now, version: s.draftVersion, enabled: s.enabled, url: siteUrl(opts.publicOrigin, s.slug, '') };
    });
  });

  /** 공개 페이지 익명 방문 수: 홈페이지(페이지별)·콘텐츠 공개 페이지. 방문자 정보는 없다 */
  app.get('/api/org/public-stats', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.read');
    const { days } = z.object({ days: z.coerce.number().int().refine((d) => [7, 30, 90].includes(d)).catch(30).default(30) }).parse(request.query);
    return publicStats(db, scope.org.id, days);
  });

  /** 직전 게시본으로 되돌리기. 지금 게시본과 서로 바꾸므로 한 번 더 누르면 원래대로 돌아온다 */
  app.post('/api/org/site/restore', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    return db.transaction(async (tx) => {
      const [s] = await tx.select().from(storeSites).where(eq(storeSites.orgId, scope.org.id)).for('update');
      if (!s) throw siteNotSet();
      if (!s.previous) throw new AppError(409, 'NO_PREVIOUS', '되돌릴 직전 게시본이 없습니다.');
      await tx
        .update(storeSites)
        .set({ published: s.previous, publishedAt: s.previousPublishedAt, publishedBy: scope.actor.userId, previous: s.published, previousPublishedAt: s.publishedAt })
        .where(eq(storeSites.orgId, scope.org.id));
      announceStore(scope.org.id);
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'site.restore', targetType: 'site', targetId: scope.org.id });
      return { restored: true, publishedAt: s.previousPublishedAt };
    });
  });
}

/** 공개 페이지 익명 방문 수(최근 days 일): 홈페이지(페이지별)·콘텐츠 공개 페이지. 방문자 정보는 없다 */
export async function publicStats(db: Db, orgId: string, days: number) {
  const since = sql`(now() at time zone 'Asia/Seoul')::date - ${days - 1}::int`;
  const base = and(eq(publicViewsDaily.orgId, orgId), sql`${publicViewsDaily.day} >= ${since}`);
  const byDay = await db
    .select({ day: publicViewsDaily.day, site: sql<number>`coalesce(sum(${publicViewsDaily.count}) filter (where ${publicViewsDaily.targetType} = 'site'), 0)::int`, content: sql<number>`coalesce(sum(${publicViewsDaily.count}) filter (where ${publicViewsDaily.targetType} = 'content'), 0)::int` })
    .from(publicViewsDaily)
    .where(base)
    .groupBy(publicViewsDaily.day)
    .orderBy(publicViewsDaily.day);
  const sitePages = await db
    .select({ path: publicViewsDaily.targetKey, count: sql<number>`sum(${publicViewsDaily.count})::int` })
    .from(publicViewsDaily)
    .where(and(base, eq(publicViewsDaily.targetType, 'site')))
    .groupBy(publicViewsDaily.targetKey)
    .orderBy(desc(sql`sum(${publicViewsDaily.count})`))
    .limit(30);
  const contentRows = await db
    .select({ id: publicViewsDaily.targetKey, count: sql<number>`sum(${publicViewsDaily.count})::int` })
    .from(publicViewsDaily)
    .where(and(base, eq(publicViewsDaily.targetType, 'content')))
    .groupBy(publicViewsDaily.targetKey)
    .orderBy(desc(sql`sum(${publicViewsDaily.count})`))
    .limit(20);
  const titles = contentRows.length
    ? await db
        .select({ id: contentItems.id, title: contentItems.title })
        .from(contentItems)
        .where(and(eq(contentItems.orgId, orgId), inArray(contentItems.id, contentRows.map((r) => r.id))))
    : [];
  const titleOf = new Map(titles.map((t) => [t.id, t.title]));
  return {
    days,
    totals: { site: byDay.reduce((n, d) => n + d.site, 0), content: byDay.reduce((n, d) => n + d.content, 0) },
    byDay,
    sitePages,
    contents: contentRows.map((r) => ({ ...r, title: titleOf.get(r.id) ?? '(지운 콘텐츠)' })),
  };
}
