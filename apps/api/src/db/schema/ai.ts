import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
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
