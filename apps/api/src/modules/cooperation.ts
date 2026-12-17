import { announceStore } from '../indexnow.js';
import {
  applyCampaignInput,
  applyRecruitmentInput,
  campaignMessageInput,
  creatorProfileInput,
  decideApplicationInput,
  decideParticipationInput,
  fundingAccountInput,
  reviewFundingAccountInput,
  deliverInput,
  importDeliveryInput,
  joinFundingInput,
  recordFundingEntryInput,
  reviewDeliveryInput,
  reviewFundingInput,
  saveCampaignInput,
  saveFundingInput,
  saveRecruitmentInput,
  type DecideApplicationInput,
  type FundingAccountInput,
  type SaveCampaignInput,
  type SaveFundingInput,
  type SaveRecruitmentInput,
  type CreatorNoticeKind,
  creatorNoticeKindLabel,
  platformExcludedRule,
} from '@o4o-retail/shared';
import { and, asc, desc, eq, gt, ilike, inArray, isNull, or, sql } from 'drizzle-orm';

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notify } from '../notify.js';
import { assertProductIdsAllowed } from '../product-policy.js';
import { queueUserMail } from '../mail/outbox.js';
import { finishAdminTask } from '../admin-tasks.js';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import { sameSandboxOrg, viewerSandbox } from '../db/sandbox.js';
import {
  campaignMessages,
  campaignParticipations,
  campaigns,
  creatorProfiles,
  fundingAccounts,
  fundingEntries,
  fundingNoticeAcks,
  fundingNotices,
  fundingParticipants,
  fundings,
  memberships,
  organizations,
  products,
  recruitmentApplications,
  recruitments,
  storeListings,
  supplierOffers,
  creatorNotices,
} from '../db/schema/index.js';
import { requireActor, requireOrg, requireAdminWork, type Actor, type OrgScope, type RequestContext } from '../http/context.js';
import { AppError, conflict, notFound } from '../http/errors.js';
import { saveContent } from './content.js';
import { recordResponses, requireParticipationConsent } from '../policy.js';
import { kstToday } from '../time.js';

/*
 * 협력 업무 (업무 02, 약국 O4O 계승).
 * - 판매 매장 모집: 공급자가 공급 상품의 취급 매장을 모집하고, 매장 경영자가 신청, 공급자가 승인·반려·종료한다.
 *   승인하면 매장 취급상품에 없을 때 넣어 준다(검수 상품만). 주문·결제는 만들지 않는다.
 * - 매장 참여형 상품 런칭: 참여 의사만 등록한다. 입금·환불·런칭 확정 여부는 운영자가 확인해 기록한다.
 * - 크리에이터 캠페인: 프로필을 만든 사용자가 크리에이터다. 보상은 글로만 적고 돈을 중개하지 않는다.
 * 상태 변경은 모두 "현재 상태 조건부 UPDATE" 로 처리해 동시 요청이 겹쳐도 한 번만 반영된다.
 */

const idParam = z.object({ id: z.uuid() });
const stateError = (what: string) =>
  new AppError(409, 'STATE_CHANGED', `${what}의 상태가 바뀌어 처리할 수 없습니다.`, '목록을 새로 불러온 뒤 다시 시도하세요.');

/** 한국 날짜(YYYY-MM-DD). 상품 런칭 기간은 날짜 단위다. */
export const todayKst = () => kstToday();

async function assertOfferedProduct(db: DbOrTx, supplierOrgId: string, productId: string) {
  const offer = await db.query.supplierOffers.findFirst({
    where: and(eq(supplierOffers.supplierOrgId, supplierOrgId), eq(supplierOffers.productId, productId), eq(supplierOffers.active, true)),
  });
  if (!offer) {
    throw new AppError(400, 'PRODUCT_NOT_OFFERED', '공급 상품에 없는 상품입니다.', '공급 상품 메뉴에서 먼저 등록한 상품만 고를 수 있습니다.');
  }
  // 플랫폼 취급 제외 상품은 모집·상품 런칭·캠페인에도 쓰지 않는다
  await assertProductIdsAllowed(db, [productId]);
}

const productCols = { id: products.id, name: products.name, barcode: products.barcode };

// ── 판매 매장 모집 ───────────────────────────────

/** 매장용 거르기: 검색어(모집 제목·상품명·공급자), 모집 중만·내가 신청한 것만 */
export const recruitmentQuery = z.object({
  q: z.string().trim().max(100).optional(),
  only: z.enum(['open', 'applied']).optional(),
});

export async function listRecruitments(db: Db, scope: OrgScope, query: z.infer<typeof recruitmentQuery> = {}) {
  if (scope.org.kind === 'supplier') {
    const rows = await db
      .select({ r: recruitments, product: productCols })
      .from(recruitments)
      .innerJoin(products, eq(products.id, recruitments.productId))
      .where(eq(recruitments.supplierOrgId, scope.org.id))
      .orderBy(desc(recruitments.updatedAt))
      .limit(500);
    const counts = rows.length
      ? await db
          .select({ id: recruitmentApplications.recruitmentId, status: recruitmentApplications.status, n: sql<number>`count(*)::int` })
          .from(recruitmentApplications)
          .where(inArray(recruitmentApplications.recruitmentId, rows.map((r) => r.r.id)))
          .groupBy(recruitmentApplications.recruitmentId, recruitmentApplications.status)
      : [];
    return rows.map(({ r, product }) => ({
      ...r,
      product,
      counts: Object.fromEntries(counts.filter((c) => c.id === r.id).map((c) => [c.status, c.n])),
    }));
  }
  // 매장: 모집 중인 것 + 내가 신청한 적 있는 것
  const mine = await db
    .select()
    .from(recruitmentApplications)
    .where(eq(recruitmentApplications.storeOrgId, scope.org.id))
    .orderBy(desc(recruitmentApplications.createdAt));
  const latest = new Map<string, (typeof mine)[number]>();
  for (const a of mine) if (!latest.has(a.recruitmentId)) latest.set(a.recruitmentId, a);
  // 모집 중이거나 신청한 적 있는 것만 DB 에서 고른다(닫힌 모집이 많아도 열린 모집이 밀려나지 않게)
  const appliedIds = [...latest.keys()];
  const like = query.q ? `%${escapeLike(query.q)}%` : null;
  const rows = await db
    .select({ r: recruitments, product: productCols, supplierName: organizations.name })
    .from(recruitments)
    .innerJoin(products, eq(products.id, recruitments.productId))
    .innerJoin(organizations, eq(organizations.id, recruitments.supplierOrgId))
    .where(
      and(
        eq(organizations.status, 'active'),
        sameSandboxOrg(scope.org.sandbox),
        query.only === 'applied'
          ? appliedIds.length
            ? inArray(recruitments.id, appliedIds)
            : sql`false`
          : query.only === 'open' || !appliedIds.length
            ? eq(recruitments.status, 'recruiting')
            : or(eq(recruitments.status, 'recruiting'), inArray(recruitments.id, appliedIds)),
        like ? or(ilike(recruitments.title, like), ilike(products.name, like), ilike(organizations.name, like)) : undefined,
      ),
    )
    .orderBy(desc(recruitments.updatedAt))
    .limit(500);
  return rows
    .map(({ r, product, supplierName }) => {
      const a = latest.get(r.id);
      return {
        id: r.id,
        title: r.title,
        description: r.description,
        supplyPriceWon: r.supplyPriceWon,
        consumerPriceWon: r.consumerPriceWon,
        conditions: r.conditions,
        status: r.status,
        updatedAt: r.updatedAt,
        supplierName,
        product,
        myApplication: a ? { id: a.id, status: a.status, decisionReason: a.decisionReason, createdAt: a.createdAt } : null,
      };
    });
}

export async function saveRecruitment(db: Db, scope: OrgScope, input: SaveRecruitmentInput, id?: string) {
  await assertOfferedProduct(db, scope.org.id, input.productId);
  const values = {
    productId: input.productId,
    title: input.title,
    description: input.description,
    supplyPriceWon: input.supplyPriceWon,
    consumerPriceWon: input.consumerPriceWon ?? null,
    conditions: input.conditions,
  };
  return db.transaction(async (tx) => {
    let row;
    if (id) {
      [row] = await tx
        .update(recruitments)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(recruitments.id, id), eq(recruitments.supplierOrgId, scope.org.id)))
        .returning();
      if (!row) throw notFound('모집');
    } else {
      [row] = await tx
        .insert(recruitments)
        .values({ ...values, supplierOrgId: scope.org.id, createdBy: scope.actor.userId })
        .returning();
    }
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: id ? 'recruitment.update' : 'recruitment.create', targetType: 'recruitment', targetId: row!.id });
    return row!;
  });
}

/** 상태 변경·감사·알림을 한 처리 단위로 */
export async function setRecruitmentStatus(db: Db, scope: OrgScope, id: string, status: 'recruiting' | 'closed') {
  return db.transaction((tx) => setRecruitmentStatusTx(tx, scope, id, status));
}
async function setRecruitmentStatusTx(db: DbOrTx, scope: OrgScope, id: string, status: 'recruiting' | 'closed') {
  const [row] = await db
    .update(recruitments)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(recruitments.id, id), eq(recruitments.supplierOrgId, scope.org.id)))
    .returning({ id: recruitments.id, status: recruitments.status });
  if (!row) throw notFound('모집');
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: `recruitment.${status}`, targetType: 'recruitment', targetId: id });
  return row;
}

