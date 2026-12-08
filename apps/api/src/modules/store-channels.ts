import {
  CONSULT_COOLDOWN_SECONDS,
  CONSULT_OPEN_MAX,
  consultStatuses,
  consultTopicLabel,
  consultTopics,
  listingVideoInput,
  productGuideInput,
  qrStatsQuery,
  type ConsultTopic,
  type GuideLang,
} from '@o4o-retail/shared';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import { consultRequests, productGuides, qrCodes, qrScanDaily, screens, storeListings } from '../db/schema/index.js';
import { requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { conflict, notFound } from '../http/errors.js';
import { notify } from '../notify.js';

const productParam = z.object({ productId: z.uuid() });

/**
 * 업무 04-3: 상품 안내(언어별)·상품 영상 링크, QR 스캔 통계, 태블릿 직원 호출 처리.
 * 공개 쪽(QR 상품 페이지 언어 선택, 화면의 호출 버튼)은 public-pages.ts 에 있다.
 */
export function storeChannelRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  app.get('/api/org/listings/:productId/guide', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.read');
    return getProductGuide(db, scope, productParam.parse(request.params).productId);
  });
  app.post('/api/org/listings/:productId/guide', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    const { productId } = productParam.parse(request.params);
    return saveProductGuide(db, scope, { productId, ...productGuideInput.parse(request.body) });
  });
  app.post('/api/org/listings/:productId/video', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.manage');
    const { productId } = productParam.parse(request.params);
    return setListingVideo(db, scope, productId, listingVideoInput.parse(request.body).videoUrl);
  });
  app.get('/api/org/qr-stats', async (request) => {
    const scope = await requireOrg(ctx, request, 'channels.read');
    return qrStats(db, scope, qrStatsQuery.parse(request.query));
  });
  app.get('/api/org/consult-requests', async (request) => {
    const scope = await requireOrg(ctx, request, 'consult.handle');
    const { status } = z.object({ status: z.enum(consultStatuses).optional() }).parse(request.query);
    return listConsultRequests(db, scope, status);
  });
  app.post('/api/org/consult-requests/:id/done', async (request) => {
    const scope = await requireOrg(ctx, request, 'consult.handle');
    return finishConsultRequest(db, scope, z.object({ id: z.uuid() }).parse(request.params).id);
  });
}

async function ownListing(db: DbOrTx, scope: OrgScope, productId: string) {
  const l = await db.query.storeListings.findFirst({ where: and(eq(storeListings.storeOrgId, scope.org.id), eq(storeListings.productId, productId)) });
  if (!l) throw notFound('취급상품');
  return l;
}

export async function getProductGuide(db: DbOrTx, scope: OrgScope, productId: string) {
  const l = await ownListing(db, scope, productId);
  const guides = await db
    .select({ lang: productGuides.lang, body: productGuides.body, updatedAt: productGuides.updatedAt })
    .from(productGuides)
    .where(and(eq(productGuides.storeOrgId, scope.org.id), eq(productGuides.productId, productId)));
  return { productId, videoUrl: l.videoUrl, guides: guides as { lang: GuideLang; body: string; updatedAt: Date }[] };
}

/** 언어 하나의 안내를 쓰거나(빈 글이면) 지운다 */
export async function saveProductGuide(db: Db, scope: OrgScope, input: { productId: string; lang: GuideLang; body: string }, channel = 'web') {
  await ownListing(db, scope, input.productId);
  await db.transaction(async (tx) => {
    const key = and(eq(productGuides.storeOrgId, scope.org.id), eq(productGuides.productId, input.productId), eq(productGuides.lang, input.lang));
    if (!input.body) {
      await tx.delete(productGuides).where(key);
    } else {
      await tx
        .insert(productGuides)
        .values({ storeOrgId: scope.org.id, productId: input.productId, lang: input.lang, body: input.body, updatedBy: scope.actor.userId })
        .onConflictDoUpdate({
          target: [productGuides.storeOrgId, productGuides.productId, productGuides.lang],
          set: { body: input.body, updatedBy: scope.actor.userId, updatedAt: new Date() },
        });
    }
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: input.body ? 'product_guide.save' : 'product_guide.delete', targetType: 'product', targetId: input.productId, detail: { lang: input.lang, channel } });
  });
  return getProductGuide(db, scope, input.productId);
}

export async function setListingVideo(db: Db, scope: OrgScope, productId: string, videoUrl: string | null) {
  await ownListing(db, scope, productId);
  await db.transaction(async (tx) => {
    await tx.update(storeListings).set({ videoUrl, updatedAt: new Date() }).where(and(eq(storeListings.storeOrgId, scope.org.id), eq(storeListings.productId, productId)));
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'listing.video', targetType: 'product', targetId: productId, detail: { set: videoUrl !== null } });
  });
  return getProductGuide(db, scope, productId);
}

