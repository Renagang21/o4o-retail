import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  uniqueIndex,
  pgEnum,
  pgTable,
  text,
  timestamp,

  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations } from './business.js';

/**
 * 단일 기본 SaaS 구독 (ADR-0001 2장).
 * - 기능 등급·기능별 과금은 없다. 가격 개정 이력만 둔다.
 * - 구독 상태는 사업 참여·구성원 권한과 별개다. 구독 상태로 업무 접근을 막는 정책은 대표자 결정 전까지 두지 않는다.
 */

export const subscriptionStatus = pgEnum('subscription_status', [
  'pending', // 결제수단 등록 전
  'active',
  'past_due', // 갱신 결제 실패
  'canceled', // 기간 종료 시 해지 예약
  'expired', // 이용기간 종료
]);

export const paymentStatus = pgEnum('payment_status', [
  'pending',
  'done',
  'failed',
  'canceled',
  'subsidized', // 지원사업이 부담한 기간 (실결제 없음)
  'partial_canceled', // 일부 환불(중도해지 일할 환불 등)
]);

/** 기본 상품 가격 개정 이력. 적용 시작 시각이 지난 것 중 가장 최근 값이 현재 가격이다. */
export const subscriptionPrices = pgTable(
  'subscription_prices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    amountWon: integer('amount_won').notNull(),
    effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull(),
    createdBy: text('created_by').references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('subscription_prices_amount_nonneg', sql`${t.amountWon} >= 0`)],
);

export const subscriptions = pgTable('subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** 매장 단위 구독. 협동조합 참여 수와 무관하게 매장당 하나 (ARCH 4장). */
  orgId: uuid('org_id')
    .notNull()
    .unique()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  status: subscriptionStatus('status').notNull().default('pending'),
  currentPeriodStart: timestamp('current_period_start', { withTimezone: true }),
  currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  /** 자동결제 사전 안내를 보낸 이용기간 종료 시각(같은 결제에 두 번 보내지 않음) */
  renewalNoticeFor: timestamp('renewal_notice_for', { withTimezone: true }),
  /** 토스 customerKey. 추측하기 어려운 무작위 값 */
  customerKey: text('customer_key').notNull().unique(),
  /** 빌링키는 암호화해서 저장한다 (BILLING_ENCRYPTION_KEY). */
  billingKeyEnc: text('billing_key_enc'),
  cardSummary: text('card_summary'),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  /**
   * 경영자가 마지막으로 동의(정기결제 동의 후 실제 결제 또는 인상 동의)한 월 이용료.
   * 다음 결제 금액이 이보다 크면(없으면 0으로 보아 무료→유료 전환 포함) 결제일 전 30일 안에 받은
   * 별도 동의가 있어야 결제한다(전자상거래법 제13조⑥, 시행령 제20조의2). 지원사업(0원) 결제는 바꾸지 않는다.
   */
  agreedAmountWon: integer('agreed_amount_won'),
  /** 인상·유료 전환 동의 요청을 보낸 결제 예정 시각(같은 결제에 두 번 보내지 않음) */
  priceConsentRequestedFor: timestamp('price_consent_requested_for', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 기간별 청구 원장. (구독, 기간 시작)이 유일해서 재실행해도 이중 청구되지 않는다.
 * 실패 후 재시도는 같은 행에서 attempt 를 올리고 새 orderId·멱등키를 쓴다.
 */
export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => subscriptions.id, { onDelete: 'cascade' }),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    orderId: text('order_id').notNull().unique(),
    attempt: integer('attempt').notNull().default(1),
    idempotencyKey: uuid('idempotency_key').notNull().defaultRandom(),
    amountWon: integer('amount_won').notNull(),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
    status: paymentStatus('status').notNull().default('pending'),
    paymentKey: text('payment_key').unique(),
    /** 토스 카드 영수증 주소(https://dashboard.tosspayments.com/... 만 보관) */
    receiptUrl: text('receipt_url'),
    failureCode: text('failure_code'),
    failureMessage: text('failure_message'),
    subsidyRecordId: uuid('subsidy_record_id').references(() => subsidyRecords.id),
    /** 환불(결제 취소)한 누계. 전액이면 status=canceled, 일부면 partial_canceled */
    refundedWon: integer('refunded_won').notNull().default(0),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('payments_subscription_period_uq').on(t.subscriptionId, t.periodStart),
    index('payments_org_created_idx').on(t.orgId, t.createdAt),
  ],
);

/**
 * 지원사업(예: 스마트상점) 비용부담 기간.
 * 이 기간에 시작하는 이용기간은 매장에 청구하지 않고 subsidized로 기록한다.
 * 세부 정산 방식은 공식 공고 확인 후 확정 (ARCH 4장).
 */
export const subsidyRecords = pgTable(
  'subsidy_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    programName: text('program_name').notNull(),
    startsOn: date('starts_on').notNull(),
    endsOn: date('ends_on').notNull(),
    note: text('note'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('subsidy_records_org_idx').on(t.orgId),
    check('subsidy_records_range', sql`${t.endsOn} >= ${t.startsOn}`),
  ],
);


export const refundStatus = pgEnum('refund_status', ['pending', 'done', 'failed']);

/**
 * 환불(토스 결제 취소) 요청 기록. 운영자가 고객센터 요청을 확인해 실행한다.
 * 응답을 받지 못하면 pending 으로 두고, 다시 실행하면 같은 Idempotency-Key 로 재시도한다(이중 환불 방지).
 */
export const paymentRefunds = pgTable(
  'payment_refunds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    amountWon: integer('amount_won').notNull(),
    /** full(전액) | prorated(잔여기간 일할) | custom(운영자 지정) */
    basis: text('basis').notNull(),
    reason: text('reason').notNull(),
    endSubscription: boolean('end_subscription').notNull().default(false),
    status: refundStatus('status').notNull().default('pending'),
    idempotencyKey: uuid('idempotency_key').notNull().defaultRandom(),
    failureCode: text('failure_code'),
    failureMessage: text('failure_message'),
    requestedBy: text('requested_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    index('payment_refunds_payment_idx').on(t.paymentId),
    // 한 결제에 진행 중(pending) 환불은 하나뿐
    uniqueIndex('payment_refunds_pending_uq').on(t.paymentId).where(sql`${t.status} = 'pending'`),
  ],
);

/**
 * 이용료 인상·유료 전환 동의 기록(쌓기만 한다). 같은 결제(chargeAt)에 여러 번 답하면 마지막 응답을 쓴다.
 * 동의는 그 결제 시각 전 30일 안에 받은 것만 인정한다.
 */
export const priceConsentDecision = pgEnum('price_consent_decision', ['accepted', 'rejected']);
export const subscriptionPriceConsents = pgTable(
  'subscription_price_consents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => subscriptions.id, { onDelete: 'cascade' }),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** 이 동의가 적용되는 결제 예정 시각(이용기간 시작) */
    chargeAt: timestamp('charge_at', { withTimezone: true }).notNull(),
    previousWon: integer('previous_won'),
    amountWon: integer('amount_won').notNull(),
    decision: priceConsentDecision('decision').notNull(),
    decidedBy: text('decided_by')
      .notNull()
      .references(() => user.id),
    ip: text('ip'),
    userAgent: text('user_agent'),
    decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('subscription_price_consents_sub_idx').on(t.subscriptionId, t.chargeAt)],
);
