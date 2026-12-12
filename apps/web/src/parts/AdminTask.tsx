import { activityLabel, adminTaskKinds, adminTaskStateLabel, type AdminPage, type AdminTaskKindKey, type AdminTaskMarkState } from '@o4o-retail/shared';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api';
import { Badge, ErrorNote, confirmDialog, formatDate, noticeDialog, promptDialog, useAction, useLoad } from '../ui';

/*
 * 관리자 처리 업무 공통 부품(IR 6-3·12-3, A3).
 * - 업무 상태: 대기 → 확인 중(담당자) → 보류(사유) → 완료(실제 처리). 보완 요청(사유)은 신청자 답을 기다린다.
 * - ReviewButtons: 승인·반려(사유 필수)·보완 요청(사유 필수) 세 가지로 맞춘다. 되돌리기 어려운 처리는 확인 창을 거친다.
 * - runBulk: 고른 여러 건을 차례로 처리하고 결과 창에 성공·실패 건과 사유를 보인다.
 */

export interface TaskMark {
  kind: AdminTaskKindKey;
  targetId: string;
  state: AdminTaskMarkState;
  stateLabel: string;
  reason: string | null;
  assigneeUserId: string | null;
  assigneeName: string | null;
  updatedAt: string;
}

/** 한 업무 종류의 표시(행마다 상태를 붙인다) */
export function useTaskMarks(kind: AdminTaskKindKey) {
  const marks = useLoad(() => api<{ items: TaskMark[] }>(`/api/admin/tasks?kind=${kind}`), [kind]);
  const byId = useMemo(() => new Map((marks.data?.items ?? []).map((m) => [m.targetId, m])), [marks.data]);
  return { byId, reload: marks.reload, error: marks.error };
}

const stateTone: Record<'pending' | AdminTaskMarkState, 'neutral' | 'ok' | 'warn' | 'bad'> = {
  pending: 'neutral',
  in_review: 'ok',
  on_hold: 'warn',
  needs_changes: 'warn',
};

/** 업무 상태 표시(대기·확인 중 ○○·보류·보완 요청 중) */
export function TaskStateBadge({ mark }: { mark?: TaskMark | null }) {
  const state = mark?.state ?? 'pending';
  return (
    <Badge tone={stateTone[state]}>
      {adminTaskStateLabel[state]}
      {mark?.state === 'in_review' && mark.assigneeName ? ` · ${mark.assigneeName}` : ''}
    </Badge>
  );
}

/** 업무 상태 거르기 선택(대기·확인 중·보류·보완 요청 중·전체) */
export type TaskFilter = 'all' | 'pending' | AdminTaskMarkState;
export function TaskFilterSelect({ value, onChange }: { value: TaskFilter; onChange: (v: TaskFilter) => void }) {
  return (
    <select aria-label="업무 상태" value={value} onChange={(e) => onChange(e.target.value as TaskFilter)}>
      <option value="all">모든 상태</option>
      {(Object.keys(adminTaskStateLabel) as ('pending' | AdminTaskMarkState)[]).map((s) => (
        <option key={s} value={s}>
          {adminTaskStateLabel[s]}
        </option>
      ))}
    </select>
  );
}
export const matchesTaskFilter = (filter: TaskFilter, mark?: TaskMark | null) => filter === 'all' || (mark?.state ?? 'pending') === filter;

/** 확인 시작·보류·보완 요청·대기로 되돌리기 */
export function TaskMarkButtons({ kind, id, mark, onDone }: { kind: AdminTaskKindKey; id: string; mark?: TaskMark | null; onDone: () => void | Promise<void> }) {
  const action = useAction();
  const changes = 'changes' in adminTaskKinds[kind] && adminTaskKinds[kind].changes;
  const send = (body: object) =>
    action.run(async () => {
      await api(`/api/admin/tasks/${kind}/${id}`, { method: 'POST', body });
      await onDone();
    });
  const ask = async (action: 'hold' | 'needs_changes') => {
    const reason = await promptDialog(
      action === 'hold' ? '이 업무를 보류합니다. 처리하지 않은 채로 목록·건수에 남습니다.' : '신청한 사업체에 보완을 요청합니다. 사유가 알림으로 전달됩니다.',
      { label: action === 'hold' ? '보류 사유' : '보완 요청 내용', required: true, multiline: true },
    );
    if (reason) void send({ action, reason });
  };
  const state = mark?.state ?? 'pending';
  return (
    <>
      {state !== 'in_review' && (
        <button type="button" className="btn btn-sm" disabled={action.busy} onClick={() => void send({ action: 'claim' })}>
          확인 시작
        </button>
      )}
      {state !== 'on_hold' && (
        <button type="button" className="btn btn-sm" disabled={action.busy} onClick={() => void ask('hold')}>
          보류
        </button>
      )}
      {changes && state !== 'needs_changes' && (
        <button type="button" className="btn btn-sm" disabled={action.busy} onClick={() => void ask('needs_changes')}>
          보완 요청
        </button>
      )}
      {state !== 'pending' && (
        <button type="button" className="btn btn-sm btn-ghost" disabled={action.busy} onClick={() => void send({ action: 'release' })}>
          대기로
        </button>
      )}
      <ErrorNote error={action.error} />
    </>
  );
}

/**
 * 승인·반려 단추. 반려는 사유 필수(신청자에게 전달), 승인은 confirm 문구가 있으면 확인 창을 거친다.
 * 결정 함수는 부모가 준다(업무마다 주소가 달라서).
 */
