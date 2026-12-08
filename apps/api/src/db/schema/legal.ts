import { policyAudiences, policyChangeTypes, policyKinds } from '@o4o-retail/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, date, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';

export const policyKind = pgEnum('policy_kind', policyKinds);
/** archived 는 이전 방식(게시하면 앞 판을 보관)으로 남은 값. 지금은 published + effective_to 로 적용 종료를 나타낸다 */
export const policyStatus = pgEnum('policy_status', ['draft', 'published', 'archived', 'withdrawn']);
export const policyAudience = pgEnum('policy_audience', policyAudiences);
export const policyChangeType = pgEnum('policy_change_type', policyChangeTypes);

/**
 * 약관 판. 게시한 판은 고치거나 지우지 않는다(DB 트리거로도 막는다). 바꿀 때는 새 판을 만든다.
 * 적용 범위는 (종류, 적용 대상). effective_to 는 다음 판 시행일 전날(다음 판을 게시할 때 정해진다).
 */
export const policyDocuments = pgTable(
  'policy_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: policyKind('kind').notNull(),
    audience: policyAudience('audience').notNull().default('all'),
    version: integer('version').notNull(),
    title: text('title').notNull(),
    content: text('content').notNull(),
    contentHash: text('content_hash').notNull(),
    effectiveDate: date('effective_date').notNull(),
    /** 적용 종료일(포함). 비어 있으면 다음 판이 없다 */
    effectiveTo: date('effective_to'),
    changeType: policyChangeType('change_type').notNull().default('initial'),
    changeReason: text('change_reason').notNull().default(''),
    /** 운영자가 쓴 신구 대조 설명 */
    comparison: text('comparison').notNull().default(''),
    /** 이전 방식 값(쓰지 않음). 개정은 접근을 막지 않는다 */
    requiresReacceptance: boolean('requires_reacceptance').notNull().default(false),
    status: policyStatus('status').notNull().default('draft'),
    /** 게시 = 공지 시작 시각 */
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedBy: text('published_by').references(() => user.id),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('policy_documents_scope_version_uq').on(t.kind, t.audience, t.version),
    // 범위마다 끝이 열린(다음 판이 없는) 게시 판은 하나뿐이다
    uniqueIndex('policy_documents_open_uq').on(t.kind, t.audience).where(sql`${t.status} = 'published' and ${t.effectiveTo} is null`),
    check('policy_documents_period_ck', sql`${t.effectiveTo} is null or ${t.effectiveTo} >= ${t.effectiveDate}`),
  ],
);

/**
 * 회원 응답 기록(동의·거절). 지우거나 고치지 않고 새 행으로 쌓는다(마지막 행이 현재 응답).
 * method: signup(가입) · notice(변경 안내에 응답) · participation(사업 참여 신청)
 */
export const policyAcceptances = pgTable(
  'policy_acceptances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** 회원을 지우지 않는다(탈퇴는 익명화). 동의 증빙이 함께 사라지지 않게 연쇄 삭제하지 않는다 */
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    documentId: uuid('document_id')
      .notNull()
      .references(() => policyDocuments.id),
    kind: policyKind('kind').notNull(),
    audience: policyAudience('audience').notNull().default('all'),
    version: integer('version').notNull(),
    contentHash: text('content_hash').notNull(),
    decision: text('decision').notNull().default('accepted'),
    method: text('method').notNull().default('signup'),
    orgId: uuid('org_id'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    /** 응답 시각 */
    acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('policy_acceptances_doc_user_idx').on(t.documentId, t.userId, t.acceptedAt),
    index('policy_acceptances_user_idx').on(t.userId, t.kind),
    check('policy_acceptances_decision_ck', sql`${t.decision} in ('accepted', 'rejected')`),
  ],
);

/** 개별 통지 기록: 개정 판을 게시할 때 적용 대상 회원에게 알린 내역 */
export const policyNotices = pgTable(
  'policy_notices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => policyDocuments.id),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    /** 메일 대기열에 넣었는지(메일이 꺼져 있으면 화면 안내만) */
    emailQueued: boolean('email_queued').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('policy_notices_uq').on(t.documentId, t.userId)],
);

/** 하단 사업자 정보 (한 줄) */
export const legalProfile = pgTable('legal_profile', {
  id: integer('id').primaryKey().default(1),
  data: jsonb('data').$type<Record<string, string>>().notNull(),
  updatedBy: text('updated_by').references(() => user.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 탈퇴 회원의 법정 보존 정보(분리 보관). 회원 행은 익명화하고 원래 연락처는 여기에만 남긴다.
 * 운영자만 조회(감사 기록), retain_until 이 지나면 보존기간 정리 작업이 지운다.
 */
export const withdrawnAccounts = pgTable('withdrawn_accounts', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id),
  email: text('email').notNull(),
  name: text('name').notNull(),
  reason: text('reason').notNull().default(''),
  /** self | admin:<운영자 id> */
  processedBy: text('processed_by').notNull(),
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }).notNull().defaultNow(),
  /** 이 날 이후 파기(계약·동의 기록 5년) */
  retainUntil: date('retain_until').notNull(),
});
