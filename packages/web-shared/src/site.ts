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

/** 손님 공개 상품 화면(QR 이 여는 주소) — 대표 진입 `/q/<코드>`. */
export function publicProductUrl(slug: string): string {
  return `${siteUrl()}/q/${encodeURIComponent(slug)}`;
}

/** 매장 화면 재생(게시한 재생 목록) — 대표 진입 `/play/<id>`. 로그인 없이 매장 모니터 · 태블릿에서 연다. */
export function playlistPlayerUrl(id: string): string {
  return `${siteUrl()}/play/${encodeURIComponent(id)}`;
}

/**
 * 함께 쓰는 서비스(Neture) — o4o-화장품이 따로 만들지 않고 연결만 한다(기획 §2).
 * 쿠키 도메인이 달라 넘어가면 같은 계정으로 다시 로그인한다.
 */
export const SHARED_SERVICES = {
  campaign: 'https://campaign.neture.co.kr',
  campaignManage: 'https://campaign.neture.co.kr/manage',
  funding: 'https://funding.neture.co.kr',
  study: 'https://study.neture.co.kr',
} as const;

export interface SharedServiceLink {
  title: string;
  href: string;
  body: string;
  /** 들어가기 전에 필요한 것 — 없으면 로그인만 */
  requires?: string;
}

/** 매장 경영자가 쓰는 함께 쓰는 서비스 — 펀딩 · 강의는 Neture 회원 가입 승인 뒤 쓸 수 있다(서버 판정). */
export const STORE_SHARED_SERVICES: SharedServiceLink[] = [
  {
    title: '강의',
    href: SHARED_SERVICES.study,
    body: '화장품 · 매장 운영 강의를 듣습니다.',
    requires: 'Neture 회원 가입 승인',
  },
  {
    title: '유통참여형 펀딩',
    href: SHARED_SERVICES.funding,
    body: '공급자가 연 펀딩에 매장으로 참여합니다.',
    requires: 'Neture 회원 가입 승인',
  },
  {
    title: '인플루언서 캠페인',
    href: SHARED_SERVICES.campaign,
    body: '공급자 캠페인을 둘러보고 인플루언서로 지원합니다.',
  },
];

/** 공급자가 쓰는 함께 쓰는 서비스 — 공급자는 Neture 공급자라 바로 쓴다(캠페인 등록 이름은 Neture). */
export const SUPPLIER_SHARED_SERVICES: SharedServiceLink[] = [
  {
    title: '인플루언서 캠페인 관리',
    href: SHARED_SERVICES.campaignManage,
    body: '내 제품 홍보 캠페인을 열고 지원한 인플루언서를 고릅니다.',
  },
  {
    title: '유통참여형 펀딩',
    href: SHARED_SERVICES.funding,
    body: '펀딩을 열어 매장 참여를 모읍니다.',
  },
  {
    title: '강의',
    href: SHARED_SERVICES.study,
    body: '제품 교육 강의를 듣거나 강사로 신청합니다.',
  },
];
