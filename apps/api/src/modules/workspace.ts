import { activityLabel, activityQuery, storePurposesInput, type StorePurpose, type WorkItemId } from '@o4o-retail/shared';
import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { subscriptionOffered, USABLE_STATUSES } from '../http/service-gate.js';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client.js';
import {
  auditLogs,
  consultRequests,
  storeMessages,
  contentAssets,
  cooperativeMemberships,
  cooperativeNotices,
  cooperativeProfiles,
  coopSupplyProposals,
  memberships,
  organizations,
  orders,
  pcDevices,
  pcJobs,
  storeSalesDaily,
  tradeDocuments,
  qrCodes,
  storeDataSettings,
  storeListings,
  storeSites,
  subscriptions,
  supplierOffers,
  recruitmentApplications,
  recruitments,
  user,
} from '../db/schema/index.js';
import { hasPermission, type Permission } from '../http/permissions.js';
import { requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { audit } from '../audit.js';
import { supplierSummary } from './ordering.js';
import { kstToday } from '../time.js';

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
  app.get('/api/org/onboarding', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.read');
    return onboardingSteps(db, scope);
  });
  /** 매장 이용 목적 고르기(첫 사용 안내를 목적별로). 경영자·관리자 */
  app.post('/api/org/onboarding/purposes', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.profile');
    if (scope.org.kind !== 'store') return onboardingSteps(db, scope);
    const { purposes } = storePurposesInput.parse(request.body);
    await db.update(organizations).set({ storePurposes: [...new Set(purposes)], updatedAt: new Date() }).where(eq(organizations.id, scope.org.id));
    await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'org.purposes', targetType: 'organization', targetId: scope.org.id, detail: { purposes } });
    return onboardingSteps(db, scope);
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
  tab: WorkItemId;
}

const count = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
const n = sql<number>`count(*)::int`;

