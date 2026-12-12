import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { oauthClient, user } from './auth.js';
import { organizations } from './business.js';

/* 내장 AI 설정·사용량·실행 기록. 대화 내용은 저장하지 않는다. */

export const aiSettings = pgTable('ai_settings', {
  id: integer('id').primaryKey().default(1),
  data: jsonb('data').notNull(),
  updatedBy: text('updated_by').references(() => user.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const aiUsageLogs = pgTable(
  'ai_usage_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    /** chat | stt | tts */
    kind: text('kind').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    /** 음성 초·글자 수 */
    units: integer('units').notNull().default(0),
    toolCalls: integer('tool_calls').notNull().default(0),
    /** 단가로 계산한 비용 (USD 백만분의 1). 단가 미설정이면 null */
    costMicroUsd: integer('cost_micro_usd'),
    ok: text('ok').notNull().default('ok'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ai_usage_logs_org_created_idx').on(t.orgId, t.createdAt), index('ai_usage_logs_created_idx').on(t.createdAt)],
);

/** 사용자가 확인한 AI 제안의 실행 기록 (같은 requestId 재전송은 같은 결과) */
export const aiActionLogs = pgTable(
  'ai_action_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    requestId: uuid('request_id').notNull(),
    tool: text('tool').notNull(),
    fingerprint: text('fingerprint').notNull(),
    result: jsonb('result'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('ai_action_logs_request_uq').on(t.orgId, t.userId, t.requestId), index('ai_action_logs_created_idx').on(t.createdAt)],
);

/**
 * 외부 AI(MCP)가 요청한 위험한 업무(예: 판매 매장 거래 종료)는 바로 실행하지 않고 여기에 쌓는다.
 * 요청한 회원이 Retail 화면(AI 연결)에서 확인하면 그때 같은 권한으로 실행한다. 24시간이 지나면 만료.
 */
export const aiPendingActions = pgTable(
  'ai_pending_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** 요청한 외부 AI 연결(mcp:클라이언트ID) */
    channel: text('channel').notNull(),
    tool: text('tool').notNull(),
    args: jsonb('args').notNull(),
    summary: text('summary').notNull(),
    status: text('status').notNull().default('pending'),
    result: jsonb('result'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (t) => [index('ai_pending_actions_user_idx').on(t.userId, t.status, t.createdAt)],
);

/**
 * 외부 AI 연결(OAuth 클라이언트)마다 최근 MCP 도구 호출 상태 한 줄. 호출마다 쌓지 않고 덮어쓴다(modules/ai-connections.ts).
 * 성공·실패와 정리된 오류 코드만 둔다. 질문·도구 입력·결과·토큰·IP·예외 원문은 저장하지 않는다.
 * 시각은 서버 시각. 토큰 발급·갱신 시각(oauth_refresh_token)과 따로 둔다.
 */
export const aiConnectionUsage = pgTable(
  'ai_connection_usage',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    lastCallAt: timestamp('last_call_at', { withTimezone: true }).notNull(),
    lastCallOk: boolean('last_call_ok').notNull(),
    /** 실패일 때만. 대문자 코드(형식이 다르면 OTHER) */
    lastErrorCode: text('last_error_code'),
    /** 실패 종류: request(입력·자료 상태, AI 가 고쳐 다시 부를 일)·access(권한·구독·동의 범위)·limit(요청 제한)·server(서버 오류) */
    lastErrorKind: text('last_error_kind'),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    lastFailureAt: timestamp('last_failure_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.clientId] }),
    index('ai_connection_usage_failure_idx').on(t.lastFailureAt),
    check('ai_connection_usage_kind_ck', sql`${t.lastErrorKind} is null or ${t.lastErrorKind} in ('request','access','limit','server')`),
    check('ai_connection_usage_code_ck', sql`${t.lastErrorCode} is null or ${t.lastErrorCode} ~ '^[A-Z][A-Z0-9_]{1,47}$'`),
  ],
);
