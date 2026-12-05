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
