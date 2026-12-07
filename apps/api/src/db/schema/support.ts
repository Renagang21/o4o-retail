import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations } from './business.js';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/** 협동조합 공지: 참여(승인된) 매장에 보인다. 확인 표시를 받을 수 있다 */
export const cooperativeNotices = pgTable(
  'cooperative_notices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cooperativeOrgId: uuid('cooperative_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    requiresAck: boolean('requires_ack').notNull().default(false),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [index('coop_notices_coop_created_idx').on(t.cooperativeOrgId, t.createdAt)],
);

export const cooperativeNoticeAcks = pgTable(
  'cooperative_notice_acks',
  {
    noticeId: uuid('notice_id')
      .notNull()
      .references(() => cooperativeNotices.id, { onDelete: 'cascade' }),
    storeOrgId: uuid('store_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    ackBy: text('ack_by')
      .notNull()
      .references(() => user.id),
    ackAt: timestamp('ack_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.noticeId, t.storeOrgId] })],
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