export async function applyRecruitment(db: Db, scope: OrgScope, id: string, message: string) {
  const [r] = await db
    .select({ status: recruitments.status, orgStatus: organizations.status, supplierOrgId: recruitments.supplierOrgId, title: recruitments.title })
    .from(recruitments)
    .innerJoin(organizations, eq(organizations.id, recruitments.supplierOrgId))
    .where(and(eq(recruitments.id, id), sameSandboxOrg(scope.org.sandbox)));
  if (!r || r.orgStatus !== 'active') throw notFound('모집');
  if (r.status !== 'recruiting') throw conflict('RECRUITMENT_CLOSED', '모집이 마감되었습니다.');
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(recruitmentApplications)
      .values({ recruitmentId: id, storeOrgId: scope.org.id, message, appliedBy: scope.actor.userId })
      .returning({ id: recruitmentApplications.id, status: recruitmentApplications.status });
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'recruitment.apply', targetType: 'recruitment_application', targetId: row!.id });
    await notify(tx, { orgId: r.supplierOrgId, kind: 'recruitment.applied', audience: 'managers', message: `${scope.org.name}이(가) 판매 매장 모집 "${r.title}"에 신청했습니다.`, targetType: 'recruitment_application', targetId: row!.id });
    return row!;
  });
}

export async function cancelApplication(db: Db, scope: OrgScope, applicationId: string) {
  const [row] = await db
    .update(recruitmentApplications)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(
      and(
        eq(recruitmentApplications.id, applicationId),
        eq(recruitmentApplications.storeOrgId, scope.org.id),
        eq(recruitmentApplications.status, 'pending'),
      ),
    )
    .returning({ id: recruitmentApplications.id, status: recruitmentApplications.status });
  if (!row) throw stateError('신청');
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'recruitment.cancel', targetType: 'recruitment_application', targetId: applicationId });
  return row;
}

export async function listApplications(db: DbOrTx, scope: OrgScope, recruitmentId?: string) {
  return db
    .select({
      id: recruitmentApplications.id,
      recruitmentId: recruitmentApplications.recruitmentId,
      recruitmentTitle: recruitments.title,
      status: recruitmentApplications.status,
      message: recruitmentApplications.message,
      decisionReason: recruitmentApplications.decisionReason,
      createdAt: recruitmentApplications.createdAt,
      decidedAt: recruitmentApplications.decidedAt,
      storeOrgId: organizations.id,
      storeName: organizations.name,
    })
    .from(recruitmentApplications)
    .innerJoin(recruitments, eq(recruitments.id, recruitmentApplications.recruitmentId))
    .innerJoin(organizations, eq(organizations.id, recruitmentApplications.storeOrgId))
    .where(
      and(
        eq(recruitments.supplierOrgId, scope.org.id),
        recruitmentId ? eq(recruitmentApplications.recruitmentId, recruitmentId) : undefined,
      ),
    )
    .orderBy(desc(recruitmentApplications.createdAt))
    .limit(500);
}

/** 승인·반려(대기 중일 때), 종료(승인된 것). 승인하면 매장 취급상품에 없을 때만 넣는다. */
export async function decideApplication(db: Db, scope: OrgScope, applicationId: string, input: DecideApplicationInput) {
  const from = input.decision === 'terminate' ? 'approved' : 'pending';
  const to = ({ approve: 'approved', reject: 'rejected', terminate: 'terminated' } as const)[input.decision];
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({ a: recruitmentApplications, r: recruitments })
      .from(recruitmentApplications)
      .innerJoin(recruitments, eq(recruitments.id, recruitmentApplications.recruitmentId))
      .where(and(eq(recruitmentApplications.id, applicationId), eq(recruitments.supplierOrgId, scope.org.id)));
    if (!target) throw notFound('신청');
    const [row] = await tx
      .update(recruitmentApplications)
      .set({
        status: to,
        decisionReason: 'reason' in input ? input.reason : null,
        decidedBy: scope.actor.userId,
        decidedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(recruitmentApplications.id, applicationId), eq(recruitmentApplications.status, from)))
      .returning({ id: recruitmentApplications.id, status: recruitmentApplications.status });
    if (!row) throw stateError('신청');

    let listing: 'created' | 'exists' | 'skipped' | undefined;
    if (to === 'approved') {
      const product = await tx.query.products.findFirst({ where: eq(products.id, target.r.productId) });
      if (product?.status !== 'verified' || platformExcludedRule(product)) {
        listing = 'skipped';
      } else {
        const [l] = await tx
          .insert(storeListings)
          .values({
            storeOrgId: target.a.storeOrgId,
            productId: target.r.productId,
            priceWon: target.r.consumerPriceWon,
            createdBy: scope.actor.userId,
          })
          .onConflictDoNothing()
          .returning({ id: storeListings.id });
        listing = l ? 'created' : 'exists';
        if (l) announceStore(target.a.storeOrgId);
      }
    }
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: `recruitment.${input.decision}`,
      targetType: 'recruitment_application',
      targetId: applicationId,
      detail: { storeOrgId: target.a.storeOrgId, ...(listing ? { listing } : {}) },
    });
    const word = { approve: '승인', reject: '반려', terminate: '거래 종료' }[input.decision];
    await notify(tx, { orgId: target.a.storeOrgId, kind: 'recruitment.decided', message: `${scope.org.name}이(가) 판매 매장 모집 "${target.r.title}" 신청을 ${word}했습니다.`, targetType: 'recruitment_application', targetId: applicationId });
    return { ...row, listing };
  });
}

// ── 매장 참여형 상품 런칭 ──────────────────────────────

type FundingRow = typeof fundings.$inferSelect;

async function fundingTotals(db: DbOrTx, fundingIds: string[]) {
  if (!fundingIds.length) return new Map<string, { participants: number; pledgedWon: number; depositedWon: number; refundedWon: number }>();
  const p = await db
    .select({ id: fundingParticipants.fundingId, n: sql<number>`count(*)::int`, pledged: sql<number>`coalesce(sum(${fundingParticipants.pledgeWon}),0)::float8` })
    .from(fundingParticipants)
    .where(and(inArray(fundingParticipants.fundingId, fundingIds), isNull(fundingParticipants.withdrawnAt)))
    .groupBy(fundingParticipants.fundingId);
  const e = await db
    .select({ id: fundingParticipants.fundingId, kind: fundingEntries.kind, sum: sql<number>`coalesce(sum(${fundingEntries.amountWon}),0)::float8` })
    .from(fundingEntries)
    .innerJoin(fundingParticipants, eq(fundingParticipants.id, fundingEntries.participantId))
    .where(inArray(fundingParticipants.fundingId, fundingIds))
    .groupBy(fundingParticipants.fundingId, fundingEntries.kind);
  return new Map(
    fundingIds.map((id) => {
      const pp = p.find((x) => x.id === id);
      return [
        id,
        {
          participants: pp?.n ?? 0,
          pledgedWon: pp?.pledged ?? 0,
          depositedWon: e.find((x) => x.id === id && x.kind === 'deposit')?.sum ?? 0,
          refundedWon: e.find((x) => x.id === id && x.kind === 'refund')?.sum ?? 0,
        },
      ];
    }),
  );
}

/** 참여자별 입금·환불 합계 */
async function participantView(db: DbOrTx, where: ReturnType<typeof and>) {
  const rows = await db
    .select({ p: fundingParticipants, storeName: organizations.name })
    .from(fundingParticipants)
    .innerJoin(organizations, eq(organizations.id, fundingParticipants.storeOrgId))
    .where(where)
    .orderBy(asc(fundingParticipants.createdAt));
  const entries = rows.length
    ? await db
        .select()
        .from(fundingEntries)
        .where(inArray(fundingEntries.participantId, rows.map((r) => r.p.id)))
        .orderBy(asc(fundingEntries.createdAt))
    : [];
  return rows.map(({ p, storeName }) => {
    const mine = entries.filter((e) => e.participantId === p.id);
    const sum = (k: string) => mine.filter((e) => e.kind === k).reduce((s, e) => s + e.amountWon, 0);
    return {
      id: p.id,
      fundingId: p.fundingId,
      storeOrgId: p.storeOrgId,
      storeName,
      pledgeWon: p.pledgeWon,
      withdrawnAt: p.withdrawnAt,
      createdAt: p.createdAt,
      depositedWon: sum('deposit'),
      refundedWon: sum('refund'),
      entries: mine.map((e) => ({ id: e.id, kind: e.kind, amountWon: e.amountWon, note: e.note, createdAt: e.createdAt })),
    };
  });
}

// 입금 계좌

type AccountRow = typeof fundingAccounts.$inferSelect;
const accountView = (a: AccountRow) => ({
  id: a.id,
  bankName: a.bankName,
  accountNumber: a.accountNumber,
  accountHolder: a.accountHolder,
  payeeName: a.payeeName,
  payeeBizNo: a.payeeBizNo,
  payeeRelation: a.payeeRelation,
  changeReason: a.changeReason,
  status: a.status,
  reviewNote: a.reviewNote,
  reviewedAt: a.reviewedAt,
  createdAt: a.createdAt,
});

/** 상품 런칭별 현재 안내 계좌(승인된 가장 최근 판) */
async function currentAccounts(db: DbOrTx, fundingIds: string[]) {
  const out = new Map<string, AccountRow>();
  if (!fundingIds.length) return out;
  const rows = await db
    .select()
    .from(fundingAccounts)
    .where(and(inArray(fundingAccounts.fundingId, fundingIds), eq(fundingAccounts.status, 'approved')))
    .orderBy(desc(fundingAccounts.reviewedAt));
  for (const r of rows) if (!out.has(r.fundingId)) out.set(r.fundingId, r);
  return out;
}

async function accountHistory(db: DbOrTx, fundingId: string) {
  const rows = await db.select().from(fundingAccounts).where(eq(fundingAccounts.fundingId, fundingId)).orderBy(desc(fundingAccounts.createdAt));
  return rows.map(accountView);
}

/** 공급자: 입금 계좌 지정·변경 요청. 운영자 승인 전까지 기존 계좌가 그대로 안내된다 */
export async function submitFundingAccount(db: Db, scope: OrgScope, fundingId: string, input: FundingAccountInput) {
  const f = await db.query.fundings.findFirst({ where: and(eq(fundings.id, fundingId), eq(fundings.supplierOrgId, scope.org.id)) });
  if (!f) throw notFound('상품 런칭');
  if (f.status === 'closed') throw conflict('FUNDING_CLOSED', '종료된 상품 런칭의 계좌는 바꿀 수 없습니다.');
  const [row] = await db
    .insert(fundingAccounts)
    .values({ ...input, payeeBizNo: input.payeeBizNo ?? null, fundingId, createdBy: scope.actor.userId })
    .returning();
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'funding.account_submit', targetType: 'funding_account', targetId: row!.id, detail: { fundingId } });
  return accountView(row!);
}

