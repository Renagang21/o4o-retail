import { CONTRACT_PURGE_DAYS, CONTRACT_REMINDER_DAYS, CONTRACT_RETURN_DAYS, legalRetention, type OrgKind } from '@o4o-retail/shared';
import { and, eq, inArray, isNotNull, isNull, lt, lte, ne } from 'drizzle-orm';
import { audit } from './audit.js';
import type { DbOrTx } from './db/client.js';
import { organizations, subscriptions } from './db/schema/index.js';
import { badRequest, conflict, notFound } from './http/errors.js';
import { notify } from './notify.js';
import { addDays, kstToday } from './policy.js';
import { kstDate } from './time.js';

/*
 * 이용계약 해지 (구독 해지와 다르다).
 * - 구독 해지(‘구독·결제’): 다음 자동결제만 멈춘다. 사업체와 자료는 그대로 남고 다시 결제하면 이어 쓴다.
 * - 계약 해지(‘계약·해지’): 경영자가 신청 → 계약 종료일까지 그대로 쓰며 자료를 내려받는다(자료 반환 기간)
 *   → 종료일 다음 날 사업체 종료 → 종료일 + 7일에 사진·첨부 파일 파기(정기 작업).
 *   법령상 보관 의무가 있는 기록은 그 기간 보관한 뒤 파기한다.
 * - 계약 종료일 = 신청일 + 30일과 이미 결제한 이용기간 마지막 날 중 늦은 날. 경영자는 종료일 전까지 철회할 수 있다.
 * - 약관 개정을 거절한 회원도 이 절차로 해지한다(약관 변경으로 접근을 막지 않는다).
 */

type Org = typeof organizations.$inferSelect;


/** 종류별로 내려받을 수 있는 자료 (화면에서 바로 받는 주소) */
export const exportsByKind: Record<OrgKind, { label: string; path: string }[]> = {
  store: [
    { label: '매장 상품 목록 (CSV)', path: '/api/org/listings/export' },
    { label: '사진 거래장 (CSV)', path: '/api/org/trade-documents/export' },
    { label: '발주 내역 (CSV)', path: '/api/org/orders/export' },
    { label: '콘텐츠 (CSV, 본문 포함)', path: '/api/org/contents/export' },
  ],
  supplier: [
    { label: '받은 발주 내역 (CSV)', path: '/api/org/supplier-orders/export' },
    { label: '공급 상품 (CSV)', path: '/api/org/offers/export' },
    { label: '콘텐츠 (CSV, 본문 포함)', path: '/api/org/contents/export' },
  ],
  cooperative: [
    { label: '참여 매장 (CSV)', path: '/api/org/cooperative-members/export' },
    { label: '조합 공지 (CSV)', path: '/api/org/cooperative-notices/export' },
  ],
};

/** 지금 신청하면 계약이 끝나는 날 */
export async function earliestEndOn(db: DbOrTx, org: Pick<Org, 'id' | 'kind'>, today: string) {
  let end = addDays(today, CONTRACT_RETURN_DAYS);
  if (org.kind === 'store') {
    const sub = await db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org.id) });
    if (sub?.currentPeriodEnd && ['active', 'canceled', 'past_due'].includes(sub.status)) {
      const paidTo = kstDate(sub.currentPeriodEnd);
      if (paidTo > end) end = paidTo;
    }
  }
  return end;
}

export async function contractView(db: DbOrTx, orgId: string, today: string) {
  const org = await db.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  if (!org) throw notFound('사업체');
  const sub = org.kind === 'store' ? await db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, orgId) }) : null;
  return {
    status: org.status,
    termination: org.contractEndsOn
      ? {
          requestedAt: org.terminationRequestedAt,
          reason: org.terminationReason,
          byOperator: org.terminationRequestedBy?.startsWith('admin:') ?? false,
          endsOn: org.contractEndsOn,
          purgeOn: org.dataPurgeOn,
        }
      : null,
    subscription: sub ? { status: sub.status, currentPeriodEnd: sub.currentPeriodEnd, cancelAtPeriodEnd: sub.cancelAtPeriodEnd } : null,
    earliestEndOn: await earliestEndOn(db, org, today),
    returnDays: CONTRACT_RETURN_DAYS,
    purgeDays: CONTRACT_PURGE_DAYS,
    exports: exportsByKind[org.kind],
    retention: legalRetention,
  };
}

