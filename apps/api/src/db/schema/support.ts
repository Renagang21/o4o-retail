import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations } from './business.js';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/** 협동조합 공지: 참여(승인된) 매장에 보인다. 확인 여부는 추적하지 않는다(2026-12-09) */
export const cooperativeNotices = pgTable(
  'cooperative_notices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cooperativeOrgId: uuid('cooperative_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [index('coop_notices_coop_created_idx').on(t.cooperativeOrgId, t.createdAt)],
);

/** 운영자 문의함 (이용 문의·개선 요청·오류 신고·탈퇴 요청) */
export const inquiries = pgTable(
  'inquiries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'set null' }),
    category: text('category').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    status: text('status').notNull().default('open'),
    answer: text('answer'),
    answeredBy: text('answered_by').references(() => user.id),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('inquiries_status_created_idx').on(t.status, t.createdAt),
    index('inquiries_user_idx').on(t.userId, t.createdAt),
    check('inquiries_category_ck', sql`${t.category} in ('question', 'improvement', 'error', 'withdrawal')`),
    check('inquiries_status_ck', sql`${t.status} in ('open', 'answered', 'closed')`),
  ],
);

/**
 * 로그인 전 공개 문의(도입·제휴). 운영자가 메일·전화로 답하고 처리 상태만 기록한다.
 * 개인정보(이름·연락처)가 있어 접수 1년 뒤 보존기간 정리에서 지운다.
 */
export const publicInquiries = pgTable(
  'public_inquiries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(),
    companyName: text('company_name').notNull(),
    contactName: text('contact_name').notNull(),
    email: text('email').notNull(),
    phone: text('phone'),
    message: text('message').notNull(),
    agreedAt: timestamp('agreed_at', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('open'),
    note: text('note'),
    handledBy: text('handled_by').references(() => user.id, { onDelete: 'set null' }),
    handledAt: timestamp('handled_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('public_inquiries_status_created_idx').on(t.status, t.createdAt),
    check('public_inquiries_kind_ck', sql`${t.kind} in ('store', 'supplier', 'cooperative', 'collaborator', 'homepage', 'partnership', 'other')`),
    check('public_inquiries_status_ck', sql`${t.status} in ('open', 'answered', 'closed')`),
  ],
);

/**
 * 소비자 → 매장 문의(모두의 AI 매장 서비스·PlayMCP). 묻고 답하는 한 쌍이 한 행이다.
 * 매장에는 소비자를 '고객'으로만 보이고 연락처는 받지 않는다(답변은 이 대화로만). 회원 탈퇴 때 지운다.
 * 보관: 답변(미답변이면 작성) 뒤 180일(retention.ts).
 */
export const storeMessages = pgTable(
  'store_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    reply: text('reply'),
    repliedBy: text('replied_by').references(() => user.id, { onDelete: 'set null' }),
    repliedAt: timestamp('replied_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('store_messages_org_idx').on(t.orgId, t.createdAt),
    index('store_messages_user_idx').on(t.userId, t.createdAt),
    check('store_messages_body_ck', sql`char_length(${t.body}) between 1 and 1000`),
    check('store_messages_reply_ck', sql`${t.reply} is null or char_length(${t.reply}) between 1 and 1000`),
  ],
);
