import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * 요청 제한 계수(여러 서버 인스턴스가 함께 센다).
 * key = 규칙 이름 + 접속자 IP 의 해시(원래 IP 는 저장하지 않음). 하루 지난 행은 정리 작업이 지운다.
 */
export const requestLimits = pgTable(
  'request_limits',
  {
    key: text('key').primaryKey(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull().defaultNow(),
    count: integer('count').notNull().default(1),
  },
  (t) => [index('request_limits_window_idx').on(t.windowStart)],
);

/**
 * 정기 작업 실행 기록(자동결제·메일·파일 정리 등). 작업이 멈추거나 실패하면 운영자 화면에 보인다.
 * detail 은 건수 요약만 담는다(개인정보 없음). 90일 지난 기록은 정리 작업이 지운다.
 */
export const jobRuns = pgTable(
  'job_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    job: text('job').notNull(),
    status: text('status').notNull().default('running'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    detail: jsonb('detail'),
    error: text('error'),
  },
  (t) => [
    index('job_runs_job_started_idx').on(t.job, t.startedAt),
    check('job_runs_status_ck', sql`${t.status} in ('running', 'ok', 'failed')`),
  ],
);

/** 마감 하루 전 알림을 한 번만 보내기 위한 기록(종류 + 대상 ID) */
export const reminderSends = pgTable(
  'reminder_sends',
  {
    kind: text('kind').notNull(),
    targetId: uuid('target_id').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.targetId] })],
);
