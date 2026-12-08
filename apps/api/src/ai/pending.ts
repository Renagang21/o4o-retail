import { decideApplicationInput } from '@o4o-retail/shared';
import { and, desc, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Db } from '../db/client.js';
import { aiPendingActions, recruitmentApplications, recruitments } from '../db/schema/index.js';
import { resolveOrgScope, type Actor, type OrgScope } from '../http/context.js';
import { AppError } from '../http/errors.js';
import { decideApplication } from '../modules/cooperation.js';

/**
 * 외부 AI 위험 업무의 ‘화면 확인 후 실행’.
 * 외부 AI 는 요청만 만들고, 회원이 Retail 화면에서 내용을 보고 실행해야 업무가 바뀐다(ARCH 3·6-6).
 */
const PENDING_TTL_MS = 24 * 3_600_000;

const parseDecide = (raw: unknown) => {
  const { applicationId, ...rest } = z.object({ applicationId: z.uuid() }).loose().parse(raw);
  return { applicationId, input: decideApplicationInput.parse(rest) };
};
const decisionLabel = { approve: '승인', reject: '반려', terminate: '거래 종료' } as const;

/** 실행할 수 있는 요청 종류: 권한·실행 함수 */
const PENDING_TOOLS = {
  decide_recruitment_application: {
    permission: 'recruitments.manage' as const,
    run: (db: Db, scope: OrgScope, args: unknown) => {
      const { applicationId, input } = parseDecide(args);
      return decideApplication(db, scope, applicationId, input);
    },
  },
};
export type PendingTool = keyof typeof PENDING_TOOLS;

/** 외부 AI: 판매 매장 신청 결정 요청을 만든다(실행하지 않음) */
export async function requestDecideApplication(db: Db, scope: OrgScope, channel: string, raw: unknown) {
  const { applicationId, input } = parseDecide(raw);
  const args = { applicationId, ...input };
  const [row] = await db
    .select({ store: recruitments.title, status: recruitmentApplications.status })
    .from(recruitmentApplications)
    .innerJoin(recruitments, eq(recruitments.id, recruitmentApplications.recruitmentId))
    .where(and(eq(recruitmentApplications.id, applicationId), eq(recruitments.supplierOrgId, scope.org.id)));
  if (!row) throw new AppError(404, 'NOT_FOUND', '모집 신청을 찾을 수 없습니다.', 'list_recruitment_applications 로 신청 ID 를 확인하세요.');
  const reason = 'reason' in input && input.reason ? ` · 사유: ${input.reason}` : '';
  const summary = `판매 매장 신청 ${decisionLabel[input.decision]} — 모집 「${row.store}」${reason}`;
  const [pending] = await db
    .insert(aiPendingActions)
    .values({
      orgId: scope.org.id,
      userId: scope.actor.userId,
      channel,
      tool: 'decide_recruitment_application',
      args,
      summary: summary.slice(0, 300),
      expiresAt: new Date(Date.now() + PENDING_TTL_MS),
    })
    .returning();
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'ai_pending.create', targetType: 'ai_pending_action', targetId: pending!.id, detail: { tool: pending!.tool, channel } });
  return {
    status: 'pending_confirmation',
    pendingId: pending!.id,
    summary: pending!.summary,
    expiresAt: pending!.expiresAt,
    nextAction: '아직 실행되지 않았습니다. 사용자에게 O4O Retail 화면의 ‘AI 연결 → 확인 대기’에서 내용을 보고 실행하도록 안내하세요.',
  };
}

/** 회원 화면: 내가 받은 확인 대기(사업체 전체, 최근 50건) */
export async function listPendingActions(db: Db, actor: Actor) {
  const rows = await db
    .select()
    .from(aiPendingActions)
    .where(eq(aiPendingActions.userId, actor.userId))
    .orderBy(desc(aiPendingActions.createdAt))
    .limit(50);
  const now = Date.now();
  return rows.map((r) => ({
    id: r.id,
    orgId: r.orgId,
    tool: r.tool,
    summary: r.summary,
    status: r.status === 'pending' && r.expiresAt.getTime() < now ? 'expired' : r.status,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    decidedAt: r.decidedAt,
    result: r.result,
  }));
}

/** 회원 화면: 실행 또는 거절. 실행은 지금 권한으로 다시 확인한다(그 사이 권한이 바뀌었으면 거절) */
export async function decidePendingAction(db: Db, actor: Actor, id: string, decision: 'run' | 'reject') {
  const [claimed] = await db
    .update(aiPendingActions)
    .set({ status: decision === 'run' ? 'running' : 'rejected', decidedAt: new Date() })
    .where(and(eq(aiPendingActions.id, id), eq(aiPendingActions.userId, actor.userId), eq(aiPendingActions.status, 'pending'), gt(aiPendingActions.expiresAt, new Date())))
    .returning();
  if (!claimed) throw new AppError(409, 'PENDING_NOT_AVAILABLE', '이미 처리했거나 만료된 요청입니다.', '외부 AI 에게 다시 요청하세요.');
  if (decision === 'reject') {
    await audit(db, { actorUserId: actor.userId, orgId: claimed.orgId, action: 'ai_pending.reject', targetType: 'ai_pending_action', targetId: id, detail: { tool: claimed.tool } });
    return { status: 'rejected' as const };
  }
  const def = PENDING_TOOLS[claimed.tool as PendingTool];
  try {
    if (!def) throw new AppError(400, 'AI_TOOL_UNKNOWN', '실행할 수 없는 요청입니다.');
    const scope = await resolveOrgScope(db, actor, claimed.orgId, def.permission);
    const result = await def.run(db, scope, claimed.args);
    await db.update(aiPendingActions).set({ status: 'done', result: result as object }).where(eq(aiPendingActions.id, id));
    await audit(db, { actorUserId: actor.userId, orgId: claimed.orgId, action: 'ai_pending.execute', targetType: 'ai_pending_action', targetId: id, detail: { tool: claimed.tool, channel: claimed.channel } });
    return { status: 'done' as const, result };
  } catch (err) {
    const message = err instanceof AppError ? err.message : '실행하지 못했습니다.';
    await db.update(aiPendingActions).set({ status: 'failed', result: { error: message } }).where(eq(aiPendingActions.id, id));
    throw err;
  }
}
