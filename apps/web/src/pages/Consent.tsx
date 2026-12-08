import { authClient } from '../api';
import { ErrorNote, useAction, useLoad } from '../ui';

/** 외부 AI가 요청할 수 있는 범위. 서버 MCP_SCOPES 와 같다. */
export const scopeLabel: Record<string, string> = {
  'retail:read': '내 사업체의 상품·취급상품·주문 초안 보기',
  'retail:write': '취급상품 등록과 주문 초안 작성 (실제 발주·결제는 하지 않음)',
  'ledger:read': '매장 거래장(거래명세서 기록) 보기',
  'ledger:write': '거래명세서 사진을 읽어 거래장 초안 작성 (확정은 화면에서 직접)',
  'content:read': '콘텐츠 자료함·공급자 공유 자료 보기',
  'content:write': '콘텐츠 비공개 초안 저장 (공개·QR·TV·홈페이지는 화면에서 직접)',
  'pc:use': '내 지정 매장 PC 에 업무 요청·결과 보기 (웹 열기·프로그램 실행·창 조작은 화면에서 확인해야 실행)',
  offline_access: '로그아웃 후에도 연결 유지',
  openid: '로그인 확인',
  profile: '이름 보기',
  email: '이메일 보기',
};

/** 잘 알려진 AI 서비스의 연결 완료 주소 도메인. 목록에 없으면 경고를 강하게 보인다(차단은 하지 않음). */
const KNOWN_AI_HOSTS = ['claude.ai', 'claude.com', 'chatgpt.com', 'chat.openai.com', 'openai.com'];
const isKnownHost = (host: string) => KNOWN_AI_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

/**
 * 외부 AI 연결 동의 화면 (OAuth 2.1).
 * 누구나 AI 클라이언트를 등록할 수 있으므로 이름은 등록자가 적은 값일 뿐이다.
 * 승인 후 코드가 전달될 주소(redirect_uri)의 도메인을 보여 주어 사용자가 직접 확인하게 한다.
 * redirect_uri 는 서버가 등록된 주소와 정확히 일치하는지 검사하고 서명해서 넘긴 값이다.
 * 서버가 서명한 요청 값이 주소에 들어 있고, 동의 요청에는 oauth-provider 클라이언트 플러그인이 그 값을 붙인다.
 */
export function ConsentPage() {
  const query = new URLSearchParams(window.location.search);
  const clientId = query.get('client_id') ?? '';
  const scopes = (query.get('scope') ?? '').split(' ').filter(Boolean);
  const redirectHost = (() => {
    try {
      return new URL(query.get('redirect_uri') ?? '').host;
    } catch {
      return '';
    }
  })();
  const known = isKnownHost(redirectHost);
  const client = useLoad(async () => {
    const res = await authClient.$fetch<{ client_name?: string; client_uri?: string }>('/oauth2/public-client', {
      method: 'GET',
      query: { client_id: clientId },
    });
    if (res.error) throw new Error('연결을 요청한 AI 정보를 확인할 수 없습니다.');
    return res.data;
  }, [clientId]);
  const action = useAction();

  const decide = (accept: boolean) =>
    action.run(async () => {
      // 응답의 { redirect, url } 은 auth 클라이언트가 그 주소(AI 콜백)로 이동시킨다.
      const res = await authClient.$fetch('/oauth2/consent', { method: 'POST', body: { accept } });
      if (res.error) throw new Error(res.error.message ?? '처리하지 못했습니다. 다시 연결을 시작하세요.');
    });

  const name = client.data?.client_name ?? '외부 AI';
  return (
    <div className="auth">
      <div className="auth-panel">
        <div className="brand brand-lg">
          O4O <span>Retail</span>
        </div>
        <h1 className="consent-title">‘{name}’ 연결 요청</h1>
        <div className={`consent-target ${known ? '' : 'is-unknown'}`}>
          <span className="muted">허용하면 연결 정보가 전달될 곳</span>
          <strong>{redirectHost || '알 수 없음'}</strong>
          {!known && <span>잘 알려진 AI 서비스 주소가 아닙니다. 직접 연결을 시작한 경우에만 허용하세요.</span>}
        </div>
        <p className="muted">
          AI 이름은 연결을 요청한 쪽이 직접 적은 정보입니다. 위 주소가 지금 사용하는 AI
          서비스(예: claude.ai, chatgpt.com)인지 확인하세요. 내가 시작하지 않은 연결 요청이면 거부하세요.
        </p>
        <ErrorNote error={client.error ?? action.error} loads={[client]} />
        <p>이 AI가 내 계정 권한으로 다음 일을 하도록 허용합니다.</p>
        <ul className="scope-list">
          {scopes.map((s) => (
            <li key={s}>{scopeLabel[s] ?? s}</li>
          ))}
        </ul>
        <p className="muted">
          AI는 내가 구성원인 사업체에서 내 역할로 할 수 있는 일만 합니다. 연결은 언제든 ‘AI 연결’ 메뉴에서 해제할 수 있습니다.
        </p>
        <div className="consent-actions">
          <button className="btn btn-primary" disabled={action.busy || !client.data || !redirectHost} onClick={() => decide(true)}>
            허용
          </button>
          <button className="btn" disabled={action.busy} onClick={() => decide(false)}>
            거부
          </button>
        </div>
      </div>
    </div>
  );
}
