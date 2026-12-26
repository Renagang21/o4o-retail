import {
  createPcJobInput,
  fillPcDates,
  pairPcInput,
  parsePcTaskInput,
  pcJobResultInput,
  pcSourceStale,
  pcTasks,
  PC_RUN_RESUME_MS,
  resumePcRunInput,
  runPcProcedureInput,
  savePcProcedureInput,
  type CreatePcJobInput,
  type PcProcedureStep,
  type PcTaskKind,
} from '@o4o-retail/shared';
import { and, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { pcVirtualOnly, realPcBlocked } from '../review-virtual-pc.js';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import { memberships, organizations, pcDesignations, pcDevices, pcJobs, pcPairingCodes, pcProcedureRuns, pcProcedures } from '../db/schema/index.js';
import { requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../http/errors.js';
import { hasPermission } from '../http/permissions.js';

/*
 * 매장 PC 연결·업무자동화 (약국 O4O local-agent 계승).
 * - 연결: 화면에서 일회용 코드(2분) → PC 연결 프로그램이 코드로 PC 자격증명을 받는다. 자격증명은 해시만 저장.
 * - PC 자격증명은 사람 로그인과 별개다. 그래도 매 호출 "연결한 사람이 아직 그 사업체의 구성원인지·사업체가 이용 중인지·
 *   PC 가 해제되지 않았는지"를 확인하므로 해제·권한 변경이 바로 반영된다.
 * - 업무는 정해진 종류만(shared/pc.ts). 위험 업무는 사람이 화면에서 확인해야 대기열에 들어간다.
 * - 실행 임대(lease) 120초. 끊긴 읽기 업무는 3번까지 다시 대기열로, 위험 업무는 needs_review 로 두고 다시 돌리지 않는다.
 * - 화면·내장 AI·외부 AI 가 같은 함수(createPcJob 등)를 쓴다. 확인(confirmPcJob·confirmPcRun·resumePcRun)은 화면 경로에서만 부른다.
 * - 절차 실행(run): 위험 단계가 있으면 실행 전체를 사람이 한 번 확인한다. 단계는 앞 단계가 완료되면 다음 단계를 대기열에 넣고,
 *   실패·취소·확인 필요가 되면 거기서 멈춘다(다음 단계로 넘어가지 않는다).
 *   멈춘 실행은 사람이 화면에서 '이 단계 다시'(같은 단계 업무를 다시 대기열에) 또는 '다음 단계부터'(사람이 PC 에서 그 단계를
 *   직접 끝냈다고 확인)로 이어 간다. 하루가 지난 실행은 처음부터 다시 실행한다(날짜 자리 표시가 그날 기준이라서).
 */

export const PC_PAIRING_TTL_MS = 2 * 60_000;
export const PC_LEASE_MS = 120_000;
export const PC_ONLINE_MS = 45_000;
const PC_ACTIVE_JOBS_MAX = 100;
const PC_JOBS_PER_DAY_MAX = 300;
const PC_RESULT_BYTES_MAX = 256 * 1024;
const READ_RETRIES = 3;
/** 사람 확인을 기다리거나 PC 를 기다리는 업무·절차는 하루 지나면 취소한다(오래된 위험 업무가 나중에 실행되지 않게) */
const PC_PENDING_MS = 24 * 3600_000;
const PC_EXPIRED_ERROR = { code: 'PC_EXPIRED', message: '하루 안에 실행되지 않아 취소했습니다. 필요하면 다시 요청하세요.' };

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const fingerprint = (v: unknown) => sha(JSON.stringify(v));
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const online = (d: { lastSeenAt: Date | null }, now = Date.now()) => !!d.lastSeenAt && now - d.lastSeenAt.getTime() < PC_ONLINE_MS;

function deviceView(d: typeof pcDevices.$inferSelect, designatedId: string | null, actorId: string) {
  return {
    id: d.id,
    name: d.name,
    platform: d.platform,
    agentVersion: d.agentVersion,
    status: d.status,
    online: d.status === 'active' && online(d),
    lastSeenAt: d.lastSeenAt,
    mine: d.userId === actorId,
    designated: d.id === designatedId,
    folders: d.capabilities?.folders ?? [],
    updateError: d.capabilities?.updateError ?? null,
    createdAt: d.createdAt,
  };
}

function jobView(j: typeof pcJobs.$inferSelect, deviceName?: string) {
  const task = pcTasks[j.kind as PcTaskKind];
  return {
    id: j.id,
    kind: j.kind,
    label: task?.label ?? j.kind,
    risk: j.risk,
    input: j.input,
    note: j.note,
    status: j.status,
    channel: j.channel,
    deviceId: j.deviceId,
    deviceName,
    procedureId: j.procedureId,
    runId: j.runId,
    stepIndex: j.stepIndex,
    attempts: j.attempts,
    confirmedAt: j.confirmedAt,
    startedAt: j.startedAt,
    finishedAt: j.finishedAt,
    reviewedAt: j.reviewedAt,
    result: j.result,
    error: j.error,
    createdAt: j.createdAt,
    nextAction:
      j.status === 'waiting_for_user'
        ? '사용자가 O4O 화면(매장 PC 메뉴)에서 내용을 확인하고 실행을 눌러야 합니다.'
        : j.status === 'needs_review'
          ? '실행 중 PC 연결이 끊겼습니다. PC 에서 실제로 실행됐는지 확인한 뒤 화면에서 "확인함"을 누르세요. 자동으로 다시 실행하지 않습니다.'
          : j.status === 'queued' || j.status === 'running'
            ? 'PC 가 켜져 있고 연결 프로그램이 실행 중이면 곧 처리됩니다. get_pc_task 로 상태를 다시 확인하세요.'
            : undefined,
  };
}

/**
 * 임대가 끝난 실행 중 업무를 정리한다. 조회 경로에서는 부르지 않는다(읽기 도구가 상태를 바꾸지 않게, R1-4):
 * PC 연결 프로그램의 폴링(그 PC)과 정기 작업(pc-leases, 10분마다 전체)에서만 부른다.
 */
async function recoverLeases(db: DbOrTx, where: { orgId?: string; deviceId?: string }) {
  const now = new Date();
  const scopeCond = where.deviceId ? eq(pcJobs.deviceId, where.deviceId) : where.orgId ? eq(pcJobs.orgId, where.orgId) : undefined;
  const expired = and(scopeCond, eq(pcJobs.status, 'running'), lt(pcJobs.leaseUntil, now));
  await db
    .update(pcJobs)
    .set({ status: 'queued', leaseUntil: null })
    .where(and(expired, eq(pcJobs.risk, 'read'), lt(pcJobs.attempts, READ_RETRIES)));
  await db
    .update(pcJobs)
    .set({ status: 'failed', leaseUntil: null, finishedAt: now, error: { code: 'PC_LEASE_EXPIRED', message: 'PC 응답이 없어 여러 번 다시 시도했지만 끝나지 않았습니다.' } })
    .where(and(expired, eq(pcJobs.risk, 'read')));
  await db
    .update(pcJobs)
    .set({ status: 'needs_review', leaseUntil: null, error: { code: 'PC_LEASE_EXPIRED', message: '실행 중 PC 연결이 끊겼습니다. 실제 실행 여부를 확인하세요.' } })
    .where(and(expired, eq(pcJobs.risk, 'confirm')));
  const stale = new Date(now.getTime() - PC_PENDING_MS);
  await db
    .update(pcJobs)
    .set({ status: 'cancelled', finishedAt: now, error: PC_EXPIRED_ERROR })
    .where(and(scopeCond, inArray(pcJobs.status, ['waiting_for_user', 'queued']), lt(pcJobs.createdAt, stale)));
  const runScope = where.deviceId ? eq(pcProcedureRuns.deviceId, where.deviceId) : where.orgId ? eq(pcProcedureRuns.orgId, where.orgId) : undefined;
  await db
    .update(pcProcedureRuns)
    .set({ status: 'cancelled', finishedAt: now, error: PC_EXPIRED_ERROR })
    .where(and(runScope, eq(pcProcedureRuns.status, 'waiting_for_user'), lt(pcProcedureRuns.createdAt, stale)));
  await syncRuns(db, where);
}

/** 정기 작업(pc-leases): 모든 PC 의 끝난 임대를 정리한다. 꺼진 PC 의 업무도 확인 필요·실패로 넘어간다 */
export async function recoverAllPcLeases(db: Db) {
  const before = await db.select({ n: sql<number>`count(*)::int` }).from(pcJobs).where(and(eq(pcJobs.status, 'running'), lt(pcJobs.leaseUntil, new Date())));
  await recoverLeases(db, {});
  return { expired: before[0]?.n ?? 0 };
}

/** 지금 단계의 업무가 실패·취소·확인 필요가 된 실행을 멈춘다 */
async function syncRuns(db: DbOrTx, where: { orgId?: string; deviceId?: string }) {
  const cond = where.deviceId ? sql`r.device_id = ${where.deviceId}` : where.orgId ? sql`r.org_id = ${where.orgId}` : sql`true`;
  await db.execute(sql`
    update pc_procedure_runs r
       set status = (case j.status when 'cancelled' then 'cancelled' when 'needs_review' then 'needs_review' else 'failed' end)::pc_run_status,
           finished_at = now(),
           error = coalesce(j.error, '{"code":"PC_RUN_STOPPED","message":"단계가 끝나지 않아 멈췄습니다."}'::jsonb)
      from pc_jobs j
     where j.run_id = r.id and j.step_index = r.current_step and r.status = 'running'
       and j.status in ('failed', 'cancelled', 'needs_review') and ${cond}`);
}

export async function pcOverview(db: Db, scope: OrgScope) {
  const designation = await db.query.pcDesignations.findFirst({ where: and(eq(pcDesignations.orgId, scope.org.id), eq(pcDesignations.userId, scope.actor.userId)) });
  const canManage = hasPermission(scope.org.kind, scope.role, 'pc.manage');
  const devices = await db
    .select()
    .from(pcDevices)
    .where(and(eq(pcDevices.orgId, scope.org.id), canManage ? undefined : eq(pcDevices.userId, scope.actor.userId)))
    .orderBy(desc(pcDevices.createdAt));
  const views = devices.map((d) => deviceView(d, designation?.deviceId ?? null, scope.actor.userId));
  const designated = views.find((d) => d.designated && d.status === 'active') ?? null;
  return {
    designated,
    devices: views,
    tasks: Object.entries(pcTasks).map(([kind, t]) => ({ kind, ...t })),
    guide: designated
      ? designated.online
        ? '지정 PC 가 연결되어 있습니다. 읽기 업무는 바로 실행되고, 위험 업무는 화면 확인 후 실행됩니다.'
        : '지정 PC 가 응답하지 않습니다. 다시 설치하지 말고 PC 전원이 켜져 있는지, O4O PC 연결 프로그램이 실행 중인지 확인하세요(PC 를 다시 켜면 연결 프로그램은 자동으로 시작됩니다). 요청은 대기열에 남았다가 PC 가 응답하면 처리됩니다. 다른 PC 로 넘기지 않습니다.'
      : '업무용 PC 가 아직 연결되지 않았습니다. 실제 업무를 하는 매장 PC 에서 매장 업무 공간의 ‘매장 PC’ 메뉴를 열어 연결 프로그램을 설치·연결하세요(휴대폰·다른 PC 에서는 연결하지 않습니다). 연결이 끝나면 하려던 업무를 이어서 요청하세요.',
  };
}

export async function createPairingCode(db: Db, scope: OrgScope) {
  const code = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  const expiresAt = new Date(Date.now() + PC_PAIRING_TTL_MS);
  await db.insert(pcPairingCodes).values({ orgId: scope.org.id, userId: scope.actor.userId, codeHash: sha(code), expiresAt });
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc.pairing_code', targetType: 'organization', targetId: scope.org.id });
  return { code, expiresAt };
}

async function resolveDevice(db: DbOrTx, scope: OrgScope, deviceId?: string) {
  let id = deviceId;
  if (!id) {
    const d = await db.query.pcDesignations.findFirst({ where: and(eq(pcDesignations.orgId, scope.org.id), eq(pcDesignations.userId, scope.actor.userId)) });
    if (!d) throw conflict('PC_NOT_DESIGNATED', '업무용 PC 가 아직 연결되지 않았습니다.', '실제 업무를 하는 매장 PC 에서 O4O 매장 업무 공간의 ‘매장 PC’ 메뉴를 열어 연결 프로그램을 설치·연결하세요. 연결이 끝나면 같은 업무를 다시 요청하면 됩니다(내용을 다시 입력할 필요 없음).');
    id = d.deviceId;
  }
  const device = await db.query.pcDevices.findFirst({ where: and(eq(pcDevices.id, id), eq(pcDevices.orgId, scope.org.id)) });
  // 내가 연결한 PC 에만 업무를 보낸다 (다른 직원 PC 를 원격으로 움직이지 않는다)
  if (!device || device.userId !== scope.actor.userId) throw notFound('PC');
  if (device.status !== 'active') throw conflict('PC_REVOKED', '연결이 해제된 PC 입니다.', 'PC 를 다시 연결하세요.');
  return device;
}

/** 창 조작이 '실행 중인 프로그램에서 찾기'로 바뀐 연결 프로그램 판(0.4.0). 그 전 판은 프로그램 별칭만 알아 새 요청을 처리하지 못한다 */
export const PC_ACTIVE_APP_AGENT = '0.4.0';

/** PC 쪽에 등록되지 않은 폴더 별칭·업무는 미리 막는다 (PC 가 알려 준 목록이 있을 때) */
function checkCapabilities(device: typeof pcDevices.$inferSelect, kind: PcTaskKind, parsed: Record<string, unknown>) {
  if (kind.startsWith('window.') && device.agentVersion && olderVersion(device.agentVersion, PC_ACTIVE_APP_AGENT))
    throw badRequest('PC_AGENT_UPDATE_REQUIRED', `이 PC 의 연결 프로그램(${device.agentVersion})은 실행 중인 프로그램을 찾지 못하는 예전 판입니다.`, `PC 연결 프로그램을 ${PC_ACTIVE_APP_AGENT} 이상으로 업데이트하세요.`);
  const caps = device.capabilities;
  if (!caps) return;
  if (caps.tasks.length && !caps.tasks.includes(kind))
    throw badRequest('PC_TASK_UNSUPPORTED', `이 PC 의 연결 프로그램은 '${pcTasks[kind].label}' 업무를 하지 못합니다.`, '연결 프로그램을 새 버전으로 바꾸세요. 창 조작은 Windows PC 에서만 됩니다.');
  if (typeof parsed.folder === 'string' && !caps.folders.includes(parsed.folder))
    throw badRequest('PC_FOLDER_UNKNOWN', `PC 에 '${parsed.folder}' 폴더가 등록되어 있지 않습니다.`, `등록된 폴더: ${caps.folders.join(', ') || '없음'}. PC 연결 프로그램 설정에서 폴더를 추가하세요.`);
}

async function checkQuota(tx: DbOrTx, scope: OrgScope, count: number) {
  const [{ active }] = (await tx
    .select({ active: sql<number>`count(*)::int` })
    .from(pcJobs)
    .where(and(eq(pcJobs.orgId, scope.org.id), inArray(pcJobs.status, ['waiting_for_user', 'queued', 'running'])))) as [{ active: number }];
  if (active >= PC_ACTIVE_JOBS_MAX) throw conflict('PC_QUEUE_FULL', '처리를 기다리는 PC 업무가 너무 많습니다.', 'PC 를 켜서 대기 업무를 처리하거나 필요 없는 요청을 취소하세요.');
  const [{ today }] = (await tx
    .select({ today: sql<number>`count(*)::int` })
    .from(pcJobs)
    .where(and(eq(pcJobs.orgId, scope.org.id), eq(pcJobs.requestedBy, scope.actor.userId), gte(pcJobs.createdAt, new Date(Date.now() - 86400_000))))) as [{ today: number }];
  if (today + count > PC_JOBS_PER_DAY_MAX) throw conflict('PC_DAILY_LIMIT', '오늘 요청할 수 있는 PC 업무 수를 넘었습니다.', '내일 다시 요청하세요.');
}

export async function createPcJob(db: Db, scope: OrgScope, raw: CreatePcJobInput, channel: string) {
  const input = createPcJobInput.parse(raw);
  const task = pcTasks[input.kind];
  const parsed = parsePcTaskInput(input.kind, input.input);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`pc:${scope.org.id}`}))`);
    const device = await resolveDevice(tx, scope, input.deviceId);
    const fp = fingerprint({ kind: input.kind, input: parsed, deviceId: device.id, procedureId: input.procedureId ?? null });
    const prior = await tx.query.pcJobs.findFirst({ where: and(eq(pcJobs.orgId, scope.org.id), eq(pcJobs.requestedBy, scope.actor.userId), eq(pcJobs.requestId, input.requestId)) });
    if (prior) {
      if (prior.fingerprint !== fp) throw conflict('REQUEST_ID_REUSED', '같은 requestId 로 다른 요청을 보냈습니다.', '새 requestId 로 다시 요청하세요.');
      return jobView(prior, device.name);
    }
    checkCapabilities(device, input.kind, parsed);
    await checkQuota(tx, scope, 1);
    if (input.procedureId) {
      const p = await tx.query.pcProcedures.findFirst({ where: and(eq(pcProcedures.id, input.procedureId), eq(pcProcedures.orgId, scope.org.id), isNull(pcProcedures.archivedAt)) });
      if (!p) throw notFound('절차');
      await tx.update(pcProcedures).set({ useCount: sql`${pcProcedures.useCount} + 1`, lastUsedAt: new Date() }).where(eq(pcProcedures.id, p.id));
    }
    const [job] = await tx
      .insert(pcJobs)
      .values({
        orgId: scope.org.id,
        deviceId: device.id,
        requestedBy: scope.actor.userId,
        channel,
        requestId: input.requestId,
        fingerprint: fp,
        kind: input.kind,
        input: parsed,
        risk: task.risk,
        note: input.note,
        procedureId: input.procedureId ?? null,
        status: task.risk === 'confirm' ? 'waiting_for_user' : 'queued',
      })
      .returning();
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc_job.create', targetType: 'pc_job', targetId: job!.id, detail: { kind: input.kind, channel, risk: task.risk } });
    return jobView(job!, device.name);
  });
}

export async function getPcJob(db: Db, scope: OrgScope, id: string) {
  const j = await db.query.pcJobs.findFirst({ where: and(eq(pcJobs.id, id), eq(pcJobs.orgId, scope.org.id), eq(pcJobs.requestedBy, scope.actor.userId)) });
  if (!j) throw notFound('PC 업무');
  const d = await db.query.pcDevices.findFirst({ where: eq(pcDevices.id, j.deviceId), columns: { name: true } });
  return jobView(j, d?.name);
}

/** 화면용 업무 상세: 절차에서 읽은 파일이 실행 전 것인지(sourceStale)를 더한다. AI 도구 결과(getPcJob)는 그대로 둔다 */
export async function getPcJobForScreen(db: Db, scope: OrgScope, id: string) {
  const view = await getPcJob(db, scope, id);
  const run = view.runId && view.kind === 'excel.read' ? await db.query.pcProcedureRuns.findFirst({ where: eq(pcProcedureRuns.id, view.runId), columns: { createdAt: true, steps: true } }) : null;
  return { ...view, sourceStale: pcSourceStale(view.result, run, view.stepIndex) };
}

export async function listPcJobs(db: Db, scope: OrgScope, q: { status?: string } = {}) {
  const rows = await db
    .select({ j: pcJobs, deviceName: pcDevices.name })
    .from(pcJobs)
    .innerJoin(pcDevices, eq(pcDevices.id, pcJobs.deviceId))
    .where(and(eq(pcJobs.orgId, scope.org.id), eq(pcJobs.requestedBy, scope.actor.userId), q.status ? eq(pcJobs.status, q.status as never) : undefined))
    .orderBy(desc(pcJobs.createdAt))
    .limit(100);
  // 목록에는 결과 본문을 싣지 않는다
  return rows.map(({ j, deviceName }) => ({ ...jobView(j, deviceName), result: undefined, hasResult: j.result != null }));
}

async function transition(db: Db, scope: OrgScope, id: string, from: string[], set: Partial<typeof pcJobs.$inferInsert>, action: string) {
  const [row] = await db
    .update(pcJobs)
    .set(set)
    .where(and(eq(pcJobs.id, id), eq(pcJobs.orgId, scope.org.id), eq(pcJobs.requestedBy, scope.actor.userId), inArray(pcJobs.status, from as never[])))
    .returning();
  if (!row) {
    const exists = await db.query.pcJobs.findFirst({ where: and(eq(pcJobs.id, id), eq(pcJobs.orgId, scope.org.id), eq(pcJobs.requestedBy, scope.actor.userId)) });
    if (!exists) throw notFound('PC 업무');
    throw conflict('PC_JOB_STATE', `지금 상태(${exists.status})에서는 할 수 없습니다.`, '목록을 새로 불러오세요.');
  }
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action, targetType: 'pc_job', targetId: id });
  return jobView(row);
}

/** 사람의 확인. 화면 경로에서만 부른다 (AI 도구에는 없다) */
export const confirmPcJob = (db: Db, scope: OrgScope, id: string) =>
  transition(db, scope, id, ['waiting_for_user'], { status: 'queued', confirmedBy: scope.actor.userId, confirmedAt: new Date() }, 'pc_job.confirm');
export const cancelPcJob = async (db: Db, scope: OrgScope, id: string) => {
  const job = await transition(db, scope, id, ['waiting_for_user', 'queued'], { status: 'cancelled', finishedAt: new Date() }, 'pc_job.cancel');
  if (job.runId) await syncRuns(db, { orgId: scope.org.id });
  return job;
};
export const acknowledgePcJob = (db: Db, scope: OrgScope, id: string) =>
  transition(db, scope, id, ['needs_review'], { reviewedBy: scope.actor.userId, reviewedAt: new Date() }, 'pc_job.acknowledge');

// ── 절차 ─────────────────────────────────────────

export async function listPcProcedures(db: Db, scope: OrgScope) {
  const rows = await db
    .select()
    .from(pcProcedures)
    .where(and(eq(pcProcedures.orgId, scope.org.id), isNull(pcProcedures.archivedAt)))
    .orderBy(desc(pcProcedures.useCount), desc(pcProcedures.createdAt));
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    steps: p.steps.map(stepView),
    risk: p.steps.some((s) => pcTasks[s.kind]?.risk === 'confirm') ? 'confirm' : 'read',
    followUp: p.followUp,
    useCount: p.useCount,
    lastUsedAt: p.lastUsedAt,
  }));
}

const stepView = (s: PcProcedureStep) => ({ kind: s.kind, label: pcTasks[s.kind]?.label ?? s.kind, risk: pcTasks[s.kind]?.risk ?? 'confirm', input: s.input, note: s.note ?? '' });

export async function savePcProcedure(db: Db, scope: OrgScope, raw: unknown, sourceJobId?: string) {
  const input = savePcProcedureInput.parse(raw);
  const steps = input.steps.map((st) => ({ kind: st.kind, input: parsePcTaskInput(st.kind, st.input), note: st.note }));
  if (sourceJobId) {
    const j = await db.query.pcJobs.findFirst({ where: and(eq(pcJobs.id, sourceJobId), eq(pcJobs.orgId, scope.org.id), eq(pcJobs.status, 'completed')) });
    if (!j) throw notFound('완료된 PC 업무');
  }
  const [p] = await db
    .insert(pcProcedures)
    .values({ orgId: scope.org.id, name: input.name, description: input.description, steps, followUp: input.followUp, sourceJobId: sourceJobId ?? null, createdBy: scope.actor.userId })
    .onConflictDoNothing()
    .returning({ id: pcProcedures.id });
  if (!p) throw conflict('PC_PROCEDURE_NAME', `'${input.name}' 이름의 절차가 이미 있습니다.`, '다른 이름을 쓰거나 기존 절차를 보관한 뒤 저장하세요.');
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc_procedure.save', targetType: 'pc_procedure', targetId: p!.id });
  return { id: p.id };
}

/** 절차 고치기: 이름·설명·단계·다음 단계. 직원은 자기가 만든 절차만(보관과 같은 기준) */
export async function updatePcProcedure(db: Db, scope: OrgScope, id: string, raw: unknown) {
  const input = savePcProcedureInput.parse(raw);
  const steps = input.steps.map((st) => ({ kind: st.kind, input: parsePcTaskInput(st.kind, st.input), note: st.note }));
  return db.transaction(async (tx) => {
    const [proc] = await tx
      .select({ createdBy: pcProcedures.createdBy, name: pcProcedures.name })
      .from(pcProcedures)
      .where(and(eq(pcProcedures.id, id), eq(pcProcedures.orgId, scope.org.id), isNull(pcProcedures.archivedAt)))
      .for('update');
    if (!proc) throw notFound('절차');
    if (proc.createdBy !== scope.actor.userId && !hasPermission(scope.org.kind, scope.role, 'pc.manage')) {
      throw forbidden('다른 사람이 만든 절차는 경영자·관리자만 고칠 수 있습니다.');
    }
    if (input.name !== proc.name) {
      const dup = await tx.query.pcProcedures.findFirst({ where: and(eq(pcProcedures.orgId, scope.org.id), eq(pcProcedures.name, input.name), isNull(pcProcedures.archivedAt)) });
      if (dup) throw conflict('PC_PROCEDURE_NAME', `'${input.name}' 이름의 절차가 이미 있습니다.`, '다른 이름을 쓰세요.');
    }
    await tx.update(pcProcedures).set({ name: input.name, description: input.description, steps, followUp: input.followUp }).where(eq(pcProcedures.id, id));
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc_procedure.update', targetType: 'pc_procedure', targetId: id, detail: { steps: steps.length } });
    return { id };
  });
}

// ── 절차 실행 ─────────────────────────────────────

type RunRow = typeof pcProcedureRuns.$inferSelect;

async function insertStepJob(tx: DbOrTx, run: RunRow, index: number) {
  const step = run.steps[index]!;
  await tx.insert(pcJobs).values({
    orgId: run.orgId,
    deviceId: run.deviceId,
    requestedBy: run.requestedBy,
    channel: run.channel,
    requestId: randomUUID(),
    fingerprint: fingerprint({ runId: run.id, step: index }),
    kind: step.kind,
    input: step.input,
    risk: pcTasks[step.kind].risk,
    note: step.note || `${run.name} ${index + 1}단계`,
    procedureId: run.procedureId,
    runId: run.id,
    stepIndex: index,
    status: 'queued',
    confirmedBy: run.confirmedBy,
    confirmedAt: run.confirmedAt,
  });
  await tx.update(pcProcedureRuns).set({ currentStep: index }).where(eq(pcProcedureRuns.id, run.id));
}

/** 단계 업무가 끝나면: 완료 → 다음 단계, 실패 → 실행 멈춤 */
async function advanceRun(tx: DbOrTx, job: { runId: string | null; stepIndex: number | null; status: string; error: { code: string; message: string } | null }) {
  if (!job.runId) return;
  const [run] = await tx.select().from(pcProcedureRuns).where(eq(pcProcedureRuns.id, job.runId)).for('update');
  if (!run || run.status !== 'running' || run.currentStep !== job.stepIndex) return;
  const now = new Date();
  if (job.status !== 'completed') {
    await tx.update(pcProcedureRuns).set({ status: 'failed', finishedAt: now, error: job.error }).where(eq(pcProcedureRuns.id, run.id));
    return;
  }
  const next = run.currentStep + 1;
  if (next >= run.steps.length) await tx.update(pcProcedureRuns).set({ status: 'completed', finishedAt: now }).where(eq(pcProcedureRuns.id, run.id));
  else await insertStepJob(tx, run, next);
}

async function runView(db: DbOrTx, run: RunRow, withResults = false) {
  const jobs = await db.select().from(pcJobs).where(eq(pcJobs.runId, run.id)).orderBy(pcJobs.stepIndex);
  return runViewFrom(run, jobs, withResults);
}

const resumable = (run: RunRow) => (run.status === 'failed' || run.status === 'needs_review') && Date.now() - (run.finishedAt ?? run.createdAt).getTime() < PC_RUN_RESUME_MS;

function runViewFrom(run: RunRow, jobs: (typeof pcJobs.$inferSelect)[], withResults: boolean) {
  const byStep = new Map(jobs.map((j) => [j.stepIndex, j]));
  const canResume = resumable(run);
  return {
    id: run.id,
    name: run.name,
    procedureId: run.procedureId,
    status: run.status,
    risk: run.risk,
    channel: run.channel,
    currentStep: run.currentStep,
    stepCount: run.steps.length,
    steps: run.steps.map((s, i) => {
      const j = byStep.get(i);
      return {
        index: i,
        ...stepView(s),
        job: j ? { id: j.id, status: j.status, error: j.error, hasResult: j.result != null, ...(withResults ? { result: j.result } : {}) } : null,
      };
    }),
    error: run.error,
    createdAt: run.createdAt,
    confirmedAt: run.confirmedAt,
    finishedAt: run.finishedAt,
    resumable: canResume,
    nextAction:
      run.status === 'waiting_for_user'
        ? '사용자가 O4O 화면(매장 PC 메뉴)에서 단계 목록을 확인하고 실행을 눌러야 합니다.'
        : run.status === 'running'
          ? 'PC 가 켜져 있으면 단계가 차례로 처리됩니다. get_pc_run 으로 상태를 다시 확인하세요.'
          : run.status === 'needs_review'
            ? `실행 중 PC 연결이 끊겼습니다. PC 에서 실제로 어디까지 실행됐는지 확인하세요. 자동으로 다시 실행하지 않습니다.${canResume ? ' 사용자가 O4O 화면(매장 PC 메뉴)에서 이 단계를 다시 하거나, PC 에서 직접 끝냈으면 다음 단계부터 이어 할 수 있습니다.' : ''}`
            : run.status === 'failed'
              ? canResume
                ? '멈춘 단계의 오류를 확인하세요. 사용자가 PC 에서 원인을 고치거나 그 단계를 직접 처리한 뒤, O4O 화면(매장 PC 메뉴)에서 이 단계를 다시 하거나 다음 단계부터 이어 할 수 있습니다.'
                : '실패한 단계의 오류를 확인하고 원인을 고친 뒤 처음부터 다시 실행하세요.'
              : undefined,
  };
}

export async function runPcProcedure(db: Db, scope: OrgScope, raw: unknown, channel: string) {
  const input = runPcProcedureInput.parse(raw);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`pc:${scope.org.id}`}))`);
    const device = await resolveDevice(tx, scope, input.deviceId);
    const fp = fingerprint({ procedureId: input.procedureId, deviceId: device.id });
    const prior = await tx.query.pcProcedureRuns.findFirst({
      where: and(eq(pcProcedureRuns.orgId, scope.org.id), eq(pcProcedureRuns.requestedBy, scope.actor.userId), eq(pcProcedureRuns.requestId, input.requestId)),
    });
    if (prior) {
      if (prior.fingerprint !== fp) throw conflict('REQUEST_ID_REUSED', '같은 requestId 로 다른 요청을 보냈습니다.', '새 requestId 로 다시 요청하세요.');
      return runView(tx, prior);
    }
    const p = await tx.query.pcProcedures.findFirst({ where: and(eq(pcProcedures.id, input.procedureId), eq(pcProcedures.orgId, scope.org.id), isNull(pcProcedures.archivedAt)) });
    if (!p) throw notFound('절차');
    // 날짜 자리 표시는 실행을 시작하는 지금 날짜로 채워 실행 사본에 둔다
    const now = new Date();
    const steps = p.steps.map((st) => ({ kind: st.kind, input: parsePcTaskInput(st.kind, fillPcDates(st.input, now)), note: st.note ?? '' }));
    for (const st of steps) checkCapabilities(device, st.kind, st.input);
    await checkQuota(tx, scope, steps.length);
    const risk = steps.some((st) => pcTasks[st.kind].risk === 'confirm') ? 'confirm' : 'read';
    const [run] = await tx
      .insert(pcProcedureRuns)
      .values({
        orgId: scope.org.id,
        procedureId: p.id,
        name: p.name,
        deviceId: device.id,
        requestedBy: scope.actor.userId,
        channel,
        requestId: input.requestId,
        fingerprint: fp,
        steps,
        risk,
        status: risk === 'confirm' ? 'waiting_for_user' : 'running',
      })
      .returning();
    if (run!.status === 'running') await insertStepJob(tx, run!, 0);
    await tx.update(pcProcedures).set({ useCount: sql`${pcProcedures.useCount} + 1`, lastUsedAt: new Date() }).where(eq(pcProcedures.id, p.id));
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc_run.create', targetType: 'pc_run', targetId: run!.id, detail: { procedureId: p.id, steps: steps.length, channel, risk } });
    return runView(tx, run!);
  });
}

