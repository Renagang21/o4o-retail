import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';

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

/**
 * 운영자 알림 보낸 기록: key 는 'urgent'(작업 실패·늦음 묶음) 또는 'digest:YYYY-MM-DD'(하루 요약).
 * 같은 내용(signature)은 다시 보내지 않는다.
 */
export const opsAlertState = pgTable('ops_alert_state', {
  key: text('key').primaryKey(),
  signature: text('signature').notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 카카오톡 알림 연결(Retail 전용 PlayMCP 클라이언트, 본인 카카오 계정의 '나에게 보내기'). 운영자 알림과 회원 알림이 같은 연결을 쓴다
 * (표 이름은 처음 운영자용으로 만들 때 그대로). noticeCheckedAt: 회원 새 알림을 마지막으로 살핀 때(그 뒤 알림만 건수로 보낸다).
 * 토큰은 암호화해 둔다(사용자 ID 를 함께 묶어 다른 사람 행으로 옮겨도 풀리지 않는다).
 * problem: reconnect_required(갱신 실패) · disconnected. sentDay/sentCount 는 하루 발송 한도용.
 */
export const operatorKakaoConnections = pgTable('operator_kakao_connections', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  credentialCipher: text('credential_cipher'),
  problem: text('problem'),
  sentDay: text('sent_day'),
  sentCount: integer('sent_count').notNull().default(0),
  lastSentAt: timestamp('last_sent_at', { withTimezone: true }),
  lastError: text('last_error'),
  connectedAt: timestamp('connected_at', { withTimezone: true }),
  noticeCheckedAt: timestamp('notice_checked_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