/** 구독 자동결제를 멈춘다(계약 해지 신청·운영자 지정 때) */
async function stopRenewal(db: DbOrTx, orgId: string, now: Date) {
  await db
    .update(subscriptions)
    .set({ status: 'canceled', cancelAtPeriodEnd: true, updatedAt: now })
    .where(and(eq(subscriptions.orgId, orgId), eq(subscriptions.status, 'active')));
  // 결제 실패로 재시도 중인 구독은 결제되지 않은 기간이므로 바로 끝내 재시도를 멈춘다
  await db
    .update(subscriptions)
    .set({ status: 'expired', cancelAtPeriodEnd: false, updatedAt: now })
    .where(and(eq(subscriptions.orgId, orgId), eq(subscriptions.status, 'past_due')));
}

async function schedule(
  db: DbOrTx,
  org: Org,
  input: { endsOn: string; reason: string; requestedBy: string; actorUserId: string | null; byOperator: boolean },
  now: Date,
) {
  const purgeOn = addDays(input.endsOn, CONTRACT_PURGE_DAYS);
  await db
    .update(organizations)
    .set({
      terminationRequestedAt: now,
      terminationRequestedBy: input.requestedBy,
      terminationReason: input.reason || null,
      contractEndsOn: input.endsOn,
      dataPurgeOn: purgeOn,
      terminationRemindedAt: null,
      updatedAt: now,
    })
    .where(eq(organizations.id, org.id));
  await stopRenewal(db, org.id, now);
  await notify(db, {
    orgId: org.id,
    kind: 'contract.termination',
    audience: 'managers',
    message: `${input.byOperator ? '운영자가 ' : ''}이용계약 해지가 예정되었습니다. 계약 종료일 ${input.endsOn}까지 그대로 이용하며 자료를 내려받을 수 있습니다. 종료 뒤 ${purgeOn}에 사진·첨부 파일을 파기합니다.`,
    targetType: 'organization',
    targetId: org.id,
  });
  await audit(db, {
    actorUserId: input.actorUserId,
    orgId: org.id,
    action: input.byOperator ? 'contract.termination_scheduled' : 'contract.termination_requested',
    targetType: 'organization',
    targetId: org.id,
    detail: { endsOn: input.endsOn, purgeOn },
  });
  return { endsOn: input.endsOn, purgeOn };
}

/** 경영자의 해지 신청 */
export async function requestTermination(db: DbOrTx, org: Org, actorUserId: string, reason: string, today: string, now: Date) {
  if (org.contractEndsOn) throw conflict('TERMINATION_EXISTS', `이미 해지가 예정되어 있습니다(계약 종료일 ${org.contractEndsOn}).`);
  const endsOn = await earliestEndOn(db, org, today);
  return schedule(db, org, { endsOn, reason, requestedBy: actorUserId, actorUserId, byOperator: false }, now);
}

/** 운영자의 해지 지정(약관 위반 등). 종료일은 오늘 이후 */
export async function scheduleTerminationByAdmin(db: DbOrTx, orgId: string, actorUserId: string, input: { endsOn: string; reason: string }, today: string, now: Date) {
  const org = await db.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  if (!org) throw notFound('사업체');
  if (org.status === 'closed') throw conflict('INVALID_STATE', '이미 종료된 사업체입니다.');
  if (input.endsOn < today) throw badRequest('TERMINATION_DATE_PAST', '계약 종료일을 오늘 이후로 정하세요.');
  return schedule(db, org, { ...input, requestedBy: `admin:${actorUserId}`, actorUserId, byOperator: true }, now);
}

