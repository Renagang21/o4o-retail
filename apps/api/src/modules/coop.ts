import {
  coopDirectoryQuery,
  coopProfileInput,
  proposalDecisionInput,
  supplyProposalBulkInput,
  supplyProposalStatuses,
  type CoopDirectoryQuery,
  type SupplyProposalBulkInput,
  coopOrderSummaryQuery,
  type CoopOrderSummaryQuery,
  readCoopFeatures,
} from '@o4o-retail/shared';
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import { sameSandboxOrg, viewerSandbox } from '../db/sandbox.js';
import {
  cooperativeMemberships,
  cooperativeProfiles,
  cooperativeProfileVersions,
  coopSupplyProposalItems,
  coopSupplyProposals,
  orderItems,
  orders,
  organizations,
  products,
  supplierOffers,
} from '../db/schema/index.js';
import { csvRows, sendCsv } from '../http/csv.js';
import { requireActor, requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { AppError, badRequest, conflict, fromDbError, notFound } from '../http/errors.js';
import { coopFeatureOn, isMemberCoop } from '../http/coop-access.js';
import { notify } from '../notify.js';
import { kstToday } from '../policy.js';
import { ensureCoopForum } from './community.js';

/*
 * 협동조합 실운영 + 조합 공급 조건 (약국 협동조합·공급 제안·운영자 승인 설계 계승, Retail 매장 단위).
 * - 조합: 소개·업종·지역·가입기준·운영 규칙·제공 기능. 가입기준을 바꾸면 판이 오르고 신청 매장은 다시 동의한다.
 * - 공급자: 조합을 검색(이름·업종·지역, 서버 나눔)해 여러 곳을 골라 한 번에 제안. 조합마다 한 행으로 따로 관리한다.
 *   한 조합에서 실패·반려돼도 다른 조합에는 영향이 없고, 같은 요청을 다시 보내도 한 번만 등록된다(requestKey).
 * - 조합 운영진: 자기 조합 앞 제안만 승인·반려·종료. 새 제안을 승인하면 같은 공급자의 앞 조건은 종료된다.
 * - 매장: 승인된 회원 조합의 조건만 보고 고른다. 발주 때 서버가 회원 자격·적용 중 조건을 다시 확인한다.
 * 발주 대금은 O4O 밖에서 주고받는다.
 */

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const idParam = (params: unknown) => z.object({ id: z.uuid() }).parse(params).id;
const supplierOrg = alias(organizations, 'supplier_org');
const coopOrg = alias(organizations, 'coop_org');

export function coopRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  // ── 조합 소개 (조합 운영진) ──
  app.get('/api/org/coop-profile', async (request) => {
    const scope = await requireOrg(ctx, request, 'coop_proposals.read');
    return loadProfile(db, scope.org.id);
  });
  app.post('/api/org/coop-profile', async (request) => {
    const scope = await requireOrg(ctx, request, 'coop.profile');
    await saveProfile(db, scope, coopProfileInput.parse(request.body));
    return loadProfile(db, scope.org.id);
  });

  // ── 협업체 자체 발주 집계 (자기 조건으로 들어온 회원 매장 발주만) ──
  app.get('/api/org/coop-orders/summary', async (request) => {
    const scope = await requireOrg(ctx, request, 'coop_orders.read');
    return coopOrderSummary(db, scope.org.id, coopOrderSummaryQuery.parse(request.query));
  });
  app.get('/api/org/coop-orders/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'coop_orders.read');
    const q = coopOrderSummaryQuery.parse(request.query);
    return sendCsv(reply, `coop-orders-${q.by}.csv`, await coopOrdersCsv(db, scope.org.id, q));
  });

  // ── 조합 찾기 (로그인한 누구나: 매장 가입·공급자 제안) ──
  app.get('/api/coop-directory', async (request) => {
    const actor = await requireActor(ctx, request);
    return coopDirectory(db, coopDirectoryQuery.parse(request.query), { sandbox: await viewerSandbox(db, actor.userId) });
  });
  /** 가입 전 읽는 소개·가입기준·운영 규칙(공개된 조합만) */
  app.get('/api/coop-directory/:id', async (request) => {
    const actor = await requireActor(ctx, request);
    const id = idParam(request.params);
    const p = await loadProfile(db, id, await viewerSandbox(db, actor.userId));
    if (!p.profile?.published) throw notFound('협동조합');
    return { id, name: p.name, ...p.profile };
  });

  // ── 공급자: 조합 공급 조건 제안 ──
  app.get('/api/org/supply-proposals/cooperatives', async (request) => {
    const scope = await requireOrg(ctx, request, 'supply_proposals.read');
    return coopDirectory(db, { ...coopDirectoryQuery.parse(request.query), purpose: 'supply' }, { supplierOrgId: scope.org.id, sandbox: scope.org.sandbox });
  });
  app.get('/api/org/supply-proposals', async (request) => {
    const scope = await requireOrg(ctx, request, 'supply_proposals.read');
    const { status } = z.object({ status: z.enum(supplyProposalStatuses).optional() }).parse(request.query);
    return listProposals(db, { supplierOrgId: scope.org.id, status });
  });
  app.post('/api/org/supply-proposals', async (request) => {
    const scope = await requireOrg(ctx, request, 'supply_proposals.manage');
    return submitProposals(db, scope, supplyProposalBulkInput.parse(request.body));
  });
  /** withdraw: 검토 대기 철회 / end: 적용 중 조건 종료 */
  app.post('/api/org/supply-proposals/:id/:action', async (request) => {
    const scope = await requireOrg(ctx, request, 'supply_proposals.manage');
    const { id, action } = z.object({ id: z.uuid(), action: z.enum(['withdraw', 'end']) }).parse(request.params);
    return endProposal(db, scope, id, action, 'supplier');
  });

  // ── 조합 운영진: 받은 제안 ──
  app.get('/api/org/coop-proposals', async (request) => {
    const scope = await requireOrg(ctx, request, 'coop_proposals.read');
    const { status } = z.object({ status: z.enum(supplyProposalStatuses).optional() }).parse(request.query);
    return listProposals(db, { cooperativeOrgId: scope.org.id, status });
  });
  app.post('/api/org/coop-proposals/:id/:decision', async (request) => {
    const scope = await requireOrg(ctx, request, 'coop_proposals.decide');
    const { id, decision } = z.object({ id: z.uuid(), decision: z.enum(['approve', 'reject', 'end']) }).parse(request.params);
    const { note } = proposalDecisionInput.parse(request.body ?? {});
    if (decision === 'end') return endProposal(db, scope, id, 'end', 'cooperative', note);
    return decideProposal(db, scope, id, decision, note);
  });

  // ── 매장: 내 회원 조합의 공급 조건 ──
  app.get('/api/org/coop-supply-terms', async (request) => {
    const scope = await requireOrg(ctx, request, 'orders.read');
    const { supplierOrgId } = z.object({ supplierOrgId: z.uuid().optional() }).parse(request.query);
    return storeCoopTerms(db, scope.org.id, supplierOrgId);
  });
}

