import { useState } from 'react';
import { api } from '../api';
import { ErrorNote, useAction } from '../ui';

export function InviteAccept({ token, onDone }: { token: string; onDone: (orgId: string) => void }) {
  const action = useAction();
  const [hidden, setHidden] = useState(false);
  const clearUrl = () => {
    window.history.replaceState(null, '', window.location.pathname);
    setHidden(true);
  };
  if (hidden) return null;
  return (
    <div className="note note-info invite">
      <div>
        <strong>사업체 초대가 있습니다.</strong>
        <span>수락하면 경영자의 최종 승인 후 업무를 시작할 수 있습니다.</span>
      </div>
      <ErrorNote error={action.error} />
      <div className="row">
        <button
          className="btn btn-primary"
          disabled={action.busy}
          onClick={async () => {
            await action.run(async () => {
              const res = await api<{ orgId: string }>('/api/invitations/accept', { method: 'POST', body: { token } });
              clearUrl();
              onDone(res.orgId);
            });
          }}
        >
          초대 수락
        </button>
        <button className="btn" onClick={clearUrl}>
          나중에
        </button>
      </div>
    </div>
  );
}