export function ReviewButtons({
  approveLabel = '승인',
  rejectLabel = '반려',
  approveConfirm,
  rejectPrompt = '반려합니다. 사유가 신청자에게 전달됩니다.',
  onApprove,
  onReject,
  busy,
}: {
  approveLabel?: string;
  rejectLabel?: string;
  approveConfirm?: string;
  rejectPrompt?: string;
  onApprove?: () => unknown;
  onReject?: (reason: string) => unknown;
  busy?: boolean;
}) {
  return (
    <>
      {onApprove && (
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={busy}
          onClick={async () => {
            if (approveConfirm && !(await confirmDialog(approveConfirm))) return;
            await onApprove();
          }}
        >
          {approveLabel}
        </button>
      )}
      {onReject && (
        <button
          type="button"
          className="btn btn-sm btn-danger"
          disabled={busy}
          onClick={async () => {
            const reason = await promptDialog(rejectPrompt, { label: '반려 사유', required: true, multiline: true, danger: true, confirmLabel: rejectLabel });
            if (reason) await onReject(reason);
          }}
        >
          {rejectLabel}
        </button>
      )}
    </>
  );
}

export interface HistoryRow {
  id: string;
  action: string;
  actorUserId: string | null;
  actorName: string | null;
  targetType: string;
  targetId: string;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

const noteOf = (d: Record<string, unknown> | null) => {
  if (!d) return null;
  const v = d.reason ?? d.note ?? d.resolution;
  return typeof v === 'string' && v ? v : null;
};

/** 처리 이력 목록(오래된 것부터). 상세 서랍 '처리 이력' 탭과 내가 처리한 일이 함께 쓴다 */
export function HistoryList({ rows, empty = '처리 기록이 없습니다.' }: { rows: HistoryRow[]; empty?: ReactNode }) {
  if (rows.length === 0) return <p className="muted small">{empty}</p>;
  return (
    <ol className="history">
      {rows.map((r) => (
        <li key={r.id}>
          <div className="history-what">{activityLabel(r.action)}</div>
          <div className="muted small">
            {formatDate(r.createdAt)} · {r.actorName ?? (r.actorUserId ? '탈퇴 회원' : '자동 처리')}
          </div>
          {noteOf(r.detail) && <div className="history-note small">{noteOf(r.detail)}</div>}
        </li>
      ))}
    </ol>
  );
}

/** 한 업무의 처리 이력(서버에서 불러온다) */
export function TaskHistory({ kind, id, version = 0 }: { kind: AdminTaskKindKey; id: string; version?: number }) {
  const h = useLoad(() => api<{ mark: TaskMark | null; items: HistoryRow[] }>(`/api/admin/tasks/${kind}/${id}/history`), [kind, id, version]);
  return (
    <>
      <ErrorNote error={h.error} loads={[h]} />
      {h.data && (
        <>
          <p className="small">
            지금 상태: <TaskStateBadge mark={h.data.mark} />
            {h.data.mark?.reason && <span className="muted"> — {h.data.mark.reason}</span>}
          </p>
          <HistoryList rows={h.data.items} />
        </>
      )}
    </>
  );
}

/** 쪽 나누기(전체 수 + 이전·다음) */
export function Pager<T>({ page, onPage }: { page: AdminPage<T> | null | undefined; onPage: (p: number) => void }) {
  if (!page || page.total <= page.size) return page ? <p className="pager muted small">전체 {page.total}건</p> : null;
  const last = Math.max(1, Math.ceil(page.total / page.size));
  return (
    <nav className="pager" aria-label="쪽 이동">
      <span className="muted small">
        전체 {page.total}건 · {page.page}/{last}쪽
      </span>
      <button type="button" className="btn btn-sm" disabled={page.page <= 1} onClick={() => onPage(page.page - 1)}>
        이전
      </button>
      <button type="button" className="btn btn-sm" disabled={page.page >= last} onClick={() => onPage(page.page + 1)}>
        다음
      </button>
    </nav>
  );
}

/**
 * 일괄 처리: 차례로 처리하고 결과 창에 성공·실패 건과 사유를 보인다(IR 6-3 5항).
 * 서버 쪽 한 건 처리 함수를 그대로 쓴다(일괄 전용 주소를 따로 두지 않는다).
 */
export async function runBulk<T>(items: T[], name: (x: T) => string, run: (x: T) => Promise<unknown>, what: string) {
  const failed: string[] = [];
  let ok = 0;
  for (const x of items) {
    try {
      await run(x);
      ok += 1;
    } catch (e) {
      failed.push(`· ${name(x)}: ${e instanceof Error ? e.message : '처리하지 못했습니다'}`);
    }
  }
  await noticeDialog(`${what} 결과\n성공 ${ok}건 · 실패 ${failed.length}건${failed.length ? `\n\n${failed.join('\n')}` : ''}`);
}

/** 목록에서 고른 행 하나의 상세 서랍 상태(열기·닫기·다시 읽기 번호) */
export function useDrawer<T>() {
  const [open, setOpen] = useState<T | null>(null);
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  return { open, setOpen, close: () => setOpen(null), version, bump };
}

/** 업무 상태가 바뀐 뒤 목록과 서랍을 함께 새로 고치는 도우미 */
export function useRefresh(...reloads: (() => unknown)[]) {
  return useCallback(async () => {
    await Promise.all(reloads.map((r) => r()));
  }, reloads); // eslint-disable-line react-hooks/exhaustive-deps
}

