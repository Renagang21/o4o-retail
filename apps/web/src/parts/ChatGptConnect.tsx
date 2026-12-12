import type { AiConnectConfig } from '@o4o-retail/shared';
import { api, ApiFailure, authClient } from '../api';
import { chatgptGuide } from '../pages/chatgpt-guide';
import { apexHref } from '../site';
import { Badge, useLoad } from '../ui';

/*
 * ChatGPT 연결 안내(여러 화면에서 같이 쓴다): 공개 화면 /ai·소개, My Home 처음 시작하기·AI 연결, 사업체 홈.
 * 상태는 두 가지를 따로 보인다.
 *  - 앱 공개: 서버 설정(CHATGPT_APP_URL)이 있으면 '공개됨', 없으면 '심사·공개 전'(앱 목록에서 찾을 수 있다고 말하지 않는다).
 *  - 내 계정: 연결 동의가 있는지(연결함·미연결). 실제 업무 호출이 정상인지는 연결 상태 API(개발 1)가 생기면 보이고,
 *    그 전에는 '확인 준비 중'으로만 보인다. 확인할 수 없는 상태를 정상이라고 하지 않는다.
 */

export function useAiConnectConfig() {
  return useLoad(() => api<AiConnectConfig>('/api/public/ai-connect'), []);
}

export interface AiConsent {
  id: string;
  clientId: string;
  scopes: string[];
  createdAt: string;
  name: string;
}

/** 연결 상태 API(개발 1 계약 요청: GET /api/me/ai-connections). 아직 없으면 null */
export interface AiConnectionStatus {
  consentId: string;
  channel: 'chatgpt' | 'claude' | 'other';
  clientDisabled: boolean;
  tokenState: 'active' | 'expired' | 'revoked' | 'none';
  lastTokenAt: string | null;
  lastCallAt: string | null;
  lastCallOk: boolean | null;
  lastErrorCode: string | null;
}

/** 내 외부 AI 연결 목록(기존 OAuth 동의 API) + 이용 상태(있으면) */
export function useAiConnections() {
  return useLoad(async () => {
    const res = await authClient.$fetch<Omit<AiConsent, 'name'>[]>('/oauth2/get-consents', { method: 'GET' });
    if (res.error) throw new Error('연결 목록을 불러오지 못했습니다.');
    // 동의 기록에는 클라이언트 ID만 있으므로 공개 정보에서 이름을 찾는다.
    const consents = await Promise.all(
      (res.data ?? []).map(async (c) => {
        const info = await authClient.$fetch<{ client_name?: string }>('/oauth2/public-client', { method: 'GET', query: { client_id: c.clientId } });
        return { ...c, name: info.data?.client_name ?? c.clientId };
      }),
    );
    let status: AiConnectionStatus[] | null = null;
    try {
      status = await api<AiConnectionStatus[]>('/api/me/ai-connections');
    } catch (e) {
      // 아직 없는 API(404)·확인 실패는 '확인 준비 중'으로 둔다
      if (!(e instanceof ApiFailure)) throw e;
    }
    return { consents, status };
  }, []);
}

type Account = 'none' | 'connected' | 'problem' | 'unknown';

/**
 * 연결 하나의 이용 상태 문구(WO 6가지: 연결되지 않음은 목록에 없음, 연결 해제는 목록에서 사라짐).
 * 확인 수단이 없으면 정상이라고 하지 않는다.
 *  - 상태 API 없음 → 확인 준비 중 / 호출 기록 없음 → 연결됨·실제 이용 미확인
 *  - 최근 호출 성공 → 정상 이용 확인 / 실패 → 최근 이용 오류(코드)
 *  - 토큰 만료·클라이언트 차단 → 연결 사용 불가 / 동의 철회 → 연결 해제됨
 */
export function usageOf(s: AiConnectionStatus | undefined): { tone: 'ok' | 'warn' | 'bad' | 'neutral'; label: string } {
  if (!s) return { tone: 'neutral', label: '이용 상태 확인 준비 중' };
  if (s.tokenState === 'revoked') return { tone: 'warn', label: '연결 해제됨 — 다시 연결 필요' };
  if (s.clientDisabled) return { tone: 'bad', label: '연결 사용 불가(차단됨)' };
  if (s.tokenState === 'expired') return { tone: 'warn', label: '토큰 만료 — 다시 연결 필요' };
  if (s.lastCallOk === false) return { tone: 'warn', label: `최근 이용 오류${s.lastErrorCode ? ` (${s.lastErrorCode})` : ''}` };
  if (s.lastCallOk === true) return { tone: 'ok', label: '정상 이용 확인' };
  return { tone: 'neutral', label: '연결됨 · 실제 이용 미확인' };
}

function accountState(data: ReturnType<typeof useAiConnections>['data'], error: unknown): Account {
  if (error) return 'unknown';
  if (!data) return 'unknown';
  if (!data.consents.length) return 'none';
  const st = data.status;
  if (st && data.consents.every((c) => ['bad', 'warn'].includes(usageOf(st.find((x) => x.consentId === c.id)).tone))) return 'problem';
  return 'connected';
}