export async function listFundingAccountsForSupplier(db: Db, scope: OrgScope, fundingId: string) {
  const f = await db.query.fundings.findFirst({ where: and(eq(fundings.id, fundingId), eq(fundings.supplierOrgId, scope.org.id)) });
  if (!f) throw notFound('상품 런칭');
  return accountHistory(db, fundingId);
}

/** 운영자: 계좌·수취 주체 검토. 승인으로 계좌가 바뀌면 참여 매장에 안내를 남긴다 */
export async function reviewFundingAccount(db: Db, actor: Actor, accountId: string, input: z.infer<typeof reviewFundingAccountInput>) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(fundingAccounts)
      .set({ status: input.decision === 'approve' ? 'approved' : 'rejected', reviewNote: input.note || null, reviewedBy: actor.userId, reviewedAt: new Date() })
      .where(and(eq(fundingAccounts.id, accountId), eq(fundingAccounts.status, 'pending')))
      .returning();
    if (!row) throw stateError('계좌');
    const f = await tx.query.fundings.findFirst({ where: eq(fundings.id, row.fundingId) });
    let noticed = 0;
    if (input.decision === 'approve') {
      const previous = await tx
        .select({ id: fundingAccounts.id })
        .from(fundingAccounts)
        .where(and(eq(fundingAccounts.fundingId, row.fundingId), eq(fundingAccounts.status, 'approved'), sql`${fundingAccounts.id} <> ${row.id}`))
        .limit(1);
      const [{ n }] = (await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(fundingParticipants)
        .where(and(eq(fundingParticipants.fundingId, row.fundingId), isNull(fundingParticipants.withdrawnAt)))) as [{ n: number }];
      if (previous.length && n > 0) {
        await tx.insert(fundingNotices).values({
          fundingId: row.fundingId,
          kind: 'account_changed',
          accountId: row.id,
          body: `입금 계좌가 바뀌었습니다. 새 계좌: ${row.bankName} ${row.accountNumber} (예금주 ${row.accountHolder}, 수취 ${row.payeeName}). 이전 계좌로는 입금하지 마세요.${row.changeReason ? ` 변경 사유: ${row.changeReason}` : ''}`,
        });
        noticed = n;
      }
    }
    await audit(tx, { actorUserId: actor.userId, orgId: f?.supplierOrgId ?? null, action: `funding.account_${input.decision}`, targetType: 'funding_account', targetId: accountId, detail: { fundingId: row.fundingId, noticed, ...(input.note ? { reason: input.note } : {}) } });
    await finishAdminTask(tx, 'funding_account', accountId);
    if (f) {
      await notify(tx, {
        orgId: f.supplierOrgId,
        kind: 'funding.reviewed',
        audience: 'managers',
        message: `상품 런칭 「${f.title}」 입금 계좌를 ${input.decision === 'approve' ? '승인했습니다' : `반려했습니다${input.note ? `: ${input.note}` : ''}`}.`,
        targetType: 'funding',
        targetId: f.id,
      });
    }
    return { id: row.id, status: row.status, noticedStores: noticed };
  });
}

/** 상태 변경·감사·알림을 한 처리 단위로 */
export async function ackFundingNotice(db: Db, scope: OrgScope, noticeId: string) {
  return db.transaction((tx) => ackFundingNoticeTx(tx, scope, noticeId));
}
async function ackFundingNoticeTx(db: DbOrTx, scope: OrgScope, noticeId: string) {
  const [n] = await db
    .select({ id: fundingNotices.id })
    .from(fundingNotices)
    .innerJoin(fundingParticipants, eq(fundingParticipants.fundingId, fundingNotices.fundingId))
    .where(and(eq(fundingNotices.id, noticeId), eq(fundingParticipants.storeOrgId, scope.org.id)))
    .limit(1);
  if (!n) throw notFound('안내');
  const ins = await db.insert(fundingNoticeAcks).values({ noticeId, storeOrgId: scope.org.id, ackedBy: scope.actor.userId }).onConflictDoNothing().returning({ noticeId: fundingNoticeAcks.noticeId });
  if (ins.length) await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'funding_notice.ack', targetType: 'funding_notice', targetId: noticeId });
  return { id: noticeId, acked: true };
}

export async function listFundings(db: Db, scope: OrgScope) {
  if (scope.org.kind === 'supplier') {
    const rows = await db.select().from(fundings).where(eq(fundings.supplierOrgId, scope.org.id)).orderBy(desc(fundings.updatedAt)).limit(500);
    const totals = await fundingTotals(db, rows.map((r) => r.id));
    const accounts = await currentAccounts(db, rows.map((r) => r.id));
    const pending = rows.length
      ? await db.select({ fundingId: fundingAccounts.fundingId }).from(fundingAccounts).where(and(inArray(fundingAccounts.fundingId, rows.map((r) => r.id)), eq(fundingAccounts.status, 'pending')))
      : [];
    return rows.map((f) => {
      const a = accounts.get(f.id);
      return { ...f, totals: totals.get(f.id)!, account: a ? accountView(a) : null, accountPending: pending.some((p) => p.fundingId === f.id) };
    });
  }
  const rows = await db
    .select({ f: fundings, supplierName: organizations.name })
    .from(fundings)
    .innerJoin(organizations, eq(organizations.id, fundings.supplierOrgId))
    .where(
      and(
        eq(organizations.status, 'active'),
        sameSandboxOrg(scope.org.sandbox),
        // 모집 중과 우리 매장이 참여한 상품 런칭은 항상, 끝난 상품 런칭은 최근 것만(오래 모집 중인 상품 런칭이 밀려나지 않게)
        or(
          eq(fundings.status, 'recruiting'),
          and(
            inArray(fundings.status, ['development', 'closed']),
            or(
              gt(fundings.updatedAt, new Date(Date.now() - 180 * 86400_000)),
              sql`exists (select 1 from ${fundingParticipants} fp where fp.funding_id = ${fundings.id} and fp.store_org_id = ${scope.org.id})`,
            ),
          ),
        ),
      ),
    )
    .orderBy(sql`(${fundings.status} = 'recruiting') desc`, desc(fundings.updatedAt))
    .limit(500);
  const totals = await fundingTotals(db, rows.map((r) => r.f.id));
  const mine = rows.length
    ? await participantView(db, and(eq(fundingParticipants.storeOrgId, scope.org.id), inArray(fundingParticipants.fundingId, rows.map((r) => r.f.id))))
    : [];
  const joinedIds = mine.filter((m) => !m.withdrawnAt).map((m) => m.fundingId);
  const accounts = await currentAccounts(db, joinedIds);
  const notices = joinedIds.length
    ? await db
        .select({ n: fundingNotices, ackedAt: fundingNoticeAcks.ackedAt })
        .from(fundingNotices)
        .leftJoin(fundingNoticeAcks, and(eq(fundingNoticeAcks.noticeId, fundingNotices.id), eq(fundingNoticeAcks.storeOrgId, scope.org.id)))
        .where(inArray(fundingNotices.fundingId, joinedIds))
        .orderBy(desc(fundingNotices.createdAt))
    : [];
  return rows.map(({ f, supplierName }) => ({
    // 입금 계좌는 참여 의사를 등록한 매장에만 안내한다
    depositAccount: (() => {
      const a = accounts.get(f.id);
      return a ? { bankName: a.bankName, accountNumber: a.accountNumber, accountHolder: a.accountHolder, payeeName: a.payeeName } : null;
    })(),
    notices: notices
      .filter((x) => x.n.fundingId === f.id)
      .map((x) => ({ id: x.n.id, kind: x.n.kind, body: x.n.body, createdAt: x.n.createdAt, ackedAt: x.ackedAt })),
    id: f.id,
    status: f.status,
    title: f.title,
    summary: f.summary,
    description: f.description,
    productId: f.productId,
    targetAmountWon: f.targetAmountWon,
    minPledgeWon: f.minPledgeWon,
    maxParticipants: f.maxParticipants,
    startsOn: f.startsOn,
    endsOn: f.endsOn,
    rewardText: f.rewardText,
    // 운영자 메모는 결과(달성·미달·중단) 안내로만 보인다
    operatorNote: f.status === 'recruiting' ? null : f.operatorNote,
    supplierName,
    totals: { participants: totals.get(f.id)!.participants, pledgedWon: totals.get(f.id)!.pledgedWon },
    mine: mine.filter((m) => m.fundingId === f.id).map(({ entries: _e, ...m }) => m),
  }));
}

export async function getSupplierFunding(db: Db, scope: OrgScope, id: string) {
  const f = await db.query.fundings.findFirst({ where: and(eq(fundings.id, id), eq(fundings.supplierOrgId, scope.org.id)) });
  if (!f) throw notFound('상품 런칭');
  const participants = await participantView(db, eq(fundingParticipants.fundingId, id));
  return {
    ...f,
    totals: (await fundingTotals(db, [id])).get(id)!,
    participants: participants.map(({ entries: _e, ...p }) => p),
    accounts: await accountHistory(db, id),
  };
}