async function myRun(db: DbOrTx, scope: OrgScope, id: string) {
  const run = await db.query.pcProcedureRuns.findFirst({ where: and(eq(pcProcedureRuns.id, id), eq(pcProcedureRuns.orgId, scope.org.id), eq(pcProcedureRuns.requestedBy, scope.actor.userId)) });
  if (!run) throw notFound('절차 실행');
  return run;
}

export async function getPcRun(db: Db, scope: OrgScope, id: string) {
  return runView(db, await myRun(db, scope, id), true);
}

export async function listPcRuns(db: Db, scope: OrgScope) {
  const runs = await db
    .select()
    .from(pcProcedureRuns)
    .where(and(eq(pcProcedureRuns.orgId, scope.org.id), eq(pcProcedureRuns.requestedBy, scope.actor.userId)))
    .orderBy(desc(pcProcedureRuns.createdAt))
    .limit(30);
  const jobs = runs.length ? await db.select().from(pcJobs).where(inArray(pcJobs.runId, runs.map((r) => r.id))) : [];
  return runs.map((r) => runViewFrom(r, jobs.filter((j) => j.runId === r.id), false));
}

/** 사람의 확인. 화면 경로에서만 부른다 (AI 도구에는 없다) */
export async function confirmPcRun(db: Db, scope: OrgScope, id: string) {
  return db.transaction(async (tx) => {
    const run = await myRun(tx, scope, id);
    await resolveDevice(tx, scope, run.deviceId);
    const [row] = await tx
      .update(pcProcedureRuns)
      .set({ status: 'running', confirmedBy: scope.actor.userId, confirmedAt: new Date() })
      .where(and(eq(pcProcedureRuns.id, id), eq(pcProcedureRuns.status, 'waiting_for_user')))
      .returning();
    if (!row) throw conflict('PC_RUN_STATE', `지금 상태(${run.status})에서는 실행할 수 없습니다.`, '목록을 새로 불러오세요.');
    await insertStepJob(tx, row, 0);
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc_run.confirm', targetType: 'pc_run', targetId: id });
    return runView(tx, row);
  });
}

