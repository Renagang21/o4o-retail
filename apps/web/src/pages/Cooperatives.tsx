import type { CooperativeMembershipStatus } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, type MembershipView } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';

const statusView: Record<CooperativeMembershipStatus, [string, 'ok' | 'warn' | 'bad' | 'neutral']> = {
  applied: ['결정 대기', 'warn'],
  approved: ['참여 중', 'ok'],
  rejected: ['거절', 'bad'],
  left: ['탈퇴', 'neutral'],
};

/** 매장: 여러 협동조합에 참여할 수 있다. 신청은 경영자만. */
export function StoreCooperatives({ m }: { m: MembershipView }) {
  const mine = useLoad(
    () =>
      api<{ cooperativeOrgId: string; name: string; status: CooperativeMembershipStatus }[]>('/api/org/cooperatives', {
        org: m.orgId,
      }),
    [m.orgId],
  );
  const all = useLoad(() => api<{ id: string; name: string }[]>('/api/cooperatives'), []);
  const [choice, setChoice] = useState('');
  const action = useAction();
  const joined = new Set(mine.data?.filter((c) => c.status === 'applied' || c.status === 'approved').map((c) => c.cooperativeOrgId));
  const options = all.data?.filter((c) => !joined.has(c.id)) ?? [];

  return (
    <div className="stack">
      <Section title="참여 협동조합">
        {mine.data?.length === 0 && <Empty>참여 중인 협동조합이 없습니다.</Empty>}
        <ul className="plain">
          {mine.data?.map((c) => (
            <li key={c.cooperativeOrgId}>
              {c.name} <Badge tone={statusView[c.status][1]}>{statusView[c.status][0]}</Badge>
            </li>
          ))}
        </ul>
      </Section>
      {m.role === 'owner' && (
        <Section title="참여 신청">
          <p className="muted">협동조합별 가입 기준과 회비는 각 협동조합이 정합니다. 매장과 Retail 이용은 하나로 유지됩니다.</p>
          <form
            className="form-inline"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await action.run(() =>
                  api('/api/org/cooperatives', { method: 'POST', org: m.orgId, body: { cooperativeOrgId: choice } }),
                )
              ) {
                setChoice('');
                await mine.reload();
              }
            }}
          >
            <select value={choice} onChange={(e) => setChoice(e.target.value)} required>
              <option value="">협동조합 선택</option>
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button className="btn btn-primary" disabled={action.busy || !choice}>
              신청
            </button>
          </form>
          <ErrorNote error={action.error} />
        </Section>
      )}
    </div>
  );
}

/** 협동조합 운영자: 자기 협동조합의 참여 신청만 결정한다. */
export function CoopApplications({ m }: { m: MembershipView }) {
  const list = useLoad(
    () =>
      api<{ storeOrgId: string; name: string; status: CooperativeMembershipStatus; appliedAt: string }[]>(
        '/api/org/cooperative-members',
        { org: m.orgId },
      ),
    [m.orgId],
  );
  const action = useAction();
  const decide = (id: string, d: 'approve' | 'reject') =>
    action.run(async () => {
      await api(`/api/org/cooperative-members/${id}/${d}`, { method: 'POST', org: m.orgId });
      await list.reload();
    });

  return (
    <Section title="참여 매장">
      <ErrorNote error={action.error ?? list.error} />
      {list.data?.length === 0 && <Empty>참여 신청한 매장이 없습니다.</Empty>}
      <table className="table">
        <tbody>
          {list.data?.map((s) => (
            <tr key={s.storeOrgId}>
              <td>{s.name}</td>
              <td className="muted">{formatDate(s.appliedAt)}</td>
              <td>
                <Badge tone={statusView[s.status][1]}>{statusView[s.status][0]}</Badge>
              </td>
              <td className="actions">
                {s.status === 'applied' && (
                  <>
                    <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => decide(s.storeOrgId, 'approve')}>
                      승인
                    </button>
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => decide(s.storeOrgId, 'reject')}>
                      거절
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
