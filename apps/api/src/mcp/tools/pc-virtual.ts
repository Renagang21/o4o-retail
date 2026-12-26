import { pcTasks } from '@o4o-retail/shared';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { DEMO_PC, DEMO_PC_NOTICE, demoPcResult, type DemoPcError } from '../../demo-pc-data.js';
import { REVIEW_PC, REVIEW_PC_NOTICE, reviewPcResult } from '../../review-pc-data.js';
import type { OrgScope } from '../../http/context.js';
import { importRequests } from '../../db/schema/index.js';
import { AppError, notFound } from '../../http/errors.js';
import { requestFingerprint, requestIdReused } from '../../http/idempotency.js';
import type { ToolCtx } from '../define.js';
import { aiResult } from './pc-common.js';

/**
 * 외부 AI PC 3개 도구의 공용 체험 가상 처리기(o4o-management #45 8050460257 B안).
 * 보호 ON·Demo 매장·Demo 계정이 모두 맞을 때(자료 demo-pc-data), 또는 심사용 지정 쌍(review-virtual-pc.ts, 자료 review-pc-data)일 때만 불린다(사업체 권한 확인의 demoVirtual 판정). 실제 기기·페어링·작업 큐·파일·창 모듈을 쓰지 않고
 * demo-pc-data.ts(개발 2팀 자료)의 demoPcResult 만 읽고, 결과는 실제와 같은 aiResult 로 줄인다(연락처 가림·행 수 제한 동일). 지원은 읽기 두 가지(files.list·excel.read)뿐이고 나머지 업무·절차는 거절한다.
 * 결과는 기존 import_requests 표에 요청 ID 로 남겨 재전송·결과 조회(get_pc_task)에 쓴다(새 표 없음, 정리는 개발 2팀 Demo 정리 대상).
 */
export const VIRTUAL_PC_TASKS = ['files.list', 'excel.read'] as const;
type VirtualKind = (typeof VIRTUAL_PC_TASKS)[number];
const ROWS_MAX = 100;

const invalid = (message: string) => new AppError(400, 'PC_REQUEST_INVALID', message, 'get_pc_connection 의 tasks 와 그 업무의 칸만 넣으세요.');
/** 자료 함수의 오류 모양을 거절로 바꾼다(실제 실행으로 넘기지 않음). 코드는 연결 프로그램과 같은 이름 */
const REJECT = { DEMO_PC_UNSUPPORTED: 400, PC_FOLDER_UNKNOWN: 404, PC_FILE_NOT_FOUND: 404 } as const;
type VirtualData = {
  pc: { name: string; platform: string; online: boolean; agentVersion: string; folders: readonly string[] };
  notice: string;
  result: (kind: string, input: { folder?: string; file?: string; maxRows?: number; extension?: string }) => Record<string, unknown> | DemoPcError;
};
const DEMO_DATA: VirtualData = { pc: DEMO_PC, notice: DEMO_PC_NOTICE, result: (k, i) => demoPcResult(k, i) };
const REVIEW_DATA: VirtualData = { pc: REVIEW_PC, notice: REVIEW_PC_NOTICE, result: (k, i) => reviewPcResult(k, i) };
/** 사업체 권한 확인이 정한 자료(심사용 지정 쌍이면 review, 그 밖의 가상 범위는 공용 Demo) */
const dataOf = (scope: Pick<OrgScope, 'virtualPc'>) => (scope.virtualPc === 'review' ? REVIEW_DATA : DEMO_DATA);

const NEXT = '가상 PC 체험에서는 get_pc_connection 의 폴더와 files.list·excel.read 만 씁니다. 실제 매장 PC 업무는 정식 계정에서 PC 를 연결해 사용하세요.';