// ── 조합 소개 ──

/** viewSandbox: 다른 사업체·사람이 볼 때 그 쪽(시험·심사용 여부). 자기 조합을 볼 때는 넘기지 않는다 */
export async function loadProfile(db: DbOrTx, orgId: string, viewSandbox?: boolean) {
  const [org] = await db
    .select({ name: organizations.name, kind: organizations.kind, status: organizations.status, sandbox: organizations.sandbox })
    .from(organizations)
    .where(eq(organizations.id, orgId));
  if (!org || org.kind !== 'cooperative' || org.status !== 'active') throw notFound('협동조합');
  if (viewSandbox !== undefined && org.sandbox !== viewSandbox) throw notFound('협동조합');
  const [profile] = await db.select().from(cooperativeProfiles).where(eq(cooperativeProfiles.orgId, orgId));
  return { name: org.name, profile: profile ? { ...profile, features: readCoopFeatures(profile.features) } : null };
}

async function saveProfile(db: Db, scope: OrgScope, input: z.infer<typeof coopProfileInput>) {
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(cooperativeProfiles).where(eq(cooperativeProfiles.orgId, scope.org.id)).for('update');
    const now = new Date();
    const body = {
      intro: input.intro,
      collabType: input.collabType,
      industry: input.industry,
      region: input.region,
      contact: input.contact,
      eligibility: input.eligibility,
      policyText: input.policyText,
      features: input.features,
      published: input.published,
      updatedBy: scope.actor.userId,
      updatedAt: now,
    };
    if (!current) {
      if (!input.slug) throw badRequest('SLUG_REQUIRED', '공개 주소를 정하세요.', '영문 소문자·숫자·하이픈 3~40자. 한 번 정하면 바꿀 수 없습니다.');
      await tx.insert(cooperativeProfiles).values({ orgId: scope.org.id, slug: input.slug, version: 1, ...body });
      await tx.insert(cooperativeProfileVersions).values({ orgId: scope.org.id, version: 1, eligibility: input.eligibility, policyText: input.policyText, createdBy: scope.actor.userId });
      if (input.features.community) await ensureCoopForum(tx, scope.org.id, scope.org.name, input.slug);
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'coop.profile_create', targetType: 'organization', targetId: scope.org.id, detail: { slug: input.slug } });
      return;
    }
    if (input.slug && input.slug !== current.slug) {
      throw badRequest('SLUG_FIXED', '공개 주소는 바꿀 수 없습니다.', '안내한 주소가 끊기지 않도록 처음 정한 주소를 계속 씁니다.');
    }
    const rulesChanged = current.eligibility !== input.eligibility || current.policyText !== input.policyText;
    const version = rulesChanged ? current.version + 1 : current.version;
    await tx.update(cooperativeProfiles).set({ ...body, version }).where(eq(cooperativeProfiles.orgId, scope.org.id));
    if (input.features.community) await ensureCoopForum(tx, scope.org.id, scope.org.name, current.slug);
    if (rulesChanged) {
      await tx.insert(cooperativeProfileVersions).values({ orgId: scope.org.id, version, eligibility: input.eligibility, policyText: input.policyText, createdBy: scope.actor.userId });
      // 결정 전 신청 매장은 새 기준에 다시 동의해야 승인된다
      const waiting = await tx
        .select({ storeOrgId: cooperativeMemberships.storeOrgId })
        .from(cooperativeMemberships)
        .where(and(eq(cooperativeMemberships.cooperativeOrgId, scope.org.id), eq(cooperativeMemberships.status, 'applied')));
      for (const w of waiting) {
        await notify(tx, {
          orgId: w.storeOrgId,
          kind: 'cooperative.decided',
          audience: 'managers',
          message: `${scope.org.name} 협동조합의 가입기준·운영 규칙이 바뀌었습니다(${version}판). 새 기준을 읽고 다시 동의해야 승인될 수 있습니다.`,
          targetType: 'organization',
          targetId: scope.org.id,
        });
      }
    }
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'coop.profile_update', targetType: 'organization', targetId: scope.org.id, detail: { version, rulesChanged, published: input.published } });
  });
}

