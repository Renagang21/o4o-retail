import { activityLabel, activityQuery } from '@o4o-retail/shared';
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client.js';
import {
  auditLogs,
  consultRequests,
  cooperativeMemberships,
  memberships,
  orders,
  recruitmentApplications,
  recruitments,
  user,
} from '../db/schema/index.js';
import { hasPermission, type Permission } from '../http/permissions.js';
import { requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { supplierSummary } from './ordering.js';

/**
 * 사업체 첫 화면 ‘처리할 일’ 신호와 경영자용 활동 기록.
 * 신호는 지금 역할이 처리할 수 있는 것만 센다(권한 표와 같은 기준).
 */
export function workspaceRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;
  app.get('/api/org/home', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.read');
    return { signals: await homeSignals(db, scope) };
  });
  app.get('/api/org/activity', async (request) => {
    const scope = await requireOrg(ctx, request, 'activity.read');
    return listActivity(db, scope, activityQuery.parse(request.query));
  });
}

export interface HomeSignal {
  key: string;
  label: string;
  count: number;
  /** 화면 탭 id */
  tab: string;
}

const count = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
const n = sql<number>`count(*)::int`;

export async function homeSignals(db: Db, scope: OrgScope): Promise<HomeSignal[]> {
  const { org, role } = scope;
  const can = (p: Permission) => hasPermission(org.kind, role, p);
  const out: HomeSignal[] = [];
  const push = (key: string, label: string, c: number, tab: string) => {
    if (c > 0) out.push({ key, label, count: c, tab });
  };

  if (can('members.approve')) {
    push(
      'members.pending',
      '승인을 기다리는 구성원',
      await count(db.select({ n }).from(memberships).where(and(eq(memberships.orgId, org.id), eq(memberships.status, 'pending_approval')))),
      'members',
    );
  }
  if (org.kind === 'store') {
    if (can('orders.submit')) {
      push('orders.draft', '보내지 않은 발주 초안', await count(db.select({ n }).from(orders).where(and(eq(orders.storeOrgId, org.id), eq(orders.status, 'draft')))), 'orders');
    }
    if (can('orders.read')) {
      push('orders.shipped', '출고되어 받음 확인할 발주', await count(db.select({ n }).from(orders).where(and(eq(orders.storeOrgId, org.id), eq(orders.status, 'shipped')))), 'orders');
    }
    if (can('consult.handle')) {
      push('consult.open', '처리하지 않은 매장 상담 요청', await count(db.select({ n }).from(consultRequests).where(and(eq(consultRequests.orgId, org.id), eq(consultRequests.status, 'open')))), 'channels');
    }
  }
  if (org.kind === 'supplier') {
    if (can('supplier_orders.read')) {
      const s = await supplierSummary(db, scope);
      push('supplier.toAccept', '접수할 발주', s.toAccept, 'supplier-orders');
      push('supplier.toShip', '출고할 발주', s.toShip, 'supplier-orders');
      push('supplier.lowStock', '재고 적음·품절 공급 상품', s.lowStock + s.outOfStock, 'offers');
    }
    if (can('recruitments.manage')) {
      push(
        'recruitment.pending',
        '판매 매장 신청 결정 대기',
        await count(
          db
            .select({ n })
            .from(recruitmentApplications)
            .innerJoin(recruitments, eq(recruitments.id, recruitmentApplications.recruitmentId))
            .where(and(eq(recruitments.supplierOrgId, org.id), eq(recruitmentApplications.status, 'pending'))),
        ),
        'supplier-recruitments',
      );
    }
  }
  if (org.kind === 'cooperative' && can('cooperatives.decide')) {
    push(
      'coop.applied',
      '참여 신청 결정 대기',
      await count(db.select({ n }).from(cooperativeMemberships).where(and(eq(cooperativeMemberships.cooperativeOrgId, org.id), eq(cooperativeMemberships.status, 'applied')))),
      'coop-members',
    );
  }
  return out;
}

/** 경영자: 사업체에서 누가 무엇을 했는지(감사 기록). 세부 내용(detail)은 보이지 않는다 */
export async function listActivity(db: Db, scope: OrgScope, q: { before?: string; limit: number }) {
  const rows = await db
    .select({
      id: auditLogs.id,
      at: auditLogs.createdAt,
      action: auditLogs.action,
      targetType: auditLogs.targetType,
      targetId: auditLogs.targetId,
      actorName: user.name,
    })
    .from(auditLogs)
    .leftJoin(user, eq(user.id, auditLogs.actorUserId))
    .where(and(eq(auditLogs.orgId, scope.org.id), q.before ? lt(auditLogs.createdAt, new Date(q.before)) : undefined))
    .orderBy(desc(auditLogs.createdAt))
    .limit(q.limit);
  return rows.map((r) => ({ ...r, actorName: r.actorName ?? '(탈퇴했거나 시스템)', label: activityLabel(r.action) }));
}

