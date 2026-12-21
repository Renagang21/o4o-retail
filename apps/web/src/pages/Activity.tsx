import { useState, type ReactNode } from 'react';
import { api, type MembershipView } from '../api';
import { DataTable, ErrorNote, ListWorkspace, formatDate, listState, useAction, useLoad } from '../ui';
import { signalTarget, type WorkTarget } from '../parts/workTarget';

interface ActivityRow {
  id: string;
  at: string;
  action: string;
  label: string;
  targetType: string;
  actorName: string;
}
export interface HomeSignal {
  key: string;
  label: string;
  count: number;
  tab: string;
}

const PAGE = 50;

/** 경영자: 사업체에서 누가 무엇을 했는지(최근 순). 세부 내용은 각 업무 화면에서 본다 */
export function Activity({ m }: { m: MembershipView }) {
  const first = useLoad(() => api<ActivityRow[]>(`/api/org/activity?limit=${PAGE}`, { org: m.orgId }), [m.orgId]);
  const [more, setMore] = useState<ActivityRow[]>([]);
  const [full, setFull] = useState(true);
  const action = useAction();
  const rows = [...(first.data ?? []), ...more];
  const loadMore = () =>
    action.run(async () => {
      const page = await api<ActivityRow[]>(`/api/org/activity?limit=${PAGE}&before=${encodeURIComponent(rows[rows.length - 1]!.at)}`, { org: m.orgId });
      setMore([...more, ...page]);
      setFull(page.length === PAGE);
    });
  return (
    <ListWorkspace
      title="활동 기록"
      {...listState(first)}
      isEmpty={rows.length === 0}
      emptyMessage="아직 기록이 없습니다."
      pagination={
        first.data?.length === PAGE &&
        full && (
          <div className="pager">
            <span className="muted small">최근 {rows.length.toLocaleString('ko-KR')}건</span>
            <button className="btn btn-sm" disabled={action.busy} onClick={loadMore}>
              더 보기
            </button>
          </div>
        )
      }
    >
      <p className="muted small">구성원·외부 AI·업무 AI 가 이 사업체에서 한 일을 보여 줍니다. 기록은 2년 동안 보관합니다.</p>
      <ErrorNote error={action.error} />
      <DataTable
        caption="활동 기록"
        rows={rows}
        rowKey={(r) => r.id}
        columns={[
          { key: 'label', header: '무엇을', cell: (r) => <span title={r.action}>{r.label}</span> },
          { key: 'actor', header: '누가', cell: (r) => r.actorName },
          { key: 'at', header: '때', className: 'muted', cell: (r) => formatDate(r.at) },
        ]}
      />
    </ListWorkspace>
  );
}

/** 사업체 화면 위: 지금 처리할 일(누르면 그 화면으로) */
export function HomeSignals({ m, onOpen, tabs, empty = null }: { m: MembershipView; onOpen: (to: WorkTarget) => void; tabs: string[]; empty?: ReactNode }) {
  const signals = useLoad(() => api<{ signals: HomeSignal[] }>('/api/org/home', { org: m.orgId }), [m.orgId]);
  const shown = (signals.data?.signals ?? []).filter((s) => tabs.includes(s.tab));
  if (!shown.length) return signals.data ? <>{empty}</> : null;
  return (
    <div className="signals" aria-label="처리할 일">
      {shown.map((s) => (
        <button key={s.key} className="signal" onClick={() => onOpen(signalTarget(s))}>
          {s.label} <strong>{s.count}</strong>
        </button>
      ))}
    </div>
  );
}