export async function cancelPcRun(db: Db, scope: OrgScope, id: string) {
  return db.transaction(async (tx) => {
    const run = await myRun(tx, scope, id);
    const [row] = await tx
      .update(pcProcedureRuns)
      .set({ status: 'cancelled', finishedAt: new Date() })
      .where(and(eq(pcProcedureRuns.id, id), inArray(pcProcedureRuns.status, ['waiting_for_user', 'running'])))
      .returning();
    if (!row) throw conflict('PC_RUN_STATE', `지금 상태(${run.status})에서는 취소할 수 없습니다.`, '목록을 새로 불러오세요.');
    // 실행 중인 단계는 PC 에서 끝나도 다음 단계로 넘어가지 않는다
    await tx.update(pcJobs).set({ status: 'cancelled', finishedAt: new Date() }).where(and(eq(pcJobs.runId, id), inArray(pcJobs.status, ['waiting_for_user', 'queued'])));
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc_run.cancel', targetType: 'pc_run', targetId: id });
    return runView(tx, row);
  });
}

/**
 * 멈춘 실행 이어 하기. 사람이 화면에서만 부른다 (AI 도구에는 없다).
 * - retry: 멈춘 단계 업무를 다시 대기열에 넣는다(같은 업무 기록을 다시 씀, 앞 오류는 감사 기록에 남김).
 * - next: 사람이 PC 에서 멈춘 단계를 직접 끝냈다고 확인 → 다음 단계부터. 마지막 단계였으면 실행을 끝낸다.
 */
