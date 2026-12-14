import { useState } from 'react';
import { api } from '../api';
import { Badge, ErrorNote, confirmDialog, formatDate, useAction, useLoad } from '../ui';

interface KakaoState {
  available: boolean;
  connected: boolean;
  problem: 'reconnect_required' | 'disconnected' | null;
  lastSentAt: string | null;
  lastError: string | null;
  dailyLimit: number;
}

/**
 * 본인 카카오톡 알림 연결(Kakao PlayMCP '나에게 보내기'). 운영자(관리자 홈)와 회원(My Home 계정 설정)이 같은 부품을 쓴다.
 * Retail 전용 PlayMCP 설정이 없으면 unavailable 문구를 보이거나(운영자), 아무것도 그리지 않는다(회원: 쓸 수 없는 연결은 안내하지 않는다).
 * 카카오 로그인과는 별개다.
 */
export function KakaoConnect({ base, unavailable, intro }: { base: string; unavailable?: string; intro?: string }) {
  const state = useLoad(() => api<KakaoState>(base), [base]);
  const [token, setToken] = useState('');
  const action = useAction();
  const s = state.data;
  if (!s) return <ErrorNote error={state.error} loads={[state]} />;
  if (!s.available) return unavailable ? <p className="muted small">{unavailable}</p> : null;
  return (
    <div className="card stack-sm">
      <strong>내 카카오톡으로 받기</strong>
      {intro && <p className="small">{intro}</p>}
      <ErrorNote error={action.error} />
      {s.connected ? (
        <>
          <p className="small">
            <Badge tone="ok">연결됨</Badge> 하루 최대 {s.dailyLimit}건 · 마지막 발송 {s.lastSentAt ? formatDate(s.lastSentAt) : '없음'}
            {s.lastError && <span className="muted"> · 최근 오류 {s.lastError}</span>}
          </p>
          <div className="form-inline">
            <button className="btn" disabled={action.busy} onClick={() => action.run(async () => { await api(`${base}/test`, { method: 'POST' }); await state.reload(); })}>
              시험 알림 보내기
            </button>
            <button
              className="btn"
              disabled={action.busy}
              onClick={() =>
                action.run(async () => {
                  if (!(await confirmDialog('카카오톡 알림 연결을 해제할까요? 이메일·화면 알림은 계속됩니다.'))) return;
                  await api(`${base}/connection`, { method: 'DELETE' });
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
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api(`${base}/connection`, { method: 'POST', body: { token } });
              setToken('');
              await state.reload();
            });
          }}
        >
          {s.problem === 'reconnect_required' && (
            <div className="note note-warn" role="status">
              연결이 끊겼습니다. 아래 순서로 다시 연결하세요.
            </div>
          )}
          <ol className="small">
            <li>
              <a href="https://playmcp.kakao.com/" target="_blank" rel="noreferrer">
                카카오 PlayMCP
              </a>
              에 카카오 계정으로 들어가 ‘카카오톡 나에게 보내기’ 도구를 도구함에 추가합니다.
            </li>
            <li>도구함에서 1회용 연결 코드를 받아 아래에 넣습니다.</li>
          </ol>
          <div className="form-inline">
            <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="PlayMCP 연결 코드" aria-label="PlayMCP 연결 코드" required autoComplete="off" />
            <button className="btn btn-primary" disabled={action.busy}>
              연결
            </button>
          </div>
          <span className="muted small">본인 카카오톡 ‘나와의 채팅’으로만 보냅니다.</span>
        </form>
      )}
    </div>
  );
}
