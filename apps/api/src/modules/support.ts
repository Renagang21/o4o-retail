import {
  answerInquiryInput,
  createCoopNoticeInput,
  createInquiryInput,
  createPublicInquiryInput,
  handlePublicInquiryInput,
  inquiryStatuses,
  transferOwnerInput,
  type TradeDocument,
} from '@o4o-retail/shared';
import { and, count, desc, eq, gte, isNull, lte, ne, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import {
  cooperativeMemberships,
  cooperativeNoticeAcks,
  cooperativeNotices,
  contentItems,
  fundingAccounts,
  fundings,
  inquiries,
  memberships,
  organizations,
  productInfoSubmissions,
  products,
  supplierOffers,
  publicInquiries,
  storeListings,
  tradeDocuments,
  user,
} from '../db/schema/index.js';
import { requireActor, requireOrg, requirePlatformAdmin, type Actor, type OrgScope, type RequestContext } from '../http/context.js';
import { csvRows, kstText, sendCsv } from '../http/csv.js';
import { badRequest, conflict, forbidden, notFound } from '../http/errors.js';
import { notify } from '../notify.js';

const idParam = z.object({ id: z.uuid() });
const dateRange = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() });

/**
 * 업무 04-2: 협동조합 공지, 문의함(이용 문의·개선 요청·오류 신고·탈퇴 요청), 경영자 넘기기,
 * 내 자료 내려받기(취급상품·확정 거래기록), 운영자 할 일 요약.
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
  app.get('/api/org/coop-notices/:id/acks', async (request) => {
    const scope = await requireOrg(ctx, request, 'coop_notices.manage');
    return coopNoticeAcks(db, scope, idParam.parse(request.params).id);
  });
  /** 매장: 참여 중인 협동조합의 공지 */
  app.get('/api/org/cooperative-notices', async (request) => listStoreCoopNotices(db, await requireOrg(ctx, request, 'coop_notices.read')));
  app.post('/api/org/cooperative-notices/:id/ack', async (request) => {
    const scope = await requireOrg(ctx, request, 'coop_notices.ack');
    return ackCoopNotice(db, scope, idParam.parse(request.params).id);
  });

  // ── 문의함 ──
  app.get('/api/inquiries', async (request) => listMyInquiries(db, await requireActor(ctx, request)));
  app.post('/api/inquiries', async (request, reply) => {
    const actor = await requireActor(ctx, request);
    return reply.status(201).send(await createInquiry(db, actor, createInquiryInput.parse(request.body)));
  });
  app.get('/api/admin/inquiries', async (request) => {
    await requirePlatformAdmin(ctx, request);
    const { status } = z.object({ status: z.enum(inquiryStatuses).optional() }).parse(request.query);
    return listAdminInquiries(db, status);
  });
  app.post('/api/admin/inquiries/:id/answer', async (request) => {
    const actor = await requirePlatformAdmin(ctx, request);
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
    await requirePlatformAdmin(ctx, request);
    const { status } = z.object({ status: z.enum(['open', 'answered', 'closed']).optional() }).parse(request.query);
    return db
      .select()
      .from(publicInquiries)
      .where(status ? eq(publicInquiries.status, status) : undefined)
      .orderBy(desc(publicInquiries.createdAt))
      .limit(200);
  });
  app.post('/api/admin/public-inquiries/:id', async (request) => {
    const actor = await requirePlatformAdmin(ctx, request);
    const { id } = idParam.parse(request.params);
    const input = handlePublicInquiryInput.parse(request.body);
    const [row] = await db
      .update(publicInquiries)
      .set({ status: input.status, note: input.note ?? null, handledBy: actor.userId, handledAt: new Date() })
      .where(eq(publicInquiries.id, id))
      .returning();
    if (!row) throw notFound('문의');
    await audit(db, { actorUserId: actor.userId, action: 'public_inquiry.handle', targetType: 'public_inquiry', targetId: id, detail: { status: input.status } });
    return row;
  });

  app.get('/api/admin/overview', async (request) => {
    await requirePlatformAdmin(ctx, request);
    return adminOverview(db);
  });

  // ── 경영자 넘기기 ──
  app.post('/api/org/transfer-owner', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.transfer');
    return transferOwner(db, scope, transferOwnerInput.parse(request.body));
  });

  // ── 내 자료 내려받기 ──
  app.get('/api/org/listings/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'listings.read');
    return sendCsv(reply, 'listings.csv', await listingsCsv(db, scope));
  });
  app.get('/api/org/trade-documents/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'ledger.read');
    return sendCsv(reply, 'trade-ledger.csv', await tradeLedgerCsv(db, scope, dateRange.parse(request.query)));
  });
  app.get('/api/org/offers/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'offers.read');
    return sendCsv(reply, 'supplier-offers.csv', await offersCsv(db, scope));
  });
  app.get('/api/org/contents/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'content.read');
    return sendCsv(reply, 'contents.csv', await contentsCsv(db, scope));
  });
  app.get('/api/org/cooperative-members/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'cooperatives.decide');
    return sendCsv(reply, 'cooperative-members.csv', await coopMembersCsv(db, scope));
  });
  app.get('/api/org/cooperative-notices/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'coop_notices.manage');
    return sendCsv(reply, 'cooperative-notices.csv', await coopNoticesCsv(db, scope));
  });
}

