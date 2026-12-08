import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations } from './business.js';

/**
 * 메일 발송 기록·대기열.
 * - 업무 알림 메일(kind 'notice'): 업무 처리와 같은 트랜잭션에서 'pending' 으로 쌓고, 발송 작업이 보낸다.
 * - 인증·비밀번호 찾기·초대 메일(kind 'auth.*', 'invite'): 바로 보내고 결과만 남긴다. 본문(토큰 포함)은 저장하지 않는다.
 */
export const mailOutbox = pgTable(
  'mail_outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(),
    toEmail: text('to_email').notNull(),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'set null' }),
    subject: text('subject').notNull(),
    bodyText: text('body_text'),
    bodyHtml: text('body_html'),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [
    index('mail_outbox_pending_idx').on(t.status, t.nextAttemptAt),
    index('mail_outbox_created_idx').on(t.createdAt),
    check('mail_outbox_status_ck', sql`${t.status} in ('pending', 'sent', 'failed', 'skipped')`),
  ],
);

/** 사용자별 메일 수신 설정. 행이 없으면 업무 알림 메일을 받는다 */
export const userMailPrefs = pgTable('user_mail_prefs', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  notifyEmail: boolean('notify_email').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
