import { mcpScopeLabels, oauthBaseScopeLabels } from '@o4o-retail/shared';
import { useState } from 'react';
import { authClient } from '../api';
import { BrandLogo } from '../brand';
import { ErrorNote, useAction, useLoad } from '../ui';
import { serviceName } from '../site';

/** 외부 AI가 요청할 수 있는 범위의 설명. 원본은 shared(mcpScopeLabels, 서버 MCP_SCOPES 와 같은 파일) */
export const scopeLabel: Record<string, string> = { ...mcpScopeLabels, ...oauthBaseScopeLabels };

/** 잘 알려진 AI 서비스의 연결 완료 주소 도메인. 목록에 없으면 경고를 강하게 보인다(차단은 하지 않음). */
const KNOWN_AI_HOSTS = ['claude.ai', 'claude.com', 'chatgpt.com', 'chat.openai.com', 'openai.com', 'playmcp.kakao.com'];
const isKnownHost = (host: string) => KNOWN_AI_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

/** 카카오 PlayMCP 의 OAuth 콜백인가(서버 ai-channel.ts 와 같은 판정). 이때만 제3자 제공 고지를 보인다 */
export function isPlayMcpCallback(redirectUri: string | null) {
  try {
    const u = new URL(redirectUri ?? '');
    return u.protocol === 'https:' && u.hostname === 'playmcp.kakao.com' && u.pathname.startsWith('/api/v1/applied-mcps/') && u.pathname.endsWith('/authorize/oauth:callback');
  } catch {
    return false;
  }
}

/**
 * 외부 AI 연결 동의 화면 (OAuth 2.1).
 * 누구나 AI 클라이언트를 등록할 수 있으므로 이름은 등록자가 적은 값일 뿐이다.
 * 승인 후 코드가 전달될 주소(redirect_uri)의 도메인을 보여 주어 사용자가 직접 확인하게 한다.
 * redirect_uri 는 서버가 등록된 주소와 정확히 일치하는지 검사하고 서명해서 넘긴 값이다.
 * 서버가 서명한 요청 값이 주소에 들어 있고, 동의 요청에는 oauth-provider 클라이언트 플러그인이 그 값을 붙인다.
 */
export function ConsentPage({ account }: { account?: { name: string; email: string } }) {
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
  const playMcp = isPlayMcpCallback(query.get('redirect_uri'));
  const client = useLoad(async () => {
    const res = await authClient.$fetch<{ client_name?: string; client_uri?: string }>('/oauth2/public-client', {
      method: 'GET',
      query: { client_id: clientId },
    });
    if (res.error) throw new Error('연결을 요청한 AI 정보를 확인할 수 없습니다.');
    return res.data;
  }, [clientId]);
  const action = useAction();
  // 매장 PC 사용은 따로 고르는 선택 동의(기본 꺼짐). 고르지 않으면 PC 범위만 빼고 나머지를 허용한다(서버가 PC 도구만 막음)
  const pcRequested = scopes.includes('pc:use');
  const [allowPc, setAllowPc] = useState(false);
  const granted = scopes.filter((s) => s !== 'pc:use' || allowPc);

  const decide = (accept: boolean) =>
    action.run(async () => {
      // 응답의 { redirect, url } 은 auth 클라이언트가 그 주소(AI 콜백)로 이동시킨다.
      const res = await authClient.$fetch('/oauth2/consent', { method: 'POST', body: accept && granted.length < scopes.length ? { accept, scope: granted.join(' ') } : { accept } });
      if (res.error) throw new Error(res.error.message ?? '처리하지 못했습니다. 다시 연결을 시작하세요.');
    });

  /** 다른 계정으로 연결: 로그아웃한 뒤 같은 연결 요청 값으로 로그인 화면에 간다(로그인하면 이 동의 화면으로 돌아온다) */
  const switchAccount = () =>
    action.run(async () => {
      await authClient.signOut();
      window.location.assign(`/login${window.location.search}`);
    });

  const name = client.data?.client_name ?? '외부 AI';
  return (
    <div className="auth">
      <div className="auth-panel">
        <BrandLogo />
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
        {account && (
          <div className="consent-account">
            <span className="muted">연결할 {serviceName()} 계정</span>
            <strong>{account.name}</strong>
            <span>{account.email}</span>
            <button type="button" className="btn btn-sm" disabled={action.busy} onClick={switchAccount}>
              다른 계정으로 로그인
            </button>
          </div>
        )}
        <ErrorNote error={client.error ?? action.error} loads={[client]} />
        <p>이 AI가 내 계정 권한으로 다음 일을 하도록 허용합니다.</p>
        <ul className="scope-list">
          {scopes
            .filter((s) => s !== 'pc:use')
            .map((s) => (
              <li key={s}>{scopeLabel[s] ?? s}</li>
            ))}
        </ul>
        {pcRequested && (
          <fieldset className="consent-option">
            <legend>매장 PC 사용(선택)</legend>
            <label>
              <input type="checkbox" checked={allowPc} onChange={(e) => setAllowPc(e.target.checked)} /> 이 AI 가 내 지정 매장 PC 에 정해진 업무를 요청하도록 허용
            </label>
            <ul className="scope-list small">
              <li>할 수 있는 일: 등록한 폴더의 엑셀·CSV 파일 이름 보기·읽기, 실행 중인 프로그램 창 확인, 웹 열기·창 입력 요청(이 둘은 내가 화면에서 확인해야 실행)</li>
              <li>AI 에 전달: 엑셀·CSV 파일 이름·수정일(최근 20개), 읽은 표 최대 100행(전화·이메일·주민·카드 번호는 가림), 프로그램·창 이름과 처리 결과</li>
              <li>전달하지 않음: 파일 원본, 다른 형식의 파일 목록, 경로, 입력한 글자 본문</li>
              <li>허용하지 않아도 다른 업무는 그대로 쓸 수 있고, 나중에 다시 연결할 때 허용할 수 있습니다.</li>
            </ul>
          </fieldset>
        )}
        <p className="muted">
          AI는 내가 구성원인 사업체에서 내 역할로 할 수 있는 일만 합니다. 연결은 언제든 ‘AI 연결’ 메뉴에서 해제할 수 있습니다.
        </p>
        {playMcp && (
          <div className="note note-info" role="note" aria-label="개인정보 제3자 제공 안내">
            <strong>개인정보 제3자 제공 안내(카카오 PlayMCP)</strong>
            <ul className="scope-list">
              <li>제공받는 자: 주식회사 카카오(PlayMCP)</li>
              <li>목적: PlayMCP AI 대화에서 내가 요청한 {serviceName()} 업무 결과를 보여 주기 위함</li>
              <li>항목: 내가 요청한 도구의 결과(매장·상품·문의·발주·콘텐츠 등 업무 정보). 이메일·전화번호·회원 ID 는 보내지 않습니다.</li>
              <li>보유·이용 기간: 카카오의 PlayMCP 정책에 따릅니다. {serviceName()} 는 연결을 해제하면 접근 토큰을 폐기합니다.</li>
              <li>거부할 수 있으며, 거부하면 PlayMCP 에서 {serviceName()} 도구를 쓸 수 없습니다(웹 이용에는 영향 없음).</li>
            </ul>
            <span>‘허용’을 누르면 위 제공에 동의합니다. 연결은 언제든 ‘My Home → AI 연결’에서 해제할 수 있습니다.</span>
          </div>
        )}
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
