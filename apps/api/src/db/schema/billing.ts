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
    failureCode: text('failure_code'),
    failureMessage: text('failure_message'),
    subsidyRecordId: uuid('subsidy_record_id').references(() => subsidyRecords.id),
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