export async function resumePcRun(db: Db, scope: OrgScope, id: string, raw: unknown) {
  const { from } = resumePcRunInput.parse(raw);
  return db.transaction(async (tx) => {
    const [run] = await tx
      .select()
      .from(pcProcedureRuns)
      .where(and(eq(pcProcedureRuns.id, id), eq(pcProcedureRuns.orgId, scope.org.id), eq(pcProcedureRuns.requestedBy, scope.actor.userId)))
      .for('update');
    if (!run) throw notFound('절차 실행');
    if (run.status !== 'failed' && run.status !== 'needs_review')
      throw conflict('PC_RUN_STATE', `지금 상태(${run.status})에서는 이어 할 수 없습니다.`, '멈춘(실패·확인 필요) 실행만 이어 합니다. 목록을 새로 불러오세요.');
    if (!resumable(run)) throw conflict('PC_RUN_RESUME_EXPIRED', '멈춘 지 하루가 지나 이어 할 수 없습니다.', '절차를 처음부터 다시 실행하세요. 날짜 자리 표시도 오늘 기준으로 다시 채워집니다.');
    await resolveDevice(tx, scope, run.deviceId);
    const step = run.currentStep;
    const job = await tx.query.pcJobs.findFirst({ where: and(eq(pcJobs.runId, run.id), eq(pcJobs.stepIndex, step)) });
    const now = new Date();
    const restart = { status: 'running' as const, finishedAt: null, error: null, confirmedBy: scope.actor.userId, confirmedAt: now };
    if (from === 'retry') {
      if (!job || !['failed', 'cancelled', 'needs_review'].includes(job.status)) throw conflict('PC_RUN_STATE', '다시 할 단계 업무가 끝난 상태가 아닙니다.', '목록을 새로 불러오세요.');
      await checkQuota(tx, scope, run.steps.length - step);
      const [row] = await tx.update(pcProcedureRuns).set(restart).where(eq(pcProcedureRuns.id, run.id)).returning();
      await tx
        .update(pcJobs)
        // 만든 때를 지금으로: 대기열의 하루 지난 업무 정리(PC_EXPIRED)가 다시 넣은 업무를 바로 취소하지 않게
        .set({ status: 'queued', attempts: 0, leaseUntil: null, startedAt: null, finishedAt: null, result: null, error: null, reviewedBy: null, reviewedAt: null, confirmedBy: scope.actor.userId, confirmedAt: now, createdAt: now })
        .where(eq(pcJobs.id, job.id));
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc_run.resume', targetType: 'pc_run', targetId: run.id, detail: { from, step, previous: job.status, error: job.error?.code ?? null } });
      return runView(tx, row!);
    }
    if (job?.status === 'needs_review' && !job.reviewedAt) await tx.update(pcJobs).set({ reviewedBy: scope.actor.userId, reviewedAt: now }).where(eq(pcJobs.id, job.id));
    const next = step + 1;
    let row: RunRow;
    if (next >= run.steps.length) {
      [row] = (await tx.update(pcProcedureRuns).set({ status: 'completed', finishedAt: now, error: null, confirmedBy: scope.actor.userId, confirmedAt: now }).where(eq(pcProcedureRuns.id, run.id)).returning()) as [RunRow];
    } else {
      await checkQuota(tx, scope, run.steps.length - next);
      [row] = (await tx.update(pcProcedureRuns).set(restart).where(eq(pcProcedureRuns.id, run.id)).returning()) as [RunRow];
      await insertStepJob(tx, row, next);
      row = { ...row, currentStep: next };
    }
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc_run.resume', targetType: 'pc_run', targetId: run.id, detail: { from, step, previous: job?.status ?? null, error: job?.error?.code ?? null } });
    return runView(tx, row);
  });
}