export async function offersCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({ name: products.name, barcode: products.barcode, brand: products.brand, code: supplierOffers.supplierCode, price: supplierOffers.supplyPriceWon, stock: supplierOffers.stock, active: supplierOffers.active })
    .from(supplierOffers)
    .innerJoin(products, eq(products.id, supplierOffers.productId))
    .where(eq(supplierOffers.supplierOrgId, scope.org.id))
    .orderBy(products.name)
    .limit(50_000);
  return csvRows(
    ['상품명', '바코드', '브랜드', '공급자 상품코드', '공급가', '재고', '판매'],
    rows.map((r) => [r.name, r.barcode, r.brand, r.code, r.price, r.stock, r.active ? '판매 중' : '중지']),
  );
}

/** 콘텐츠 본문(정제된 HTML)까지 담는다. 사진 파일은 고객센터 요청(4-3) */
export async function contentsCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({ title: contentItems.title, origin: contentItems.origin, status: contentItems.status, summary: contentItems.summary, body: contentItems.body, sourceOrgName: contentItems.sourceOrgName, createdAt: contentItems.createdAt })
    .from(contentItems)
    .where(eq(contentItems.orgId, scope.org.id))
    .orderBy(desc(contentItems.createdAt))
    .limit(10_000);
  return csvRows(
    ['제목', '종류', '상태', '요약', '본문(HTML)', '원본 사업체', '만든 시각'],
    rows.map((r) => [r.title, r.origin, r.status, r.summary, r.body, r.sourceOrgName, kstText(r.createdAt)]),
  );
}

export async function coopMembersCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({ name: organizations.name, status: cooperativeMemberships.status, createdAt: cooperativeMemberships.createdAt, decidedAt: cooperativeMemberships.decidedAt })
    .from(cooperativeMemberships)
    .innerJoin(organizations, eq(organizations.id, cooperativeMemberships.storeOrgId))
    .where(eq(cooperativeMemberships.cooperativeOrgId, scope.org.id))
    .orderBy(organizations.name)
    .limit(50_000);
  const label: Record<string, string> = { applied: '신청', approved: '참여', rejected: '거절', left: '탈퇴', removed: '제명' };
  return csvRows(
    ['매장', '상태', '신청 시각', '결정 시각'],
    rows.map((r) => [r.name, label[r.status] ?? r.status, kstText(r.createdAt), r.decidedAt ? kstText(r.decidedAt) : '']),
  );
}

export async function coopNoticesCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({
      title: cooperativeNotices.title,
      body: cooperativeNotices.body,
      requiresAck: cooperativeNotices.requiresAck,
      createdAt: cooperativeNotices.createdAt,
      archivedAt: cooperativeNotices.archivedAt,
      acks: sql<number>`(select count(*)::int from ${cooperativeNoticeAcks} where ${cooperativeNoticeAcks.noticeId} = ${cooperativeNotices.id})`,
    })
    .from(cooperativeNotices)
    .where(eq(cooperativeNotices.cooperativeOrgId, scope.org.id))
    .orderBy(desc(cooperativeNotices.createdAt))
    .limit(10_000);
  return csvRows(
    ['제목', '내용', '확인 요청', '확인한 매장 수', '보낸 시각', '보관 시각'],
    rows.map((r) => [r.title, r.body, r.requiresAck ? '예' : '아니오', r.acks, kstText(r.createdAt), r.archivedAt ? kstText(r.archivedAt) : '']),
  );
}

// ── 협동조합 공지 ──

