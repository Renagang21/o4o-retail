import {
  answerInquiryInput,
  adminOverviewItems,
  canDoAdminWork,
  type AdminGrant,
  type AdminWorkKey,
  createCoopNoticeInput,
  createInquiryInput,
  createPublicInquiryInput,
  handlePublicInquiryInput,
  inquiryStatuses,
  transferOwnerInput,
} from '@o4o-retail/shared';
import { and, count, desc, eq, gte, isNull, lte, ne, sql } from 'drizzle-orm';
import { kstToday } from '../time.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { finishAdminTask } from '../admin-tasks.js';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import {
  communityForumRequests,
  communityReports,
  cooperativeMemberships,
  cooperativeNotices,
  fundingAccounts,
  fundings,
  inquiries,
  memberships,
  organizations,
  productCorrections,
  productInfoSubmissions,
  products,
  publicInquiries,
  subscriptions,
  user,
} from '../db/schema/index.js';
import { requireActor, requireOrg, requireAdminWork, type Actor, type OrgScope, type RequestContext } from '../http/context.js';
import { badRequest, conflict, forbidden, notFound } from '../http/errors.js';
import { coopFeatureEnabled, featureOff, isMemberCoop } from '../http/coop-access.js';
import { soleOwnedOrgs } from '../account.js';
import { notify } from '../notify.js';

const idParam = z.object({ id: z.uuid() });

/**
 * 업무 04-2: 협동조합 공지, 문의함(이용 문의·개선 요청·오류 신고·탈퇴 요청), 경영자 넘기기,
 * 운영자 할 일 요약. (내 자료 CSV 는 exports/ 로 옮겼다)
 * 탈퇴·폐업은 자료를 지우지 않는다. 운영자가 문의함에서 확인하고 사업체 해지(close)로 처리한다.
 */
export function supportRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  // ── 협동조합 공지 ──
  app.get('/api/org/coop-notices', async (request) => listCoopNotices(db, await requireOrg(ctx, request, 'coop_notices.manage')));
  app.post('/api/org/coop-notices', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'coop_notices.manage');
    return reply.status(201).send(await createCoopNotice(db, scope, createCoopNoticeInput.parse(request.body)));
  });
  app.post('/api/org/coop-notices/:id/archive', async (request) => {
    const scope = await requireOrg(ctx, request, 'coop_notices.manage');
    return archiveCoopNotice(db, scope, idParam.parse(request.params).id);
  });
  /** 매장: 참여 중인 협동조합의 공지 */
  app.get('/api/org/cooperative-notices', async (request) => listStoreCoopNotices(db, await requireOrg(ctx, request, 'coop_notices.read')));

  // ── 문의함 ──
  app.get('/api/inquiries', async (request) => listMyInquiries(db, await requireActor(ctx, request)));
  app.post('/api/inquiries', async (request, reply) => {
    const actor = await requireActor(ctx, request);
    return reply.status(201).send(await createInquiry(db, actor, createInquiryInput.parse(request.body)));
  });
  app.get('/api/admin/inquiries', async (request) => {
    await requireAdminWork(ctx, request, 'support.inquiries');
    const q = z.object({ status: z.enum(inquiryStatuses).optional(), ...pageQuery }).parse(request.query);
    return listAdminInquiries(db, q.status, q);
  });
  app.post('/api/admin/inquiries/:id/answer', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'support.inquiries');
    return answerInquiry(db, actor, idParam.parse(request.params).id, answerInquiryInput.parse(request.body));
  });
  // ── 로그인 전 공개 문의 ──
  app.post('/api/public/inquiries', async (request, reply) => {
    const input = createPublicInquiryInput.parse(request.body);
    // 숨은 칸에 값이 있으면 자동 등록으로 보고 저장하지 않는다(같은 응답)
    if (input.website) return reply.status(201).send({ ok: true });
    const [row] = await db
      .insert(publicInquiries)
      .values({
        kind: input.kind,
        companyName: input.companyName,
        contactName: input.contactName,
        email: input.email.toLowerCase(),
        phone: input.phone ?? null,
        message: input.message,
        agreedAt: new Date(),
      })
      .returning({ id: publicInquiries.id });
    await audit(db, { actorUserId: null, action: 'public_inquiry.create', targetType: 'public_inquiry', targetId: row!.id, detail: { kind: input.kind } });
    return reply.status(201).send({ ok: true });
  });
  app.get('/api/admin/public-inquiries', async (request) => {
    await requireAdminWork(ctx, request, 'support.inquiries');
    const q = z.object({ status: z.enum(['open', 'answered', 'closed']).optional(), ...pageQuery }).parse(request.query);
    const where = q.status ? eq(publicInquiries.status, q.status) : undefined;
    const [items, [total]] = await Promise.all([
      db.select().from(publicInquiries).where(where).orderBy(desc(publicInquiries.createdAt), desc(publicInquiries.id)).limit(q.size).offset((q.page - 1) * q.size),
      db.select({ n: count() }).from(publicInquiries).where(where),
    ]);
    return { items, total: total?.n ?? 0, page: q.page, size: q.size };
  });
  app.post('/api/admin/public-inquiries/:id', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'support.inquiries');
    const { id } = idParam.parse(request.params);
    const input = handlePublicInquiryInput.parse(request.body);
    const [row] = await db
      .update(publicInquiries)
      .set({ status: input.status, note: input.note ?? null, handledBy: actor.userId, handledAt: new Date() })
      .where(eq(publicInquiries.id, id))
      .returning();
    if (!row) throw notFound('문의');
    await audit(db, { actorUserId: actor.userId, action: 'public_inquiry.handle', targetType: 'public_inquiry', targetId: id, detail: { status: input.status } });
    if (row.status !== 'open') await finishAdminTask(db, 'public_inquiry', id);
    return row;
  });

  app.get('/api/admin/overview', async (request) => {
    const worker = await requireAdminWork(ctx, request, 'home.overview');
    // 담당 업무 밖의 건수는 보내지 않는다(운영자 홈은 자기 일만)
    return overviewFor(await adminOverview(db), worker.grant);
  });

  // ── 경영자 넘기기 ──
  app.post('/api/org/transfer-owner', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.transfer');
    return transferOwner(db, scope, transferOwnerInput.parse(request.body));
  });
}