// ── PC 연결 프로그램(agent) 인증 ───────────────────

const CRED = /^pcd_([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/;

async function authAgent(db: Db, request: FastifyRequest) {
  const m = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1]?.match(CRED);
  const unauthorizedPc = (msg: string) => new AppError(401, 'PC_UNAUTHORIZED', msg, '화면에서 새 연결 코드를 받아 PC 를 다시 연결하세요.');
  if (!m) throw unauthorizedPc('PC 자격증명이 없습니다.');
  const device = await db.query.pcDevices.findFirst({ where: eq(pcDevices.id, m[1]!) });
  if (!device) throw unauthorizedPc('알 수 없는 PC 입니다.');
  const a = Buffer.from(sha(m[2]!), 'hex');
  const b = Buffer.from(device.credentialHash, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw unauthorizedPc('PC 자격증명이 맞지 않습니다.');
  if (device.status !== 'active') throw unauthorizedPc('연결이 해제된 PC 입니다.');
  // 연결한 사람의 현재 자격을 매번 확인한다
  const [ok] = await db
    .select({ role: memberships.role, orgStatus: organizations.status, kind: organizations.kind, sandbox: organizations.sandbox })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(memberships.orgId, device.orgId), eq(memberships.userId, device.userId), eq(memberships.status, 'active')));
  // retailtok 시험·심사용 매장은 실제 PC 를 쓰지 않는다(review-virtual-pc.ts). 이미 연결된 PC 가 있어도 받지 않는다
  if (ok && realPcBlocked({ id: device.orgId, sandbox: ok.sandbox })) throw pcVirtualOnly();
  const allowed = ok && ok.orgStatus === 'active' && hasPermission(ok.kind, ok.role, 'pc.use');
  if (!allowed) throw new AppError(403, 'PC_ACCESS_ENDED', '이 PC 를 연결한 사람의 사업체 권한이 없어 PC 연결을 쓸 수 없습니다.', '사업체 경영자에게 문의하세요.');
  return device;
}