function runVirtual(data: VirtualData, kind: string, input: Record<string, unknown>) {
  if (!VIRTUAL_PC_TASKS.includes(kind as VirtualKind)) throw new AppError(400, 'DEMO_PC_UNSUPPORTED', '가상 PC 체험에서는 파일 목록(files.list)과 엑셀·CSV 읽기(excel.read)만 할 수 있습니다.', NEXT);
  const allowed: Record<VirtualKind, string[]> = { 'files.list': ['folder', 'extension'], 'excel.read': ['folder', 'file', 'sheet', 'maxRows'] };
  const extra = Object.keys(input).filter((k) => !allowed[kind as VirtualKind].includes(k));
  if (extra.length) throw invalid(`${kind} 에 쓰지 않는 칸입니다: ${extra.join(', ')}`);
  const raw = data.result(kind, { folder: input.folder as string, file: input.file as string, extension: input.extension as string, maxRows: (input.maxRows as number) ?? ROWS_MAX });
  if ('error' in raw) {
    const e = raw.error as { code: keyof typeof REJECT; message: string };
    throw new AppError(REJECT[e.code] ?? 400, e.code, e.message, NEXT);
  }
  return aiResult(kind, raw);
}

/** get_pc_connection(가상) */
export async function virtualPcConnection({ scope }: Pick<ToolCtx, 'scope'>) {
  const { pc, notice } = dataOf(scope);
  return {
    virtual: true,
    notice,
    designated: { name: pc.name, platform: pc.platform, online: pc.online, agentVersion: pc.agentVersion, folders: [...pc.folders], virtual: true },
    tasks: VIRTUAL_PC_TASKS.map((kind) => ({ kind, label: pcTasks[kind].label, risk: pcTasks[kind].risk, guide: pcTasks[kind].guide.split(/(?<=[.다])\s/)[0] })),
    guide: notice,
    screenUrl: null,
    procedures: [],
  };
}

type Stored = { virtualPc: true; job: Record<string, unknown> & { id: string } };

/** request_pc_task(가상): 같은 requestId·같은 입력은 같은 결과, 다른 입력이면 REQUEST_ID_REUSED */
export async function virtualPcRequest({ db, scope }: ToolCtx, raw: Record<string, unknown>) {
  const { requestId, kind, procedureId, note, elementType, ...fields } = raw as Record<string, unknown> & { requestId: string };
  const data = dataOf(scope);
  if (procedureId !== undefined || elementType !== undefined) runVirtual(data, 'procedure', {});
  const input = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
  const fingerprint = requestFingerprint(`demo-pc:${scope.actor.userId}`, { kind, input, note: note ?? '' });
  const prior = async () => {
    const [row] = await db.select().from(importRequests).where(and(eq(importRequests.orgId, scope.org.id), eq(importRequests.requestId, requestId)));
    if (!row) return null;
    if (row.fingerprint !== fingerprint || row.createdBy !== scope.actor.userId) throw requestIdReused();
    return (row.result as Stored).job;
  };
  const before = await prior();
  if (before) return before;
  const result = runVirtual(data, String(kind), input);
  const job = {
    type: 'task' as const,
    id: randomUUID(),
    kind: kind as string,
    label: pcTasks[kind as VirtualKind].label,
    risk: 'read' as const,
    status: 'completed' as const,
    input,
    result,
    error: null,
    finishedAt: new Date().toISOString(),
    nextAction: 'get_pc_task 에 이 id 를 넣으면 같은 가상 결과를 다시 볼 수 있습니다.',
    virtual: true,
    notice: data.notice,
  };
  const inserted = await db
    .insert(importRequests)
    .values({ orgId: scope.org.id, requestId, fingerprint, result: { virtualPc: true, job } satisfies Stored, createdBy: scope.actor.userId })
    .onConflictDoNothing()
    .returning({ id: importRequests.id });
  // 같은 requestId 가 동시에 들어오면 먼저 남은 결과를 돌려준다
  return inserted.length ? job : ((await prior()) ?? job);
}

/** get_pc_task(가상): 요청한 계정 본인의 가상 결과만 */
export async function virtualPcTask({ db, scope }: ToolCtx, { id, type }: { id: string; type?: 'task' | 'procedure' }) {
  if (type === 'procedure') throw notFound('PC 업무');
  const [row] = await db
    .select({ result: importRequests.result })
    .from(importRequests)
    .where(
      and(
        eq(importRequests.orgId, scope.org.id),
        eq(importRequests.createdBy, scope.actor.userId),
        sql`${importRequests.result}->>'virtualPc' = 'true'`,
        sql`${importRequests.result}->'job'->>'id' = ${id}`,
      ),
    )
    .limit(1);
  if (!row) throw notFound('PC 업무');
  return (row.result as Stored).job;
}