// ── 협동조합 공지 ──

export async function createCoopNotice(db: Db, scope: OrgScope, input: z.infer<typeof createCoopNoticeInput>) {
  if (!(await coopFeatureEnabled(db, scope.org.id, 'notices'))) throw featureOff('공지');
  return db.transaction(async (tx) => {
    const [notice] = await tx
      .insert(cooperativeNotices)
      .values({ cooperativeOrgId: scope.org.id, title: input.title, body: input.body, createdBy: scope.actor.userId })
      .returning();
    const stores = await tx
      .select({ storeOrgId: cooperativeMemberships.storeOrgId })
      .from(cooperativeMemberships)
      .where(and(eq(cooperativeMemberships.cooperativeOrgId, scope.org.id), eq(cooperativeMemberships.status, 'approved')));
    for (const s of stores) {
      await notify(tx, {
        orgId: s.storeOrgId,
        kind: 'cooperative.notice',
        message: `${scope.org.name} 공지: ${input.title}`,
        targetType: 'cooperative_notice',
        targetId: notice!.id,
      });
    }
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'coop_notice.create', targetType: 'cooperative_notice', targetId: notice!.id, detail: { stores: stores.length } });
    return { ...notice!, notifiedStores: stores.length };
  });
}

export async function listCoopNotices(db: DbOrTx, scope: OrgScope) {
  const [{ members } = { members: 0 }] = await db
    .select({ members: count() })
    .from(cooperativeMemberships)
    .where(and(eq(cooperativeMemberships.cooperativeOrgId, scope.org.id), eq(cooperativeMemberships.status, 'approved')));
  const rows = await db
    .select({
      id: cooperativeNotices.id,
      title: cooperativeNotices.title,
      body: cooperativeNotices.body,
      createdAt: cooperativeNotices.createdAt,
      archivedAt: cooperativeNotices.archivedAt,
    })
    .from(cooperativeNotices)
    .where(eq(cooperativeNotices.cooperativeOrgId, scope.org.id))
    .orderBy(desc(cooperativeNotices.createdAt))
    .limit(100);
  return { members, notices: rows };
}