export async function saveFunding(db: Db, scope: OrgScope, input: SaveFundingInput, id?: string) {
  if (input.productId) await assertOfferedProduct(db, scope.org.id, input.productId);
  if (input.minPledgeWon > input.targetAmountWon) {
    throw new AppError(400, 'FUNDING_AMOUNTS', '최소 참여금액이 목표 금액보다 큽니다.');
  }
  const values = {
    title: input.title,
    summary: input.summary,
    description: input.description,
    productId: input.productId ?? null,
    targetAmountWon: input.targetAmountWon,
    minPledgeWon: input.minPledgeWon,
    maxParticipants: input.maxParticipants,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    rewardText: input.rewardText,
  };
  return db.transaction(async (tx) => {
    let row: FundingRow | undefined;
    if (id) {
      const current = await tx.query.fundings.findFirst({ where: and(eq(fundings.id, id), eq(fundings.supplierOrgId, scope.org.id)) });
      if (!current) throw notFound('상품 런칭');
      if (current.status !== 'draft') throw conflict('FUNDING_NOT_DRAFT', '검토 요청 전(작성 중)인 상품 런칭만 고칠 수 있습니다.');
      [row] = await tx
        .update(fundings)
        .set({ ...values, version: sql`${fundings.version} + 1`, updatedAt: new Date() })
        .where(and(eq(fundings.id, id), eq(fundings.status, 'draft'), eq(fundings.version, input.expectedVersion ?? -1)))
        .returning();
      if (!row) throw conflict('FUNDING_CONFLICT', '그 사이에 상품 런칭이 바뀌었습니다.', '새로 불러온 뒤 고치세요.');
    } else {
      [row] = await tx.insert(fundings).values({ ...values, supplierOrgId: scope.org.id, createdBy: scope.actor.userId }).returning();
    }
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: id ? 'funding.update' : 'funding.create', targetType: 'funding', targetId: row!.id });
    return row!;
  });
}

/** 상태 변경·감사·알림을 한 처리 단위로 */
export async function submitFunding(db: Db, scope: OrgScope, id: string) {
  return db.transaction((tx) => submitFundingTx(tx, scope, id));
}
async function submitFundingTx(db: DbOrTx, scope: OrgScope, id: string) {
  const [row] = await db
    .update(fundings)
    .set({ status: 'submitted', version: sql`${fundings.version} + 1`, updatedAt: new Date() })
    .where(and(eq(fundings.id, id), eq(fundings.supplierOrgId, scope.org.id), eq(fundings.status, 'draft')))
    .returning({ id: fundings.id, status: fundings.status });
  if (!row) throw stateError('상품 런칭');
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'funding.submit', targetType: 'funding', targetId: id });
  return row;
}

/** 운영자: 검토(열기·돌려보내기), 결과 기록(달성·미달), 중단 */
/** 상태 변경·감사·알림을 한 처리 단위로 */
export async function reviewFunding(db: Db, actor: Actor, id: string, input: z.infer<typeof reviewFundingInput>) {
  return db.transaction((tx) => reviewFundingTx(tx, actor, id, input));
}
async function reviewFundingTx(db: DbOrTx, actor: Actor, id: string, input: z.infer<typeof reviewFundingInput>) {
  const rule = {
    open: { from: ['submitted'], to: 'recruiting' },
    return: { from: ['submitted'], to: 'draft' },
    met: { from: ['recruiting'], to: 'development' },
    not_met: { from: ['recruiting'], to: 'closed' },
    stop: { from: ['submitted', 'recruiting'], to: 'closed' },
  } as const;
  const { from, to } = rule[input.decision];
  if (input.decision === 'open' && !(await currentAccounts(db, [id])).has(id)) {
    throw conflict('FUNDING_ACCOUNT_REQUIRED', '검토를 마친 입금 계좌가 없습니다.', '공급자가 지정한 입금 계좌를 먼저 승인하세요.');
  }
  const [row] = await db
    .update(fundings)
    .set({
      status: to,
      operatorNote: 'note' in input && input.note ? input.note : null,
      decidedBy: actor.userId,
      decidedAt: new Date(),
      version: sql`${fundings.version} + 1`,
      updatedAt: new Date(),
    })
    .where(and(eq(fundings.id, id), inArray(fundings.status, [...from])))
    .returning({ id: fundings.id, status: fundings.status, supplierOrgId: fundings.supplierOrgId, title: fundings.title });
  if (!row) throw stateError('상품 런칭');
  await audit(db, { actorUserId: actor.userId, orgId: row.supplierOrgId, action: `funding.${input.decision}`, targetType: 'funding', targetId: id, detail: 'note' in input && input.note ? { reason: input.note } : undefined });
  await finishAdminTask(db, 'funding', id);
  const text = { open: '검토를 마쳐 참여 매장 모집을 시작했습니다', return: '운영자가 돌려보냈습니다. 메모를 확인해 고쳐 다시 내 주세요', met: '런칭이 확정되었습니다', not_met: '목표 금액에 미달해 런칭이 성립하지 않았습니다', stop: '운영자가 중단했습니다' }[input.decision];
  await notify(db, { orgId: row.supplierOrgId, kind: 'funding.reviewed', audience: 'managers', message: `상품 런칭 「${row.title}」: ${text}.`, targetType: 'funding', targetId: id });
  return { id: row.id, status: row.status };
}

export async function joinFunding(db: Db, scope: OrgScope, id: string, input: z.infer<typeof joinFundingInput>) {
  return db.transaction(async (tx) => {
    // 정원 확인과 등록이 겹치지 않게 상품 런칭 행을 잠근다
    const [f] = await tx.select().from(fundings).where(eq(fundings.id, id)).for('update');
    if (!f || f.status === 'draft' || f.status === 'submitted') throw notFound('상품 런칭');
    const supplier = await tx.query.organizations.findFirst({ where: eq(organizations.id, f.supplierOrgId), columns: { status: true, sandbox: true } });
    if (supplier?.status !== 'active' || supplier.sandbox !== (scope.org.sandbox === true)) throw notFound('상품 런칭');
    const today = todayKst();
    if (f.status !== 'recruiting' || today < f.startsOn || today > f.endsOn) {
      throw conflict('FUNDING_NOT_OPEN', '지금은 참여할 수 있는 기간이 아닙니다.');
    }
    if (input.pledgeWon < f.minPledgeWon) {
      throw new AppError(400, 'PLEDGE_TOO_SMALL', `최소 참여금액은 ${f.minPledgeWon.toLocaleString('ko-KR')}원입니다.`);
    }
    const [{ n }] = (await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(fundingParticipants)
      .where(and(eq(fundingParticipants.fundingId, id), isNull(fundingParticipants.withdrawnAt)))) as [{ n: number }];
    if (n >= f.maxParticipants) throw conflict('FUNDING_FULL', '참여 정원이 찼습니다.');
    const [row] = await tx
      .insert(fundingParticipants)
      .values({ fundingId: id, storeOrgId: scope.org.id, pledgeWon: input.pledgeWon, joinedBy: scope.actor.userId, agreedAt: new Date() })
      .returning({ id: fundingParticipants.id });
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'funding.join', targetType: 'funding_participant', targetId: row!.id, detail: { fundingId: id, pledgeWon: input.pledgeWon } });
    await notify(tx, { orgId: f.supplierOrgId, kind: 'funding.joined', audience: 'managers', message: `${scope.org.name} 매장이 상품 런칭 「${f.title}」에 ${input.pledgeWon.toLocaleString('ko-KR')}원 참여 의사를 등록했습니다.`, targetType: 'funding', targetId: id });
    return { id: row!.id, pledgeWon: input.pledgeWon };
  });
}

/** 모집 중이고 입금 기록이 없을 때만 참여를 거둔다 */
export async function withdrawFunding(db: Db, scope: OrgScope, id: string) {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select({ p: fundingParticipants, status: fundings.status })
      .from(fundingParticipants)
      .innerJoin(fundings, eq(fundings.id, fundingParticipants.fundingId))
      .where(and(eq(fundingParticipants.fundingId, id), eq(fundingParticipants.storeOrgId, scope.org.id), isNull(fundingParticipants.withdrawnAt)))
      .for('update');
    if (!p) throw notFound('참여');
    if (p.status !== 'recruiting') throw conflict('FUNDING_NOT_OPEN', '참여 매장 모집 중인 상품 런칭만 참여 신청을 취소할 수 있습니다.');
    const paid = await tx.query.fundingEntries.findFirst({ where: eq(fundingEntries.participantId, p.p.id) });
    if (paid) throw conflict('FUNDING_PAID', '입금 기록이 있어 직접 취소할 수 없습니다.', '운영자에게 환불을 요청하세요.');
    await tx.update(fundingParticipants).set({ withdrawnAt: new Date() }).where(eq(fundingParticipants.id, p.p.id));
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'funding.withdraw', targetType: 'funding_participant', targetId: p.p.id });
    return { id: p.p.id, withdrawn: true };
  });
}

export async function adminListFundings(db: Db) {
  const rows = await db
    .select({ f: fundings, supplierName: organizations.name })
    .from(fundings)
    .innerJoin(organizations, eq(organizations.id, fundings.supplierOrgId))
    .where(inArray(fundings.status, ['draft', 'submitted', 'recruiting', 'development', 'closed']))
    .orderBy(desc(fundings.updatedAt))
    .limit(300);
  const totals = await fundingTotals(db, rows.map((r) => r.f.id));
  const accounts = await currentAccounts(db, rows.map((r) => r.f.id));
  const pending = await db
    .select()
    .from(fundingAccounts)
    .where(eq(fundingAccounts.status, 'pending'));
  return rows.map(({ f, supplierName }) => {
    const a = accounts.get(f.id);
    const p = pending.find((x) => x.fundingId === f.id);
    return { ...f, supplierName, totals: totals.get(f.id)!, account: a ? accountView(a) : null, pendingAccount: p ? accountView(p) : null };
  });
}

export async function adminGetFunding(db: Db, id: string) {
  const [row] = await db
    .select({ f: fundings, supplierName: organizations.name })
    .from(fundings)
    .innerJoin(organizations, eq(organizations.id, fundings.supplierOrgId))
    .where(eq(fundings.id, id));
  if (!row) throw notFound('상품 런칭');
  const notices = await db.select().from(fundingNotices).where(eq(fundingNotices.fundingId, id)).orderBy(desc(fundingNotices.createdAt));
  const acks = notices.length ? await db.select().from(fundingNoticeAcks).where(inArray(fundingNoticeAcks.noticeId, notices.map((n) => n.id))) : [];
  return {
    ...row.f,
    supplierName: row.supplierName,
    participants: await participantView(db, eq(fundingParticipants.fundingId, id)),
    accounts: await accountHistory(db, id),
    notices: notices.map((n) => ({ ...n, ackedStoreOrgIds: acks.filter((a) => a.noticeId === n.id).map((a) => a.storeOrgId) })),
  };
}