export async function createCoopNotice(db: Db, scope: OrgScope, input: z.infer<typeof createCoopNoticeInput>) {
  return db.transaction(async (tx) => {
    const [notice] = await tx
      .insert(cooperativeNotices)
      .values({ cooperativeOrgId: scope.org.id, title: input.title, body: input.body, requiresAck: input.requiresAck, createdBy: scope.actor.userId })
      .returning();
    const stores = await tx
      .select({ storeOrgId: cooperativeMemberships.storeOrgId })
      .from(cooperativeMemberships)
      .where(and(eq(cooperativeMemberships.cooperativeOrgId, scope.org.id), eq(cooperativeMemberships.status, 'approved')));
    for (const s of stores) {
      await notify(tx, {
        orgId: s.storeOrgId,
        kind: 'cooperative.notice',
        message: `${scope.org.name} 공지: ${input.title}${input.requiresAck ? ' (확인 필요)' : ''}`,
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
      requiresAck: cooperativeNotices.requiresAck,
      createdAt: cooperativeNotices.createdAt,
      archivedAt: cooperativeNotices.archivedAt,
      acks: sql<number>`(select count(*)::int from ${cooperativeNoticeAcks} a where a.notice_id = ${cooperativeNotices.id})`,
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

/** 공지별 참여 매장 확인 현황 */
export async function coopNoticeAcks(db: DbOrTx, scope: OrgScope, id: string) {
  await ownNotice(db, scope, id);
  return db
    .select({ storeOrgId: organizations.id, name: organizations.name, ackAt: cooperativeNoticeAcks.ackAt })
    .from(cooperativeMemberships)
    .innerJoin(organizations, eq(organizations.id, cooperativeMemberships.storeOrgId))
    .leftJoin(cooperativeNoticeAcks, and(eq(cooperativeNoticeAcks.noticeId, id), eq(cooperativeNoticeAcks.storeOrgId, cooperativeMemberships.storeOrgId)))
    .where(and(eq(cooperativeMemberships.cooperativeOrgId, scope.org.id), eq(cooperativeMemberships.status, 'approved')))
    .orderBy(organizations.name);
}

/** 매장: 참여 승인된 협동조합의 게시 중 공지. 확인 여부를 함께 */
export async function listStoreCoopNotices(db: DbOrTx, scope: OrgScope) {
  return db
    .select({
      id: cooperativeNotices.id,
      cooperativeOrgId: cooperativeNotices.cooperativeOrgId,
      cooperativeName: organizations.name,
      title: cooperativeNotices.title,
      body: cooperativeNotices.body,
      requiresAck: cooperativeNotices.requiresAck,
      createdAt: cooperativeNotices.createdAt,
      ackAt: cooperativeNoticeAcks.ackAt,
    })
    .from(cooperativeNotices)
    .innerJoin(
      cooperativeMemberships,
      and(
        eq(cooperativeMemberships.cooperativeOrgId, cooperativeNotices.cooperativeOrgId),
        eq(cooperativeMemberships.storeOrgId, scope.org.id),
        eq(cooperativeMemberships.status, 'approved'),
      ),
    )
    .innerJoin(organizations, eq(organizations.id, cooperativeNotices.cooperativeOrgId))
    .leftJoin(cooperativeNoticeAcks, and(eq(cooperativeNoticeAcks.noticeId, cooperativeNotices.id), eq(cooperativeNoticeAcks.storeOrgId, scope.org.id)))
    .where(isNull(cooperativeNotices.archivedAt))
    .orderBy(desc(cooperativeNotices.createdAt))
    .limit(100);
}

export async function ackCoopNotice(db: Db, scope: OrgScope, id: string) {
  const visible = (await listStoreCoopNotices(db, scope)).find((n) => n.id === id);
  if (!visible) throw notFound('공지');
  if (!visible.requiresAck) throw badRequest('ACK_NOT_REQUIRED', '확인 표시를 받지 않는 공지입니다.');
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(cooperativeNoticeAcks)
      .values({ noticeId: id, storeOrgId: scope.org.id, ackBy: scope.actor.userId })
      .onConflictDoNothing()
      .returning();
    if (row) await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'coop_notice.ack', targetType: 'cooperative_notice', targetId: id });
    const ack = row ?? (await tx.query.cooperativeNoticeAcks.findFirst({ where: and(eq(cooperativeNoticeAcks.noticeId, id), eq(cooperativeNoticeAcks.storeOrgId, scope.org.id)) }));
    return { noticeId: id, ackAt: ack!.ackAt };
  });
}

// ── 문의함 ──

/** 이 사용자가 마지막 경영자로 남아 있는(아직 해지되지 않은) 사업체 */
export async function soleOwnedOrgs(db: DbOrTx, userId: string) {
  return db
    .select({ id: organizations.id, name: organizations.name })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(
      and(
        eq(memberships.userId, userId),
        eq(memberships.role, 'owner'),
        eq(memberships.status, 'active'),
        ne(organizations.status, 'closed'),
        sql`not exists (select 1 from ${memberships} o where o.org_id = ${memberships.orgId} and o.role = 'owner' and o.status = 'active' and o.user_id <> ${userId})`,
      ),
    );
}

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

export async function listAdminInquiries(db: DbOrTx, status?: (typeof inquiryStatuses)[number]) {
  return db
    .select({ ...inquiryCols, userName: user.name, userEmail: user.email })
    .from(inquiries)
    .innerJoin(user, eq(user.id, inquiries.userId))
    .leftJoin(organizations, eq(organizations.id, inquiries.orgId))
    .where(status ? eq(inquiries.status, status) : undefined)
    .orderBy(desc(inquiries.createdAt))
    .limit(200);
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
    return row;
  });
}

