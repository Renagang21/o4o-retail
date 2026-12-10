import { useState, type ReactNode } from 'react';
import { storePurposeLabel, storePurposes, type StorePurpose } from '@o4o-retail/shared';
import { api, type MembershipView } from '../api';
import { Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';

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
    <Section title="활동 기록">
      <p className="muted small">구성원·외부 AI·업무 AI 가 이 사업체에서 한 일을 보여 줍니다. 기록은 2년 동안 보관합니다.</p>
      <ErrorNote error={first.error ?? action.error} loads={[first]} />
      {first.data?.length === 0 && <Empty>아직 기록이 없습니다.</Empty>}
      {rows.length > 0 && (
        <div className="table-scroll">
          <table className="table table-cards">
            <thead>
              <tr>
                <th>때</th>
                <th>누가</th>
                <th>무엇을</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="muted">{formatDate(r.at)}</td>
                  <td>{r.actorName}</td>
                  <td title={r.action}>{r.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {first.data?.length === PAGE && full && (
        <button className="btn btn-sm" disabled={action.busy} onClick={loadMore}>
          더 보기
        </button>
      )}
    </Section>
  );
}

/** 사업체 화면 위: 지금 처리할 일(누르면 그 화면으로) */
export function HomeSignals({ m, onOpen, tabs, empty = null }: { m: MembershipView; onOpen: (tab: string) => void; tabs: string[]; empty?: ReactNode }) {
  const signals = useLoad(() => api<{ signals: HomeSignal[] }>('/api/org/home', { org: m.orgId }), [m.orgId]);
  const shown = (signals.data?.signals ?? []).filter((s) => tabs.includes(s.tab));
  if (!shown.length) return signals.data ? <>{empty}</> : null;
  return (
    <div className="signals" aria-label="처리할 일">
      {shown.map((s) => (
        <button key={s.key} className="signal" onClick={() => onOpen(s.tab)}>
          {s.label} <strong>{s.count}</strong>
        </button>
      ))}
    </div>
  );
}

interface OnboardingStep {
  key: string;
  label: string;
  hint: string;
  tab: string;
  done: boolean;
  optional: boolean;
}

/** 첫 사용 안내: 처음 해 둘 일. 필수 일을 다 하면 사라지고, 접어 둘 수 있다(이 브라우저에만 기억) */
export function Onboarding({ m, onOpen, tabs }: { m: MembershipView; onOpen: (tab: string) => void; tabs: string[] }) {
  const key = `o4o:onboarding-hidden:${m.orgId}`;
  const [hidden, setHidden] = useState(() => localStorage.getItem(key) === '1');
  const r = useLoad(() => api<{ purposes: StorePurpose[] | null; steps: OnboardingStep[] }>('/api/org/onboarding', { org: m.orgId }), [m.orgId]);
  const [picked, setPicked] = useState<StorePurpose[]>([]);
  const action = useAction();
  const steps = (r.data?.steps ?? []).filter((s) => tabs.includes(s.tab));
  const required = steps.filter((s) => !s.optional);
  // 매장 경영자·관리자: 이용 목적을 아직 고르지 않았으면 먼저 묻는다(목적별 안내)
  const askPurpose = m.kind === 'store' && m.role !== 'staff' && r.data && r.data.purposes === null;
  if (hidden || !steps.length || (!askPurpose && required.every((s) => s.done))) return null;
  const doneCount = steps.filter((s) => s.done).length;
  return (
    <section className="card onboarding" aria-label="첫 사용 안내">
      <div className="row-actions">
        <strong>처음 해 둘 일</strong>
        <span className="small muted">
          {doneCount} / {steps.length} 완료
        </span>
        <button
          className="btn btn-sm"
          style={{ marginLeft: 'auto' }}
          onClick={() => {
            localStorage.setItem(key, '1');
            setHidden(true);
          }}
        >
          접기
        </button>
      </div>
      {askPurpose && (
        <div className="stack-sm">
          <p className="small">이 매장에서 O4O 로 무엇을 하실지 고르면, 그 일에 맞는 순서로 안내합니다(나중에 바꿀 수 있음).</p>
          <div className="row-actions">
            {storePurposes.map((p) => (
              <label key={p} className="check">
                <input type="checkbox" checked={picked.includes(p)} onChange={(e) => setPicked(e.target.checked ? [...picked, p] : picked.filter((x) => x !== p))} />{' '}
                {storePurposeLabel[p]}
              </label>
            ))}
            <button
              className="btn btn-sm btn-primary"
              disabled={action.busy || picked.length === 0}
              onClick={() => action.run(async () => { await api('/api/org/onboarding/purposes', { method: 'POST', org: m.orgId, body: { purposes: picked } }); await r.reload(); })}
            >
              이렇게 쓰기
            </button>
          </div>
        </div>
      )}
      <ol className="onboarding-steps">
        {steps.map((s) => (
          <li key={s.key} className={s.done ? 'is-done' : ''}>
            <button className="link" onClick={() => onOpen(s.tab)}>
              {s.done ? '✓ ' : ''}
              {s.label}
            </button>
            {s.optional && <span className="small muted"> (선택)</span>}
            {!s.done && <div className="small muted">{s.hint}</div>}
          </li>
        ))}
      </ol>
    </section>
  );
}