/** 해지 철회(종료일 전). 멈춘 자동결제는 ‘구독·결제’에서 다시 켠다 */
export async function cancelTermination(db: DbOrTx, orgId: string, actorUserId: string, today: string, now: Date, byOperator = false) {
  const org = await db.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  if (!org?.contractEndsOn) throw conflict('NO_TERMINATION', '예정된 해지가 없습니다.');
  if (org.status === 'closed' || org.contractEndsOn < today) throw conflict('TERMINATION_DONE', '이미 계약이 끝났습니다.');
  if (!byOperator && org.terminationRequestedBy?.startsWith('admin:')) {
    throw conflict('TERMINATION_BY_OPERATOR', '운영자가 지정한 해지는 철회할 수 없습니다.', '고객센터로 문의하세요.');
  }
  await db
    .update(organizations)
    .set({ terminationRequestedAt: null, terminationRequestedBy: null, terminationReason: null, contractEndsOn: null, dataPurgeOn: null, terminationRemindedAt: null, updatedAt: now })
    .where(eq(organizations.id, orgId));
  // 구독한 적이 없는 사업체(retailtok·공급자 등)에는 자동결제 안내를 붙이지 않는다
  const [sub] = await db.select({ id: subscriptions.id }).from(subscriptions).where(eq(subscriptions.orgId, orgId)).limit(1);
  const message = `예정된 이용계약 해지가 철회되었습니다.${sub ? ' ‘구독·결제’에서 자동결제를 다시 켜 주세요.' : ''}`;
  await notify(db, { orgId, kind: 'contract.termination', audience: 'managers', message, targetType: 'organization', targetId: orgId });
  await audit(db, { actorUserId, orgId, action: 'contract.termination_canceled', targetType: 'organization', targetId: orgId, detail: { byOperator } });
  return { canceled: true };
}

/**
 * 매일 실행(billing-renew 작업): 종료 7일 전 다시 알림, 종료일이 지난 사업체 종료.
 * 여러 번 실행해도 같은 일을 두 번 하지 않는다.
 */
export async function runContractTasks(db: DbOrTx, now = new Date()) {
  const today = kstToday(now);
  const result = { reminded: 0, closed: 0 };
  const remind = await db
    .select()
    .from(organizations)
    .where(and(isNotNull(organizations.contractEndsOn), lte(organizations.contractEndsOn, addDays(today, CONTRACT_REMINDER_DAYS)), isNull(organizations.terminationRemindedAt), ne(organizations.status, 'closed')));
  for (const org of remind) {
    if (org.contractEndsOn! < today) continue;
    await notify(db, {
      orgId: org.id,
      kind: 'contract.termination',
      audience: 'managers',
      message: `이용계약이 ${org.contractEndsOn}에 끝납니다. 그 전에 ‘계약·해지’ 화면에서 필요한 자료를 내려받아 주세요. ${org.dataPurgeOn}에 사진·첨부 파일을 파기합니다.`,
      targetType: 'organization',
      targetId: org.id,
    });
    await db.update(organizations).set({ terminationRemindedAt: now }).where(eq(organizations.id, org.id));
    result.reminded++;
  }
  const due = await db
    .select({ id: organizations.id, endsOn: organizations.contractEndsOn, purgeOn: organizations.dataPurgeOn })
    .from(organizations)
    .where(and(isNotNull(organizations.contractEndsOn), lt(organizations.contractEndsOn, today), inArray(organizations.status, ['pending', 'active', 'suspended'])));
  for (const org of due) {
    await db.update(organizations).set({ status: 'closed', closedAt: now, updatedAt: now }).where(eq(organizations.id, org.id));
    await db.update(subscriptions).set({ status: 'expired', cancelAtPeriodEnd: true, updatedAt: now }).where(eq(subscriptions.orgId, org.id));
    await audit(db, { actorUserId: null, orgId: org.id, action: 'contract.closed', targetType: 'organization', targetId: org.id, detail: { endsOn: org.endsOn, purgeOn: org.purgeOn } });
    result.closed++;
  }
  return result;
}

/** 운영자 즉시 종료(기존 ‘해지’ 버튼)도 파기 예정일을 정하고 자동결제를 끝낸다 */
export async function closeNow(db: DbOrTx, orgId: string, now: Date) {
  const today = kstToday(now);
  await db
    .update(organizations)
    .set({ contractEndsOn: today, dataPurgeOn: addDays(today, CONTRACT_PURGE_DAYS) })
    .where(and(eq(organizations.id, orgId), isNull(organizations.dataPurgeOn)));
  await db.update(subscriptions).set({ status: 'expired', cancelAtPeriodEnd: true, updatedAt: now }).where(eq(subscriptions.orgId, orgId));
}
