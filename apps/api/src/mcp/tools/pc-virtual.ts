import { pcTasks } from '@o4o-retail/shared';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { DEMO_PC, DEMO_PC_NOTICE } from '../../demo-pc-data.js';
import { importRequests } from '../../db/schema/index.js';
import { AppError, notFound } from '../../http/errors.js';
import { requestFingerprint, requestIdReused } from '../../http/idempotency.js';
import type { ToolCtx } from '../define.js';

/**
 * 외부 AI PC 3개 도구의 공용 체험 가상 처리기(o4o-management #45 8050460257 B안).
 * 보호 ON·Demo 매장·Demo 계정이 모두 맞을 때만 불린다(사업체 권한 확인의 demoVirtual 판정). 실제 기기·페어링·작업 큐·파일·창 모듈을 쓰지 않고
 * demo-pc-data.ts 의 합성 자료만 읽는다. 지원은 읽기 두 가지(files.list·excel.read)뿐이고 나머지 업무·절차는 거절한다.
 * 결과는 기존 import_requests 표에 요청 ID 로 남겨 재전송·결과 조회(get_pc_task)에 쓴다(새 표 없음, 정리는 개발 2팀 Demo 정리 대상).
 */
export const VIRTUAL_PC_TASKS = ['files.list', 'excel.read'] as const;
type VirtualKind = (typeof VIRTUAL_PC_TASKS)[number];
const ROWS_MAX = 100;

const unsupported = () =>
  new AppError(400, 'PC_VIRTUAL_UNSUPPORTED', '가상 체험 PC에서는 폴더 파일 목록(files.list)과 엑셀·CSV 읽기(excel.read)만 할 수 있습니다.', '실제 매장 PC 업무는 정식 계정에서 PC 를 연결해 사용하세요.');
const invalid = (message: string) => new AppError(400, 'PC_REQUEST_INVALID', message, 'get_pc_connection 의 tasks 와 그 업무의 칸만 넣으세요.');
const folderOf = (folder: unknown) => {
  if (typeof folder !== 'string' || !DEMO_PC.device.folders.includes(folder)) {
    throw new AppError(404, 'PC_FOLDER_NOT_FOUND', '등록되지 않은 폴더 별칭입니다.', `가상 체험 PC 의 폴더는 ${DEMO_PC.device.folders.join(', ')} 입니다.`);
  }
  return folder;
};

function runVirtual(kind: VirtualKind, input: Record<string, unknown>) {
  const allowed: Record<VirtualKind, string[]> = { 'files.list': ['folder', 'extension'], 'excel.read': ['folder', 'file', 'sheet', 'maxRows'] };
  const extra = Object.keys(input).filter((k) => !allowed[kind].includes(k));
  if (extra.length) throw invalid(`${kind} 에 쓰지 않는 칸입니다: ${extra.join(', ')}`);
  const folder = folderOf(input.folder);
  const inFolder = DEMO_PC.files.filter((f) => f.folder === folder);
  if (kind === 'files.list') {
    const ext = typeof input.extension === 'string' ? `.${input.extension}` : null;
    const files = inFolder.filter((f) => !ext || f.name.toLowerCase().endsWith(ext)).sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    return { folder, files: files.map((f) => ({ name: f.name, modifiedAt: f.modifiedAt })), total: files.length, onlySpreadsheets: true };
  }
  const file = inFolder.find((f) => f.name === input.file);
  if (!file) throw new AppError(404, 'PC_FILE_NOT_FOUND', '폴더에 그 파일이 없습니다.', 'files.list 로 파일 이름을 확인하세요.');
  const max = typeof input.maxRows === 'number' ? Math.min(input.maxRows, ROWS_MAX) : ROWS_MAX;
  return { file: file.name, header: file.header, rows: file.rows.slice(0, max), totalRows: file.rows.length, truncated: file.rows.length > max, personalInfoMasked: true };
}

/** get_pc_connection(가상) */
export async function virtualPcConnection() {
  return {
    virtual: true,
    notice: DEMO_PC_NOTICE,
    designated: { name: DEMO_PC.device.name, platform: DEMO_PC.device.platform, online: true, agentVersion: null, folders: DEMO_PC.device.folders },
    tasks: VIRTUAL_PC_TASKS.map((kind) => ({ kind, label: pcTasks[kind].label, risk: pcTasks[kind].risk, guide: pcTasks[kind].guide.split(/(?<=[.다])\s/)[0] })),
    guide: DEMO_PC_NOTICE,
    screenUrl: null,
    procedures: [],
  };
}

type Stored = { virtualPc: true; job: Record<string, unknown> & { id: string } };

/** request_pc_task(가상): 같은 requestId·같은 입력은 같은 결과, 다른 입력이면 REQUEST_ID_REUSED */
export async function virtualPcRequest({ db, scope }: ToolCtx, raw: Record<string, unknown>) {
  const { requestId, kind, procedureId, note, elementType, ...fields } = raw as Record<string, unknown> & { requestId: string };
  if (procedureId !== undefined || !VIRTUAL_PC_TASKS.includes(kind as VirtualKind) || elementType !== undefined) throw unsupported();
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
  const result = runVirtual(kind as VirtualKind, input);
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
    notice: DEMO_PC_NOTICE,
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
