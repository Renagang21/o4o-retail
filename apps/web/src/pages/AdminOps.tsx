import { useState } from 'react';
import { api } from '../api';
import { Badge, Empty, ErrorNote, Section, confirmDialog, formatDate, useAction, useLoad } from '../ui';

interface OpsAlert {
  key: string;
  level: 'urgent' | 'pending';
  message: string;
  path: string;
}
interface KakaoState {
  available: boolean;
  connected: boolean;
  problem: 'reconnect_required' | 'disconnected' | null;
  lastSentAt: string | null;
  lastError: string | null;
  dailyLimit: number;
}

/**
 * 운영자 알림: 지금 확인할 일(작업 실패·지연은 급함, 처리 대기는 요약).
 * 같은 내용이 10분마다 판단되어 이메일과(연결했으면) 운영자 본인 카카오톡으로도 간다.
 */
export function AdminAlerts() {
  const alerts = useLoad(() => api<{ alerts: OpsAlert[] }>('/api/admin/alerts'), []);
  const list = alerts.data?.alerts ?? [];
  return (
    <Section title="운영 알림" aside={<span className="muted small">이메일·카카오톡으로도 보냅니다</span>}>
      <ErrorNote error={alerts.error} loads={[alerts]} />
      {alerts.data && list.length === 0 && <Empty>지금 확인할 일이 없습니다.</Empty>}
      {list.length > 0 && (
        <ul className="plain stack-sm">
          {list.map((a) => (
            <li key={a.key}>
              <Badge tone={a.level === 'urgent' ? 'bad' : 'warn'}>{a.level === 'urgent' ? '급함' : '대기'}</Badge>{' '}
              <a href={a.path.replace('/admin', '')}>{a.message}</a>
            </li>
          ))}
        </ul>
      )}
      <KakaoAlerts />
    </Section>
  );
}

/** 운영자 본인 카카오톡 연결(Kakao PlayMCP '나에게 보내기'): Retail 전용 PlayMCP 설정이 있을 때만 보인다 */
function KakaoAlerts() {
  const state = useLoad(() => api<KakaoState>('/api/admin/kakao-alerts'), []);
  const [token, setToken] = useState('');
  const action = useAction();
  const s = state.data;
  if (!s) return <ErrorNote error={state.error} loads={[state]} />;
  if (!s.available) {
    return <p className="muted small">카카오톡 알림은 Retail 전용 카카오 PlayMCP 설정을 마친 뒤 켜집니다. 지금은 관리자 화면과 이메일로만 알립니다.</p>;
  }
  return (
    <div className="card stack-sm">
      <strong>내 카카오톡으로 받기</strong>
      <ErrorNote error={action.error} />
      {s.connected ? (
        <>
          <p className="small">
            <Badge tone="ok">연결됨</Badge> 하루 최대 {s.dailyLimit}건 · 마지막 발송 {s.lastSentAt ? formatDate(s.lastSentAt) : '없음'}
            {s.lastError && <span className="muted"> · 최근 오류 {s.lastError}</span>}
          </p>
          <div className="form-inline">
            <button className="btn" disabled={action.busy} onClick={() => action.run(async () => { await api('/api/admin/kakao-alerts/test', { method: 'POST' }); await state.reload(); })}>
              시험 알림 보내기
            </button>
            <button
              className="btn"
              disabled={action.busy}
              onClick={() =>
                action.run(async () => {
                  if (!(await confirmDialog('카카오톡 알림 연결을 해제할까요? 이메일·관리자 화면 알림은 계속됩니다.'))) return;
                  await api('/api/admin/kakao-alerts/connection', { method: 'DELETE' });
                  await state.reload();
                })
              }
            >
              연결 해제
            </button>
          </div>
        </>
      ) : (
        <form
          className="form-inline"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api('/api/admin/kakao-alerts/connection', { method: 'POST', body: { token } });
              setToken('');
              await state.reload();
            });
          }}
        >
          {s.problem === 'reconnect_required' && <Badge tone="warn">다시 연결 필요</Badge>}
          <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="PlayMCP 연결 코드" aria-label="PlayMCP 연결 코드" required autoComplete="off" />
          <button className="btn btn-primary" disabled={action.busy}>
            연결
          </button>
          <span className="muted small">카카오 PlayMCP 에서 받은 1회용 연결 코드를 넣으세요. 본인 카카오톡 ‘나와의 채팅’으로만 보냅니다.</span>
        </form>
      )}
    </div>
  );
}