async function ownNotice(db: DbOrTx, scope: OrgScope, id: string) {
  const n = await db.query.cooperativeNotices.findFirst({ where: and(eq(cooperativeNotices.id, id), eq(cooperativeNotices.cooperativeOrgId, scope.org.id)) });
  if (!n) throw notFound('공지');
  return n;
}

export async function archiveCoopNotice(db: Db, scope: OrgScope, id: string) {
  await ownNotice(db, scope, id);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(cooperativeNotices)
      .set({ archivedAt: new Date() })
      .where(and(eq(cooperativeNotices.id, id), isNull(cooperativeNotices.archivedAt)))
      .returning();
    if (!row) throw conflict('INVALID_STATE', '이미 내린 공지입니다.');
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'coop_notice.archive', targetType: 'cooperative_notice', targetId: id });
    return row;
  });
}

/** 매장: 참여 승인된 협업체의 게시 중 공지(공지 전달만, 확인 여부는 추적하지 않는다 2026-12-09) */
export async function listStoreCoopNotices(db: DbOrTx, scope: OrgScope) {
  return db
    .select({
      id: cooperativeNotices.id,
      cooperativeOrgId: cooperativeNotices.cooperativeOrgId,
      cooperativeName: organizations.name,
      title: cooperativeNotices.title,
      body: cooperativeNotices.body,
      createdAt: cooperativeNotices.createdAt,
    })
    .from(cooperativeNotices)
    .innerJoin(organizations, eq(organizations.id, cooperativeNotices.cooperativeOrgId))
    // 승인된 회원 + 운영 중 협업체 + 공지 기능 켜짐(끈 협업체 공지는 지우지 않고 숨긴다)
    .where(and(isNull(cooperativeNotices.archivedAt), isMemberCoop(cooperativeNotices.cooperativeOrgId, scope.org.id, 'notices')))
    .orderBy(desc(cooperativeNotices.createdAt))
    .limit(100);
}

// ── 문의함 ──

export async function createInquiry(db: Db, actor: Actor, input: z.infer<typeof createInquiryInput>) {
  if (input.orgId) {
    const m = await db.query.memberships.findFirst({ where: and(eq(memberships.orgId, input.orgId), eq(memberships.userId, actor.userId)) });
    if (!m || m.status === 'revoked') throw forbidden('이 사업체에 접근할 수 없습니다.');
  }
  if (input.category === 'withdrawal') {
    const sole = await soleOwnedOrgs(db, actor.userId);
    if (sole.length > 0) {
      throw conflict(
        'LAST_OWNER',
        `경영자로 있는 사업체가 있어 바로 탈퇴할 수 없습니다: ${sole.map((o) => o.name).join(', ')}`,
        '구성원 화면에서 다른 구성원에게 경영자를 넘기거나, 사업체 해지를 함께 요청하는 내용으로 "이용 문의"를 남겨 주세요.',
      );
    }
  }
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(inquiries).values({ userId: actor.userId, orgId: input.orgId ?? null, category: input.category, title: input.title, body: input.body }).returning();
    await audit(tx, { actorUserId: actor.userId, orgId: input.orgId ?? null, action: 'inquiry.create', targetType: 'inquiry', targetId: row!.id, detail: { category: input.category } });
    return row!;
  });
}

const inquiryCols = {
  id: inquiries.id,
  category: inquiries.category,
  title: inquiries.title,
  body: inquiries.body,
  status: inquiries.status,
  answer: inquiries.answer,
  answeredAt: inquiries.answeredAt,
  createdAt: inquiries.createdAt,
  orgId: inquiries.orgId,
  orgName: organizations.name,
};