// ── 조합 찾기 ──

/** 공개된 조합을 이름·업종·지역으로 서버에서 찾고 나눠 준다. supplierOrgId 가 있으면 그 공급자의 제안 상태도 붙인다 */
export async function coopDirectory(db: DbOrTx, q: CoopDirectoryQuery, opts: { supplierOrgId?: string; sandbox?: boolean } = {}) {
  const { supplierOrgId } = opts;
  const where = and(
    eq(organizations.kind, 'cooperative'),
    eq(organizations.status, 'active'),
    sameSandboxOrg(opts.sandbox),
    eq(cooperativeProfiles.published, true),
    q.industry ? eq(cooperativeProfiles.industry, q.industry) : undefined,
    q.collabType ? eq(cooperativeProfiles.collabType, q.collabType) : undefined,
    q.region ? eq(cooperativeProfiles.region, q.region) : undefined,
    q.q ? or(ilike(organizations.name, `%${escapeLike(q.q)}%`), ilike(cooperativeProfiles.intro, `%${escapeLike(q.q)}%`)) : undefined,
    q.purpose === 'supply' ? coopFeatureOn(organizations.id, 'supply') : undefined,
  );
  const base = db.select({ n: count() }).from(cooperativeProfiles).innerJoin(organizations, eq(organizations.id, cooperativeProfiles.orgId)).where(where);
  const total = (await base)[0]?.n ?? 0;
  const proposalOf = (status: 'pending' | 'approved') =>
    supplierOrgId
      ? sql<string | null>`(select p.id from ${coopSupplyProposals} p where p.supplier_org_id = ${supplierOrgId} and p.cooperative_org_id = ${organizations.id} and p.status = ${status} limit 1)`
      : sql<null>`null`;
  const items = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: cooperativeProfiles.slug,
      intro: sql<string>`left(${cooperativeProfiles.intro}, 160)`,
      collabType: cooperativeProfiles.collabType,
      industry: cooperativeProfiles.industry,
      region: cooperativeProfiles.region,
      version: cooperativeProfiles.version,
      features: cooperativeProfiles.features,
      memberCount: sql<number>`(select count(*)::int from ${cooperativeMemberships} m where m.cooperative_org_id = ${organizations.id} and m.status = 'approved')`,
      pendingProposalId: proposalOf('pending'),
      approvedProposalId: proposalOf('approved'),
    })
    .from(cooperativeProfiles)
    .innerJoin(organizations, eq(organizations.id, cooperativeProfiles.orgId))
    .where(where)
    .orderBy(asc(organizations.name), asc(organizations.id))
    .limit(q.size)
    .offset((q.page - 1) * q.size);
  return { items: items.map((i) => ({ ...i, features: readCoopFeatures(i.features) })), total, page: q.page, size: q.size };
}

// ── 공급 제안 ──

type BulkResult = {
  cooperativeOrgId: string;
  name: string | null;
  ok: boolean;
  duplicate?: boolean;
  proposalId?: string;
  status?: string;
  error?: { code: string; message: string; nextAction?: string };
};

/**
 * 여러 조합에 한 번에 제안. 상품·가격 검사는 한 번, 등록은 조합마다 따로 한다.
 * 한 조합이 실패해도 나머지는 등록되고, 같은 requestKey 로 다시 보내면 이미 등록된 조합은 그대로 돌려준다.
 */
