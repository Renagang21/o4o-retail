import {
  adminTaskKindKeys,
  adminTaskKinds,
  adminTaskMarkInput,
  adminTaskStateLabel,
  reviewResubmitInput,
  type AdminPage,
  type AdminTaskKind,
  type AdminTaskKindKey,
  type AdminTaskMarkState,
} from '@o4o-retail/shared';
import { and, count, desc, eq, gte, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { DbOrTx } from '../db/client.js';
import {
  adminTaskMarks,
  auditLogs,
  communityForumRequests,
  communityReports,
  fundingAccounts,
  fundings,
  inquiries,
  memberships,
  organizations,
  productCorrections,
  productInfoSubmissions,
  products,
  publicInquiries,
  user,
} from '../db/schema/index.js';
import { requireActor, requireAdminWork, type RequestContext } from '../http/context.js';
import { badRequest, conflict, forbidden, notFound } from '../http/errors.js';
import { notify } from '../notify.js';

/*
 * 처리 업무 상태와 처리 이력 (IR-O4O-RETAIL-ADMIN-OPERATOR 12-3, A3).
 * - 대기 → 확인 중(담당자) → 보류(사유) → 완료(실제 처리). 보완 요청(사유)은 신청 사업체에 알리고 답을 기다린다.
 * - 표시만으로는 완료되지 않는다: 대상의 상태가 그대로면 목록·건수에 남는다. 실제 처리 함수가 finishAdminTask 로 표시를 지운다.
 * - 처리 이력은 감사 기록(audit_logs)에서 찾는다. 표시 바꾸기도 'task.*' 기록을 남긴다.
 */

const kindParam = z.enum(adminTaskKindKeys as [AdminTaskKindKey, ...AdminTaskKindKey[]]);
const targetParams = z.object({ kind: kindParam, id: z.string().min(1).max(100) });
const uuidLike = z.uuid();

interface OpenTask {
  title: string;
  /** 신청한 사업체(보완 요청을 받는 곳) */
  orgId: string | null;
}

/** 아직 처리되지 않은 업무인가(대기 중일 때만 표시를 달 수 있다) */
async function openTask(db: DbOrTx, kind: AdminTaskKindKey, id: string): Promise<OpenTask | null> {
  if (kind !== 'public_inquiry' && !uuidLike.safeParse(id).success) return null;
  switch (kind) {
    case 'organization': {
      const r = await db.query.organizations.findFirst({ where: and(eq(organizations.id, id), eq(organizations.status, 'pending')), columns: { name: true } });
      return r ? { title: r.name, orgId: id } : null;
    }
    case 'product': {
      const r = await db.query.products.findFirst({ where: and(eq(products.id, id), eq(products.status, 'unverified')), columns: { name: true, submittedByOrgId: true } });
      return r ? { title: r.name, orgId: r.submittedByOrgId } : null;
    }
    case 'product_info_submission': {
      const r = await db.query.productInfoSubmissions.findFirst({ where: and(eq(productInfoSubmissions.id, id), eq(productInfoSubmissions.status, 'pending')), columns: { name: true, orgId: true } });
      return r ? { title: r.name, orgId: r.orgId } : null;
    }
    case 'product_correction': {
      const [r] = await db
        .select({ name: products.name, orgId: productCorrections.orgId })
        .from(productCorrections)
        .innerJoin(products, eq(products.id, productCorrections.productId))
        .where(and(eq(productCorrections.id, id), eq(productCorrections.status, 'pending')));
      return r ? { title: r.name, orgId: r.orgId } : null;
    }
    case 'funding': {
      const r = await db.query.fundings.findFirst({ where: and(eq(fundings.id, id), eq(fundings.status, 'submitted')), columns: { title: true, supplierOrgId: true } });
      return r ? { title: r.title, orgId: r.supplierOrgId } : null;
    }
    case 'funding_account': {
      const [r] = await db
        .select({ title: fundings.title, orgId: fundings.supplierOrgId })
        .from(fundingAccounts)
        .innerJoin(fundings, eq(fundings.id, fundingAccounts.fundingId))
        .where(and(eq(fundingAccounts.id, id), eq(fundingAccounts.status, 'pending')));
      return r ? { title: r.title, orgId: r.orgId } : null;
    }
    case 'community_forum_request': {
      const r = await db.query.communityForumRequests.findFirst({ where: and(eq(communityForumRequests.id, id), eq(communityForumRequests.status, 'pending')), columns: { name: true } });
      return r ? { title: r.name, orgId: null } : null;
    }
    case 'community_report': {
      const r = await db.query.communityReports.findFirst({ where: and(eq(communityReports.id, id), eq(communityReports.status, 'open')), columns: { reason: true } });
      return r ? { title: r.reason.slice(0, 60), orgId: null } : null;
    }
    case 'inquiry': {
      const r = await db.query.inquiries.findFirst({ where: and(eq(inquiries.id, id), eq(inquiries.status, 'open')), columns: { title: true, orgId: true } });
      return r ? { title: r.title, orgId: r.orgId } : null;
    }
    case 'public_inquiry': {
      if (!uuidLike.safeParse(id).success) return null;
      const r = await db.query.publicInquiries.findFirst({ where: and(eq(publicInquiries.id, id), eq(publicInquiries.status, 'open')), columns: { companyName: true } });
      return r ? { title: r.companyName, orgId: null } : null;
    }
  }
}

export interface TaskMarkView {
  kind: AdminTaskKindKey;
  targetId: string;
  state: AdminTaskMarkState;
  stateLabel: string;
  reason: string | null;
  assigneeUserId: string | null;
  assigneeName: string | null;
  updatedAt: Date;
}

async function marksOf(db: DbOrTx, kinds: AdminTaskKindKey[], targetId?: string): Promise<TaskMarkView[]> {
  const rows = await db
    .select({
      kind: adminTaskMarks.kind,
      targetId: adminTaskMarks.targetId,
      state: adminTaskMarks.state,
      reason: adminTaskMarks.reason,
      assigneeUserId: adminTaskMarks.assigneeUserId,
      assigneeName: user.name,
      updatedAt: adminTaskMarks.updatedAt,
    })
    .from(adminTaskMarks)
    .leftJoin(user, eq(user.id, adminTaskMarks.assigneeUserId))
    .where(and(inArray(adminTaskMarks.kind, kinds), targetId ? eq(adminTaskMarks.targetId, targetId) : undefined))
    .orderBy(desc(adminTaskMarks.updatedAt))
    .limit(1000);
  return rows.map((r) => ({
    ...r,
    kind: r.kind as AdminTaskKindKey,
    state: r.state as AdminTaskMarkState,
    stateLabel: adminTaskStateLabel[r.state as AdminTaskMarkState],
  }));
}

export interface HistoryRow {
  id: string;
  action: string;
  actorUserId: string | null;
  actorName: string | null;
  targetType: string;
  targetId: string;
  orgId: string | null;
  detail: Record<string, unknown> | null;
  createdAt: Date;
}
const historyColumns = {
  id: auditLogs.id,
  action: auditLogs.action,
  actorUserId: auditLogs.actorUserId,
  actorName: user.name,
  targetType: auditLogs.targetType,
  targetId: auditLogs.targetId,
  orgId: auditLogs.orgId,
  detail: auditLogs.detail,
  createdAt: auditLogs.createdAt,
};

/** 한 업무의 처리 이력(오래된 것부터) */
export async function taskHistory(db: DbOrTx, kind: AdminTaskKindKey, id: string): Promise<HistoryRow[]> {
  const k: AdminTaskKind = adminTaskKinds[kind];
  const conds: SQL[] = [and(eq(auditLogs.targetType, kind), eq(auditLogs.targetId, id))!];
  if (k.history) conds.push(and(eq(auditLogs.targetType, k.history.targetType), sql`${auditLogs.detail}->>${k.history.detailKey} = ${id}`)!);
  return db
    .select(historyColumns)
    .from(auditLogs)
    .leftJoin(user, eq(user.id, auditLogs.actorUserId))
    .where(or(...conds))
    .orderBy(auditLogs.createdAt)
    .limit(200);
}

export const auditQuery = z.object({
  action: z.string().trim().max(80).optional(),
  targetType: z.string().trim().max(60).optional(),
  targetId: z.string().trim().max(100).optional(),
  actor: z.string().trim().max(100).optional(),
  orgId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  size: z.coerce.number().int().min(1).max(100).default(50),
});

/** 감사 기록 조회(전체 관리자, A4). 최근 것부터 쪽 나누기. 기간은 한국 날짜 기준 */
export async function searchAudit(db: DbOrTx, q: z.infer<typeof auditQuery>): Promise<AdminPage<HistoryRow>> {
  const kst = (d: string) => new Date(`${d}T00:00:00+09:00`);
  const where = and(
    q.action ? sql`${auditLogs.action} like ${q.action.replace(/[%_\\]/g, '\\$&') + '%'}` : undefined,
    q.targetType ? eq(auditLogs.targetType, q.targetType) : undefined,
    q.targetId ? eq(auditLogs.targetId, q.targetId) : undefined,
    q.actor ? eq(auditLogs.actorUserId, q.actor) : undefined,
    q.orgId ? eq(auditLogs.orgId, q.orgId) : undefined,
    q.from ? gte(auditLogs.createdAt, kst(q.from)) : undefined,
    q.to ? lt(auditLogs.createdAt, new Date(kst(q.to).getTime() + 86_400_000)) : undefined,
  );
  const [items, [total]] = await Promise.all([
    db
      .select(historyColumns)
      .from(auditLogs)
      .leftJoin(user, eq(user.id, auditLogs.actorUserId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(q.size)
      .offset((q.page - 1) * q.size),
    db.select({ n: count() }).from(auditLogs).where(where),
  ]);
  return { items, total: total?.n ?? 0, page: q.page, size: q.size };
}

/** 표시 바꾸기: 확인 시작·내려놓기·보류·보완 요청 */
/** 다른 사람이 확인 중이어도 넘겨받을 수 있다(자리를 비웠을 때). 넘겨받은 것은 기록에 남긴다 */
export async function markAdminTask(db: DbOrTx, actorUserId: string, kind: AdminTaskKindKey, id: string, input: z.infer<typeof adminTaskMarkInput>) {
  const k: AdminTaskKind = adminTaskKinds[kind];
  const task = await openTask(db, kind, id);
  if (!task) throw conflict('TASK_CLOSED', '이미 처리되었거나 없는 업무입니다.', '목록을 새로 고쳐 주세요.');
  const [current] = await db.select().from(adminTaskMarks).where(and(eq(adminTaskMarks.kind, kind), eq(adminTaskMarks.targetId, id))).for('update');
  if (input.action === 'release') {
    if (!current) return { state: 'pending' as const };
    await db.delete(adminTaskMarks).where(and(eq(adminTaskMarks.kind, kind), eq(adminTaskMarks.targetId, id)));
    await audit(db, { actorUserId, orgId: task.orgId, action: 'task.released', targetType: kind, targetId: id, detail: { from: current.state } });
    return { state: 'pending' as const };
  }
  if (input.action === 'needs_changes') {
    if (!k.changes) throw badRequest('CHANGES_NOT_SUPPORTED', `${k.label}에는 보완 요청을 쓰지 않습니다.`);
    if (!task.orgId) throw badRequest('CHANGES_NOT_SUPPORTED', '보완 요청을 받을 신청 사업체가 없습니다.');
  }
  const state: AdminTaskMarkState = input.action === 'claim' ? 'in_review' : input.action === 'hold' ? 'on_hold' : 'needs_changes';
  const reason = 'reason' in input ? input.reason : null;
  const values = { kind, targetId: id, state, reason, assigneeUserId: actorUserId, orgId: state === 'needs_changes' ? task.orgId : null, updatedAt: new Date() };
  await db
    .insert(adminTaskMarks)
    .values(values)
    .onConflictDoUpdate({ target: [adminTaskMarks.kind, adminTaskMarks.targetId], set: { state, reason, assigneeUserId: actorUserId, orgId: values.orgId, updatedAt: values.updatedAt } });
  await audit(db, {
    actorUserId,
    orgId: task.orgId,
    action: `task.${state}`,
    targetType: kind,
    targetId: id,
    detail: { ...(reason ? { reason } : {}), ...(current && current.assigneeUserId !== actorUserId ? { tookOverFrom: current.assigneeUserId } : {}) },
  });
  if (state === 'needs_changes' && task.orgId) {
    await notify(db, {
      orgId: task.orgId,
      kind: 'review.needs_changes',
      audience: 'managers',
      message: `${k.label} 「${task.title}」에 운영자가 보완을 요청했습니다: ${reason}. My Home 의 '운영자 보완 요청'에서 보완했다고 알려 주세요.`,
      targetType: kind,
      targetId: id,
    });
  }
  return { state };
}

/** 내가 관리자로 있는 사업체(경영자·관리자, 승인 전 포함) */
async function managedOrgIds(db: DbOrTx, userId: string) {
  const rows = await db
    .select({ orgId: memberships.orgId })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.status, 'active'), inArray(memberships.role, ['owner', 'manager'])));
  return rows.map((r) => r.orgId);
}

