import type { MemberRole, MemberStatus } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, can, roleLabel, type MembershipView } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad, confirmDialog } from '../ui';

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
  const [mailed, setMailed] = useState(false);
  const isOwner = can(m, 'members.approve');

  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const decide = async (id: string, decision: 'approve' | 'revoke', confirmText?: string) => {
    if (confirmText && !(await confirmDialog(confirmText))) return;
    return action.run(async () => {
      await api(`/api/org/members/${id}/${decision}`, { method: 'POST', org: m.orgId });
      await list.reload();
    });
  };
  const revokeInvite = async (id: string, email: string) => {
    if (!(await confirmDialog(`${email} 초대를 취소할까요? 보낸 링크는 바로 쓸 수 없게 됩니다.`))) return;
    return action.run(async () => {
      await api(`/api/org/invitations/${id}/revoke`, { method: 'POST', org: m.orgId });
      await list.reload();
    });
  };

  return (
    <div className="stack">
      <Section title="구성원 초대">
        <form
          className="form-inline"
          onSubmit={async (e) => {
            e.preventDefault();
            await action.run(async () => {
              const res = await api<{ token: string; mailed: boolean }>('/api/org/invitations', {
                method: 'POST',
                org: m.orgId,
                body: { email, role },
              });
              setLink(`${window.location.origin}/?invite=${encodeURIComponent(res.token)}`);
              setMailed(res.mailed);
              setEmail('');
              await list.reload();
            });
          }}
        >
          <input type="email" aria-label="초대할 이메일" placeholder="초대할 이메일" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <select aria-label="초대할 역할" value={role} onChange={(e) => setRole(e.target.value as 'staff' | 'manager')}>
            <option value="staff">직원</option>
            {isOwner && <option value="manager">관리자</option>}
          </select>
          <button className="btn btn-primary" disabled={action.busy}>
            초대 링크 만들기
          </button>
        </form>
        {link && (
          <div className="note note-info">
            <strong>
              {mailed
                ? '초대 메일을 보냈습니다. 메일이 안 왔다면 아래 링크를 직접 전달하세요(지금 한 번만 표시됩니다).'
                : '초대 링크는 지금 한 번만 표시됩니다. 초대받는 분에게 직접 전달하세요.'}
            </strong>
            <code className="copy">{link}</code>
            <button
              className="btn btn-sm"
              onClick={() =>
                navigator.clipboard
                  .writeText(link)
                  .then(() => setCopied('ok'))
                  .catch(() => setCopied('fail'))
              }
            >
              복사
            </button>
            {copied && (
              <span className="small" role="status">
                {copied === 'ok' ? '복사했습니다.' : '복사하지 못했습니다. 링크를 길게 눌러 직접 복사하세요.'}
              </span>
            )}
          </div>
        )}
      </Section>
      <ErrorNote error={action.error ?? list.error} loads={[list]} />
      <Section title="구성원">
        {list.data && list.data.members.length === 0 && <Empty>구성원이 없습니다.</Empty>}
        <table className="table table-cards">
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
                <td>
                  {isOwner && x.role !== 'owner' && x.status === 'active' ? (
                    <select
                      aria-label={`${x.name} 역할`}
                      value={x.role}
                      disabled={action.busy}
                      onChange={async (e) => {
                        const role = e.target.value as 'manager' | 'staff';
                        if (!(await confirmDialog(`${x.name}님의 역할을 ${roleLabel[role]}(으)로 바꿀까요? ${role === 'manager' ? '관리자는 발주 보내기·구성원 초대·콘텐츠 관리 등을 할 수 있습니다.' : '직원은 발주 초안·조회 등 일부 업무만 할 수 있습니다.'}`))) return;
                        await action.run(async () => {
                          await api(`/api/org/members/${x.id}/role`, { method: 'POST', org: m.orgId, body: { role } });
                          await list.reload();
                        });
                      }}
                    >
                      <option value="manager">{roleLabel.manager}</option>
                      <option value="staff">{roleLabel.staff}</option>
                    </select>
                  ) : (
                    roleLabel[x.role]
                  )}
                </td>
                <td>
                  <Badge tone={statusBadge[x.status][1]}>{statusBadge[x.status][0]}</Badge>
                </td>
                <td className="actions">
                  {isOwner && x.role !== 'owner' && x.status === 'pending_approval' && (
                    <button
                      className="btn btn-sm btn-primary"
                      disabled={action.busy}
                      onClick={() =>
                        decide(
                          x.id,
                          'approve',
                          `${x.name}(${x.email})님을 ${roleLabel[x.role]}(으)로 승인할까요? 승인하면 바로 이 사업체의 ${roleLabel[x.role]} 업무를 볼 수 있습니다.`,
                        )
                      }
                    >
                      최종 승인
                    </button>
                  )}
                  {isOwner && x.role !== 'owner' && x.status === 'pending_approval' && (
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => decide(x.id, 'revoke', `${x.name}님의 가입을 거절할까요?`)}>
                      승인 거절
                    </button>
                  )}
                  {isOwner && x.role !== 'owner' && x.status === 'active' && (
                    <button
                      className="btn btn-sm"
                      disabled={action.busy}
                      onClick={() => decide(x.id, 'revoke', `${x.name}님을 구성원에서 해제할까요? 연결한 PC 와 외부 AI 연결도 이 사업체에서는 쓸 수 없게 됩니다.`)}
                    >
                      구성원 해제
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      {isOwner && list.data && <TransferOwner m={m} members={list.data.members} />}
      {list.data && list.data.invitations.length > 0 && (
        <Section title="수락 대기 초대">
          <ul className="plain">
            {list.data.invitations.map((i) => (
              <li key={i.id}>
                {i.email} · {roleLabel[i.role]} <span className="muted">· {formatDate(i.expiresAt)} 만료</span>{' '}
                {(isOwner || i.role === 'staff') && (
                  <button className="btn btn-sm btn-link" disabled={action.busy} onClick={() => revokeInvite(i.id, i.email)}>
                    초대 취소
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

/** 경영자 넘기기: 받는 사람 이메일을 다시 적어 확인한다. 넘긴 사람은 관리자가 된다. */
function TransferOwner({ m, members }: { m: MembershipView; members: MembersResponse['members'] }) {
  const candidates = members.filter((x) => x.role !== 'owner' && x.status === 'active');
  const [to, setTo] = useState('');
  const [email, setEmail] = useState('');
  const action = useAction();
  const target = candidates.find((x) => x.id === to);
  return (
    <Section title="경영자 넘기기">
      <p className="muted">
        경영자 권한(구성원 최종 승인, 결제수단, 협업체·모집 신청)이 받는 사람에게 넘어가고, 나는 관리자가 됩니다. 되돌리려면 새 경영자가 다시 넘겨야 합니다.
      </p>
      {candidates.length === 0 ? (
        <Empty>넘길 수 있는 구성원이 없습니다. 최종 승인된 구성원에게만 넘길 수 있습니다.</Empty>
      ) : (
        <form
          className="form-inline"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!target || !(await confirmDialog(`${target.name}님에게 경영자를 넘길까요? 나는 관리자가 됩니다.`))) return;
            if (await action.run(() => api('/api/org/transfer-owner', { method: 'POST', org: m.orgId, body: { membershipId: to, confirmEmail: email.trim() } }))) {
              window.location.reload();
            }
          }}
        >
          <select value={to} onChange={(e) => setTo(e.target.value)} required aria-label="받는 구성원">
            <option value="">받는 구성원</option>
            {candidates.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({roleLabel[x.role]})
              </option>
            ))}
          </select>
          <input type="email" placeholder="받는 사람 이메일 다시 적기" value={email} onChange={(e) => setEmail(e.target.value)} required aria-label="받는 사람 이메일 확인" />
          <button className="btn" disabled={action.busy || !to}>
            경영자 넘기기
          </button>
        </form>
      )}
      <ErrorNote error={action.error} />
    </Section>
  );
}