export async function submitProposals(db: Db, scope: OrgScope, input: SupplyProposalBulkInput) {
  const offerIds = input.items.map((i) => i.offerId);
  const offers = await db
    .select({ id: supplierOffers.id, active: supplierOffers.active, status: products.status, name: products.name })
    .from(supplierOffers)
    .innerJoin(products, eq(products.id, supplierOffers.productId))
    .where(and(inArray(supplierOffers.id, offerIds), eq(supplierOffers.supplierOrgId, scope.org.id)));
  if (offers.length !== offerIds.length) throw badRequest('NOT_OFFERED', '내 공급 상품이 아닌 상품이 있습니다.', '공급 상품 목록에서 다시 고르세요.');
  const off = offers.filter((o) => !o.active || o.status !== 'verified');
  if (off.length) throw badRequest('NOT_OFFERED', `판매 중이 아니거나 검수 전인 상품이 있습니다: ${off.map((o) => o.name).join(', ')}`, '판매 중인 검수 상품만 제안할 수 있습니다.');
  if (input.event && input.event.endsOn < kstToday()) {
    throw badRequest('EVENT_PAST', '이미 끝난 기간으로는 이벤트를 제안할 수 없습니다.', '오늘 이후로 끝나는 기간을 정하세요.');
  }
  for (const c of input.cooperatives) {
    const extra = Object.keys(c.prices ?? {}).filter((id) => !offerIds.includes(id));
    if (extra.length) throw badRequest('PRICE_ITEM', '조합별 가격에 제안 상품이 아닌 상품이 있습니다.', '제안 상품 안에서만 조합별 가격을 정하세요.');
  }

  const [prior] = await db
    .select({ batchId: coopSupplyProposals.batchId })
    .from(coopSupplyProposals)
    .where(and(eq(coopSupplyProposals.supplierOrgId, scope.org.id), eq(coopSupplyProposals.requestKey, input.requestKey)))
    .limit(1);
  const batchId = prior?.batchId ?? randomUUID();
  const names = new Map(
    (
      await db
        .select({ id: organizations.id, name: organizations.name })
        .from(organizations)
        .where(
          and(
            inArray(organizations.id, input.cooperatives.map((c) => c.cooperativeOrgId)),
            eq(organizations.kind, 'cooperative'),
            sameSandboxOrg(scope.org.sandbox),
          ),
        )
    ).map((o) => [o.id, o.name]),
  );

  const results: BulkResult[] = [];
  for (const c of input.cooperatives) {
    const name = names.get(c.cooperativeOrgId) ?? null;
    const existing = await findByRequest(db, scope.org.id, input.requestKey, c.cooperativeOrgId);
    if (existing) {
      results.push({ cooperativeOrgId: c.cooperativeOrgId, name, ok: true, duplicate: true, proposalId: existing.id, status: existing.status });
      continue;
    }
    try {
      const saved = await db.transaction(async (tx) => {
        const [coop] = await tx
          .select({ status: organizations.status, kind: organizations.kind, sandbox: organizations.sandbox, published: cooperativeProfiles.published, features: cooperativeProfiles.features })
          .from(organizations)
          .leftJoin(cooperativeProfiles, eq(cooperativeProfiles.orgId, organizations.id))
          .where(eq(organizations.id, c.cooperativeOrgId));
        if (!coop || coop.kind !== 'cooperative' || coop.status !== 'active' || !coop.published || coop.sandbox !== (scope.org.sandbox === true)) {
          throw notFound('협동조합');
        }
        // 공급 기능을 끄면 새 제안만 막는다(이미 승인된 조건은 끝날 때까지 유지, 8-1)
        if (!readCoopFeatures(coop.features).supply) throw conflict('SUPPLY_CLOSED', '이 협업체는 지금 공급 조건 제안을 받지 않습니다.');
        const terms = c.terms ?? input.terms;
        const [row] = await tx
          .insert(coopSupplyProposals)
          .values({
            supplierOrgId: scope.org.id,
            cooperativeOrgId: c.cooperativeOrgId,
            batchId,
            requestKey: input.requestKey,
            kind: input.event ? 'event' : 'regular',
            eventStartsOn: input.event?.startsOn ?? null,
            eventEndsOn: input.event?.endsOn ?? null,
            minOrderWon: terms.minOrderWon,
            shippingFeeWon: terms.shippingFeeWon,
            freeShippingOverWon: terms.freeShippingOverWon,
            note: input.note,
            createdBy: scope.actor.userId,
          })
          .returning({ id: coopSupplyProposals.id, status: coopSupplyProposals.status });
        if (!row) throw new Error('insert failed');
        await tx.insert(coopSupplyProposalItems).values(
          input.items.map((i) => ({
            proposalId: row.id,
            offerId: i.offerId,
            unitPriceWon: c.prices?.[i.offerId] ?? i.unitPriceWon,
            totalLimit: i.totalLimit ?? null,
            perStoreLimit: i.perStoreLimit ?? null,
            perOrderLimit: i.perOrderLimit ?? null,
          })),
        );
        await notify(tx, {
          orgId: c.cooperativeOrgId,
          kind: 'supply.proposed',
          audience: 'managers',
          message: input.event
            ? `${scope.org.name}이(가) 이벤트 공급을 제안했습니다 (${input.event.startsOn}~${input.event.endsOn}, ${input.items.length}개 상품).`
            : `${scope.org.name}이(가) 조합 공급 조건을 제안했습니다 (${input.items.length}개 상품).`,
          targetType: 'supply_proposal',
          targetId: row.id,
        });
        await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'supply_proposal.submit', targetType: 'supply_proposal', targetId: row.id, detail: { cooperativeOrgId: c.cooperativeOrgId, batchId, itemCount: input.items.length, kind: input.event ? 'event' : 'regular' } });
        return row;
      });
      results.push({ cooperativeOrgId: c.cooperativeOrgId, name, ok: true, proposalId: saved.id, status: saved.status });
    } catch (err) {
      // 같은 요청이 동시에 두 번 온 경우: 먼저 들어간 행을 돌려준다
      const raced = await findByRequest(db, scope.org.id, input.requestKey, c.cooperativeOrgId);
      if (raced) {
        results.push({ cooperativeOrgId: c.cooperativeOrgId, name, ok: true, duplicate: true, proposalId: raced.id, status: raced.status });
        continue;
      }
      const e = err instanceof AppError ? err : fromDbError(err);
      if (!e) throw err;
      results.push({ cooperativeOrgId: c.cooperativeOrgId, name, ok: false, error: { code: e.code, message: e.message, nextAction: e.nextAction } });
    }
  }
  return { batchId, sent: results.filter((r) => r.ok && !r.duplicate).length, failed: results.filter((r) => !r.ok).length, results };
}

