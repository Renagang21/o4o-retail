import { hasPermission, type AiConnectionStatus } from '@o4o-retail/shared';
import { api, type Me } from '../api';
import { orgHref, serviceName } from '../site';
import { useLoad } from '../ui';
import { useAiConnectConfig } from './ChatGptConnect';

/** 공개 홈의 빠른 연결 입구: 기존 PC·외부 AI 설정으로만 이어진다. */
export function HomeConnections({ signedIn, me }: { signedIn: boolean; me: Pick<Me, 'memberships'> | null }) {
  const cfg = useAiConnectConfig();
  const chatgptUrl = !cfg.error ? cfg.data?.chatgptAppUrl : null;
  const playmcpUrl = !cfg.error ? cfg.data?.playmcpAppUrl : null;
  const pcOrgs = me?.memberships.filter((m) =>
    m.memberStatus === 'active' && m.orgStatus === 'active' && !m.serviceLimited && hasPermission(m.kind, m.role, 'pc.use'),
  ) ?? [];

  return (
    <section className="pub-section" aria-label="PC·외부 AI 연결">
      <h2>PC·외부 AI 연결</h2>
      <div className="pub-grid">
        {signedIn ? (
          <MemberAiCards chatgptUrl={chatgptUrl} playmcpUrl={playmcpUrl} checking={cfg.loading} configError={!!cfg.error} />
        ) : (
          <AiCards chatgptUrl={chatgptUrl} playmcpUrl={playmcpUrl} checking={cfg.loading} configError={!!cfg.error} signedIn={false} />
        )}
        <div className="pub-card">
          <strong>PC 연결·설정</strong>
          <span>매장 PC 의 엑셀 읽기·프로그램 창 업무를 맡길 매장만, 그 업무용 PC 에 연결 프로그램을 설치합니다. 다른 업무에는 필요 없습니다.</span>
          <div className="stack-sm">
            {signedIn && pcOrgs.length ? pcOrgs.map((m) => (
              <a key={m.orgId} className="btn" href={`${orgHref(m.kind, m.orgId)}&item=pc`}>
                {pcOrgs.length === 1 ? 'PC 연결·설정' : `${m.name} PC 연결·설정`}
              </a>
            )) : (
              <a className="btn" href={signedIn ? '/my/start' : '/login?next=%2Fmy%2Fstart'}>PC 연결·설정</a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** 로그인한 경우에만 현재 계정의 연결 기록을 조회한다. */
function MemberAiCards(props: Pick<AiCardsProps, 'chatgptUrl' | 'playmcpUrl' | 'checking' | 'configError'>) {
  const connections = useLoad(() => api<AiConnectionStatus[]>('/api/me/ai-connections'), []);
  return <AiCards {...props} signedIn connections={connections.error || connections.loading ? null : connections.data} />;
}

type AiCardsProps = {
  chatgptUrl: string | null | undefined;
  playmcpUrl: string | null | undefined;
  checking: boolean;
  configError: boolean;
  signedIn: boolean;
  connections?: AiConnectionStatus[] | null;
};

export function channelState(connections: AiConnectionStatus[] | null | undefined, channel: 'chatgpt' | 'play') {
  if (!connections) return { connected: false, label: '계정 연결 상태 미확인' };
  const matches = connections.filter((c) => c.channel === channel);
  if (matches.some((c) => !c.clientDisabled && c.tokenState === 'active')) {
    return { connected: true, label: '계정 연결됨 · 실제 이용은 AI에서 확인' };
  }
  if (matches.some((c) => !c.clientDisabled && c.tokenState === 'none')) {
    return { connected: false, label: '연결 기록 있음 · 이용 상태 확인 필요' };
  }
  return { connected: false, label: matches.length ? '다시 연결 필요' : '계정 미연결' };
}

function AiCards({ chatgptUrl, playmcpUrl, checking, configError, signedIn, connections }: AiCardsProps) {
  const chat = channelState(connections, 'chatgpt');
  const play = channelState(connections, 'play');
  return (
    <>
      <div className="pub-card">
        <strong>ChatGPT 플러그인</strong>
        <span>내 ChatGPT에서 {serviceName()} 업무를 요청합니다.</span>
        {signedIn && <small className="muted">{chat.label}</small>}
        {chatgptUrl ? (
          <a className="btn btn-primary" href={chatgptUrl} target="_blank" rel="noopener noreferrer">
            {chat.connected ? 'ChatGPT 열기' : 'ChatGPT 연결'}
          </a>
        ) : (
          <a className="btn" href={signedIn ? '/my/ai' : '/ai'}>ChatGPT 연결 안내</a>
        )}
      </div>
      <div className="pub-card">
        <strong>모두의 AI (PlayMCP)</strong>
        <span>카카오의 AI에서 {serviceName()}을 이용합니다.</span>
        {playmcpUrl ? (
          <>
            {signedIn && <small className="muted">{play.label}</small>}
            <a className="btn btn-primary" href={playmcpUrl} target="_blank" rel="noopener noreferrer">
              {play.connected ? '모두의 AI 열기' : '모두의 AI 연결'}
            </a>
          </>
        ) : (
          <button type="button" className="btn" disabled>{checking ? '확인 중' : configError ? '확인하지 못함' : '승인 요청 중'}</button>
        )}
      </div>
    </>
  );
}
