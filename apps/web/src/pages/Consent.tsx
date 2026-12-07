import { authClient } from '../api';
import { ErrorNote, useAction, useLoad } from '../ui';

/** 외부 AI가 요청할 수 있는 범위. 서버 MCP_SCOPES 와 같다. */
const scopeLabel: Record<string, string> = {
  'retail:read': '내 사업체의 상품·취급상품·주문 초안 보기',
  'retail:write': '취급상품 등록과 주문 초안 작성 (실제 발주·결제는 하지 않음)',
  offline_access: '로그아웃 후에도 연결 유지',
  openid: '로그인 확인',
  profile: '이름 보기',
  email: '이메일 보기',
};

/**
 * 외부 AI 연결 동의 화면 (OAuth 2.1).
 * 서버가 서명한 요청 값이 주소에 들어 있고, 동의 요청에는 oauth-provider 클라이언트 플러그인이 그 값을 붙인다.
 */
export function ConsentPage() {
  const query = new URLSearchParams(window.location.search);
  const clientId = query.get('client_id') ?? '';
  const scopes = (query.get('scope') ?? '').split(' ').filter(Boolean);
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
        <h1 className="consent-title">{name} 연결 요청</h1>
        {client.data?.client_uri && <p className="auth-sub">{client.data.client_uri}</p>}
        <ErrorNote error={client.error ?? action.error} />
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
          <button className="btn btn-primary" disabled={action.busy || !client.data} onClick={() => decide(true)}>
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
