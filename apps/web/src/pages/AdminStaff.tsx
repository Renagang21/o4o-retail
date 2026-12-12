import { adminDutyHint, adminDutyLabel, adminDuties, adminRoleLabel, type AdminDuty, type AdminRole } from '@o4o-retail/shared';
import { useContext, useState, type FormEvent } from 'react';
import { api } from '../api';
import { apexHref } from '../site';
import { Badge, DataTable, Empty, ErrorNote, Field, Section, confirmDialog, formatDate, useAction, useLoad } from '../ui';
import { AdminAccessContext } from './adminNav';

interface StaffRow {
  userId: string;
  name: string;
  email: string;
  role: AdminRole;
  duties: AdminDuty[];
  grantedAt: string;
  grantedBy: string | null;
  revokedAt: string | null;
  withdrawn: boolean;
  google: boolean;
  active: boolean;
}
interface InvitationRow {
  id: string;
  email: string;
  role: AdminRole;
  duties: AdminDuty[];
  expiresAt: string;
  createdAt: string;
  expired: boolean;
}

const dutyText = (r: { role: AdminRole; duties: AdminDuty[] }) => (r.role === 'admin' ? '모든 업무' : r.duties.map((d) => adminDutyLabel[d]).join(' · ') || '없음');

/**
 * 담당 업무 고르기(대표자 결정 D3·12-1): 처음에는 아무것도 고르지 않은 상태. 전체 선택·전체 해제가 있다.
 */
