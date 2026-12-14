import { pcJobStatuses, pcRunStatuses, type PcProcedureStep } from '@o4o-retail/shared';
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations } from './business.js';

/*
 * 매장 PC 연결·업무자동화. 자격증명·연결 코드는 해시만 저장한다.
 */

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const pcDeviceStatus = pgEnum('pc_device_status', ['active', 'revoked']);
export const pcJobStatus = pgEnum('pc_job_status', pcJobStatuses);
export const pcRunStatus = pgEnum('pc_run_status', pcRunStatuses);

/** 연결한 PC. 연결한 사람(userId)의 사업체 구성원 자격이 끊기면 PC 도 쓸 수 없다 */
export const pcDevices = pgTable(
  'pc_devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    name: text('name').notNull(),
    platform: text('platform').notNull(),
    agentVersion: text('agent_version').notNull(),
    credentialHash: text('credential_hash').notNull(),
    status: pcDeviceStatus('status').notNull().default('active'),
    /** PC 쪽에서 사용자가 등록한 폴더 별칭·할 수 있는 업무 (heartbeat 로 알려 온다, 경로는 받지 않는다). 업무 프로그램은 등록하지 않는다 */
    capabilities: jsonb('capabilities').$type<{ folders: string[]; tasks: string[]; updateError?: { version: string; message: string; rolledBack: boolean | null; at: string } | null }>(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedBy: text('revoked_by').references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [index('pc_devices_org_idx').on(t.orgId)],
);

/** 일회용 연결 코드 (2분) */
export const pcPairingCodes = pgTable('pc_pairing_codes', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  userId: text('user_id')
    .notNull()
    .references(() => user.id),
  codeHash: text('code_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  deviceId: uuid('device_id').references(() => pcDevices.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

/** 사용자별 지정 PC (사업체마다 하나). 지정 PC 가 꺼져 있어도 다른 PC 로 넘기지 않는다 */
export const pcDesignations = pgTable(
  'pc_designations',
  {
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => pcDevices.id, { onDelete: 'cascade' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('pc_designations_uq').on(t.orgId, t.userId)],
);

/** 저장한 작업 절차 (작업 경험·순서 재사용). 단계는 정해진 업무 종류만 */
export const pcProcedures = pgTable(
  'pc_procedures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    steps: jsonb('steps').$type<PcProcedureStep[]>().notNull(),
    followUp: text('follow_up').notNull().default(''),
    useCount: integer('use_count').notNull().default(0),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    sourceJobId: uuid('source_job_id'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('pc_procedures_name_uq').on(t.orgId, t.name).where(sql`${t.archivedAt} is null`)],
);

/** 절차 실행 한 번. 단계 목록은 실행할 때의 사본(절차를 고쳐도 진행 중 실행은 바뀌지 않는다) */
export const pcProcedureRuns = pgTable(
  'pc_procedure_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    procedureId: uuid('procedure_id').references(() => pcProcedures.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => pcDevices.id, { onDelete: 'cascade' }),
    requestedBy: text('requested_by')
      .notNull()
      .references(() => user.id),
    channel: text('channel').notNull(),
    requestId: uuid('request_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    steps: jsonb('steps').$type<PcProcedureStep[]>().notNull(),
    risk: text('risk').notNull(),
    status: pcRunStatus('status').notNull(),
    currentStep: integer('current_step').notNull().default(0),
    confirmedBy: text('confirmed_by').references(() => user.id),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    error: jsonb('error').$type<{ code: string; message: string }>(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('pc_runs_request_uq').on(t.orgId, t.requestedBy, t.requestId),
    index('pc_runs_org_created_idx').on(t.orgId, t.createdAt),
    check('pc_runs_risk_ck', sql`${t.risk} in ('read', 'confirm')`),
  ],
);

export const pcJobs = pgTable(
  'pc_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => pcDevices.id, { onDelete: 'cascade' }),
    requestedBy: text('requested_by')
      .notNull()
      .references(() => user.id),
    /** web | ai(내장) | mcp(외부 AI) */
    channel: text('channel').notNull(),
    requestId: uuid('request_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    kind: text('kind').notNull(),
    input: jsonb('input').$type<Record<string, unknown>>().notNull(),
    risk: text('risk').notNull(),
    note: text('note').notNull().default(''),
    procedureId: uuid('procedure_id').references(() => pcProcedures.id, { onDelete: 'set null' }),
    runId: uuid('run_id').references(() => pcProcedureRuns.id, { onDelete: 'cascade' }),
    stepIndex: integer('step_index'),
    status: pcJobStatus('status').notNull(),
    confirmedBy: text('confirmed_by').references(() => user.id),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    result: jsonb('result'),
    error: jsonb('error').$type<{ code: string; message: string }>(),
    reviewedBy: text('reviewed_by').references(() => user.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('pc_jobs_request_uq').on(t.orgId, t.requestedBy, t.requestId),
    index('pc_jobs_device_status_idx').on(t.deviceId, t.status),
    index('pc_jobs_org_created_idx').on(t.orgId, t.createdAt),
    uniqueIndex('pc_jobs_run_step_uq').on(t.runId, t.stepIndex),
    check('pc_jobs_risk_ck', sql`${t.risk} in ('read', 'confirm')`),
  ],
);