export async function homeSignals(db: Db, scope: OrgScope): Promise<HomeSignal[]> {
  const { org, role } = scope;
  const can = (p: Permission) => hasPermission(org.kind, role, p);
  const out: HomeSignal[] = [];
  const push = (key: string, label: string, c: number, tab: WorkItemId) => {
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
  // 종류는 권한 표가 이미 담고 있다(can 이 그 종류에서만 참). 따로 종류를 검사하지 않는다
  if (can('orders.submit')) {
    push('orders.draft', '보내지 않은 발주 초안', await count(db.select({ n }).from(orders).where(and(eq(orders.storeOrgId, org.id), eq(orders.status, 'draft')))), 'orders');
  }
  // 받음 표시는 발주를 보내는 사람(경영자·관리자)이 한다. 보기만 하는 직원에게는 할 일로 띄우지 않는다
  if (can('orders.submit')) {
    push('orders.shipped', '출고되어 받음 확인할 발주', await count(db.select({ n }).from(orders).where(and(eq(orders.storeOrgId, org.id), eq(orders.status, 'shipped')))), 'orders');
  }
  if (can('ledger.read')) {
    push('ledger.draft', '확정하지 않은 거래명세서', await count(db.select({ n }).from(tradeDocuments).where(and(eq(tradeDocuments.orgId, org.id), eq(tradeDocuments.state, 'draft')))), 'ledger');
  }
  if (can('sales.read')) {
    // 판매 수집을 켰는데 3일 넘게 판매 자료가 들어오지 않았으면(POS 내보내기·PC 연결 확인)
    const [st] = await db
      .select({ enabled: storeDataSettings.enabled, last: sql<string | null>`(select max(${storeSalesDaily.day})::text from ${storeSalesDaily} where ${storeSalesDaily.orgId} = ${org.id})` })
      .from(storeDataSettings)
      .where(eq(storeDataSettings.orgId, org.id));
    const today = kstToday();
    const staleDays = st?.enabled && st.last ? Math.floor((Date.parse(today) - Date.parse(st.last)) / 86_400_000) : 0;
    if (staleDays > 3) out.push({ key: 'sales.stale', label: `판매 자료가 ${staleDays}일째 들어오지 않음`, count: staleDays, tab: 'sales' });
  }
  if (can('messages.read')) {
    push('messages.open', '답하지 않은 고객 문의', await count(db.select({ n }).from(storeMessages).where(and(eq(storeMessages.orgId, org.id), eq(storeMessages.status, 'open'), eq(storeMessages.lastAuthor, 'customer')))), 'customer-messages');
  }
  if (can('consult.handle')) {
    push('consult.open', '처리하지 않은 직원 호출', await count(db.select({ n }).from(consultRequests).where(and(eq(consultRequests.orgId, org.id), eq(consultRequests.status, 'open')))), 'channel-calls');
  }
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
  if (can('pc.use')) {
    push(
      'pc.review',
      'PC 에서 실제 실행 여부를 확인할 작업',
      // 목록·확인 처리와 같은 기준: 내가 요청한 작업만(남의 작업은 내 화면에 없고 처리할 수도 없다)
      await count(db.select({ n }).from(pcJobs).where(and(eq(pcJobs.orgId, org.id), eq(pcJobs.requestedBy, scope.actor.userId), eq(pcJobs.status, 'needs_review'), sql`${pcJobs.reviewedAt} is null`))),
      'pc',
    );
  }
  if (can('coop_proposals.decide')) {
    push(
      'coop.proposals',
      '공급 제안 결정 대기',
      await count(db.select({ n }).from(coopSupplyProposals).where(and(eq(coopSupplyProposals.cooperativeOrgId, org.id), eq(coopSupplyProposals.status, 'pending')))),
      'coop-proposals',
    );
  }
  if (can('cooperatives.decide')) {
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


export interface OnboardingStep {
  key: string;
  label: string;
  hint: string;
  /** 화면 탭 id */
  tab: WorkItemId;
  done: boolean;
  optional: boolean;
}

/**
 * 첫 사용 안내: 사업체 종류·역할별로 처음 해 둘 일과 해 두었는지. 지금 역할이 할 수 있는 일만 보인다.
 * 상태는 실제 자료로 판단하므로 따로 저장하지 않는다.
 */
export async function onboardingSteps(db: Db, scope: OrgScope): Promise<{ purposes: StorePurpose[] | null; steps: OnboardingStep[] }> {
  const { org, role } = scope;
  const [orgRow] = await db.select({ p: organizations.storePurposes }).from(organizations).where(eq(organizations.id, org.id));
  const purposes = org.kind === 'store' ? ((orgRow?.p ?? null) as StorePurpose[] | null) : null;
  /** 고른 목적의 단계만 필수. 목적을 아직 고르지 않았으면 기본 단계(사업체 정보·구독)만 필수 */
  const needs = (p: StorePurpose) => !!purposes?.includes(p);
  const can = (p: Permission) => hasPermission(org.kind, role, p);
  const exists = async (q: Promise<unknown[]>) => (await q).length > 0;
  const out: OnboardingStep[] = [];
  const step = async (p: Permission, s: Omit<OnboardingStep, 'done'>, done: () => Promise<boolean>) => {
    if (can(p)) out.push({ ...s, done: await done() });
  };
  const profileDone = async () => {
    const [o] = await db.select({ bizNo: organizations.bizNo, phone: organizations.phone, address: organizations.address }).from(organizations).where(eq(organizations.id, org.id));
    return Boolean(o?.bizNo && o.phone && o.address);
  };
  const profile: Omit<OnboardingStep, 'done'> = { key: 'profile', label: '사업체 정보 적기', hint: '사업자번호·연락처·주소. 발주 배송지·홈페이지 사업자 정보에 쓰입니다.', tab: 'profile', optional: false };
  const members: Omit<OnboardingStep, 'done'> = { key: 'members', label: '함께 일할 구성원 초대', hint: '관리자·직원을 초대하고, 경영자가 최종 승인합니다.', tab: 'members', optional: true };
  const hasMembers = () => exists(db.select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.orgId, org.id), ne(memberships.userId, scope.actor.userId))).limit(1));

  if (org.kind === 'store') {
    await step('org.profile', profile, profileDone);
    if (subscriptionOffered(db)) await step('billing.read', { key: 'billing', label: '구독 시작', hint: '매장은 구독 후 업무 기능을 씁니다.', tab: 'billing', optional: false }, () =>
      exists(db.select({ s: subscriptions.status }).from(subscriptions).where(and(eq(subscriptions.orgId, org.id), inArray(subscriptions.status, [...USABLE_STATUSES]))).limit(1)),
    );
    await step('listings.write', { key: 'listings', label: '취급상품 등록', hint: "POS·거래처 엑셀이 있으면 '엑셀로 추가'로 한 번에 등록합니다.", tab: 'excel', optional: !(needs('ordering') || needs('promotion') || needs('sales')) }, () =>
      exists(db.select({ id: storeListings.id }).from(storeListings).where(eq(storeListings.storeOrgId, org.id)).limit(1)),
    );
    await step('orders.submit', { key: 'order', label: '첫 발주 보내기', hint: '공급 상품을 골라 발주합니다. 종이 주문전표는 사진을 외부 AI 에 보여 주고 발주 초안을 만들게 할 수 있습니다.', tab: 'orders', optional: !needs('ordering') }, () =>
      exists(db.select({ id: orders.id }).from(orders).where(and(eq(orders.storeOrgId, org.id), ne(orders.status, 'draft'))).limit(1)),
    );
    await step('sales.settings', { key: 'sales', label: '판매·재고 수집 켜기', hint: 'POS 내보내기 파일로 판매 분석·발주 추천을 봅니다. 수집은 경영자가 켭니다.', tab: 'sales', optional: !needs('sales') }, () =>
      exists(db.select({ e: storeDataSettings.enabled }).from(storeDataSettings).where(and(eq(storeDataSettings.orgId, org.id), eq(storeDataSettings.enabled, true)))),
    );
    await step('ledger.write', { key: 'ledger', label: '거래명세서 사진으로 매입 정리', hint: '받은 거래명세서 사진을 외부 AI 로 읽어 초안을 만들고, 사진과 대조해 확정합니다.', tab: 'ledger', optional: !needs('ledger') }, () =>
      exists(db.select({ id: tradeDocuments.id }).from(tradeDocuments).where(eq(tradeDocuments.orgId, org.id)).limit(1)),
    );
    await step('channels.manage', { key: 'channels', label: 'QR 안내·홈페이지 만들기', hint: '상품 QR·매장 홈페이지·TV 화면으로 손님에게 상품을 알립니다.', tab: 'channels', optional: !needs('promotion') }, async () =>
      (await exists(db.select({ id: qrCodes.id }).from(qrCodes).where(eq(qrCodes.orgId, org.id)).limit(1))) ||
      exists(db.select({ o: storeSites.orgId }).from(storeSites).where(and(eq(storeSites.orgId, org.id), or(isNotNull(storeSites.publishedAt), eq(storeSites.enabled, true))))),
    );
    await step('cooperatives.apply', { key: 'coops', label: '협업체 찾아 참여하기', hint: '협동조합·상인회 등에 참여하면 공지와 협업체 공급 조건(이벤트 공급 포함)을 봅니다.', tab: 'coops', optional: !needs('coop') }, () =>
      exists(db.select({ s: cooperativeMemberships.status }).from(cooperativeMemberships).where(eq(cooperativeMemberships.storeOrgId, org.id)).limit(1)),
    );
    // 등록 기록만으로는 연결로 보지 않는다: 연결 프로그램이 한 번이라도 통신해야 한다(최근 통신 판정은 처음 시작하기에서)
    await step('pc.use', { key: 'pc', label: '매장 PC 연결', hint: '실제 업무를 하는 매장 PC 에서 연결합니다(휴대폰·다른 PC 로 보고 있다면 그 PC 에서 이 화면을 여세요). 연결하면 PC 의 엑셀 자료를 읽고, 이미 실행해 둔 업무 프로그램(POS·엑셀 등)에서 반복 작업을 맡깁니다.', tab: 'pc', optional: !needs('automation') }, () =>
      exists(db.select({ id: pcDevices.id }).from(pcDevices).where(and(eq(pcDevices.orgId, org.id), eq(pcDevices.status, 'active'), isNotNull(pcDevices.lastSeenAt))).limit(1)),
    );
    await step('members.invite', members, hasMembers);
  } else if (org.kind === 'supplier') {
    await step('org.profile', profile, profileDone);
    await step('offers.write', { key: 'offers', label: '공급 상품 등록', hint: '상품 엑셀로 공급가·재고를 한 번에 올립니다. 운영자 검수 후 매장에 보입니다.', tab: 'offers', optional: false }, () =>
      exists(db.select({ id: supplierOffers.id }).from(supplierOffers).where(eq(supplierOffers.supplierOrgId, org.id)).limit(1)),
    );
    await step('content.write', { key: 'contents', label: '상품 이미지·소개 자료 올리기', hint: '이미지 사용 권리를 확인·동의하면 취급 매장이 홍보에 씁니다.', tab: 'supplier-contents', optional: true }, () =>
      exists(db.select({ id: contentAssets.id }).from(contentAssets).where(eq(contentAssets.orgId, org.id)).limit(1)),
    );
    await step('supply_proposals.manage', { key: 'coop-proposals', label: '협동조합에 공급 조건 제안', hint: '조합 운영진이 승인하면 참여 매장에 조합 공급 조건으로 보입니다.', tab: 'supply-proposals', optional: true }, () =>
      exists(db.select({ id: coopSupplyProposals.id }).from(coopSupplyProposals).where(eq(coopSupplyProposals.supplierOrgId, org.id)).limit(1)),
    );
    await step('members.invite', members, hasMembers);
  } else {
    await step('org.profile', profile, profileDone);
    await step('coop.profile', { key: 'coop-profile', label: '조합 소개·가입기준 공개', hint: '매장과 공급자가 조합을 찾고 신청합니다.', tab: 'coop-profile', optional: false }, () =>
      exists(db.select({ o: cooperativeProfiles.orgId }).from(cooperativeProfiles).where(eq(cooperativeProfiles.orgId, org.id))),
    );
    await step('cooperatives.decide', { key: 'coop-members', label: '참여 매장 승인', hint: '가입 신청한 매장을 승인합니다. 신청이 오기 전에는 조합 소개·가입기준을 공개해 매장이 찾게 하세요.', tab: 'coop-members', optional: false }, () =>
      exists(db.select({ s: cooperativeMemberships.status }).from(cooperativeMemberships).where(and(eq(cooperativeMemberships.cooperativeOrgId, org.id), eq(cooperativeMemberships.status, 'approved'))).limit(1)),
    );
    await step('coop_notices.manage', { key: 'coop-notices', label: '첫 공지 올리기', hint: '참여 매장 전원에게 알립니다.', tab: 'coop-notices', optional: true }, () =>
      exists(db.select({ id: cooperativeNotices.id }).from(cooperativeNotices).where(eq(cooperativeNotices.cooperativeOrgId, org.id)).limit(1)),
    );
    await step('members.invite', members, hasMembers);
  }
  return { purposes, steps: out };
}