async function findByRequest(db: DbOrTx, supplierOrgId: string, requestKey: string, cooperativeOrgId: string) {
  const [row] = await db
    .select({ id: coopSupplyProposals.id, status: coopSupplyProposals.status })
    .from(coopSupplyProposals)
    .where(and(eq(coopSupplyProposals.supplierOrgId, supplierOrgId), eq(coopSupplyProposals.requestKey, requestKey), eq(coopSupplyProposals.cooperativeOrgId, cooperativeOrgId)));
  return row ?? null;
}

/** 제안 목록(공급자는 조합별, 조합은 공급자별). 상품·가격까지 */
export async function listProposals(db: DbOrTx, by: { supplierOrgId?: string; cooperativeOrgId?: string; status?: string }) {
  const rows = await db
    .select({
      id: coopSupplyProposals.id,
      batchId: coopSupplyProposals.batchId,
      status: coopSupplyProposals.status,
      kind: coopSupplyProposals.kind,
      eventStartsOn: coopSupplyProposals.eventStartsOn,
      eventEndsOn: coopSupplyProposals.eventEndsOn,
      supplier: { id: supplierOrg.id, name: supplierOrg.name },
      cooperative: { id: coopOrg.id, name: coopOrg.name },
      minOrderWon: coopSupplyProposals.minOrderWon,
      shippingFeeWon: coopSupplyProposals.shippingFeeWon,
      freeShippingOverWon: coopSupplyProposals.freeShippingOverWon,
      note: coopSupplyProposals.note,
      createdAt: coopSupplyProposals.createdAt,
      decidedAt: coopSupplyProposals.decidedAt,
      decisionNote: coopSupplyProposals.decisionNote,
      endedAt: coopSupplyProposals.endedAt,
    })
    .from(coopSupplyProposals)
    .innerJoin(supplierOrg, eq(supplierOrg.id, coopSupplyProposals.supplierOrgId))
    .innerJoin(coopOrg, eq(coopOrg.id, coopSupplyProposals.cooperativeOrgId))
    .where(
      and(
        by.supplierOrgId ? eq(coopSupplyProposals.supplierOrgId, by.supplierOrgId) : undefined,
        by.cooperativeOrgId ? eq(coopSupplyProposals.cooperativeOrgId, by.cooperativeOrgId) : undefined,
        by.status ? eq(coopSupplyProposals.status, by.status) : undefined,
      ),
    )
    .orderBy(desc(coopSupplyProposals.createdAt))
    .limit(500);
  const items = await proposalItems(db, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, items: items.get(r.id) ?? [] }));
}

async function proposalItems(db: DbOrTx, ids: string[]) {
  const map = new Map<
    string,
    {
      offerId: string;
      productId: string;
      name: string;
      supplyPriceWon: number;
      unitPriceWon: number;
      totalLimit: number | null;
      perStoreLimit: number | null;
      perOrderLimit: number | null;
      /** 이 조건으로 보낸 발주 수량 합(거절·취소 제외). 이벤트 남은 수량 계산용 */
      orderedQty: number;
    }[]
  >();
  if (!ids.length) return map;
  const rows = await db
    .select({
      proposalId: coopSupplyProposalItems.proposalId,
      offerId: coopSupplyProposalItems.offerId,
      productId: products.id,
      name: products.name,
      supplyPriceWon: supplierOffers.supplyPriceWon,
      unitPriceWon: coopSupplyProposalItems.unitPriceWon,
      totalLimit: coopSupplyProposalItems.totalLimit,
      perStoreLimit: coopSupplyProposalItems.perStoreLimit,
      perOrderLimit: coopSupplyProposalItems.perOrderLimit,
      orderedQty: sql<number>`coalesce((
        select sum(oi.quantity) from ${orderItems} oi join ${orders} o on o.id = oi.order_id
        where o.supply_proposal_id = ${coopSupplyProposalItems.proposalId} and oi.product_id = ${products.id}
          and o.status not in ('draft', 'rejected', 'cancelled')), 0)::int`,
    })
    .from(coopSupplyProposalItems)
    .innerJoin(supplierOffers, eq(supplierOffers.id, coopSupplyProposalItems.offerId))
    .innerJoin(products, eq(products.id, supplierOffers.productId))
    .where(inArray(coopSupplyProposalItems.proposalId, ids))
    .orderBy(products.name);
  for (const { proposalId, ...r } of rows) map.set(proposalId, [...(map.get(proposalId) ?? []), r]);
  return map;
}

