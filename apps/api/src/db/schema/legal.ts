import { policyKinds } from '@o4o-retail/shared';
import { sql } from 'drizzle-orm';
import { boolean, date, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';

export const policyKind = pgEnum('policy_kind', policyKinds);
export const policyStatus = pgEnum('policy_status', ['draft', 'published', 'archived']);

/** 이용약관·개인정보처리방침 판. 게시한 판은 고치지 않는다(새 판으로 바꾼다). */
export const policyDocuments = pgTable(
  'policy_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: policyKind('kind').notNull(),
    version: integer('version').notNull(),
    title: text('title').notNull(),
    content: text('content').notNull(),
    contentHash: text('content_hash').notNull(),
    effectiveDate: date('effective_date').notNull(),
    changeReason: text('change_reason').notNull().default(''),
    requiresReacceptance: boolean('requires_reacceptance').notNull().default(false),
    status: policyStatus('status').notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('policy_documents_version_uq').on(t.kind, t.version),
    // 게시 중인 판은 종류마다 하나
    uniqueIndex('policy_documents_published_uq').on(t.kind).where(sql`${t.status} = 'published'`),
  ],
);

/** 사용자 동의 기록: 어느 판의 어떤 내용(해시)에 언제 동의했는지 */
export const policyAcceptances = pgTable(
  'policy_acceptances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => policyDocuments.id),
    kind: policyKind('kind').notNull(),
    version: integer('version').notNull(),
    contentHash: text('content_hash').notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('policy_acceptances_uq').on(t.userId, t.documentId), index('policy_acceptances_user_idx').on(t.userId, t.kind)],
);

/** 하단 사업자 정보 (한 줄) */
export const legalProfile = pgTable('legal_profile', {
  id: integer('id').primaryKey().default(1),
  data: jsonb('data').$type<Record<string, string>>().notNull(),
  updatedBy: text('updated_by').references(() => user.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
