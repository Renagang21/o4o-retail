import { adminDutyLabel, adminRoleLabel, type AdminDuty, type AdminRole } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, ApiFailure } from '../api';
import { ErrorNote, useAction } from '../ui';

/**
 * 운영 관리 초대 수락(My Home, /my?staffInvite=…). 초대받은 이메일의 계정이어야 하고 Google 이 연결돼 있어야 한다.
 * 수락하면 바로 그 역할·담당 업무로 운영 관리(admin.)에 Google 로그인할 수 있다.
 */
export function StaffInviteAccept({ token, email, onClose }: { token: string; email: string; onClose: () => void }) {
  const action = useAction();
  const [done, setDone] = useState<{ role: AdminRole; duties: AdminDuty[]; adminUrl: string } | null>(null);
  const clear = () => {
    const u = new URL(window.location.href);
    u.searchParams.delete('staffInvite');
    window.history.replaceState(null, '', u.pathname + u.search + u.hash);
  };
  const accept = () =>
    action.run(async () => {
      const r = await api<{ role: AdminRole; duties: AdminDuty[]; adminUrl: string }>('/api/staff-invitations/accept', { method: 'POST', body: { token } });
      setDone(r);
      clear();
    });
  if (done) {
    return (
      <div className="note note-ok stack-sm" role="status">
        <strong>{adminRoleLabel[done.role]}로 지정되었습니다.</strong>
        {done.role === 'operator' && <span>담당 업무: {done.duties.map((d) => adminDutyLabel[d]).join(' · ')}</span>}
        <span>
          운영 관리 화면은 Google 계정으로 로그인합니다. <a href={done.adminUrl}>운영 관리로 가기</a>
        </span>
      </div>
    );
  }
  const code = action.error instanceof ApiFailure ? action.error.code : null;
  return (
    <div className="note note-info stack-sm">
      <strong>운영 관리 초대를 받았습니다</strong>
      <span>
        지금 로그인한 계정({email})으로 수락합니다. 초대 메일을 받은 이메일과 같아야 하고, Google 계정이 연결되어 있어야 합니다.
      </span>
      <ErrorNote error={action.error} />
      {code === 'GOOGLE_REQUIRED' && (
        <span>
          <a href="/my/profile">내 정보</a>에서 Google 을 연결한 뒤 이 메일의 링크를 다시 여세요.
        </span>
      )}
      <div className="form-inline">
        <button className="btn btn-primary" disabled={action.busy} onClick={() => void accept()}>
          초대 수락
        </button>
        <button
          className="btn"
          disabled={action.busy}
          onClick={() => {
            clear();
            onClose();
          }}
        >
          나중에
        </button>
      </div>
    </div>
  );
}
