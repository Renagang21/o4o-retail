import { kindSpace, safeRedirectTarget, serviceNames, spaceKeys, type OrgKind, type SiteInfo, type SpaceKey } from '@o4o-retail/shared';

/*
 * 주소 체계(서비스별 서브도메인). 시작할 때 서버(/api/site)에서 한 번 읽는다.
 * spaces 가 null 이면 한 주소에서 모든 화면을 낸다(개발·되돌리기).
 */
let site: SiteInfo | null = null;

export async function loadSite() {
  try {
    const res = await fetch('/api/site', { credentials: 'include' });
    if (res.ok) site = (await res.json()) as SiteInfo;
  } catch {
    site = null;
  }
}

export const spacesOn = () => !!site?.spaces;
/** 이 서비스가 열지 않는 공간(상품 런칭·캠페인을 약국 공동 공간으로 보내는 retailtok). 링크·메뉴를 내지 않는다 */
export const spaceOff = (k: SpaceKey) => !!site?.offSpaces?.includes(k);
/** 운영 관리만 admin. 으로 나누고 업무 공간은 대표 주소인 체계(retailtok) */
export const adminOnly = () => !!site?.spaces && site.spaces.store === site.apex;
/** 업무 공간마다 주소가 따로 있는지(SaaS 서브도메인 체계). 한 주소·관리자만 분리(retailtok)는 대표 주소 하나에서 진입 값(?go=·?org=)으로 고른다 */
export const splitSpaces = () => spacesOn() && !adminOnly();
/** 구독 상품이 있는 서비스인지(retailtok 모두의 AI 매장 서비스는 구독이 없다) */
/** 서비스 이름(O4O Retail·retailtok) */
export const serviceKey = () => site?.service ?? 'o4o-retail';
export const serviceName = (): string => serviceNames[serviceKey()];
export const subscriptionOffered = () => (site?.service ?? 'o4o-retail') === 'o4o-retail';
/** 공개 페이지(QR·홈페이지·조합 소개) 주소의 시작 */
export const publicOrigin = () => site?.publicOrigin ?? window.location.origin;

/** 지금 화면의 공간. 주소 공간을 쓰지 않으면 'single' */
export function currentSpace(): SpaceKey | 'apex' | 'single' {
  if (!site?.spaces) return 'single';
  const origin = window.location.origin;
  // 관리자만 나누는 체계: admin. 밖은 한 주소 방식처럼 대표 주소가 모든 업무 공간을 겸한다
  if (adminOnly()) return origin === site.spaces.admin ? 'admin' : 'single';
  for (const k of spaceKeys) if (!spaceOff(k) && site.spaces[k] === origin) return k;
  return 'apex';
}

/** 공간 주소의 화면 경로. 주소 공간을 쓰지 않으면 같은 주소의 경로 */
export function spaceHref(space: SpaceKey, path = '/') {
  return site?.spaces ? `${site.spaces[space]}${path}` : path;
}

/** 대표 주소의 화면 경로(약관·로그인·계정 등) */
export function apexHref(path = '/') {
  return site?.spaces && currentSpace() !== 'apex' ? `${site.apex}${path}` : path;
}

/** 사업체 업무 화면 주소 */
export function orgHref(kind: OrgKind, orgId: string) {
  return spaceHref(kindSpace[kind], `/?org=${encodeURIComponent(orgId)}`);
}

/**
 * 로그인·가입 뒤 돌아갈 곳으로 받을 수 있는 주소인지: 같은 사이트 경로이거나 공간 주소.
 * 검사는 공통 함수(safeRedirectTarget)가 하고, 받을 수 없으면 fallback(기본 '/')으로 보낸다.
 */
export function safeNext(n: string | null, fallback = '/'): string {
  const allowedOrigins = site?.spaces ? [...spaceKeys.filter((k) => !spaceOff(k)).map((k) => site!.spaces![k]), site.apex] : [];
  return safeRedirectTarget(n, { origin: window.location.origin, allowedOrigins }, fallback);
}

/** 로그인 화면 주소(지금 화면으로 돌아오게) */
export function loginHref() {
  if (currentSpace() === 'apex' || currentSpace() === 'single') return '/login';
  return `${site!.apex}/login?next=${encodeURIComponent(window.location.href)}`;
}

/** 이 서비스의 서버 주소(대표 주소). PC 연결 프로그램은 이 주소로 연결한다 */
export const serviceOrigin = () => site?.apex ?? window.location.origin;