async function lockProposal(tx: DbOrTx, id: string, where: ReturnType<typeof eq>) {
  const [row] = await tx.select().from(coopSupplyProposals).where(and(eq(coopSupplyProposals.id, id), where)).for('update');
  if (!row) throw notFound('공급 제안');
  return row;
}

async function decideProposal(db: Db, scope: OrgScope, id: string, decision: 'approve' | 'reject', note?: string) {
  await db.transaction(async (tx) => {
    // 자기 조합 앞 제안만
    const row = await lockProposal(tx, id, eq(coopSupplyProposals.cooperativeOrgId, scope.org.id));
    if (row.status !== 'pending') throw conflict('PROPOSAL_STATE', '검토 대기 중인 제안이 아닙니다.', '목록을 새로 불러와 상태를 확인하세요.');
    const now = new Date();
    if (decision === 'approve' && row.kind === 'event' && row.eventEndsOn! < kstToday()) {
      throw conflict('EVENT_PAST', '이벤트 기간이 이미 끝났습니다.', '반려하고 공급자에게 새 기간으로 다시 제안해 달라고 하세요.');
    }
    if (decision === 'approve' && row.kind === 'regular') {
      // 상시 조합가: 같은 공급자의 앞 조건은 종료하고 새 조건을 적용한다(이벤트는 따로 둔다)
      await tx
        .update(coopSupplyProposals)
        .set({ status: 'ended', endedAt: now })
        .where(
          and(
            eq(coopSupplyProposals.supplierOrgId, row.supplierOrgId),
            eq(coopSupplyProposals.cooperativeOrgId, scope.org.id),
            eq(coopSupplyProposals.status, 'approved'),
            eq(coopSupplyProposals.kind, 'regular'),
          ),
        );
    }
    await tx
      .update(coopSupplyProposals)
      .set({ status: decision === 'approve' ? 'approved' : 'rejected', decidedBy: scope.actor.userId, decidedAt: now, decisionNote: note ?? null })
      .where(eq(coopSupplyProposals.id, id));
    await notify(tx, {
      orgId: row.supplierOrgId,
      kind: 'supply.decided',
      audience: 'managers',
      message: `${scope.org.name} 협동조합이 공급 조건 제안을 ${decision === 'approve' ? '승인했습니다. 회원 매장 발주에 적용됩니다' : '반려했습니다'}.${note ? ` 메모: ${note}` : ''}`,
      targetType: 'supply_proposal',
      targetId: id,
    });
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: `supply_proposal.${decision}`, targetType: 'supply_proposal', targetId: id, detail: { supplierOrgId: row.supplierOrgId, note } });
  });
  const [one] = (await listProposals(db, { cooperativeOrgId: scope.org.id })).filter((p) => p.id === id);
  return one;
}

/** 공급자 철회(검토 대기)·종료(적용 중), 조합 종료(적용 중) */
async function endProposal(db: Db, scope: OrgScope, id: string, action: 'withdraw' | 'end', side: 'supplier' | 'cooperative', note?: string) {
  await db.transaction(async (tx) => {
    const row = await lockProposal(
      tx,
      id,
      side === 'supplier' ? eq(coopSupplyProposals.supplierOrgId, scope.org.id) : eq(coopSupplyProposals.cooperativeOrgId, scope.org.id),
    );
    const need = action === 'withdraw' ? 'pending' : 'approved';
    if (row.status !== need) {
      throw conflict('PROPOSAL_STATE', action === 'withdraw' ? '검토 대기 중인 제안만 철회할 수 있습니다.' : '적용 중인 조건만 종료할 수 있습니다.', '목록을 새로 불러와 상태를 확인하세요.');
    }
    await tx
      .update(coopSupplyProposals)
      .set({ status: action === 'withdraw' ? 'withdrawn' : 'ended', endedAt: new Date(), ...(side === 'cooperative' && note ? { decisionNote: note } : {}) })
      .where(eq(coopSupplyProposals.id, id));
    await notify(tx, {
      orgId: side === 'supplier' ? row.cooperativeOrgId : row.supplierOrgId,
      kind: 'supply.decided',
      audience: 'managers',
      message:
        action === 'withdraw'
          ? `${scope.org.name}이(가) 공급 조건 제안을 철회했습니다.`
          : `${scope.org.name}이(가) 조합 공급 조건 적용을 종료했습니다. 이후 발주는 일반 공급가로 처리됩니다.${note ? ` 메모: ${note}` : ''}`,
      targetType: 'supply_proposal',
      targetId: id,
    });
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: `supply_proposal.${action}`, targetType: 'supply_proposal', targetId: id, detail: { side } });
  });
  const [one] = (await listProposals(db, side === 'supplier' ? { supplierOrgId: scope.org.id } : { cooperativeOrgId: scope.org.id })).filter((p) => p.id === id);
  return one;
}

