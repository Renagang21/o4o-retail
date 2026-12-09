import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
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
    /** @deprecated 2026-12-09 기능 제거. 이번 배포에서는 이전 판 코드와 함께 돌도록 남겨 두고 쓰지 않는다. 다음 배포 마이그레이션(0029)에서 삭제 — docs/operations/DB-CLEANUP-PLAN-V1.md */
    requiresAck: boolean('requires_ack').notNull().default(false),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [index('coop_notices_coop_created_idx').on(t.cooperativeOrgId, t.createdAt)],
);

/** @deprecated 2026-12-09 기능 제거. 이번 배포에서는 이전 판 코드와 함께 돌도록 남겨 두고 쓰지 않는다. 다음 배포 마이그레이션(0029)에서 삭제 — docs/operations/DB-CLEANUP-PLAN-V1.md */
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