/** 최근 N일 QR 스캔: 날짜별 합계(빈 날 0 포함)와 많이 찍힌 QR */
export async function qrStats(db: DbOrTx, scope: OrgScope, q: { days: number }) {
  const since = sql`((now() at time zone 'Asia/Seoul')::date - ${q.days - 1}::int)`;
  const daily = await db.execute<{ day: string; count: number }>(sql`
    select to_char(d::date, 'YYYY-MM-DD') as day, coalesce(sum(s.count), 0)::int as count
    from generate_series(${since}, (now() at time zone 'Asia/Seoul')::date, interval '1 day') d
    left join ${qrScanDaily} s on s.day = d::date
      and s.qr_id in (select id from ${qrCodes} where org_id = ${scope.org.id})
    group by d order by d`);
  const top = await db
    .select({
      qrId: qrCodes.id,
      label: qrCodes.label,
      code: qrCodes.code,
      targetType: qrCodes.targetType,
      active: qrCodes.active,
      count: sql<number>`sum(${qrScanDaily.count})::int`,
    })
    .from(qrScanDaily)
    .innerJoin(qrCodes, eq(qrCodes.id, qrScanDaily.qrId))
    .where(and(eq(qrCodes.orgId, scope.org.id), gte(qrScanDaily.day, sql`${since}`)))
    .groupBy(qrCodes.id)
    .orderBy(desc(sql`sum(${qrScanDaily.count})`))
    .limit(10);
  const days = daily.rows.map((r) => ({ day: r.day, count: Number(r.count) }));
  return { days: q.days, total: days.reduce((a, r) => a + r.count, 0), daily: days, top };
}

export async function listConsultRequests(db: DbOrTx, scope: OrgScope, status?: (typeof consultStatuses)[number]) {
  return db
    .select({ id: consultRequests.id, topic: consultRequests.topic, status: consultRequests.status, createdAt: consultRequests.createdAt, doneAt: consultRequests.doneAt, screenName: screens.name })
    .from(consultRequests)
    .leftJoin(screens, eq(screens.id, consultRequests.screenId))
    .where(and(eq(consultRequests.orgId, scope.org.id), status ? eq(consultRequests.status, status) : undefined))
    .orderBy(desc(consultRequests.createdAt))
    .limit(100);
}

export async function finishConsultRequest(db: Db, scope: OrgScope, id: string) {
  const [row] = await db
    .update(consultRequests)
    .set({ status: 'done', doneBy: scope.actor.userId, doneAt: new Date() })
    .where(and(eq(consultRequests.id, id), eq(consultRequests.orgId, scope.org.id), eq(consultRequests.status, 'open')))
    .returning();
  if (!row) {
    const exists = await db.query.consultRequests.findFirst({ where: and(eq(consultRequests.id, id), eq(consultRequests.orgId, scope.org.id)), columns: { id: true } });
    if (!exists) throw notFound('호출');
    throw conflict('INVALID_STATE', '이미 처리한 호출입니다.');
  }
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'consult.done', targetType: 'consult_request', targetId: id });
  return row;
}

/**
 * 공개 화면의 직원 호출 버튼. 로그인 없이 화면 키로만 부른다.
 * 같은 화면에서 짧은 시간 안에 다시 누르거나 대기 호출이 많으면 새로 만들지 않는다.
 * @returns 새로 만들었는지
 */
export async function requestConsult(db: Db, screenKey: string, topic: ConsultTopic) {
  if (!(consultTopics as readonly string[]).includes(topic)) return null;
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(screens).where(eq(screens.key, screenKey)).for('update');
    if (!s || !s.enabled || !s.consultEnabled) return null;
    const [recent] = await tx.execute<{ recent: number; open: number }>(sql`
      select count(*) filter (where screen_id = ${s.id} and created_at > now() - make_interval(secs => ${CONSULT_COOLDOWN_SECONDS}))::int as recent,
             count(*) filter (where status = 'open')::int as open
      from ${consultRequests} where org_id = ${s.orgId} and status = 'open'`).then((r) => r.rows);
    if ((recent?.recent ?? 0) > 0 || (recent?.open ?? 0) >= CONSULT_OPEN_MAX) return { created: false };
    const [row] = await tx.insert(consultRequests).values({ orgId: s.orgId, screenId: s.id, topic }).returning();
    await notify(tx, { orgId: s.orgId, kind: 'consult.requested', message: `${s.name}에서 직원을 불렀습니다: ${consultTopicLabel[topic]}`, targetType: 'consult_request', targetId: row!.id });
    return { created: true };
  });
}
