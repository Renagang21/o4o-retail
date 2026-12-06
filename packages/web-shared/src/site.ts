/**
 * 운영 도메인 — 도메인이 바뀌면 여기와 문서만 고친다.
 * 영역마다 서브도메인: 대표 진입(도메인 그대로) · `store.` · `supplier.` · `admin.` · `api.`
 */
export const SITE_DOMAIN = 'cosmecare.co.kr';

export type SiteArea = 'store' | 'supplier' | 'admin' | 'api';

/** 영역 호스트 이름. 영역을 주지 않으면 대표 진입. */
export function siteHost(area?: SiteArea): string {
  return area ? `${area}.${SITE_DOMAIN}` : SITE_DOMAIN;
}

/** 영역 주소(https). */
export function siteUrl(area?: SiteArea): string {
  return `https://${siteHost(area)}`;
}

/**
 * 계정 센터(Neture) — 계정 만들기 · 아이디 찾기 · 비밀번호 찾기는 서비스마다 만들지 않고 여기로 보낸다
 * (o4o-약국 설계와 같다. 확인 · 재설정 메일 링크도 계정 센터로 간다).
 */
export const ACCOUNT_CENTER = {
  home: 'https://neture.co.kr',
  signup: 'https://neture.co.kr/signup',
  findId: 'https://neture.co.kr/find-id',
  forgotPassword: 'https://neture.co.kr/forgot-password',
  terms: 'https://neture.co.kr/terms',
  privacy: 'https://neture.co.kr/privacy',
  /** 운영자 초대 수락 */
  operatorInvite: 'https://neture.co.kr/operator-invite',
} as const;