const accountLabel: Record<Account, { tone: 'ok' | 'warn' | 'bad' | 'neutral'; label: string }> = {
  none: { tone: 'neutral', label: 'O4O 계정 미연결' },
  connected: { tone: 'ok', label: 'O4O 계정 연결함' },
  problem: { tone: 'warn', label: '연결 오류·해제 — 다시 연결 필요' },
  unknown: { tone: 'neutral', label: '연결 상태 확인 중' },
};

/**
 * 안내 카드.
 * - public: 로그인 전후 공개 화면(가입 → 돌아올 곳 /my/ai)
 * - full: My Home AI 연결·처음 시작하기(연결 순서·시험 연결 포함)
 * - brief: 사업체 홈 한 줄 안내
 */
export function ChatGptConnect({ variant, signedIn }: { variant: 'public' | 'full' | 'brief'; signedIn: boolean }) {
  const cfg = useAiConnectConfig();
  const published = !!cfg.data?.chatgptAppUrl;
  const g = chatgptGuide;
  const conns = signedIn && variant !== 'public' ? <AccountBadge /> : null;

  if (variant === 'brief') {
    return (
      <div className="note note-info" role="note">
        <p>
          <strong>ChatGPT 로 업무 묻기</strong> {cfg.data && <Badge>{published ? '앱 공개됨' : '심사·공개 전'}</Badge>} {conns}
        </p>
        <p>
          ChatGPT 와 O4O 계정을 연결하면 조회·초안은 대화로 하고, 마무리는 이 화면에서 합니다.{' '}
          <a href={apexHref('/my/ai')}>연결 안내 보기 →</a>
        </p>
      </div>
    );
  }

  return (
    <section className="card" aria-label="ChatGPT 연결">
      <header className="card-head">
        <h2>ChatGPT 에서 O4O 쓰기</h2>
        <span className="row-actions">
          {cfg.data && <Badge tone={published ? 'ok' : 'neutral'}>{published ? 'ChatGPT 앱 공개됨' : 'ChatGPT 앱 심사·공개 전'}</Badge>}
          {conns}
        </span>
      </header>
      {published ? (
        <>
          <ol className="small">
            {g.stepsPublished.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <div className="row-actions">
            <a className="btn btn-primary" href={cfg.data!.chatgptAppUrl!} target="_blank" rel="noopener noreferrer">
              ChatGPT 에서 O4O Retail 열기
            </a>
            {!signedIn && (
              <a className="btn" href="/signup?next=%2Fmy%2Fai">
                O4O 회원가입
              </a>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="note note-info" role="note">
            <p>{g.beforePublish}</p>
          </div>
          {!signedIn && (
            <div className="row-actions">
              <a className="btn btn-primary" href="/signup?next=%2Fmy%2Fai">
                회원가입하고 연결 준비하기
              </a>
            </div>
          )}
        </>
      )}
      <p className="small muted">
        ChatGPT 는 O4O 비밀번호를 받지 않습니다. 연결할 때 O4O 화면에서 직접 로그인하고 허용합니다. {g.writeNote}
      </p>
      {variant === 'full' && !published && cfg.data && <DevModeGuide mcpUrl={cfg.data.mcpUrl} />}
    </section>
  );
}

function AccountBadge() {
  const conns = useAiConnections();
  const st = accountLabel[accountState(conns.data, conns.error)];
  return <Badge tone={st.tone}>{st.label}</Badge>;
}

/** 공개 전 시험 연결(개발자 모드). 일반 안내가 아니므로 접어 둔다 */
export function DevModeGuide({ mcpUrl }: { mcpUrl: string }) {
  const g = chatgptGuide;
  return (
    <details className="small">
      <summary>공개 전 시험 연결(개발자 모드, 시험용)</summary>
      <div className="stack-sm">
        <p className="muted">OpenAI 가 시험용으로 안내하는 방법입니다. 요금제·워크스페이스 설정에 따라 보이지 않을 수 있습니다.</p>
        <ol>
          {g.devSteps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <code className="copy">{mcpUrl}</code>
        <table className="table table-cards">
          <thead>
            <tr>
              <th>요금제</th>
              <th>개발자 모드 연결</th>
              <th>설명</th>
            </tr>
          </thead>
          <tbody>
            {g.devPlans.map((p) => (
              <tr key={p.plan}>
                <td>{p.plan}</td>
                <td>{p.status}</td>
                <td>{p.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted">
          {g.checkedOn} 기준 OpenAI 안내로 정리했습니다. 최신 조건:{' '}
          {g.sources.map((s, i) => (
            <span key={s.url}>
              {i > 0 && ' · '}
              <a href={s.url} target="_blank" rel="noreferrer">
                {s.label}
              </a>
            </span>
          ))}
        </p>
      </div>
    </details>
  );
}
