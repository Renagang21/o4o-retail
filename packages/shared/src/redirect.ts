/*
 * 로그인·가입 등을 마친 뒤 돌아갈 주소(next) 검사.
 * 받은 값을 브라우저와 같은 규칙(WHATWG URL)으로 풀어 본 결과가
 * 지금 사이트(같은 출처)이거나 허용한 공간 주소일 때만 쓰고, 아니면 기본 경로로 보낸다.
 * 값 자체에 역슬래시·제어문자·공백이 있으면 해석이 갈릴 수 있으므로 풀어 보기 전에 거절한다.
 * https 화면에서는 다른 출처로 https 만 보낸다.
 * 서버에서 쓸 때는 origin 을 요청 머리(Host·Origin)가 아니라 설정값(환경변수·site 설정)에서 넘긴다. 지금 서버에는 next 를 받는 곳이 없다.
 */

export interface RedirectContext {
  /** 지금 화면의 출처(예: https://o4o-retail.co.kr) */
  origin: string;
  /** 절대 주소로 받을 수 있는 다른 출처(서비스별 공간 주소). 없으면 같은 출처의 경로만 받는다 */
  allowedOrigins?: readonly string[];
}

const MAX_LENGTH = 2048;
/** 제어문자·공백류(탭·줄바꿈 포함)·역슬래시 */
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u0020\u007f-\u00a0\u1680\u2000-\u200f\u2028\u2029\u202f\u205f\u3000\ufeff\\]/;

/**
 * 안전한 복귀 주소를 돌려준다. 받을 수 없는 값이면 fallback(기본 '/').
 * - 같은 출처 경로: 정규화한 '경로?검색#조각' (항상 '/' 하나로 시작)
 * - 허용한 공간 주소: 정규화한 절대 주소(http·https, 계정 정보 없음)
 */
export function safeRedirectTarget(raw: string | null | undefined, ctx: RedirectContext, fallback = '/'): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_LENGTH) return fallback;
  if (UNSAFE_CHARS.test(raw)) return fallback;
  let base: URL;
  try {
    base = new URL(ctx.origin);
  } catch {
    return fallback;
  }
  if (raw.startsWith('/')) {
    // '//host' 는 다른 사이트(출처 생략 주소)
    if (raw.startsWith('//')) return fallback;
    let u: URL;
    try {
      u = new URL(raw, base.origin);
    } catch {
      return fallback;
    }
    if (u.origin !== base.origin) return fallback;
    const out = `${u.pathname}${u.search}${u.hash}`;
    // 정규화('/./', '/../', 인코딩 풀기 등) 뒤에도 '//' 로 시작하면 다른 사이트로 읽힐 수 있다
    if (!out.startsWith('/') || out.startsWith('//')) return fallback;
    return out;
  }
  // 절대 주소는 같은 출처이거나 허용한 공간 주소만
  const allowed = ctx.allowedOrigins ?? [];
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return fallback;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return fallback;
  if (u.username || u.password) return fallback;
  if (u.origin !== base.origin && !allowed.includes(u.origin)) return fallback;
  // 지금 화면이 https 면 다른 출처로는 https 로만 보낸다(운영에서 http 공간 주소가 허용 목록에 잘못 들어가도 막힘)
  if (u.origin !== base.origin && base.protocol === 'https:' && u.protocol !== 'https:') return fallback;
  return u.href;
}