export function registerAdminTaskRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  /** 한 업무 종류의 표시 목록(목록 화면이 행마다 상태를 붙인다) */
  app.get('/api/admin/tasks', async (request) => {
    const { kind } = z.object({ kind: kindParam }).parse(request.query);
    await requireAdminWork(ctx, request, adminTaskKinds[kind].work);
    return { items: await marksOf(db, [kind]) };
  });

  app.post('/api/admin/tasks/:kind/:id', async (request) => {
    const { kind, id } = targetParams.parse(request.params);
    const actor = await requireAdminWork(ctx, request, adminTaskKinds[kind].work);
    const input = adminTaskMarkInput.parse(request.body);
    return db.transaction(async (tx) => markAdminTask(tx, actor.userId, kind, id, input));
  });

  /** 한 업무의 상태 + 처리 이력(상세 서랍 '처리 이력' 탭) */
  app.get('/api/admin/tasks/:kind/:id/history', async (request) => {
    const { kind, id } = targetParams.parse(request.params);
    await requireAdminWork(ctx, request, adminTaskKinds[kind].work);
    const [mark] = await marksOf(db, [kind], id);
    return { mark: mark ?? null, items: await taskHistory(db, kind, id) };
  });

  /** 운영 홈 '내가 처리한 일'(최근 것부터) */
  app.get('/api/admin/history/mine', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'home.overview');
    const q = auditQuery.pick({ page: true, size: true }).parse(request.query);
    return searchAudit(db, { ...q, actor: actor.userId });
  });

  /** 감사 기록 조회(전체 관리자) */
  app.get('/api/admin/audit', async (request) => {
    await requireAdminWork(ctx, request, 'admin.audit');
    return searchAudit(db, auditQuery.parse(request.query));
  });

  /** 신청자: 내가 관리하는 사업체가 받은 보완 요청 */
  app.get('/api/me/review-requests', async (request) => {
    const actor = await requireActor(ctx, request);
    const orgIds = await managedOrgIds(db, actor.userId);
    if (orgIds.length === 0) return { items: [] };
    const rows = await db
      .select({ kind: adminTaskMarks.kind, targetId: adminTaskMarks.targetId, reason: adminTaskMarks.reason, orgId: adminTaskMarks.orgId, orgName: organizations.name, updatedAt: adminTaskMarks.updatedAt })
      .from(adminTaskMarks)
      .innerJoin(organizations, eq(organizations.id, adminTaskMarks.orgId))
      .where(and(eq(adminTaskMarks.state, 'needs_changes'), inArray(adminTaskMarks.orgId, orgIds)))
      .orderBy(desc(adminTaskMarks.updatedAt));
    const items = [];
    for (const r of rows) {
      const kind = r.kind as AdminTaskKindKey;
      const task = await openTask(db, kind, r.targetId);
      if (!task) continue;
      // 사업 참여 신청 보완: 신청 때 적은 사업체 정보를 함께 보여 고칠 수 있게 한다
      const profile =
        kind === 'organization'
          ? await db.query.organizations.findFirst({ where: eq(organizations.id, r.targetId), columns: { name: true, bizNo: true, ceoName: true, phone: true, address: true } })
          : undefined;
      items.push({ ...r, kind, kindLabel: adminTaskKinds[kind].label, title: task.title, ...(profile ? { profile } : {}) });
    }
    return { items };
  });

  /** 신청자: 보완했다고 알리기 → 다시 대기(운영자 할 일에 돌아간다) */
  app.post('/api/me/review-requests/:kind/:id/resubmit', async (request) => {
    const actor = await requireActor(ctx, request);
    const { kind, id } = targetParams.parse(request.params);
    const { note, profile } = reviewResubmitInput.parse(request.body);
    return db.transaction(async (tx) => {
      const [mark] = await tx.select().from(adminTaskMarks).where(and(eq(adminTaskMarks.kind, kind), eq(adminTaskMarks.targetId, id))).for('update');
      if (!mark || mark.state !== 'needs_changes' || !mark.orgId) throw notFound('보완 요청');
      if (!(await managedOrgIds(tx, actor.userId)).includes(mark.orgId)) throw forbidden('이 사업체의 경영자·관리자만 답할 수 있습니다.');
      // 사업 참여 신청이면 고친 사업체 정보를 반영한다(승인 대기 중인 그 사업체만). 값은 감사 기록에 넣지 않고 항목 이름만 남긴다
      const fields = kind === 'organization' && profile ? Object.keys(profile).filter((k) => profile[k as keyof typeof profile] !== undefined) : [];
      if (fields.length) {
        await tx.update(organizations).set({ ...profile, updatedAt: new Date() }).where(and(eq(organizations.id, id), eq(organizations.status, 'pending')));
      }
      await tx.delete(adminTaskMarks).where(and(eq(adminTaskMarks.kind, kind), eq(adminTaskMarks.targetId, id)));
      await audit(tx, { actorUserId: actor.userId, orgId: mark.orgId, action: 'task.resubmitted', targetType: kind, targetId: id, detail: fields.length ? { note, fields } : { note } });
      return { state: 'pending' as const };
    });
  });
}