/** 운영자가 오프라인으로 확인한 입금·환불을 덧붙여 기록한다. 같은 requestId 는 한 번만. */
export async function recordFundingEntry(db: Db, actor: Actor, fundingId: string, input: z.infer<typeof recordFundingEntryInput>) {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(fundingParticipants)
      .where(and(eq(fundingParticipants.id, input.participantId), eq(fundingParticipants.fundingId, fundingId)))
      .for('update');
    if (!p) throw notFound('참여');
    const prior = await tx.query.fundingEntries.findFirst({ where: eq(fundingEntries.requestId, input.requestId) });
    if (prior) {
      if (prior.participantId !== input.participantId || prior.kind !== input.kind || prior.amountWon !== input.amountWon) {
        throw conflict('REQUEST_ID_REUSED', '이미 다른 기록에 쓴 요청 ID 입니다.', '새 요청 ID 로 다시 기록하세요.');
      }
      return { id: prior.id, replayed: true };
    }
    const entries = await tx.select().from(fundingEntries).where(eq(fundingEntries.participantId, p.id));
    const deposited = entries.filter((e) => e.kind === 'deposit').reduce((s, e) => s + e.amountWon, 0);
    const refunded = entries.filter((e) => e.kind === 'refund').reduce((s, e) => s + e.amountWon, 0);
    if (input.kind === 'refund' && refunded + input.amountWon > deposited) {
      throw new AppError(400, 'REFUND_EXCEEDS', '환불 합계가 입금 합계보다 많아집니다.', `환불할 수 있는 금액은 ${(deposited - refunded).toLocaleString('ko-KR')}원입니다.`);
    }
    if (input.kind === 'deposit' && p.withdrawnAt) throw conflict('PARTICIPANT_WITHDRAWN', '참여를 취소한 매장입니다.');
    const [row] = await tx
      .insert(fundingEntries)
      .values({ participantId: p.id, kind: input.kind, amountWon: input.amountWon, note: input.note, requestId: input.requestId, recordedBy: actor.userId })
      .returning({ id: fundingEntries.id });
    await audit(tx, { actorUserId: actor.userId, orgId: p.storeOrgId, action: `funding.${input.kind}`, targetType: 'funding_entry', targetId: row!.id, detail: { fundingId, amountWon: input.amountWon } });
    return { id: row!.id, replayed: false };
  });
}

// ── 크리에이터 ───────────────────────────────────

export async function getCreatorProfile(db: DbOrTx, userId: string) {
  return (await db.query.creatorProfiles.findFirst({ where: eq(creatorProfiles.userId, userId) })) ?? null;
}

export async function saveCreatorProfile(db: Db, actor: Actor, input: z.infer<typeof creatorProfileInput>) {
  const { policyDocumentIds, ...profile } = input;
  const values = { ...profile, updatedAt: new Date() };
  return db.transaction(async (tx) => {
    const existing = await getCreatorProfile(tx, actor.userId);
    // 처음 등록할 때 크리에이터 사업 참여 약관 동의를 받는다
    const docs = existing ? [] : await requireParticipationConsent(tx, 'creator', policyDocumentIds);
    const [row] = await tx
      .insert(creatorProfiles)
      .values({ userId: actor.userId, ...values })
      .onConflictDoUpdate({ target: creatorProfiles.userId, set: values })
      .returning();
    await recordResponses(tx, { userId: actor.userId, docs, decision: 'accepted', method: 'participation' });
    await audit(tx, { actorUserId: actor.userId, action: 'creator.profile', targetType: 'creator_profile', targetId: actor.userId });
    return row!;
  });
}

type CampaignRow = typeof campaigns.$inferSelect;

function campaignPublic(c: CampaignRow, supplierName: string, product: { id: string; name: string } | null) {
  return {
    id: c.id,
    title: c.title,
    type: c.type,
    description: c.description,
    deliverable: c.deliverable,
    headcount: c.headcount,
    deliveryDays: c.deliveryDays,
    fulfillment: c.fulfillment,
    rewardText: c.rewardText,
    conditions: c.conditions,
    status: c.status,
    recruitEndsAt: c.recruitEndsAt,
    hidden: !!c.hiddenAt,
    supplierName,
    product,
  };
}

async function selectedCounts(db: DbOrTx, ids: string[]) {
  if (!ids.length) return new Map<string, Record<string, number>>();
  const rows = await db
    .select({ id: campaignParticipations.campaignId, status: campaignParticipations.status, n: sql<number>`count(*)::int` })
    .from(campaignParticipations)
    .where(inArray(campaignParticipations.campaignId, ids))
    .groupBy(campaignParticipations.campaignId, campaignParticipations.status);
  const out = new Map<string, Record<string, number>>();
  for (const r of rows) out.set(r.id, { ...(out.get(r.id) ?? {}), [r.status]: r.n });
  return out;
}

export async function listSupplierCampaigns(db: Db, scope: OrgScope) {
  const rows = await db.select().from(campaigns).where(eq(campaigns.supplierOrgId, scope.org.id)).orderBy(desc(campaigns.updatedAt)).limit(500);
  const counts = await selectedCounts(db, rows.map((r) => r.id));
  return rows.map((c) => ({ ...c, counts: counts.get(c.id) ?? {} }));
}

async function loadOwnCampaign(db: DbOrTx, scope: OrgScope, id: string) {
  const c = await db.query.campaigns.findFirst({ where: and(eq(campaigns.id, id), eq(campaigns.supplierOrgId, scope.org.id)) });
  if (!c) throw notFound('캠페인');
  return c;
}

export async function saveCampaign(db: Db, scope: OrgScope, input: SaveCampaignInput, id?: string) {
  if (input.productId) await assertOfferedProduct(db, scope.org.id, input.productId);
  const { expectedVersion, ...rest } = input;
  const values = { ...rest, productId: input.productId ?? null };
  return db.transaction(async (tx) => {
    let row: CampaignRow | undefined;
    if (id) {
      const current = await loadOwnCampaign(tx, scope, id);
      if (current.status !== 'draft') throw conflict('CAMPAIGN_NOT_DRAFT', '모집을 시작한 캠페인은 고칠 수 없습니다.');
      [row] = await tx
        .update(campaigns)
        .set({ ...values, version: sql`${campaigns.version} + 1`, updatedAt: new Date() })
        .where(and(eq(campaigns.id, id), eq(campaigns.status, 'draft'), eq(campaigns.version, expectedVersion ?? -1)))
        .returning();
      if (!row) throw conflict('CAMPAIGN_CONFLICT', '그 사이에 캠페인이 바뀌었습니다.', '새로 불러온 뒤 고치세요.');
    } else {
      [row] = await tx.insert(campaigns).values({ ...values, supplierOrgId: scope.org.id, createdBy: scope.actor.userId }).returning();
    }
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: id ? 'campaign.update' : 'campaign.create', targetType: 'campaign', targetId: row!.id });
    return row!;
  });
}

const DAY = 86_400_000;

/** 모집 시작(draft→open), 마감(open→closed), 모집 기간 한 번 연장 */
/** 상태 변경·감사·알림을 한 처리 단위로 */
export async function changeCampaign(db: Db, scope: OrgScope, id: string, action: 'open' | 'close' | 'extend') {
  return db.transaction((tx) => changeCampaignTx(tx, scope, id, action));
}
async function changeCampaignTx(db: DbOrTx, scope: OrgScope, id: string, action: 'open' | 'close' | 'extend') {
  const c = await loadOwnCampaign(db, scope, id);
  if (c.hiddenAt) throw conflict('CAMPAIGN_HIDDEN', '운영자가 숨긴 캠페인입니다.', '운영자에게 문의하세요.');
  const now = new Date();
  const set =
    action === 'open'
      ? { status: 'open' as const, openedAt: now, recruitEndsAt: new Date(now.getTime() + c.recruitDays * DAY) }
      : action === 'close'
        ? { status: 'closed' as const }
        : { extended: true, recruitEndsAt: new Date(Math.max(c.recruitEndsAt?.getTime() ?? 0, now.getTime()) + c.recruitDays * DAY) };
  const cond =
    action === 'open'
      ? eq(campaigns.status, 'draft')
      : action === 'close'
        ? eq(campaigns.status, 'open')
        : and(eq(campaigns.status, 'open'), eq(campaigns.extended, false));
  const [row] = await db
    .update(campaigns)
    .set({ ...set, version: sql`${campaigns.version} + 1`, updatedAt: now })
    .where(and(eq(campaigns.id, id), cond))
    .returning();
  if (!row) throw action === 'extend' ? conflict('CAMPAIGN_EXTENDED', '모집 기간은 한 번만 연장할 수 있습니다.') : stateError('캠페인');
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: `campaign.${action}`, targetType: 'campaign', targetId: id });
  return row;
}

export async function listCampaignParticipations(db: Db, scope: OrgScope, campaignId: string) {
  await loadOwnCampaign(db, scope, campaignId);
  const rows = await db
    .select({ p: campaignParticipations, profile: creatorProfiles })
    .from(campaignParticipations)
    .innerJoin(creatorProfiles, eq(creatorProfiles.userId, campaignParticipations.userId))
    .where(eq(campaignParticipations.campaignId, campaignId))
    .orderBy(asc(campaignParticipations.createdAt));
  // 크리에이터의 개인정보(이메일 등)는 넘기지 않는다. 프로필에 적은 것만.
  return rows.map(({ p, profile }) => ({
    id: p.id,
    status: p.status,
    message: p.message,
    dueAt: p.dueAt,
    deliveryLinks: p.deliveryLinks,
    deliveryNote: p.deliveryNote,
    reviewNote: p.reviewNote,
    importedContentId: p.importedContentId,
    createdAt: p.createdAt,
    creator: {
      displayName: profile.displayName,
      bio: profile.bio,
      channels: profile.channels,
      workLinks: profile.workLinks,
      selfMetrics: profile.selfMetrics,
      hidden: !!profile.hiddenAt,
    },
  }));
}

