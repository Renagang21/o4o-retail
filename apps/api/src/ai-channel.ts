import type { AiChannel } from '@o4o-retail/shared';

/**
 * 연결 종류 판정 (WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1 R1-6).
 *
 * 인증된 OAuth 클라이언트 정보로 정한다. 클라이언트 이름(client_name)은 누구나 적을 수 있어 쓰지 않는다.
 * - 등록된 콜백 주소(redirect_uris)가 **모두** ChatGPT 의 공식 콜백이면 'chatgpt'.
 *   인가 때 콜백은 등록 값과 정확히 같아야 하고(PKCE 포함) 코드·토큰은 그 주소로만 전달되므로,
 *   이 클라이언트로 받은 토큰은 ChatGPT 를 거쳐야만 쓸 수 있다.
 * - CIMD(클라이언트 ID 가 ChatGPT 의 클라이언트 문서 주소)도 'chatgpt'.
 * - 그 밖은 'general'(Claude 등). 콜백 주소가 섞여 있으면 'general' 로 보지 않고 'chatgpt' 로 본다:
 *   ChatGPT 콜백을 하나라도 넣은 클라이언트는 ChatGPT 에서 쓰일 수 있기 때문이다.
 *
 * 이 판정은 보안 경계가 아니라 제품 범위(도구 묶음·상품 제한)다. 잘못 'chatgpt' 로 보면 도구가 줄 뿐이고,
 * 다른 클라이언트가 'chatgpt' 인 척해도 얻는 것이 없다. 반대로 ChatGPT 가 콜백을 숨길 방법은 없다.
 */
const CHATGPT_CIMD = 'https://chatgpt.com/oauth/client.json';

export function isChatGptCallback(uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  if (u.hostname === 'chatgpt.com') {
    return u.pathname === '/connector_platform_oauth_redirect' || u.pathname.startsWith('/connector/oauth/');
  }
  // 예전 플러그인 콜백
  if (u.hostname === 'chat.openai.com') return u.pathname.startsWith('/aip/') && u.pathname.endsWith('/oauth/callback');
  return false;
}

/** 카카오 PlayMCP 의 OAuth 콜백(https://playmcp.kakao.com/api/v1/applied-mcps/{mcpId}/authorize/oauth:callback) */
export function isPlayCallback(uri: string): boolean {
  try {
    const u = new URL(uri);
    return u.protocol === 'https:' && u.hostname === 'playmcp.kakao.com' && u.pathname.startsWith('/api/v1/applied-mcps/');
  } catch {
    return false;
  }
}

export function aiChannelOf(client: { clientId?: string | null; redirectUris?: readonly string[] | null } | null | undefined): AiChannel {
  if (!client) return 'general';
  if (client.clientId === CHATGPT_CIMD) return 'chatgpt';
  const uris = client.redirectUris ?? [];
  if (uris.some(isChatGptCallback)) return 'chatgpt';
  // 콜백이 모두 PlayMCP 일 때만 'play'(이 연결은 PlayMCP 도구 묶음과 resource 없는 토큰을 쓴다)
  return uris.length && uris.every(isPlayCallback) ? 'play' : 'general';
}

export const aiChannelLabel: Record<AiChannel, string> = { chatgpt: 'ChatGPT', general: '외부 AI(Claude 등)', play: '카카오 PlayMCP' };