export async function listMyInquiries(db: DbOrTx, actor: Actor) {
  return db
    .select(inquiryCols)
    .from(inquiries)
    .leftJoin(organizations, eq(organizations.id, inquiries.orgId))
    .where(eq(inquiries.userId, actor.userId))
    .orderBy(desc(inquiries.createdAt))
    .limit(100);
}

/** 문의함 쪽 나누기 조건(기본 50건). 응답 { items, total, page, size } */
const pageQuery = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  size: z.coerce.number().int().min(1).max(200).default(50),
};

export async function listAdminInquiries(db: DbOrTx, status: (typeof inquiryStatuses)[number] | undefined, p: { page: number; size: number }) {
  const where = status ? eq(inquiries.status, status) : undefined;
  const [items, [total]] = await Promise.all([
    db
      .select({ ...inquiryCols, userName: user.name, userEmail: user.email })
      .from(inquiries)
      .innerJoin(user, eq(user.id, inquiries.userId))
      .leftJoin(organizations, eq(organizations.id, inquiries.orgId))
      .where(where)
      .orderBy(desc(inquiries.createdAt), desc(inquiries.id))
      .limit(p.size)
      .offset((p.page - 1) * p.size),
    db.select({ n: count() }).from(inquiries).where(where),
  ]);
  return { items, total: total?.n ?? 0, page: p.page, size: p.size };
}

export async function answerInquiry(db: Db, actor: Actor, id: string, input: z.infer<typeof answerInquiryInput>) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(inquiries)
      .set({ answer: input.answer, status: input.status, answeredBy: actor.userId, answeredAt: new Date() })
      .where(and(eq(inquiries.id, id), ne(inquiries.status, 'closed')))
      .returning();
    if (!row) {
      const exists = await tx.query.inquiries.findFirst({ where: eq(inquiries.id, id), columns: { id: true } });
      if (!exists) throw notFound('문의');
      throw conflict('INVALID_STATE', '처리가 끝난 문의입니다.');
    }
    if (row.orgId) {
      await notify(tx, { orgId: row.orgId, kind: 'inquiry.answered', audience: 'managers', message: `문의 "${row.title}"에 운영자 답변이 달렸습니다.`, targetType: 'inquiry', targetId: id });
    }
    await audit(tx, { actorUserId: actor.userId, orgId: row.orgId, action: 'inquiry.answer', targetType: 'inquiry', targetId: id, detail: { status: input.status } });
    if (row.status !== 'open') await finishAdminTask(tx, 'inquiry', id);
    return row;
  });
}

/** 운영자 할 일 요약 */
export async function adminOverview(db: DbOrTx, now = new Date()) {
  const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const today = kstToday(now);
  const weekLater = kstToday(new Date(now.getTime() + 7 * 86_400_000));
  const [
    orgsPending,
    productsUnverified,
    productInfoPending,
    fundingsSubmitted,
    fundingAccountsPending,
    inquiriesOpen,
    withdrawalsOpen,
    publicInquiriesOpen,
    productCorrectionsPending,
    communityReportsOpen,
    forumRequestsPending,
    paymentsPastDue,
    terminationsDue,
  ] = await Promise.all([
    n(db.select({ n: count() }).from(organizations).where(eq(organizations.status, 'pending'))),
    n(db.select({ n: count() }).from(products).where(eq(products.status, 'unverified'))),
    n(db.select({ n: count() }).from(productInfoSubmissions).where(eq(productInfoSubmissions.status, 'pending'))),
    n(db.select({ n: count() }).from(fundings).where(eq(fundings.status, 'submitted'))),
    n(db.select({ n: count() }).from(fundingAccounts).where(eq(fundingAccounts.status, 'pending'))),
    n(db.select({ n: count() }).from(inquiries).where(eq(inquiries.status, 'open'))),
    n(db.select({ n: count() }).from(inquiries).where(and(eq(inquiries.status, 'open'), eq(inquiries.category, 'withdrawal')))),
    n(db.select({ n: count() }).from(publicInquiries).where(eq(publicInquiries.status, 'open'))),
    n(db.select({ n: count() }).from(productCorrections).where(eq(productCorrections.status, 'pending'))),
    // 같은 대상에 여러 신고가 있으면 한 건(처리도 대상 단위로 한다)
    n(db.select({ n: sql<number>`count(distinct (${communityReports.targetType}, ${communityReports.targetId}))::int` }).from(communityReports).where(eq(communityReports.status, 'open'))),
    n(db.select({ n: count() }).from(communityForumRequests).where(eq(communityForumRequests.status, 'pending'))),
    n(db.select({ n: count() }).from(subscriptions).where(eq(subscriptions.status, 'past_due'))),
    n(
      db
        .select({ n: count() })
        .from(organizations)
        .where(and(ne(organizations.status, 'closed'), gte(organizations.contractEndsOn, today), lte(organizations.contractEndsOn, weekLater))),
    ),
  ]);
  return {
    orgsPending,
    productsUnverified,
    productInfoPending,
    fundingsSubmitted,
    fundingAccountsPending,
    inquiriesOpen,
    withdrawalsOpen,
    publicInquiriesOpen,
    productCorrectionsPending,
    communityReportsOpen,
    forumRequestsPending,
    paymentsPastDue,
    terminationsDue,
  };
}