const capabilitiesInput = z
  .object({
    agentVersion: z.string().trim().max(20).optional(),
    folders: z.array(z.string().regex(/^[\p{L}\p{N}_-]{1,40}$/u)).max(50).default([]),
    /** 0.3 까지의 연결 프로그램이 보내던 프로그램 별칭. 받기만 하고 쓰지 않는다 */
    programs: z.array(z.string().max(80)).max(50).optional(),
    tasks: z.array(z.string().max(40)).max(20).default([]),
    /** 마지막 자동 업데이트 실패(되돌림 여부 포함). 성공하거나 새 판이 되면 null 로 지운다 */
    updateError: z
      .object({ version: z.string().max(20), message: z.string().max(300), rolledBack: z.boolean().nullable(), at: z.string().max(40) })
      .nullable()
      .optional(),
  })
  .default({ folders: [], tasks: [] });

export interface PcAgentRelease {
  latestVersion: string | null;
  downloadUrl: string | null;
  sha256: string | null;
  /** (버전·sha256) Ed25519 서명. PC 가 고정 공개키로 확인한다 */
  signature: string | null;
}

/** 한 번 실행하는 설치 파일(.cmd)을 싣기 시작한 판. 그 전 판은 zip 만 있다 */
export const PC_SETUP_SINCE = '0.6.0';

/** 설치 파일 주소: 배포판(zip) 옆의 <이름>-setup.cmd */
export const setupUrlOf = (release: PcAgentRelease) =>
  release.latestVersion && release.downloadUrl?.endsWith('.zip') && !olderVersion(release.latestVersion, PC_SETUP_SINCE)
    ? release.downloadUrl.replace(/\.zip$/, '-setup.cmd')
    : null;

/** a < b (x.y.z) */
export const olderVersion = (a: string | null | undefined, b: string) => {
  if (!a || !/^\d+\.\d+\.\d+$/.test(a)) return true;
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)];
  for (let i = 0; i < 3; i++) if (x[i]! !== y[i]!) return x[i]! < y[i]!;
  return false;
};

/** 이 PC 에 사람 확인을 기다리거나 진행 중인 업무·절차가 있는가(연결 프로그램 업데이트를 미룬다) */
async function deviceBusy(tx: DbOrTx, deviceId: string) {
  const [j] = await tx
    .select({ id: pcJobs.id })
    .from(pcJobs)
    .where(and(eq(pcJobs.deviceId, deviceId), inArray(pcJobs.status, ['waiting_for_user', 'queued', 'running'])))
    .limit(1);
  if (j) return true;
  const [r] = await tx
    .select({ id: pcProcedureRuns.id })
    .from(pcProcedureRuns)
    .where(and(eq(pcProcedureRuns.deviceId, deviceId), inArray(pcProcedureRuns.status, ['waiting_for_user', 'running'])))
    .limit(1);
  return !!r;
}

