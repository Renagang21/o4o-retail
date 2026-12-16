import { sql } from 'drizzle-orm';
import { check, date, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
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
 * 소비자 ↔ 매장 문의 대화방(모두의 AI 매장 서비스·PlayMCP). 한 행이 대화방 하나, 글은 store_message_entries.
 * - 종류: 일반 문의(question) · 상품 구비 요청(stock_request, 상품명) · 방문 구매 예약(visit_purchase, 상품·수량·방문일).
 * - 방문 구매 예약은 주문·결제가 아니다. 결제는 매장 방문 때 매장이 한다(O4O 는 대금을 받지 않는다).
 *   예약 상태: requested(접수) → confirmed(매장 확인) → completed(방문 구매 완료) · cancelled(취소·거절).
 * - 매장에는 소비자를 '고객'으로만 보이고 연락처는 받지 않는다(답변은 이 대화로만). 회원 탈퇴 때 지운다.
 * - last_author 가 customer 이고 열려 있으면 매장이 답할 차례. 매장이 '처리 완료'로 닫고, 고객이 다시 쓰면 열린다.
 * - 보관: 마지막 글 뒤 180일(retention.ts).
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
    /** 첫 글(목록 제목으로 쓴다). 전체 글은 store_message_entries */
    body: text('body').notNull(),
    kind: text('kind').notNull().default('question'),
    productName: text('product_name'),
    /** 방문 구매 예약 상품(이름·수량, 1~10개) */
    items: jsonb('items').$type<{ name: string; quantity: number }[]>(),
    visitDate: date('visit_date', { mode: 'string' }),
    reservation: text('reservation'),
    status: text('status').notNull().default('open'),
    lastAuthor: text('last_author').notNull().default('customer'),
    lastAt: timestamp('last_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    index('store_messages_org_idx').on(t.orgId, t.lastAt),
    index('store_messages_user_idx').on(t.userId, t.lastAt),
    check('store_messages_body_ck', sql`char_length(${t.body}) between 1 and 1000`),
    check('store_messages_kind_ck', sql`${t.kind} in ('question', 'stock_request', 'visit_purchase')`),
    check('store_messages_reservation_ck', sql`${t.reservation} is null or ${t.reservation} in ('requested', 'confirmed', 'completed', 'cancelled')`),
    check('store_messages_visit_ck', sql`(${t.kind} = 'visit_purchase') = (${t.reservation} is not null and ${t.items} is not null and ${t.visitDate} is not null)`),
    check('store_messages_product_ck', sql`${t.productName} is null or char_length(${t.productName}) between 1 and 100`),
    check('store_messages_status_ck', sql`${t.status} in ('open', 'closed')`),
    check('store_messages_last_author_ck', sql`${t.lastAuthor} in ('customer', 'store')`),
  ],
);

/** 문의 대화방의 글(고객·매장). 매장 글은 쓴 구성원을 남기되 고객에게는 '매장'으로만 보인다 */
export const storeMessageEntries = pgTable(
  'store_message_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => storeMessages.id, { onDelete: 'cascade' }),
    author: text('author').notNull(),
    authorUserId: text('author_user_id').references(() => user.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('store_message_entries_message_idx').on(t.messageId, t.createdAt),
    index('store_message_entries_author_idx').on(t.authorUserId, t.createdAt),
    check('store_message_entries_author_ck', sql`${t.author} in ('customer', 'store')`),
    check('store_message_entries_body_ck', sql`char_length(${t.body}) between 1 and 1000`),
  ],
);