export type AdminOverview = Awaited<ReturnType<typeof adminOverview>>;

/** 오늘 할 일 건수 → 처리 업무·화면(공유 등록부) */
export const overviewWork: Record<keyof AdminOverview, { work: AdminWorkKey; screen: string; label: string }> = adminOverviewItems;

export function overviewFor(o: AdminOverview, grant: AdminGrant): Partial<AdminOverview> {
  const out: Partial<AdminOverview> = {};
  for (const k of Object.keys(o) as (keyof AdminOverview)[]) if (canDoAdminWork(grant, overviewWork[k].work)) out[k] = o[k];
  return out;
}

// ── 경영자 넘기기 ──

/**
 * 현재 경영자가 활성 구성원에게 경영자를 넘긴다. 넘긴 사람은 관리자가 된다.
 * 결제수단 등록·구성원 최종 승인 같은 경영자 전용 결정이 함께 넘어간다.
 */
export async function transferOwner(db: Db, scope: OrgScope, input: z.infer<typeof transferOwnerInput>) {
  return db.transaction(async (tx) => {
    // 같은 사업체의 구성원 행을 잠가 동시에 두 번 넘기지 못하게 한다
    const rows = await tx.select().from(memberships).where(eq(memberships.orgId, scope.org.id)).for('update');
    const me = rows.find((r) => r.userId === scope.actor.userId);
    const target = rows.find((r) => r.id === input.membershipId);
    if (!me || me.role !== 'owner' || me.status !== 'active') throw forbidden('현재 역할로는 할 수 없는 작업입니다.');
    if (!target) throw notFound('구성원');
    if (target.id === me.id) throw badRequest('SELF_TRANSFER', '자기 자신에게는 넘길 수 없습니다.');
    if (target.status !== 'active') throw conflict('INVALID_STATE', '최종 승인된 구성원에게만 넘길 수 있습니다.');
    const targetUser = await tx.query.user.findFirst({ where: eq(user.id, target.userId), columns: { email: true, name: true } });
    if (!targetUser || targetUser.email.toLowerCase() !== input.confirmEmail.toLowerCase()) {
      throw badRequest('EMAIL_MISMATCH', '받는 사람 이메일이 맞지 않습니다.', '구성원 목록의 이메일을 그대로 적어 주세요.');
    }
    const now = new Date();
    await tx.update(memberships).set({ role: 'owner', updatedAt: now }).where(eq(memberships.id, target.id));
    await tx.update(memberships).set({ role: 'manager', updatedAt: now }).where(eq(memberships.id, me.id));
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'org.transfer_owner', targetType: 'membership', targetId: target.id, detail: { from: me.id } });
    await notify(tx, { orgId: scope.org.id, kind: 'org.owner_changed', audience: 'managers', message: `경영자가 ${targetUser.name}님으로 바뀌었습니다.`, targetType: 'membership', targetId: target.id });
    return { ownerMembershipId: target.id, previousOwnerRole: 'manager' as const };
  });
}