// ── 매장 ──

/** 매장이 쓸 수 있는 조합 공급 조건: 승인된 회원 조합 × 적용 중 제안. 가입하지 않은 조합의 조건은 보이지 않는다 */
export async function storeCoopTerms(db: DbOrTx, storeOrgId: string, supplierOrgId?: string) {
  const rows = await db
    .select({
      proposalId: coopSupplyProposals.id,
      kind: coopSupplyProposals.kind,
      eventStartsOn: coopSupplyProposals.eventStartsOn,
      eventEndsOn: coopSupplyProposals.eventEndsOn,
      cooperative: { id: coopOrg.id, name: coopOrg.name },
      supplier: { id: supplierOrg.id, name: supplierOrg.name },
      minOrderWon: coopSupplyProposals.minOrderWon,
      shippingFeeWon: coopSupplyProposals.shippingFeeWon,
      freeShippingOverWon: coopSupplyProposals.freeShippingOverWon,
      note: coopSupplyProposals.note,
      decidedAt: coopSupplyProposals.decidedAt,
    })
    .from(coopSupplyProposals)
    .innerJoin(coopOrg, eq(coopOrg.id, coopSupplyProposals.cooperativeOrgId))
    .innerJoin(supplierOrg, and(eq(supplierOrg.id, coopSupplyProposals.supplierOrgId), eq(supplierOrg.status, 'active')))
    .where(
      and(
        eq(coopSupplyProposals.status, 'approved'),
        // 승인된 회원 + 운영 중 협업체. 공급 기능을 꺼도 이미 승인된 조건은 끝날 때까지 쓴다(8-1)
        isMemberCoop(coopSupplyProposals.cooperativeOrgId, storeOrgId),
        supplierOrgId ? eq(coopSupplyProposals.supplierOrgId, supplierOrgId) : undefined,
        // 이벤트는 기간 안에서만 보인다(한국 날짜)
        sql`(${coopSupplyProposals.kind} = 'regular' or (now() at time zone 'Asia/Seoul')::date between ${coopSupplyProposals.eventStartsOn} and ${coopSupplyProposals.eventEndsOn})`,
      ),
    )
    .orderBy(supplierOrg.name, coopOrg.name, coopSupplyProposals.kind);
  const items = await proposalItems(db, rows.map((r) => r.proposalId));
  return rows.map((r) => ({ ...r, items: items.get(r.proposalId) ?? [] }));
}

/**
 * 발주 때 서버 확인: 이 매장이 그 조합의 승인된 회원이고, 그 공급자의 적용 중 조건이 있어야 한다.
 * proposalId 를 주면 그 조건(이벤트 포함), 없으면 상시 조합가.
 */
export async function activeCoopTerms(tx: DbOrTx, storeOrgId: string, cooperativeOrgId: string, supplierOrgId: string, proposalId?: string | null) {
  const [terms] = (await storeCoopTerms(tx, storeOrgId, supplierOrgId)).filter(
    (t) => t.cooperative.id === cooperativeOrgId && (proposalId ? t.proposalId === proposalId : t.kind === 'regular'),
  );
  if (!terms) {
    throw conflict('COOP_TERMS_UNAVAILABLE', '이 조합 공급 조건을 쓸 수 없습니다.', '조합 회원 자격이나 조합의 적용 조건(이벤트 기간)이 바뀌었습니다. 조건을 다시 고르거나 일반 공급가로 보내세요.');
  }
  return terms;
}

/**
 * 이벤트 수량 한도 확인(발주 접수 기준). 같은 이벤트로 동시에 보내는 발주가 한도를 함께 넘지 않도록 제안 행을 잠그고 센다.
 * 거절·취소된 발주의 수량은 다시 쓸 수 있다.
 */