function DutyPicker({ value, onChange, legend }: { value: AdminDuty[]; onChange: (next: AdminDuty[]) => void; legend: string }) {
  const toggle = (d: AdminDuty) => onChange(value.includes(d) ? value.filter((x) => x !== d) : adminDuties.filter((x) => x === d || value.includes(x)));
  return (
    <fieldset className="choice-list">
      <legend>{legend}</legend>
      <div className="form-inline">
        <button type="button" className="btn btn-sm" onClick={() => onChange([...adminDuties])} disabled={value.length === adminDuties.length}>
          전체 선택
        </button>
        <button type="button" className="btn btn-sm" onClick={() => onChange([])} disabled={value.length === 0}>
          전체 해제
        </button>
        <span className="muted small">{value.length}개 고름</span>
      </div>
      {adminDuties.map((d) => (
        <label key={d} className="check">
          <input type="checkbox" checked={value.includes(d)} onChange={() => toggle(d)} />
          <span>
            <strong>{adminDutyLabel[d]}</strong> <span className="muted small">{adminDutyHint[d]}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * 관리자·운영자 지정(전체 관리자 전용). 초대 → 본인 수락(Google 연결 필수, 7일) → 바로 그 권한.
 * 바꾸거나 해제하면 다음 요청부터 반영된다. 자기 자신은 바꾸지 못하고, 마지막 전체 관리자는 강등·해제할 수 없다.
 */
export function AdminStaff() {
  const me = useContext(AdminAccessContext).userId;
  const data = useLoad(() => api<{ staff: StaffRow[]; invitations: InvitationRow[] }>('/api/admin/staff'), []);
  const action = useAction();
  const [invite, setInvite] = useState<{ email: string; role: AdminRole; duties: AdminDuty[] }>({ email: '', role: 'operator', duties: [] });
  const [sent, setSent] = useState<{ email: string; link: string } | null>(null);
  const [editing, setEditing] = useState<{ row: StaffRow; role: AdminRole; duties: AdminDuty[] } | null>(null);

  const needsDuty = invite.role === 'operator' && invite.duties.length === 0;
  const submitInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (invite.role === 'admin' && !(await confirmDialog(`${invite.email} 을(를) 전체 관리자로 초대합니다. 환불·약관·회원 탈퇴·관리자 지정을 포함한 모든 업무를 할 수 있게 됩니다. 계속할까요?`, { danger: true }))) return;
    await action.run(async () => {
      const r = await api<{ token: string }>('/api/admin/staff/invitations', { method: 'POST', body: invite });
      setSent({ email: invite.email, link: apexHref(`/my?staffInvite=${encodeURIComponent(r.token)}`) });
      setInvite({ email: '', role: 'operator', duties: [] });
      await data.reload();
    });
  };
  const saveEdit = async () => {
    if (!editing) return;
    const { row, role, duties } = editing;
    if (row.role !== role && !(await confirmDialog(`${row.name} 님의 역할을 ${adminRoleLabel[row.role]}에서 ${adminRoleLabel[role]}(으)로 바꿉니다. 다른 전체 관리자에게 알림이 갑니다. 계속할까요?`))) return;
    const ok = await action.run(() => api(`/api/admin/staff/${row.userId}`, { method: 'PATCH', body: role === 'admin' ? { role } : { role, duties } }));
    if (ok) {
      setEditing(null);
      await data.reload();
    }
  };
  const revoke = async (row: StaffRow) => {
    if (!(await confirmDialog(`${row.name} 님의 ${adminRoleLabel[row.role]} 지정을 해제합니다. 다음 요청부터 운영 관리 화면을 쓸 수 없습니다. 계속할까요?`, { danger: true, confirmLabel: '해제' }))) return;
    await action.run(async () => {
      await api(`/api/admin/staff/${row.userId}/revoke`, { method: 'POST' });
      await data.reload();
    });
  };
  const revokeInvite = async (i: InvitationRow) => {
    if (!(await confirmDialog(`${i.email} 초대를 취소합니다. 보낸 링크로 더는 수락할 수 없습니다.`))) return;
    await action.run(async () => {
      await api(`/api/admin/staff/invitations/${i.id}/revoke`, { method: 'POST' });
      await data.reload();
    });
  };

  const staff = data.data?.staff ?? [];
  return (
    <>
      <ErrorNote error={action.error ?? data.error} loads={[data]} />
      <Section title="관리자·운영자" aside={<span className="muted">지정 {staff.filter((s) => s.active).length}명</span>}>
        <DataTable
          caption="관리자·운영자 목록"
          rows={staff}
          rowKey={(r) => r.userId}
          empty={<Empty>지정된 사람이 없습니다.</Empty>}
          columns={[
            {
              key: 'name',
              header: '이름',
              cell: (r) => (
                <>
                  {r.name} {r.userId === me && <Badge>나</Badge>}
                  <div className="muted small">{r.email}</div>
                </>
              ),
            },
            { key: 'role', header: '역할', cell: (r) => <Badge tone={r.role === 'admin' ? 'ok' : 'neutral'}>{adminRoleLabel[r.role]}</Badge> },
            { key: 'duties', header: '담당 업무', className: 'small', cell: dutyText },
            {
              key: 'state',
              header: '상태',
              cell: (r) =>
                r.revokedAt ? (
                  <Badge tone="warn">해제 {formatDate(r.revokedAt)}</Badge>
                ) : r.withdrawn ? (
                  <Badge tone="bad">회원 탈퇴</Badge>
                ) : !r.google ? (
                  <Badge tone="warn">Google 미연결</Badge>
                ) : (
                  <Badge tone="ok">사용 중</Badge>
                ),
            },
            { key: 'granted', header: '지정', className: 'muted small', cell: (r) => `${formatDate(r.grantedAt)}${r.grantedBy ? ` · ${r.grantedBy}` : ''}` },
            {
              key: 'actions',
              header: '',
              className: 'actions',
              cell: (r) =>
                r.active &&
                r.userId !== me && (
                  <>
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => setEditing({ row: r, role: r.role, duties: r.duties })}>
                      바꾸기
                    </button>
                    <button className="btn btn-sm btn-danger" disabled={action.busy} onClick={() => void revoke(r)}>
                      해제
                    </button>
                  </>
                ),
            },
          ]}
        />
        {editing && (
          <div className="stack-sm card">
            <strong>{editing.row.name} 님 역할·담당 업무</strong>
            <Field label="역할">
              <select value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value as AdminRole })}>
                <option value="operator">{adminRoleLabel.operator}</option>
                <option value="admin">{adminRoleLabel.admin}</option>
              </select>
            </Field>
            {editing.role === 'operator' && <DutyPicker legend="담당 업무" value={editing.duties} onChange={(duties) => setEditing({ ...editing, duties })} />}
            <p className="muted small">바꾸면 그 사람의 다음 요청부터 바로 반영됩니다. 운영자는 다른 사람에게 업무를 다시 맡길 수 없습니다.</p>
            <div className="form-inline">
              <button className="btn btn-primary" disabled={action.busy || (editing.role === 'operator' && editing.duties.length === 0)} onClick={() => void saveEdit()}>
                저장
              </button>
              <button className="btn" onClick={() => setEditing(null)}>
                취소
              </button>
              {editing.role === 'operator' && editing.duties.length === 0 && <span className="small muted">담당 업무를 하나 이상 고르세요. 모두 빼려면 해제하세요.</span>}
            </div>
          </div>
        )}
      </Section>

      <Section title="초대하기">
        <form className="stack-sm" onSubmit={(e) => void submitInvite(e)}>
          <div className="form grid-2">
            <Field label="이메일" hint="받는 사람은 이 이메일의 O4O Retail 계정으로 로그인해 수락합니다(Google 연결 필요).">
              <input type="email" required value={invite.email} maxLength={200} onChange={(e) => setInvite({ ...invite, email: e.target.value.trim() })} />
            </Field>
            <Field label="역할">
              <select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value as AdminRole, duties: [] })}>
                <option value="operator">{adminRoleLabel.operator}(고른 업무만)</option>
                <option value="admin">{adminRoleLabel.admin}(모든 업무)</option>
              </select>
            </Field>
          </div>
          {invite.role === 'operator' && <DutyPicker legend="맡길 업무(처음에는 아무것도 고르지 않음)" value={invite.duties} onChange={(duties) => setInvite({ ...invite, duties })} />}
          <div className="form-inline">
            <button className="btn btn-primary" disabled={action.busy || !invite.email.includes('@') || needsDuty}>
              초대 보내기
            </button>
            <span className="muted small">초대는 7일 동안 유효합니다. 같은 이메일로 다시 보내면 이전 초대는 취소됩니다.</span>
          </div>
        </form>
        {sent && (
          <p className="note note-ok">
            {sent.email} 에게 초대 메일을 보냈습니다. 메일이 오지 않으면 이 링크를 직접 전하세요: <span className="mono small">{sent.link}</span>
          </p>
        )}
      </Section>

      <Section title="수락 전 초대" aside={<span className="muted">{data.data?.invitations.length ?? 0}건</span>}>
        <DataTable
          caption="수락 전 초대"
          rows={data.data?.invitations ?? []}
          rowKey={(i) => i.id}
          empty={<Empty>수락을 기다리는 초대가 없습니다.</Empty>}
          columns={[
            { key: 'email', header: '이메일', cell: (i) => i.email },
            { key: 'role', header: '역할', cell: (i) => adminRoleLabel[i.role] },
            { key: 'duties', header: '담당 업무', className: 'small', cell: dutyText },
            { key: 'expires', header: '기한', cell: (i) => (i.expired ? <Badge tone="warn">기한 지남</Badge> : <span className="muted">{formatDate(i.expiresAt)}까지</span>) },
            {
              key: 'actions',
              header: '',
              className: 'actions',
              cell: (i) => (
                <button className="btn btn-sm" disabled={action.busy} onClick={() => void revokeInvite(i)}>
                  초대 취소
                </button>
              ),
            },
          ]}
        />
      </Section>
    </>
  );
}