/** 운영자 할 일 요약 */
export async function adminOverview(db: DbOrTx) {
  const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const [orgsPending, productsUnverified, productInfoPending, fundingsSubmitted, fundingAccountsPending, inquiriesOpen, withdrawalsOpen, publicInquiriesOpen] = await Promise.all([
    n(db.select({ n: count() }).from(organizations).where(eq(organizations.status, 'pending'))),
    n(db.select({ n: count() }).from(products).where(eq(products.status, 'unverified'))),
    n(db.select({ n: count() }).from(productInfoSubmissions).where(eq(productInfoSubmissions.status, 'pending'))),
    n(db.select({ n: count() }).from(fundings).where(eq(fundings.status, 'submitted'))),
    n(db.select({ n: count() }).from(fundingAccounts).where(eq(fundingAccounts.status, 'pending'))),
    n(db.select({ n: count() }).from(inquiries).where(eq(inquiries.status, 'open'))),
    n(db.select({ n: count() }).from(inquiries).where(and(eq(inquiries.status, 'open'), eq(inquiries.category, 'withdrawal')))),
    n(db.select({ n: count() }).from(publicInquiries).where(eq(publicInquiries.status, 'open'))),
  ]);
  return { orgsPending, productsUnverified, productInfoPending, fundingsSubmitted, fundingAccountsPending, inquiriesOpen, withdrawalsOpen, publicInquiriesOpen };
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

// ── 내 자료 내려받기 ──

export async function listingsCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({ name: products.name, barcode: products.barcode, brand: products.brand, status: products.status, priceWon: storeListings.priceWon, createdAt: storeListings.createdAt })
    .from(storeListings)
    .innerJoin(products, eq(products.id, storeListings.productId))
    .where(eq(storeListings.storeOrgId, scope.org.id))
    .orderBy(products.name)
    .limit(50_000);
  const statusText = { verified: '검수 완료', unverified: '검수 전', rejected: '반려' } as const;
  return csvRows(
    ['상품명', '바코드', '브랜드', '검수', '판매가', '등록 시각'],
    rows.map((r) => [r.name, r.barcode, r.brand, statusText[r.status], r.priceWon, kstText(r.createdAt)]),
  );
}

/** 확정된 거래기록을 품목 줄 단위로 */
export async function tradeLedgerCsv(db: DbOrTx, scope: OrgScope, q: z.infer<typeof dateRange>) {
  const docs = await db
    .select({ id: tradeDocuments.id, document: tradeDocuments.document, confirmedAt: tradeDocuments.confirmedAt })
    .from(tradeDocuments)
    .where(
      and(
        eq(tradeDocuments.orgId, scope.org.id),
        eq(tradeDocuments.state, 'confirmed'),
        q.from ? gte(tradeDocuments.issuedOn, q.from) : undefined,
        q.to ? lte(tradeDocuments.issuedOn, q.to) : undefined,
      ),
    )
    .orderBy(tradeDocuments.issuedOn, tradeDocuments.createdAt)
    .limit(5_000);
  const lines: unknown[][] = [];
  for (const d of docs) {
    const doc = d.document as TradeDocument;
    for (const r of doc.rows) {
      lines.push([d.id.slice(0, 8), doc.issuedOn, doc.sellerName, doc.documentNumber, r.productName, r.barcode, r.supplierProductCode, r.packageText, r.quantity, r.unit, r.unitPrice, r.amount, r.amountAdjustment === '0' ? '' : r.amountAdjustment, r.lotNumber, r.expiresOn, kstText(d.confirmedAt)]);
    }
  }
  return csvRows(
    ['기록번호', '거래일', '거래처', '문서번호', '상품명', '바코드', '거래처 상품코드', '규격', '수량', '단위', '단가', '금액', '금액 조정', '제조번호', '유효기한', '확정 시각'],
    lines,
  );
}
