import { MANUALS_PER_ORG_MAX, manualSensitiveFindings, programManualInput, type ProgramManualView } from '@o4o-retail/shared';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { DbOrTx } from '../db/client.js';
import { programManuals, user } from '../db/schema/index.js';
import { csvRows, kstText } from '../http/csv.js';
import { requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { badRequest, conflict, notFound } from '../http/errors.js';
import { hasPermission } from '../http/permissions.js';

/*
 * PC 업무 프로그램 매뉴얼(사업체별). PC 를 쓰는 사업체(매장·공급자)의 구성원이 보고 적는다.
 * - 등록은 선택이다. 어떤 업무도 매뉴얼을 조건으로 하지 않는다.
 * - 글로만 저장하고, 비밀번호·주민등록번호·카드번호·개인 키처럼 보이는 값은 거절한다.
 * - 고치기·지우기는 쓴 사람 또는 경영자·관리자(pc.manage). 지우기는 보관(archivedAt)이며 감사 기록을 남긴다.
 * - 외부 AI(MCP) 도구는 아직 없다(개발 1 범위, 후속 검토).
 */

const idParam = z.object({ id: z.uuid() });

function rejectSensitive(...texts: string[]) {
  const found = [...new Set(texts.flatMap((t) => manualSensitiveFindings(t)))];
  if (found.length) {
    throw badRequest('MANUAL_SENSITIVE', `매뉴얼에 넣지 않을 정보가 있습니다: ${found.join(', ')}.`, '계정·비밀번호·인증서·고객 정보는 지우고 다시 저장하세요.');
  }
}

const canManage = (scope: OrgScope) => hasPermission(scope.org.kind, scope.role, 'pc.manage');

type Row = typeof programManuals.$inferSelect & { createdByName: string | null };
const view = (scope: OrgScope, r: Row, withBody: boolean): ProgramManualView => ({
  id: r.id,
  programName: r.programName,
  programVersion: r.programVersion,
  title: r.title,
  sourceNote: r.sourceNote,
  ...(withBody ? { body: r.body } : {}),
  createdByName: r.createdByName ?? '',
  updatedAt: r.updatedAt.toISOString(),
  createdAt: r.createdAt.toISOString(),
  canEdit: r.createdBy === scope.actor.userId || canManage(scope),
});

async function load(db: DbOrTx, scope: OrgScope, id: string): Promise<Row> {
  const [row] = await db
    .select({ m: programManuals, createdByName: user.name })
    .from(programManuals)
    .leftJoin(user, eq(user.id, programManuals.createdBy))
    .where(and(eq(programManuals.id, id), eq(programManuals.orgId, scope.org.id), isNull(programManuals.archivedAt)));
  if (!row) throw notFound('매뉴얼');
  return { ...row.m, createdByName: row.createdByName };
}

export async function listProgramManuals(db: DbOrTx, scope: OrgScope): Promise<ProgramManualView[]> {
  const rows = await db
    .select({ m: programManuals, createdByName: user.name })
    .from(programManuals)
    .leftJoin(user, eq(user.id, programManuals.createdBy))
    .where(and(eq(programManuals.orgId, scope.org.id), isNull(programManuals.archivedAt)))
    .orderBy(programManuals.programName, desc(programManuals.updatedAt))
    .limit(MANUALS_PER_ORG_MAX);
  return rows.map((r) => view(scope, { ...r.m, createdByName: r.createdByName }, false));
}

/** 처음 시작하기 안내용: 보관하지 않은 매뉴얼 수 */
export async function countProgramManuals(db: DbOrTx, orgId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(programManuals)
    .where(and(eq(programManuals.orgId, orgId), isNull(programManuals.archivedAt)));
  return r?.n ?? 0;
}

/** 자료 묶음 내보내기(사업체 자료 반환) */
export async function programManualsCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({ m: programManuals })
    .from(programManuals)
    .where(eq(programManuals.orgId, scope.org.id))
    .orderBy(programManuals.programName, programManuals.createdAt)
    .limit(10_000);
  return csvRows(
    ['프로그램', '버전', '제목', '내용', '원본 위치 메모', '만든 시각', '고친 시각', '보관 시각'],
    rows.map(({ m }) => [m.programName, m.programVersion, m.title, m.body, m.sourceNote, kstText(m.createdAt), kstText(m.updatedAt), m.archivedAt ? kstText(m.archivedAt) : '']),
  );
}

export function programManualRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  app.get('/api/org/program-manuals', async (request) => listProgramManuals(db, await requireOrg(ctx, request, 'pc.use')));

  app.get('/api/org/program-manuals/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'pc.use');
    return view(scope, await load(db, scope, idParam.parse(request.params).id), true);
  });

  app.post('/api/org/program-manuals', async (request) => {
    const scope = await requireOrg(ctx, request, 'pc.use');
    const input = programManualInput.parse(request.body);
    rejectSensitive(input.title, input.body, input.sourceNote, input.programName);
    return db.transaction(async (tx) => {
      // 같은 사업체의 동시 등록이 상한을 넘지 않게 사업체 단위로 줄 세운다
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`program-manuals:${scope.org.id}`}))`);
      if ((await countProgramManuals(tx, scope.org.id)) >= MANUALS_PER_ORG_MAX) {
        throw conflict('MANUAL_LIMIT', `매뉴얼은 사업체마다 ${MANUALS_PER_ORG_MAX}개까지 둡니다.`, '쓰지 않는 매뉴얼을 지운 뒤 다시 등록하세요.');
      }
      const [row] = await tx
        .insert(programManuals)
        .values({ orgId: scope.org.id, ...input, createdBy: scope.actor.userId, updatedBy: scope.actor.userId })
        .returning();
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'program_manual.create', targetType: 'program_manual', targetId: row!.id, detail: { programName: input.programName } });
      return view(scope, { ...row!, createdByName: scope.actor.name }, true);
    });
  });

  app.post('/api/org/program-manuals/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'pc.use');
    const { id } = idParam.parse(request.params);
    const input = programManualInput.parse(request.body);
    rejectSensitive(input.title, input.body, input.sourceNote, input.programName);
    return db.transaction(async (tx) => {
      const before = await load(tx, scope, id);
      if (before.createdBy !== scope.actor.userId && !canManage(scope)) throw notFound('매뉴얼');
      const [row] = await tx
        .update(programManuals)
        .set({ ...input, updatedBy: scope.actor.userId, updatedAt: new Date() })
        .where(and(eq(programManuals.id, id), eq(programManuals.orgId, scope.org.id), isNull(programManuals.archivedAt)))
        .returning();
      if (!row) throw notFound('매뉴얼');
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'program_manual.update', targetType: 'program_manual', targetId: id });
      return view(scope, { ...row, createdByName: before.createdByName }, true);
    });
  });

  app.post('/api/org/program-manuals/:id/archive', async (request) => {
    const scope = await requireOrg(ctx, request, 'pc.use');
    const { id } = idParam.parse(request.params);
    return db.transaction(async (tx) => {
      const before = await load(tx, scope, id);
      if (before.createdBy !== scope.actor.userId && !canManage(scope)) throw notFound('매뉴얼');
      await tx.update(programManuals).set({ archivedAt: new Date(), updatedBy: scope.actor.userId }).where(and(eq(programManuals.id, id), eq(programManuals.orgId, scope.org.id)));
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'program_manual.archive', targetType: 'program_manual', targetId: id });
      return { id, archived: true };
    });
  });
}