async function loadParticipationForSupplier(db: DbOrTx, scope: OrgScope, id: string, lockCampaign = false) {
  const [row] = await db
    .select({ p: campaignParticipations, c: campaigns })
    .from(campaignParticipations)
    .innerJoin(campaigns, eq(campaigns.id, campaignParticipations.campaignId))
    .where(and(eq(campaignParticipations.id, id), eq(campaigns.supplierOrgId, scope.org.id)));
  if (!row) throw notFound('참여');
  if (lockCampaign) await db.select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.id, row.c.id)).for('update');
  return row;
}

export async function decideParticipation(db: Db, scope: OrgScope, id: string, decision: 'select' | 'reject') {
  return db.transaction(async (tx) => {
    const { p, c } = await loadParticipationForSupplier(tx, scope, id, true);
    if (decision === 'select') {
      const [{ n }] = (await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(campaignParticipations)
        .where(
          and(
            eq(campaignParticipations.campaignId, c.id),
            inArray(campaignParticipations.status, ['selected', 'delivered', 'revision_requested', 'accepted']),
          ),
        )) as [{ n: number }];
      if (n >= c.headcount) throw conflict('HEADCOUNT_FULL', `선정 인원(${c.headcount}명)이 찼습니다.`);
    }
    const now = new Date();
    const [row] = await tx
      .update(campaignParticipations)
      .set(
        decision === 'select'
          ? { status: 'selected', dueAt: new Date(now.getTime() + c.deliveryDays * DAY), updatedAt: now }
          : { status: 'rejected', updatedAt: now },
      )
      .where(and(eq(campaignParticipations.id, id), eq(campaignParticipations.status, 'applied')))
      .returning({ id: campaignParticipations.id, status: campaignParticipations.status, dueAt: campaignParticipations.dueAt });
    if (!row) throw stateError('지원');
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: `campaign.${decision}`, targetType: 'campaign_participation', targetId: id });
    await noticeCreator(tx, {
      userId: p.userId,
      participationId: id,
      kind: decision === 'select' ? 'campaign.selected' : 'campaign.rejected',
      message:
        decision === 'select'
          ? `캠페인 「${c.title}」에 선정되었습니다. 제출 기한: ${row.dueAt ? row.dueAt.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' }) : '-'}.`
          : `캠페인 「${c.title}」에 이번에는 선정되지 않았습니다.`,
    });
    return row;
  });
}

/** 크리에이터 개인 소식 남기기(같은 트랜잭션) */
async function noticeCreator(db: DbOrTx, n: { userId: string; kind: CreatorNoticeKind; message: string; participationId?: string }) {
  const message = n.message.slice(0, 300);
  await db.insert(creatorNotices).values({ userId: n.userId, kind: n.kind, message, participationId: n.participationId ?? null });
  // 크리에이터는 사업체 알림을 받지 않으므로 메일로도 알린다(수신 거부·미인증이면 건너뜀)
  await queueUserMail(db, { userId: n.userId, kind: n.kind, label: creatorNoticeKindLabel[n.kind], message, context: '크리에이터', path: '/?go=creator' });
}

export async function listCreatorNotices(db: DbOrTx, actor: Actor) {
  const items = await db
    .select({ id: creatorNotices.id, kind: creatorNotices.kind, message: creatorNotices.message, participationId: creatorNotices.participationId, readAt: creatorNotices.readAt, createdAt: creatorNotices.createdAt })
    .from(creatorNotices)
    .where(eq(creatorNotices.userId, actor.userId))
    .orderBy(desc(creatorNotices.createdAt))
    .limit(50);
  const [{ unread }] = (await db
    .select({ unread: sql<number>`count(*)::int` })
    .from(creatorNotices)
    .where(and(eq(creatorNotices.userId, actor.userId), isNull(creatorNotices.readAt)))) as [{ unread: number }];
  return { items, unread };
}

/** 상태 변경·감사·알림을 한 처리 단위로 */
export async function reviewDelivery(db: Db, scope: OrgScope, id: string, input: z.infer<typeof reviewDeliveryInput>) {
  return db.transaction((tx) => reviewDeliveryTx(tx, scope, id, input));
}
async function reviewDeliveryTx(db: DbOrTx, scope: OrgScope, id: string, input: z.infer<typeof reviewDeliveryInput>) {
  const { p, c } = await loadParticipationForSupplier(db, scope, id);
  const [row] = await db
    .update(campaignParticipations)
    .set(
      input.decision === 'accept'
        ? { status: 'accepted', reviewNote: null, updatedAt: new Date() }
        : { status: 'revision_requested', reviewNote: input.note, updatedAt: new Date() },
    )
    .where(and(eq(campaignParticipations.id, id), eq(campaignParticipations.status, 'delivered')))
    .returning({ id: campaignParticipations.id, status: campaignParticipations.status });
  if (!row) throw stateError('결과물');
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: `campaign.${input.decision}`, targetType: 'campaign_participation', targetId: id });
  await noticeCreator(db, {
    userId: p.userId,
    participationId: id,
    kind: input.decision === 'accept' ? 'campaign.accepted' : 'campaign.revision',
    message: input.decision === 'accept' ? `캠페인 「${c.title}」 결과물이 채택되었습니다.` : `캠페인 「${c.title}」 결과물에 수정 요청이 있습니다: ${'note' in input ? input.note : ''}`,
  });
  return row;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** 채택된 결과물을 공급자 콘텐츠 초안으로 가져온다. 링크와 크리에이터 표기만 담고, 권리 확인을 받는다. */
export async function importDelivery(db: Db, scope: OrgScope, id: string, input: z.infer<typeof importDeliveryInput>) {
  // 두 탭에서 다른 요청으로 동시에 눌러도 콘텐츠가 하나만 생기게 참여 행을 잠근 처리 단위 안에서 한다
  return db.transaction(async (tx) => {
    await tx.select({ id: campaignParticipations.id }).from(campaignParticipations).where(eq(campaignParticipations.id, id)).for('update');
    const { p, c } = await loadParticipationForSupplier(tx, scope, id);
  if (p.status !== 'accepted') throw conflict('DELIVERY_NOT_ACCEPTED', '채택한 결과물만 가져올 수 있습니다.');
  const profile = await getCreatorProfile(tx, p.userId);
  const links = p.deliveryLinks ?? [];
  const body = [
    `<p>크리에이터 ${esc(profile?.displayName ?? '')} 님의 캠페인 결과물입니다.</p>`,
    `<ul>${links.map((l) => `<li><a href="${esc(l)}">${esc(l)}</a></li>`).join('')}</ul>`,
    p.deliveryNote ? `<p>${esc(p.deliveryNote)}</p>` : '',
  ].join('');
  if (p.importedContentId) {
    // 같은 requestId 재전송이면 saveContent 가 앞선 결과를 돌려준다. 다른 요청이면 이미 가져온 것이다.
    const replay = await tx.query.importRequests.findFirst({
      where: (t, { and: a, eq: e }) => a(e(t.orgId, scope.org.id), e(t.requestId, input.requestId)),
    });
    if (!replay) throw conflict('ALREADY_IMPORTED', '이미 콘텐츠로 가져온 결과물입니다.', '콘텐츠 자료함에서 확인하세요.');
  }
  const saved = await saveContent(
    tx,
    scope,
    {
      requestId: input.requestId,
      title: `[캠페인] ${c.title} — ${profile?.displayName ?? '크리에이터'}`.slice(0, 120),
      summary: '크리에이터 캠페인 결과물 (이용 범위는 캠페인 조건을 따릅니다)',
      body,
      productIds: c.productId ? [c.productId] : [],
    },
    `campaign:${c.id}`,
  );
  await tx
    .update(campaignParticipations)
    .set({ importedContentId: saved.id, updatedAt: new Date() })
    .where(and(eq(campaignParticipations.id, id), isNull(campaignParticipations.importedContentId)));
  await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'campaign.import', targetType: 'campaign_participation', targetId: id, detail: { contentId: saved.id, rightsConfirmed: true } });
  return { contentId: saved.id, replayed: saved.replayed };
  });
}

// 크리에이터 쪽 (사업체 없이 로그인 사용자 본인)

async function requireProfile(db: DbOrTx, actor: Actor) {
  const profile = await getCreatorProfile(db, actor.userId);
  if (!profile) throw new AppError(403, 'CREATOR_PROFILE_REQUIRED', '크리에이터 프로필이 필요합니다.', '크리에이터 메뉴에서 프로필을 먼저 만드세요.');
  if (profile.hiddenAt) throw new AppError(403, 'CREATOR_HIDDEN', '운영자가 숨긴 프로필이라 지원할 수 없습니다.', '운영자에게 문의하세요.');
  return profile;
}

