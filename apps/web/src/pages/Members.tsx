import type { MemberRole, MemberStatus } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, can, roleLabel, type MembershipView } from '../api';
import { Badge, DataTable, Empty, ErrorNote, ListWorkspace, Section, formatDate, listState, useAction, useListQuery, useLoad, usePage, confirmDialog, type RowAction } from '../ui';
import { apexHref } from '../site';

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
  const [inviting, setInviting] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'staff' | 'manager'>('staff');
  const [link, setLink] = useState<string | null>(null);
  const [mailed, setMailed] = useState(false);
  const isOwner = can(m, 'members.approve');
  // 검색어·상태 조건은 주소(?members.q=·members.status=)에 남는다
  const [filter, setFilter] = useListQuery('members', { q: '', status: '' });
  const [q, setQ] = useState(filter.q);
  const needle = filter.q.trim().toLowerCase();
  const rows = (list.data?.members ?? []).filter(
    (x) => (!filter.status || x.status === filter.status) && (!needle || x.name.toLowerCase().includes(needle) || x.email.toLowerCase().includes(needle)),
  );
  const page = usePage(rows, filter);

  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const decide = (id: string, decision: 'approve' | 'revoke') =>
    action.run(async () => {
      await api(`/api/org/members/${id}/${decision}`, { method: 'POST', org: m.orgId });
      await list.reload();
    });
  const changeRole = (id: string, role: 'manager' | 'staff') =>
    action.run(async () => {
      await api(`/api/org/members/${id}/role`, { method: 'POST', org: m.orgId, body: { role } });
      await list.reload();
    });
  const revokeInvite = (id: string) =>
    action.run(async () => {
      await api(`/api/org/invitations/${id}/revoke`, { method: 'POST', org: m.orgId });
      await list.reload();
    });

  type Member = MembersResponse['members'][number];
  const memberMenu = (x: Member): { name: string; actions: RowAction[]; inline?: RowAction } => {
    const editable = isOwner && x.role !== 'owner';
    const pending = editable && x.status === 'pending_approval';
    const active = editable && x.status === 'active';
    return {
      name: x.name,
      inline: {
        label: '최종 승인',
        hidden: !pending,
        confirm: `${x.name}(${x.email})님을 ${roleLabel[x.role]}(으)로 승인할까요? 승인하면 바로 이 사업체의 ${roleLabel[x.role]} 업무를 볼 수 있습니다.`,
        onClick: () => decide(x.id, 'approve'),
      },
      actions: [
        { label: '승인 거절', hidden: !pending, confirm: `${x.name}님의 가입을 거절할까요?`, onClick: () => decide(x.id, 'revoke') },
        {
          label: '관리자로 바꾸기',
          hidden: !active || x.role === 'manager',
          confirm: `${x.name}님의 역할을 ${roleLabel.manager}(으)로 바꿀까요? 관리자는 발주 보내기·구성원 초대·콘텐츠 관리 등을 할 수 있습니다.`,
          onClick: () => changeRole(x.id, 'manager'),
        },
        {
          label: '직원으로 바꾸기',
          hidden: !active || x.role === 'staff',
          confirm: `${x.name}님의 역할을 ${roleLabel.staff}(으)로 바꿀까요? 직원은 발주 초안·조회 등 일부 업무만 할 수 있습니다.`,
          onClick: () => changeRole(x.id, 'staff'),
        },
        {
          label: '구성원 해제',
          danger: true,
          hidden: !active,
          confirm: `${x.name}님을 구성원에서 해제할까요? 연결한 PC 와 외부 AI 연결도 이 사업체에서는 쓸 수 없게 됩니다.`,
          onClick: () => decide(x.id, 'revoke'),
        },
      ],
    };
  };

  const inviteButton = (
    <button type="button" className="btn btn-primary" onClick={() => setInviting(true)}>
      구성원 초대
    </button>
  );

  return (
    <div className="stack">
      {(inviting || link) && (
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
                // 초대 메일과 같은 대표 주소로(업무 공간 주소면 한 번 더 옮겨 간다)
                setLink(new URL(apexHref(`/?invite=${encodeURIComponent(res.token)}`), window.location.origin).href);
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
            <button
              type="button"
              className="btn"
              onClick={() => {
                setInviting(false);
                setLink(null);
              }}
            >
              닫기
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
      )}
      <ListWorkspace
        title="구성원"
        actions={!inviting && !link ? inviteButton : undefined}
        {...listState(list)}
        isEmpty={rows.length === 0}
        filterActive={!!needle || !!filter.status}
        emptyMessage="구성원이 없습니다."
        noResultsMessage="조건에 맞는 구성원이 없습니다."
        filters={
          <form
            className="form-inline"
            onSubmit={(e) => {
              e.preventDefault();
              setFilter({ q: q.trim() });
            }}
          >
            <input placeholder="이름·이메일 일부" value={q} onChange={(e) => setQ(e.target.value)} aria-label="구성원 검색어" />
            <select value={filter.status} onChange={(e) => setFilter({ status: e.target.value })} aria-label="구성원 상태">
              <option value="">모든 상태</option>
              {(Object.keys(statusBadge) as MemberStatus[]).map((k) => (
                <option key={k} value={k}>
                  {statusBadge[k][0]}
                </option>
              ))}
            </select>
            <button className="btn btn-sm">찾기</button>
          </form>
        }
        pagination={page.pagination}
      >
        <ErrorNote error={action.error} />
        <DataTable
          caption="구성원 목록"
          rows={page.rows}
          rowKey={(x) => x.id}
          columns={[
            {
              key: 'name',
              header: '이름',
              sort: (x) => x.name,
              cell: (x) => (
                <>
                  {x.name}
                  <div className="small muted">{x.email}</div>
                </>
              ),
            },
            { key: 'role', header: '역할', sort: (x) => roleLabel[x.role], cell: (x) => roleLabel[x.role] },
            { key: 'status', header: '상태', cell: (x) => <Badge tone={statusBadge[x.status][1]}>{statusBadge[x.status][0]}</Badge> },
            { key: 'approvedAt', header: '승인일', sort: (x) => x.approvedAt, className: 'muted', cell: (x) => (x.approvedAt ? formatDate(x.approvedAt) : '—') },
          ]}
          menu={memberMenu}
        />
      </ListWorkspace>
      {isOwner && list.data && <TransferOwner m={m} members={list.data.members} />}
      {list.data && list.data.invitations.length > 0 && (
        <ListWorkspace title="수락 대기 초대" isEmpty={false}>
          <DataTable
            caption="수락 대기 초대"
            rows={list.data.invitations}
            rowKey={(i) => i.id}
            columns={[
              { key: 'email', header: '이메일', cell: (i) => i.email },
              { key: 'role', header: '역할', cell: (i) => roleLabel[i.role] },
              { key: 'expiresAt', header: '만료', className: 'muted', cell: (i) => formatDate(i.expiresAt) },
            ]}
            menu={(i) => ({
              name: i.email,
              actions: [
                {
                  label: '초대 취소',
                  danger: true,
                  hidden: !(isOwner || i.role === 'staff'),
                  confirm: `${i.email} 초대를 취소할까요? 보낸 링크는 바로 쓸 수 없게 됩니다.`,
                  onClick: () => revokeInvite(i.id),
                },
              ],
            })}
          />
        </ListWorkspace>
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