export async function checkEventLimits(tx: DbOrTx, proposalId: string, storeOrgId: string, orderId: string, lines: { productId: string; quantity: number; name: string }[]) {
  await tx.select({ id: coopSupplyProposals.id }).from(coopSupplyProposals).where(eq(coopSupplyProposals.id, proposalId)).for('update');
  const limits = await tx
    .select({
      productId: supplierOffers.productId,
      totalLimit: coopSupplyProposalItems.totalLimit,
      perStoreLimit: coopSupplyProposalItems.perStoreLimit,
      perOrderLimit: coopSupplyProposalItems.perOrderLimit,
    })
    .from(coopSupplyProposalItems)
    .innerJoin(supplierOffers, eq(supplierOffers.id, coopSupplyProposalItems.offerId))
    .where(eq(coopSupplyProposalItems.proposalId, proposalId));
  const used = await tx.execute<{ product_id: string; total: number; mine: number }>(sql`
    select oi.product_id, sum(oi.quantity)::int as total, coalesce(sum(oi.quantity) filter (where o.store_org_id = ${storeOrgId}), 0)::int as mine
    from ${orderItems} oi join ${orders} o on o.id = oi.order_id
    where o.supply_proposal_id = ${proposalId} and o.status not in ('draft', 'rejected', 'cancelled') and o.id <> ${orderId}
    group by oi.product_id`);
  const usedBy = new Map(used.rows.map((r) => [r.product_id, r]));
  for (const line of lines) {
    const l = limits.find((x) => x.productId === line.productId);
    if (!l) continue;
    const u = usedBy.get(line.productId);
    if (l.perOrderLimit != null && line.quantity > l.perOrderLimit) {
      throw conflict('EVENT_LIMIT', `「${line.name}」 이벤트는 한 번에 ${l.perOrderLimit}개까지 발주할 수 있습니다.`, '수량을 줄이거나 나머지는 일반 공급가로 따로 보내세요.');
    }
    if (l.perStoreLimit != null && (u?.mine ?? 0) + line.quantity > l.perStoreLimit) {
      const left = Math.max(0, l.perStoreLimit - (u?.mine ?? 0));
      throw conflict('EVENT_LIMIT', `「${line.name}」 이벤트의 매장당 한도(${l.perStoreLimit}개)를 넘습니다. 남은 수량 ${left}개.`, '수량을 줄이거나 나머지는 일반 공급가로 따로 보내세요.');
    }
    if (l.totalLimit != null && (u?.total ?? 0) + line.quantity > l.totalLimit) {
      const left = Math.max(0, l.totalLimit - (u?.total ?? 0));
      throw conflict('EVENT_SOLD_OUT', `「${line.name}」 이벤트 전체 수량이 ${left === 0 ? '모두 찼습니다' : `${left}개 남았습니다`}.`, '수량을 줄이거나 일반 공급가로 보내세요.');
    }
  }
}

/**
 * 협업체 자체 발주 집계. 이 협업체 조건(상시·이벤트)으로 보낸 회원 매장 발주만 센다(초안·거절·취소 제외).
 * 다른 협업체 발주, 협업체 사이 합산·연합 보고는 만들지 않는다(대표자 결정 2026-12-09).
 * 날짜는 보낸 날(한국 날짜). 금액은 품목에 고정된 공급가 × 수량(배송비 제외).
 */
export async function coopOrderSummary(db: DbOrTx, cooperativeOrgId: string, q: CoopOrderSummaryQuery) {
  const to = q.to ?? kstToday();
  const from = q.from ?? `${to.slice(0, 8)}01`;
  if (from > to) throw badRequest('BAD_RANGE', '시작일이 끝일보다 늦습니다.', '기간을 다시 고르세요.');
  const key = { product: sql`oi.product_id`, store: sql`o.store_org_id`, supplier: sql`o.supplier_org_id` }[q.by];
  const label = {
    product: sql`(select p.name from ${products} p where p.id = oi.product_id)`,
    store: sql`(select g.name from ${organizations} g where g.id = o.store_org_id)`,
    supplier: sql`(select g.name from ${organizations} g where g.id = o.supplier_org_id)`,
  }[q.by];
  const r = await db.execute<{ id: string; name: string; order_count: number; quantity: number; amount_won: number }>(sql`
    select ${key} as id, ${label} as name, count(distinct o.id)::int as order_count,
      sum(oi.quantity)::int as quantity, coalesce(sum(oi.quantity * oi.unit_price_won), 0)::bigint as amount_won
    from ${orders} o join ${orderItems} oi on oi.order_id = o.id
    where o.cooperative_org_id = ${cooperativeOrgId}
      and o.status not in ('draft', 'rejected', 'cancelled')
      and (o.submitted_at at time zone 'Asia/Seoul')::date between ${from}::date and ${to}::date
    group by 1, 2
    order by amount_won desc, name
    limit 500`);
  const rows = r.rows.map((x) => ({ id: x.id, name: x.name, orderCount: x.order_count, quantity: x.quantity, amountWon: Number(x.amount_won) }));
  const totals = await db.execute<{ orders: number; stores: number; amount_won: number }>(sql`
    select count(distinct o.id)::int as orders, count(distinct o.store_org_id)::int as stores,
      coalesce(sum(oi.quantity * oi.unit_price_won), 0)::bigint as amount_won
    from ${orders} o join ${orderItems} oi on oi.order_id = o.id
    where o.cooperative_org_id = ${cooperativeOrgId}
      and o.status not in ('draft', 'rejected', 'cancelled')
      and (o.submitted_at at time zone 'Asia/Seoul')::date between ${from}::date and ${to}::date`);
  const t = totals.rows[0]!;
  return { from, to, by: q.by, total: { orders: t.orders, stores: t.stores, amountWon: Number(t.amount_won) }, rows };
}

/** 협업체 발주 집계 CSV(화면 내려받기·자료 묶음 ZIP 이 같이 쓴다) */
export async function coopOrdersCsv(db: DbOrTx, cooperativeOrgId: string, q: CoopOrderSummaryQuery) {
  const s = await coopOrderSummary(db, cooperativeOrgId, q);
  const head = { product: '상품', store: '회원 매장', supplier: '공급자' }[q.by];
  return csvRows([head, '발주 수', '수량', '금액(원)'], s.rows.map((r) => [r.name, r.orderCount, r.quantity, r.amountWon]));
}