export async function listOpenCampaigns(db: Db, actor: Actor) {
  const now = new Date();
  const mine = await db.select().from(campaignParticipations).where(eq(campaignParticipations.userId, actor.userId));
  const mineIds = mine.map((m) => m.campaignId);
  const sandbox = await viewerSandbox(db, actor.userId);
  const rows = await db
    .select({ c: campaigns, supplierName: organizations.name, productName: products.name })
    .from(campaigns)
    .innerJoin(organizations, eq(organizations.id, campaigns.supplierOrgId))
    .leftJoin(products, eq(products.id, campaigns.productId))
    .where(
      and(
        eq(organizations.status, 'active'),
        sameSandboxOrg(sandbox),
        // 모집 중이거나 내가 지원한 캠페인만(초안·마감이 많아도 모집 중이 밀려나지 않게 SQL 에서 거른다)
        or(
          and(eq(campaigns.status, 'open'), isNull(campaigns.hiddenAt), gt(campaigns.recruitEndsAt, now)),
          mineIds.length ? inArray(campaigns.id, mineIds) : sql`false`,
        ),
      ),
    )
    .orderBy(sql`${campaigns.openedAt} desc nulls last`, desc(campaigns.createdAt))
    .limit(500);
  const counts = await selectedCounts(db, rows.map((r) => r.c.id));
  return rows
    .map(({ c, supplierName, productName }) => {
      const m = mine.find((x) => x.campaignId === c.id);
      const n = counts.get(c.id) ?? {};
      const selected = (n.selected ?? 0) + (n.delivered ?? 0) + (n.revision_requested ?? 0) + (n.accepted ?? 0);
      return {
        ...campaignPublic(c, supplierName, c.productId && productName ? { id: c.productId, name: productName } : null),
        recruiting: c.status === 'open' && !c.hiddenAt && !!c.recruitEndsAt && c.recruitEndsAt > now,
        selectedCount: selected,
        mine: m
          ? { id: m.id, status: m.status, dueAt: m.dueAt, deliveryLinks: m.deliveryLinks, deliveryNote: m.deliveryNote, reviewNote: m.reviewNote }
          : null,
      };
    });
}

export async function applyCampaign(db: Db, actor: Actor, campaignId: string, message: string) {
  const profile = await requireProfile(db, actor);
  const [row] = await db
    .select({ c: campaigns, orgStatus: organizations.status })
    .from(campaigns)
    .innerJoin(organizations, eq(organizations.id, campaigns.supplierOrgId))
    .where(and(eq(campaigns.id, campaignId), sameSandboxOrg(await viewerSandbox(db, actor.userId))));
  if (!row || row.orgStatus !== 'active' || row.c.status === 'draft' || row.c.hiddenAt) throw notFound('캠페인');
  if (row.c.status !== 'open' || !row.c.recruitEndsAt || row.c.recruitEndsAt <= new Date()) {
    throw conflict('CAMPAIGN_CLOSED', '모집이 끝난 캠페인입니다.');
  }
  const member = await db.query.memberships.findFirst({
    where: and(eq(memberships.orgId, row.c.supplierOrgId), eq(memberships.userId, actor.userId)),
  });
  if (member) throw new AppError(403, 'OWN_CAMPAIGN', '자기 사업체의 캠페인에는 지원할 수 없습니다.');
  return db.transaction(async (tx) => {
    const [p] = await tx
      .insert(campaignParticipations)
      .values({ campaignId, userId: actor.userId, message })
      .returning({ id: campaignParticipations.id, status: campaignParticipations.status });
    await audit(tx, { actorUserId: actor.userId, orgId: row.c.supplierOrgId, action: 'campaign.apply', targetType: 'campaign_participation', targetId: p!.id });
    await notify(tx, { orgId: row.c.supplierOrgId, kind: 'campaign.applied', audience: 'managers', message: `크리에이터 ${profile.displayName} 님이 캠페인 「${row.c.title}」에 참여 신청했습니다.`, targetType: 'campaign_participation', targetId: p!.id });
    return p!;
  });
}

async function updateMine(
  db: DbOrTx,
  actor: Actor,
  id: string,
  from: (typeof campaignParticipations.status.enumValues)[number][],
  set: Partial<typeof campaignParticipations.$inferInsert>,
  action: string,
) {
  const [row] = await db
    .update(campaignParticipations)
    .set({ ...set, updatedAt: new Date() })
    .where(and(eq(campaignParticipations.id, id), eq(campaignParticipations.userId, actor.userId), inArray(campaignParticipations.status, from)))
    .returning({ id: campaignParticipations.id, status: campaignParticipations.status });
  if (!row) throw stateError('참여');
  await audit(db, { actorUserId: actor.userId, action, targetType: 'campaign_participation', targetId: id });
  return row;
}

export const withdrawCampaign = (db: Db, actor: Actor, id: string) =>
  updateMine(db, actor, id, ['applied'], { status: 'withdrawn' }, 'campaign.withdraw');

export async function deliverCampaign(db: Db, actor: Actor, id: string, input: z.infer<typeof deliverInput>) {
  const [p] = await db
    .select({ hidden: campaigns.hiddenAt, title: campaigns.title, supplierOrgId: campaigns.supplierOrgId })
    .from(campaignParticipations)
    .innerJoin(campaigns, eq(campaigns.id, campaignParticipations.campaignId))
    .where(and(eq(campaignParticipations.id, id), eq(campaignParticipations.userId, actor.userId)));
  if (!p) throw notFound('참여');
  if (p.hidden) throw conflict('CAMPAIGN_HIDDEN', '운영자가 숨긴 캠페인입니다.');
  const profile = await getCreatorProfile(db, actor.userId);
  return db.transaction(async (tx) => {
    const row = await updateMine(
      tx,
      actor,
      id,
      ['selected', 'revision_requested'],
      { status: 'delivered', deliveryLinks: input.links, deliveryNote: input.note },
      'campaign.deliver',
    );
    await notify(tx, { orgId: p.supplierOrgId, kind: 'campaign.delivered', audience: 'managers', message: `크리에이터 ${profile?.displayName ?? ''} 님이 캠페인 「${p.title}」 결과물을 제출했습니다. 확인해 주세요.`, targetType: 'campaign_participation', targetId: id });
    return row;
  });
}

/** 대화: 선정된 뒤부터 주고받는다 */
const talkable = ['selected', 'delivered', 'revision_requested', 'accepted'] as const;

async function listMessages(db: DbOrTx, participationId: string) {
  return db
    .select({ id: campaignMessages.id, senderRole: campaignMessages.senderRole, body: campaignMessages.body, createdAt: campaignMessages.createdAt })
    .from(campaignMessages)
    .where(eq(campaignMessages.participationId, participationId))
    .orderBy(asc(campaignMessages.createdAt))
    .limit(500);
}

async function postMessage(db: DbOrTx, participationId: string, status: string, role: 'supplier' | 'creator', userId: string, body: string) {
  if (!(talkable as readonly string[]).includes(status)) {
    throw conflict('MESSAGE_NOT_ALLOWED', '선정된 뒤부터 대화할 수 있습니다.');
  }
  const [row] = await db.insert(campaignMessages).values({ participationId, senderRole: role, senderUserId: userId, body }).returning();
  return row!;
}

async function loadMine(db: DbOrTx, actor: Actor, id: string) {
  const p = await db.query.campaignParticipations.findFirst({
    where: and(eq(campaignParticipations.id, id), eq(campaignParticipations.userId, actor.userId)),
  });
  if (!p) throw notFound('참여');
  return p;
}

// ── 운영자 ───────────────────────────────────────

export async function adminListCampaigns(db: Db) {
  const rows = await db
    .select({ c: campaigns, supplierName: organizations.name })
    .from(campaigns)
    .innerJoin(organizations, eq(organizations.id, campaigns.supplierOrgId))
    .where(inArray(campaigns.status, ['open', 'closed']))
    .orderBy(desc(campaigns.updatedAt))
    .limit(300);
  return rows.map(({ c, supplierName }) => ({ ...campaignPublic(c, supplierName, null), hiddenReason: c.hiddenReason }));
}

export async function adminListCreators(db: Db) {
  return db.select().from(creatorProfiles).orderBy(desc(creatorProfiles.updatedAt)).limit(500);
}

const hideInput = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('hide'), reason: z.string().trim().min(2).max(300) }),
  z.object({ decision: z.literal('unhide') }),
]);

// ── 라우트 ───────────────────────────────────────

