import type { CooperativeMembershipStatus } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, type MembershipView } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad, confirmDialog } from '../ui';

const statusView: Record<CooperativeMembershipStatus, [string, 'ok' | 'warn' | 'bad' | 'neutral']> = {
  applied: ['결정 대기', 'warn'],
  approved: ['참여 중', 'ok'],
  rejected: ['거절', 'bad'],
  left: ['탈퇴', 'neutral'],
  removed: ['제명', 'bad'],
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
              {m.role === 'owner' && (c.status === 'approved' || c.status === 'applied') && (
                <button
                  className="btn btn-sm"
                  disabled={action.busy}
                  onClick={() =>
                    action.run(async () => {
                      const word = c.status === 'approved' ? '탈퇴' : '신청 철회';
                      if (!(await confirmDialog(`${c.name} 협동조합 ${word}할까요? 매장 자료와 Retail 이용은 그대로입니다. 다시 참여하려면 새로 신청합니다.`))) return;
                      await api(`/api/org/cooperatives/${c.cooperativeOrgId}/leave`, { method: 'POST', org: m.orgId });
                      await mine.reload();
                    })
                  }
                >
                  {c.status === 'approved' ? '탈퇴' : '신청 철회'}
                </button>
              )}
            </li>
          ))}
        </ul>
        <ErrorNote error={mine.error ?? (m.role === 'owner' ? null : action.error)} loads={[mine]} />
      </Section>
      <StoreCoopNotices m={m} />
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
            <select aria-label="가입할 협동조합" value={choice} onChange={(e) => setChoice(e.target.value)} required>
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
  const decide = (id: string, d: 'approve' | 'reject' | 'remove', reason?: string) =>
    action.run(async () => {
      await api(`/api/org/cooperative-members/${id}/${d}`, { method: 'POST', org: m.orgId, body: reason ? { reason } : {} });
      await list.reload();
    });
  const remove = (id: string, name: string) => {
    const reason = window.prompt(`${name} 매장을 제명합니다. 매장에 안내할 사유를 적어 주세요(2자 이상).`);
    if (reason && reason.trim().length >= 2) void decide(id, 'remove', reason.trim());
  };

  return (
    <Section title="참여 매장">
      <ErrorNote error={action.error ?? list.error} loads={[list]} />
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
                {s.status === 'approved' && (
                  <button className="btn btn-sm" disabled={action.busy} onClick={() => remove(s.storeOrgId, s.name)}>
                    제명
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

interface StoreNotice {
  id: string;
  cooperativeName: string;
  title: string;
  body: string;
  requiresAck: boolean;
  createdAt: string;
  ackAt: string | null;
}

/** 매장: 참여 중인 협동조합의 공지. 확인이 필요한 공지는 경영자·관리자가 확인 표시 */
function StoreCoopNotices({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<StoreNotice[]>('/api/org/cooperative-notices', { org: m.orgId }), [m.orgId]);
  const action = useAction();
  const canAck = m.role !== 'staff';
  if (!list.data?.length && !list.error) return null;
  return (
    <Section title="협동조합 공지" aside={<span className="muted">{list.data?.filter((n) => n.requiresAck && !n.ackAt).length ?? 0}건 확인 필요</span>}>
      <ErrorNote error={action.error ?? list.error} loads={[list]} />
      <ul className="plain notice-list">
        {list.data?.map((n) => (
          <li key={n.id}>
            <div className="notice-head">
              <strong>{n.title}</strong>
              <span className="muted small">
                {n.cooperativeName} · {formatDate(n.createdAt)}
              </span>
              {n.requiresAck && (n.ackAt ? <Badge tone="ok">확인함</Badge> : <Badge tone="warn">확인 필요</Badge>)}
            </div>
            <p className="pre">{n.body}</p>
            {n.requiresAck && !n.ackAt && canAck && (
              <button
                className="btn btn-sm btn-primary"
                disabled={action.busy}
                onClick={() =>
                  action.run(async () => {
                    await api(`/api/org/cooperative-notices/${n.id}/ack`, { method: 'POST', org: m.orgId });
                    await list.reload();
                  })
                }
              >
                확인했습니다
              </button>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

interface CoopNotice {
  id: string;
  title: string;
  body: string;
  requiresAck: boolean;
  createdAt: string;
  archivedAt: string | null;
  acks: number;
}

/** 협동조합 운영진: 참여 매장에 공지를 보내고 확인 현황을 본다 */
export function CoopNotices({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<{ members: number; notices: CoopNotice[] }>('/api/org/coop-notices', { org: m.orgId }), [m.orgId]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [requiresAck, setRequiresAck] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [acks, setAcks] = useState<{ storeOrgId: string; name: string; ackAt: string | null }[]>([]);
  const action = useAction();

  const showAcks = (id: string) =>
    action.run(async () => {
      setAcks(await api(`/api/org/coop-notices/${id}/acks`, { org: m.orgId }));
      setOpen(id);
    });

  return (
    <div className="stack">
      <Section title="공지 보내기" aside={<span className="muted">참여 매장 {list.data?.members ?? 0}곳</span>}>
        <form
          className="stack-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await action.run(() => api('/api/org/coop-notices', { method: 'POST', org: m.orgId, body: { title, body, requiresAck } }))) {
              setTitle('');
              setBody('');
              setRequiresAck(false);
              await list.reload();
            }
          }}
        >
          <input placeholder="제목" value={title} onChange={(e) => setTitle(e.target.value)} minLength={2} maxLength={120} required aria-label="공지 제목" />
          <textarea placeholder="내용" rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} required aria-label="공지 내용" />
          <label className="check">
            <input type="checkbox" checked={requiresAck} onChange={(e) => setRequiresAck(e.target.checked)} /> 참여 매장의 확인 표시 받기
          </label>
          <div>
            <button className="btn btn-primary" disabled={action.busy}>
              참여 매장에 보내기
            </button>
          </div>
        </form>
      </Section>
      <Section title="보낸 공지">
        <ErrorNote error={action.error ?? list.error} loads={[list]} />
        {list.data?.notices.length === 0 && <Empty>보낸 공지가 없습니다.</Empty>}
        <ul className="plain notice-list">
          {list.data?.notices.map((n) => (
            <li key={n.id} className={n.archivedAt ? 'is-dim' : ''}>
              <div className="notice-head">
                <strong>{n.title}</strong>
                <span className="muted small">{formatDate(n.createdAt)}</span>
                {n.archivedAt && <Badge>내림</Badge>}
                {n.requiresAck && (
                  <button className="link" onClick={() => showAcks(n.id)}>
                    확인 {n.acks}/{list.data?.members ?? 0}
                  </button>
                )}
                {!n.archivedAt && (
                  <button
                    className="link"
                    disabled={action.busy}
                    onClick={() =>
                      action.run(async () => {
                        await api(`/api/org/coop-notices/${n.id}/archive`, { method: 'POST', org: m.orgId });
                        await list.reload();
                      })
                    }
                  >
                    내리기
                  </button>
                )}
              </div>
              <p className="pre">{n.body}</p>
              {open === n.id && (
                <ul className="plain small">
                  {acks.map((a) => (
                    <li key={a.storeOrgId}>
                      {a.name} — {a.ackAt ? <Badge tone="ok">{formatDate(a.ackAt)} 확인</Badge> : <Badge tone="warn">미확인</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
