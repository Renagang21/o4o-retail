import type { MemberRole, MemberStatus } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, roleLabel, type MembershipView } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';

interface MembersResponse {
  members: { id: string; name: string; email: string; role: MemberRole; status: MemberStatus; approvedAt: string | null }[];
  invitations: { id: string; email: string; role: MemberRole; expiresAt: string }[];
}

const statusBadge: Record<MemberStatus, [string, 'ok' | 'warn' | 'bad']> = {
  active: ['이용 중', 'ok'],
  pending_approval: ['승인 대기', 'warn'],
  revoked: ['해제됨', 'bad'],
};

export function Members({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<MembersResponse>('/api/org/members', { org: m.orgId }), [m.orgId]);
  const action = useAction();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'staff' | 'manager'>('staff');
  const [link, setLink] = useState<string | null>(null);
  const isOwner = m.role === 'owner';

  const decide = (id: string, decision: 'approve' | 'revoke') =>
    action.run(async () => {
      await api(`/api/org/members/${id}/${decision}`, { method: 'POST', org: m.orgId });
      await list.reload();
    });

  return (
    <div className="stack">
      <Section title="구성원 초대">
        <form
          className="form-inline"
          onSubmit={async (e) => {
            e.preventDefault();
            await action.run(async () => {
              const res = await api<{ token: string }>('/api/org/invitations', {
                method: 'POST',
                org: m.orgId,
                body: { email, role },
              });
              setLink(`${window.location.origin}/?invite=${encodeURIComponent(res.token)}`);
              setEmail('');
              await list.reload();
            });
          }}
        >
          <input type="email" placeholder="초대할 이메일" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <select value={role} onChange={(e) => setRole(e.target.value as 'staff' | 'manager')}>
            <option value="staff">직원</option>
            {isOwner && <option value="manager">관리자</option>}
          </select>
          <button className="btn btn-primary" disabled={action.busy}>
            초대 링크 만들기
          </button>
        </form>
        {link && (
          <div className="note note-info">
            <strong>초대 링크는 지금 한 번만 표시됩니다. 초대받는 분에게 직접 전달하세요.</strong>
            <code className="copy">{link}</code>
            <button className="btn btn-sm" onClick={() => navigator.clipboard.writeText(link)}>
              복사
            </button>
          </div>
        )}
      </Section>
      <ErrorNote error={action.error ?? list.error} />
      <Section title="구성원">
        {list.data && list.data.members.length === 0 && <Empty>구성원이 없습니다.</Empty>}
        <table className="table">
          <thead>
            <tr>
              <th>이름</th>
              <th>이메일</th>
              <th>역할</th>
              <th>상태</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.data?.members.map((x) => (
              <tr key={x.id}>
                <td>{x.name}</td>
                <td className="muted">{x.email}</td>
                <td>{roleLabel[x.role]}</td>
                <td>
                  <Badge tone={statusBadge[x.status][1]}>{statusBadge[x.status][0]}</Badge>
                </td>
                <td className="actions">
                  {isOwner && x.role !== 'owner' && x.status === 'pending_approval' && (
                    <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => decide(x.id, 'approve')}>
                      최종 승인
                    </button>
                  )}
                  {isOwner && x.role !== 'owner' && x.status !== 'revoked' && (
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => decide(x.id, 'revoke')}>
                      해제
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      {list.data && list.data.invitations.length > 0 && (
        <Section title="수락 대기 초대">
          <ul className="plain">
            {list.data.invitations.map((i) => (
              <li key={i.id}>
                {i.email} · {roleLabel[i.role]} <span className="muted">· {formatDate(i.expiresAt)} 만료</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