export function cooperationRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  // 판매 매장 모집
  app.get('/api/org/recruitments', async (request) =>
    listRecruitments(db, await requireOrg(ctx, request, 'recruitments.read'), recruitmentQuery.parse(request.query)),
  );
  app.post('/api/org/recruitments', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'recruitments.manage');
    return reply.status(201).send(await saveRecruitment(db, scope, saveRecruitmentInput.parse(request.body)));
  });
  app.post('/api/org/recruitments/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'recruitments.manage');
    return saveRecruitment(db, scope, saveRecruitmentInput.parse(request.body), idParam.parse(request.params).id);
  });
  app.post('/api/org/recruitments/:id/status', async (request) => {
    const scope = await requireOrg(ctx, request, 'recruitments.manage');
    const { status } = z.object({ status: z.enum(['recruiting', 'closed']) }).parse(request.body);
    return setRecruitmentStatus(db, scope, idParam.parse(request.params).id, status);
  });
  app.get('/api/org/recruitment-applications', async (request) => {
    const scope = await requireOrg(ctx, request, 'recruitments.manage');
    const { recruitmentId } = z.object({ recruitmentId: z.uuid().optional() }).parse(request.query);
    return listApplications(db, scope, recruitmentId);
  });
  app.post('/api/org/recruitments/:id/apply', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'recruitments.apply');
    const { message } = applyRecruitmentInput.parse(request.body ?? {});
    return reply.status(201).send(await applyRecruitment(db, scope, idParam.parse(request.params).id, message));
  });
  app.post('/api/org/recruitment-applications/:id/cancel', async (request) =>
    cancelApplication(db, await requireOrg(ctx, request, 'recruitments.apply'), idParam.parse(request.params).id),
  );
  app.post('/api/org/recruitment-applications/:id/decide', async (request) => {
    const scope = await requireOrg(ctx, request, 'recruitments.manage');
    return decideApplication(db, scope, idParam.parse(request.params).id, decideApplicationInput.parse(request.body));
  });

  // 상품 런칭
  app.get('/api/org/fundings', async (request) => listFundings(db, await requireOrg(ctx, request, 'fundings.read')));
  app.get('/api/org/fundings/:id', async (request) =>
    getSupplierFunding(db, await requireOrg(ctx, request, 'fundings.manage'), idParam.parse(request.params).id),
  );
  app.post('/api/org/fundings', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'fundings.manage');
    return reply.status(201).send(await saveFunding(db, scope, saveFundingInput.parse(request.body)));
  });
  app.post('/api/org/fundings/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'fundings.manage');
    return saveFunding(db, scope, saveFundingInput.parse(request.body), idParam.parse(request.params).id);
  });
  app.get('/api/org/fundings/:id/accounts', async (request) =>
    listFundingAccountsForSupplier(db, await requireOrg(ctx, request, 'fundings.manage'), idParam.parse(request.params).id),
  );
  app.post('/api/org/fundings/:id/account', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'fundings.manage');
    return reply.status(201).send(await submitFundingAccount(db, scope, idParam.parse(request.params).id, fundingAccountInput.parse(request.body)));
  });
  app.post('/api/org/funding-notices/:id/ack', async (request) =>
    ackFundingNotice(db, await requireOrg(ctx, request, 'fundings.join'), idParam.parse(request.params).id),
  );
  app.post('/api/org/fundings/:id/submit', async (request) =>
    submitFunding(db, await requireOrg(ctx, request, 'fundings.manage'), idParam.parse(request.params).id),
  );
  app.post('/api/org/fundings/:id/join', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'fundings.join');
    return reply.status(201).send(await joinFunding(db, scope, idParam.parse(request.params).id, joinFundingInput.parse(request.body)));
  });
  app.post('/api/org/fundings/:id/withdraw', async (request) =>
    withdrawFunding(db, await requireOrg(ctx, request, 'fundings.join'), idParam.parse(request.params).id),
  );

  // 캠페인 (공급자)
  app.get('/api/org/campaigns', async (request) => listSupplierCampaigns(db, await requireOrg(ctx, request, 'campaigns.manage')));
  app.post('/api/org/campaigns', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'campaigns.manage');
    return reply.status(201).send(await saveCampaign(db, scope, saveCampaignInput.parse(request.body)));
  });
  app.post('/api/org/campaigns/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'campaigns.manage');
    return saveCampaign(db, scope, saveCampaignInput.parse(request.body), idParam.parse(request.params).id);
  });
  app.post('/api/org/campaigns/:id/:action', async (request) => {
    const scope = await requireOrg(ctx, request, 'campaigns.manage');
    const { id, action } = z.object({ id: z.uuid(), action: z.enum(['open', 'close', 'extend']) }).parse(request.params);
    return changeCampaign(db, scope, id, action);
  });
  app.get('/api/org/campaigns/:id/participations', async (request) =>
    listCampaignParticipations(db, await requireOrg(ctx, request, 'campaigns.manage'), idParam.parse(request.params).id),
  );
  app.post('/api/org/campaign-participations/:id/decide', async (request) => {
    const scope = await requireOrg(ctx, request, 'campaigns.manage');
    return decideParticipation(db, scope, idParam.parse(request.params).id, decideParticipationInput.parse(request.body).decision);
  });
  app.post('/api/org/campaign-participations/:id/review', async (request) => {
    const scope = await requireOrg(ctx, request, 'campaigns.manage');
    return reviewDelivery(db, scope, idParam.parse(request.params).id, reviewDeliveryInput.parse(request.body));
  });
  app.post('/api/org/campaign-participations/:id/import', async (request) => {
    // 콘텐츠를 만드는 일이라 콘텐츠 작성 권한도 확인한다
    const scope = await requireOrg(ctx, request, 'content.write');
    await requireOrg(ctx, request, 'campaigns.manage');
    return importDelivery(db, scope, idParam.parse(request.params).id, importDeliveryInput.parse(request.body));
  });
  app.get('/api/org/campaign-participations/:id/messages', async (request) => {
    const scope = await requireOrg(ctx, request, 'campaigns.manage');
    const { p } = await loadParticipationForSupplier(db, scope, idParam.parse(request.params).id);
    return listMessages(db, p.id);
  });
  app.post('/api/org/campaign-participations/:id/messages', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'campaigns.manage');
    const { p, c } = await loadParticipationForSupplier(db, scope, idParam.parse(request.params).id);
    const { body } = campaignMessageInput.parse(request.body);
    const msg = await db.transaction(async (tx) => {
      const m = await postMessage(tx, p.id, p.status, 'supplier', scope.actor.userId, body);
      await noticeCreator(tx, { userId: p.userId, participationId: p.id, kind: 'campaign.message', message: `캠페인 「${c.title}」 공급자(${scope.org.name}) 메시지가 왔습니다.` });
      return m;
    });
    return reply.status(201).send(msg);
  });

  // 크리에이터 (로그인 사용자 본인)
  app.get('/api/creator/profile', async (request) => ({ profile: await getCreatorProfile(db, (await requireActor(ctx, request)).userId) }));
  app.post('/api/creator/profile', async (request) =>
    saveCreatorProfile(db, await requireActor(ctx, request), creatorProfileInput.parse(request.body)),
  );
  app.get('/api/creator/campaigns', async (request) => listOpenCampaigns(db, await requireActor(ctx, request)));
  app.post('/api/creator/campaigns/:id/apply', async (request, reply) => {
    const actor = await requireActor(ctx, request);
    const { message } = applyCampaignInput.parse(request.body ?? {});
    return reply.status(201).send(await applyCampaign(db, actor, idParam.parse(request.params).id, message));
  });
  app.post('/api/creator/participations/:id/withdraw', async (request) =>
    withdrawCampaign(db, await requireActor(ctx, request), idParam.parse(request.params).id),
  );
  app.post('/api/creator/participations/:id/deliver', async (request) =>
    deliverCampaign(db, await requireActor(ctx, request), idParam.parse(request.params).id, deliverInput.parse(request.body)),
  );
  app.get('/api/creator/participations/:id/messages', async (request) => {
    const p = await loadMine(db, await requireActor(ctx, request), idParam.parse(request.params).id);
    return listMessages(db, p.id);
  });
  app.post('/api/creator/participations/:id/messages', async (request, reply) => {
    const actor = await requireActor(ctx, request);
    const p = await loadMine(db, actor, idParam.parse(request.params).id);
    const { body } = campaignMessageInput.parse(request.body);
    const [c] = await db.select({ title: campaigns.title, supplierOrgId: campaigns.supplierOrgId }).from(campaigns).where(eq(campaigns.id, p.campaignId));
    const profile = await getCreatorProfile(db, actor.userId);
    const msg = await db.transaction(async (tx) => {
      const m = await postMessage(tx, p.id, p.status, 'creator', actor.userId, body);
      if (c) await notify(tx, { orgId: c.supplierOrgId, kind: 'campaign.message', audience: 'managers', message: `캠페인 「${c.title}」 크리에이터 ${profile?.displayName ?? ''} 님 메시지가 왔습니다.`, targetType: 'campaign_participation', targetId: p.id });
      return m;
    });
    return reply.status(201).send(msg);
  });
  app.get('/api/creator/notices', async (request) => listCreatorNotices(db, await requireActor(ctx, request)));
  app.post('/api/creator/notices/read', async (request) => {
    const actor = await requireActor(ctx, request);
    await db.update(creatorNotices).set({ readAt: new Date() }).where(and(eq(creatorNotices.userId, actor.userId), isNull(creatorNotices.readAt)));
    return { ok: true };
  });

  // 운영자
  app.get('/api/admin/fundings', async (request) => {
    await requireAdminWork(ctx, request, 'cooperation.fundings');
    return adminListFundings(db);
  });
  app.get('/api/admin/fundings/:id', async (request) => {
    await requireAdminWork(ctx, request, 'cooperation.fundings');
    return adminGetFunding(db, idParam.parse(request.params).id);
  });
  app.post('/api/admin/fundings/:id/review', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'cooperation.fundings');
    return reviewFunding(db, actor, idParam.parse(request.params).id, reviewFundingInput.parse(request.body));
  });
  app.post('/api/admin/funding-accounts/:id/review', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'cooperation.funding_accounts');
    return reviewFundingAccount(db, actor, idParam.parse(request.params).id, reviewFundingAccountInput.parse(request.body));
  });
  app.post('/api/admin/fundings/:id/entries', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'cooperation.fundings');
    return recordFundingEntry(db, actor, idParam.parse(request.params).id, recordFundingEntryInput.parse(request.body));
  });
  app.get('/api/admin/campaigns', async (request) => {
    await requireAdminWork(ctx, request, 'cooperation.campaigns');
    return { campaigns: await adminListCampaigns(db), creators: await adminListCreators(db) };
  });
  app.post('/api/admin/campaigns/:id/visibility', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'cooperation.campaigns');
    const { id } = idParam.parse(request.params);
    const input = hideInput.parse(request.body);
    const hide = input.decision === 'hide';
    const [row] = await db
      .update(campaigns)
      .set({ hiddenAt: hide ? new Date() : null, hiddenReason: hide ? input.reason : null, updatedAt: new Date() })
      .where(eq(campaigns.id, id))
      .returning({ id: campaigns.id, supplierOrgId: campaigns.supplierOrgId });
    if (!row) throw notFound('캠페인');
    await audit(db, { actorUserId: actor.userId, orgId: row.supplierOrgId, action: `campaign.${input.decision}`, targetType: 'campaign', targetId: id, detail: hide ? { reason: input.reason } : undefined });
    return { id, hidden: hide };
  });
  app.post('/api/admin/creators/:userId/visibility', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'cooperation.campaigns');
    const { userId } = z.object({ userId: z.string().min(1).max(100) }).parse(request.params);
    const input = hideInput.parse(request.body);
    const hide = input.decision === 'hide';
    const [row] = await db
      .update(creatorProfiles)
      .set({ hiddenAt: hide ? new Date() : null })
      .where(eq(creatorProfiles.userId, userId))
      .returning({ userId: creatorProfiles.userId });
    if (!row) throw notFound('크리에이터');
    await audit(db, { actorUserId: actor.userId, action: `creator.${input.decision}`, targetType: 'creator_profile', targetId: userId, detail: hide ? { reason: input.reason } : undefined });
    return { userId, hidden: hide };
  });
}