export function pcRoutes(app: FastifyInstance, ctx: RequestContext, release: PcAgentRelease = { latestVersion: null, downloadUrl: null, sha256: null, signature: null }) {
  /** 새 버전이 있으면 연결 프로그램에 알린다(내려받기 주소·sha256 이 함께 있을 때만 자동 업데이트 가능) */
  const updateFor = (agentVersion: string | null | undefined) =>
    release.latestVersion && olderVersion(agentVersion, release.latestVersion)
      ? { latestVersion: release.latestVersion, downloadUrl: release.downloadUrl, sha256: release.sha256, signature: release.signature }
      : null;
  const { db } = ctx;
  const idParam = z.object({ id: z.uuid() });

  /**
   * 연결 프로그램 배포 파일: 공개 버킷 agent/ 를 앱 주소로 내려준다(버킷 익명 공개 없이).
   * 서명·sha256 은 연결 프로그램이 확인한다. -setup.cmd 는 한 번 실행하는 설치 파일, _check-*.txt 는 pc-agent-release 점검용.
   */
  app.get('/api/public/pc-agent/:file', async (request, reply) => {
    const parsed = z.object({ file: z.string().regex(/^(o4o-pc-agent-\d+\.\d+\.\d+(\.zip|-setup\.cmd)|_check-\d+\.txt)$/) }).safeParse(request.params);
    if (!parsed.success || !ctx.files) throw notFound('파일');
    const { file } = parsed.data;
    // 35MB 배포판을 요청마다 메모리에 올리지 않도록 흘려보낸다(여러 매장이 한꺼번에 받아도 서버 메모리가 늘지 않음).
    // content-length 를 붙이지 않는다: Cloud Run 은 크기를 미리 밝힌 32MiB 넘는 응답을 500 으로 막고, 나눠 보내기(chunked)는 막지 않는다.
    // 받은 파일이 온전한지는 연결 프로그램이 서명·SHA-256 으로 확인한다
    const found = await ctx.files.open('public', `agent/${file}`);
    if (!found) throw notFound('파일');
    const release = !file.startsWith('_check-');
    return reply
      .header('content-type', file.endsWith('.zip') ? 'application/zip' : release ? 'application/octet-stream' : 'text/plain; charset=utf-8')
      .header('cache-control', release ? 'public, max-age=31536000, immutable' : 'no-store')
      .header('content-disposition', `attachment; filename="${file}"`)
      .send(found.stream);
  });

  // 화면
  app.get('/api/org/pc', async (request) => ({
    ...(await pcOverview(db, await requireOrg(ctx, request, 'pc.use'))),
    latestAgentVersion: release.latestVersion,
    agentDownloadUrl: release.downloadUrl,
    agentSetupUrl: setupUrlOf(release),
  }));
  app.post('/api/org/pc/pairing-codes', async (request) => createPairingCode(db, await requireOrg(ctx, request, 'pc.use')));
  app.post('/api/org/pc/devices/:id/designate', async (request) => {
    const scope = await requireOrg(ctx, request, 'pc.use');
    const { id } = idParam.parse(request.params);
    const device = await resolveDevice(db, scope, id);
    await db
      .insert(pcDesignations)
      .values({ orgId: scope.org.id, userId: scope.actor.userId, deviceId: device.id })
      .onConflictDoUpdate({ target: [pcDesignations.orgId, pcDesignations.userId], set: { deviceId: device.id, updatedAt: new Date() } });
    await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc.designate', targetType: 'pc_device', targetId: device.id });
    return { designated: device.id };
  });
  /** 해제: 연결한 본인 또는 경영자·관리자. 대기 업무는 취소된다 */
  app.post('/api/org/pc/devices/:id/revoke', async (request) => {
    const scope = await requireOrg(ctx, request, 'pc.use');
    const { id } = idParam.parse(request.params);
    const canManage = hasPermission(scope.org.kind, scope.role, 'pc.manage');
    return db.transaction(async (tx) => {
      const device = await tx.query.pcDevices.findFirst({ where: and(eq(pcDevices.id, id), eq(pcDevices.orgId, scope.org.id)) });
      if (!device || (device.userId !== scope.actor.userId && !canManage)) throw notFound('PC');
      if (device.status === 'revoked') return { id, status: 'revoked' as const };
      await tx.update(pcDevices).set({ status: 'revoked', revokedAt: new Date(), revokedBy: scope.actor.userId }).where(eq(pcDevices.id, id));
      await tx
        .update(pcJobs)
        .set({ status: 'cancelled', finishedAt: new Date(), error: { code: 'PC_REVOKED', message: 'PC 연결이 해제되어 취소했습니다.' } })
        .where(and(eq(pcJobs.deviceId, id), inArray(pcJobs.status, ['waiting_for_user', 'queued'])));
      await tx
        .update(pcJobs)
        .set({ status: sql`case when ${pcJobs.risk} = 'confirm' then 'needs_review'::pc_job_status else 'failed'::pc_job_status end`, leaseUntil: null, error: { code: 'PC_REVOKED', message: '실행 중 PC 연결이 해제되었습니다.' } })
        .where(and(eq(pcJobs.deviceId, id), eq(pcJobs.status, 'running')));
      await tx
        .update(pcProcedureRuns)
        .set({ status: 'cancelled', finishedAt: new Date(), error: { code: 'PC_REVOKED', message: 'PC 연결이 해제되어 취소했습니다.' } })
        .where(and(eq(pcProcedureRuns.deviceId, id), eq(pcProcedureRuns.status, 'waiting_for_user')));
      await syncRuns(tx, { deviceId: id });
      await tx.delete(pcDesignations).where(eq(pcDesignations.deviceId, id));
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc.revoke', targetType: 'pc_device', targetId: id });
      return { id, status: 'revoked' as const };
    });
  });
  app.get('/api/org/pc/jobs', async (request) => {
    const scope = await requireOrg(ctx, request, 'pc.use');
    return listPcJobs(db, scope, z.object({ status: z.string().max(30).optional() }).parse(request.query));
  });
  app.get('/api/org/pc/jobs/:id', async (request) => getPcJobForScreen(db, await requireOrg(ctx, request, 'pc.use'), idParam.parse(request.params).id));
  app.post('/api/org/pc/jobs', async (request) => createPcJob(db, await requireOrg(ctx, request, 'pc.use'), request.body as CreatePcJobInput, 'web'));
  app.post('/api/org/pc/jobs/:id/confirm', async (request) => confirmPcJob(db, await requireOrg(ctx, request, 'pc.use'), idParam.parse(request.params).id));
  app.post('/api/org/pc/jobs/:id/cancel', async (request) => cancelPcJob(db, await requireOrg(ctx, request, 'pc.use'), idParam.parse(request.params).id));
  app.post('/api/org/pc/jobs/:id/acknowledge', async (request) => acknowledgePcJob(db, await requireOrg(ctx, request, 'pc.use'), idParam.parse(request.params).id));
  app.get('/api/org/pc/procedures', async (request) => listPcProcedures(db, await requireOrg(ctx, request, 'pc.use')));
  app.post('/api/org/pc/procedures', async (request) => {
    const scope = await requireOrg(ctx, request, 'pc.use');
    const body = z.object({ sourceJobId: z.uuid().optional() }).passthrough().parse(request.body);
    return savePcProcedure(db, scope, body, body.sourceJobId);
  });
  app.post('/api/org/pc/procedures/:id', async (request) =>
    updatePcProcedure(db, await requireOrg(ctx, request, 'pc.use'), idParam.parse(request.params).id, request.body),
  );
  app.post('/api/org/pc/procedures/:id/run', async (request) => {
    const scope = await requireOrg(ctx, request, 'pc.use');
    const body = z.object({ requestId: z.uuid(), deviceId: z.uuid().optional() }).parse(request.body);
    return runPcProcedure(db, scope, { ...body, procedureId: idParam.parse(request.params).id }, 'web');
  });
  app.get('/api/org/pc/runs', async (request) => listPcRuns(db, await requireOrg(ctx, request, 'pc.use')));
  app.get('/api/org/pc/runs/:id', async (request) => getPcRun(db, await requireOrg(ctx, request, 'pc.use'), idParam.parse(request.params).id));
  app.post('/api/org/pc/runs/:id/confirm', async (request) => confirmPcRun(db, await requireOrg(ctx, request, 'pc.use'), idParam.parse(request.params).id));
  app.post('/api/org/pc/runs/:id/resume', async (request) => resumePcRun(db, await requireOrg(ctx, request, 'pc.use'), idParam.parse(request.params).id, request.body ?? {}));
  app.post('/api/org/pc/runs/:id/cancel', async (request) => cancelPcRun(db, await requireOrg(ctx, request, 'pc.use'), idParam.parse(request.params).id));
  app.post('/api/org/pc/procedures/:id/archive', async (request) => {
    const scope = await requireOrg(ctx, request, 'pc.use');
    const { id } = idParam.parse(request.params);
    return db.transaction(async (tx) => {
      const [proc] = await tx
        .select({ createdBy: pcProcedures.createdBy })
        .from(pcProcedures)
        .where(and(eq(pcProcedures.id, id), eq(pcProcedures.orgId, scope.org.id), isNull(pcProcedures.archivedAt)))
        .for('update');
      if (!proc) throw notFound('절차');
      // 직원은 자기가 만든 절차만 보관한다. 다른 사람 절차는 경영자·관리자가 정리한다
      if (proc.createdBy !== scope.actor.userId && !hasPermission(scope.org.kind, scope.role, 'pc.manage')) {
        throw forbidden('다른 사람이 만든 절차는 경영자·관리자만 보관할 수 있습니다.');
      }
      await tx.update(pcProcedures).set({ archivedAt: new Date() }).where(eq(pcProcedures.id, id));
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'pc_procedure.archive', targetType: 'pc_procedure', targetId: id });
      return { id, archived: true };
    });
  });

  // PC 연결 프로그램 (사람 세션 없음)
  app.post('/api/pc-agent/pair', async (request) => {
    const input = pairPcInput.parse(request.body);
    return db.transaction(async (tx) => {
      const [grant] = await tx
        .update(pcPairingCodes)
        .set({ usedAt: new Date() })
        .where(and(eq(pcPairingCodes.codeHash, sha(input.code)), isNull(pcPairingCodes.usedAt), gte(pcPairingCodes.expiresAt, new Date())))
        .returning();
      if (!grant) throw new AppError(400, 'PC_CODE_INVALID', '연결 코드가 맞지 않거나 만료되었습니다.', '화면에서 새 연결 코드를 받아 2분 안에 입력하세요.');
      const [member] = await tx
        .select({ id: memberships.id, sandbox: organizations.sandbox })
        .from(memberships)
        .innerJoin(organizations, eq(organizations.id, memberships.orgId))
        .where(and(eq(memberships.orgId, grant.orgId), eq(memberships.userId, grant.userId), eq(memberships.status, 'active'), eq(organizations.status, 'active')));
      if (!member) throw new AppError(403, 'PC_ACCESS_ENDED', '연결 코드를 만든 사람의 사업체 권한이 없습니다.');
      if (realPcBlocked({ id: grant.orgId, sandbox: member.sandbox })) throw pcVirtualOnly();
      const secret = randomBytes(32).toString('base64url');
      const [device] = await tx
        .insert(pcDevices)
        .values({ orgId: grant.orgId, userId: grant.userId, name: input.name, platform: input.platform, agentVersion: input.agentVersion, credentialHash: sha(secret) })
        .returning({ id: pcDevices.id });
      await tx.update(pcPairingCodes).set({ deviceId: device!.id }).where(eq(pcPairingCodes.id, grant.id));
      // 방금 연결한 PC 를 지정 PC 로 둔다(다시 설치해 연결해도 업무가 옛 PC 로 가지 않게)
      await tx
        .insert(pcDesignations)
        .values({ orgId: grant.orgId, userId: grant.userId, deviceId: device!.id })
        .onConflictDoUpdate({ target: [pcDesignations.orgId, pcDesignations.userId], set: { deviceId: device!.id, updatedAt: new Date() } });
      await audit(tx, { actorUserId: grant.userId, orgId: grant.orgId, action: 'pc.pair', targetType: 'pc_device', targetId: device!.id, detail: { platform: input.platform } });
      return { deviceId: device!.id, credential: `pcd_${device!.id}.${secret}` };
    });
  });

  app.post('/api/pc-agent/heartbeat', async (request) => {
    const device = await authAgent(db, request);
    const caps = capabilitiesInput.parse(request.body ?? {});
    return db.transaction(async (tx) => {
      await tx
        .update(pcDevices)
        .set({ lastSeenAt: new Date(), capabilities: { folders: caps.folders, tasks: caps.tasks, updateError: caps.updateError ?? null }, ...(caps.agentVersion ? { agentVersion: caps.agentVersion } : {}) })
        .where(eq(pcDevices.id, device.id));
      await recoverLeases(tx, { deviceId: device.id });
      const [next] = await tx
        .select({ id: pcJobs.id })
        .from(pcJobs)
        .where(and(eq(pcJobs.deviceId, device.id), eq(pcJobs.status, 'queued')))
        .orderBy(pcJobs.createdAt)
        .limit(1)
        .for('update', { skipLocked: true });
      const update = updateFor(caps.agentVersion);
      // 새 판이 있을 때: 사람 확인을 기다리는 업무·진행 중인 절차가 있으면 연결 프로그램이 업데이트를 미룬다(hold)
      const hold = update ? await deviceBusy(tx, device.id) : false;
      if (!next) return { job: null, pollAfterMs: 5000, update, hold };
      const now = new Date();
      const [job] = await tx
        .update(pcJobs)
        .set({ status: 'running', attempts: sql`${pcJobs.attempts} + 1`, leaseUntil: new Date(now.getTime() + PC_LEASE_MS), startedAt: now })
        .where(and(eq(pcJobs.id, next.id), eq(pcJobs.status, 'queued')))
        .returning();
      return { job: job ? { id: job.id, kind: job.kind, input: job.input, leaseMs: PC_LEASE_MS } : null, pollAfterMs: 1000, update, hold };
    });
  });

  app.post('/api/pc-agent/jobs/:id/result', { bodyLimit: PC_RESULT_BYTES_MAX + 16 * 1024 }, async (request) => {
    const device = await authAgent(db, request);
    const { id } = idParam.parse(request.params);
    let input = pcJobResultInput.parse(request.body);
    // 결과가 너무 크면 거절하지 않고 실패로 기록한다(거절하면 PC 가 같은 업무를 다시 맡아 진짜 원인이 안 보인다)
    if (input.result !== undefined && JSON.stringify(input.result).length > PC_RESULT_BYTES_MAX) {
      input = { status: 'failed', error: { code: 'PC_RESULT_TOO_LARGE', message: 'PC 업무 결과가 너무 큽니다. 읽을 줄 수(maxRows)를 줄이거나 파일을 나눠 다시 요청하세요.' } };
    }
    return db.transaction(async (tx) => {
      const [row] = await tx
        .update(pcJobs)
        .set({
          status: input.status,
          result: input.result ?? null,
          error: input.status === 'failed' ? (input.error ?? { code: 'PC_TASK_FAILED', message: 'PC 에서 실패했습니다.' }) : null,
          finishedAt: new Date(),
          leaseUntil: null,
        })
        .where(and(eq(pcJobs.id, id), eq(pcJobs.deviceId, device.id), eq(pcJobs.status, 'running')))
        .returning();
      if (!row) throw conflict('PC_JOB_NOT_RUNNING', '실행 중인 업무가 아닙니다 (임대 만료·취소·해제).', '결과를 버리고 다음 업무를 받으세요.');
      await advanceRun(tx, row);
      return { id: row.id, status: row.status };
    });
  });
}
