import type { OrgKind } from './index.js';

/**
 * 서비스별 주소 공간(서브도메인). 약국과 같은 정책: 하나의 서버·하나의 앱이 호스트로 공간을 나눈다.
 * - 대표 주소(apex): 서비스 소개·가입·로그인·내 홈(/mypage)·계정·외부 AI 연결(OAuth·MCP)
 * - admin.: 플랫폼 운영(Google 전용 로그인, 12시간 세션)
 * - store. · supplier. · coop.: 사업체 종류별 업무
 * - community.: 커뮤니티, launch.: 매장 참여형 상품 런칭(내부 키 funding), campaign.: 크리에이터 캠페인
 * 공개 콘텐츠(pub.)는 별도 출처라 여기에 넣지 않는다.
 */
/** 화면·메일에 쓰는 서비스 이름. 같은 서비스를 이름만 달리 낸다(대표자 결정 2026-12-16) */
export const serviceNames = { 'o4o-retail': 'O4O Retail', retailtok: 'retailtok' } as const;

export const spaceKeys = ['admin', 'store', 'supplier', 'coop', 'community', 'funding', 'campaign'] as const;
export type SpaceKey = (typeof spaceKeys)[number];

export const spaceLabel: Record<SpaceKey, string> = {
  admin: '운영 관리',
  store: '매장',
  supplier: '공급자',
  coop: '협업체',
  community: '커뮤니티',
  funding: '상품 런칭',
  campaign: '크리에이터 캠페인',
};

/**
 * 업무 공간별 탭 아이콘·제목(retailtok 확정 디자인 v4, 대표자 2026-12-16). 'retailtok' 은 대표, 'pub' 은 공개 홈페이지.
 * 대표 주소 하나 체계에서는 화면이 열린 업무에 맞춰, 공간 주소(admin.·store. …)에서는 서버가 주소에 맞춰 고른다.
 * O4O Retail(SaaS)은 이 아이콘을 쓰지 않고 공식 로고 하나를 그대로 쓴다.
 */
export const brandSpaceKeys = ['retailtok', 'store', 'supplier', 'coop', 'community', 'funding', 'campaign', 'pub', 'admin'] as const;
export type BrandSpace = (typeof brandSpaceKeys)[number];
/** retailtok 브랜드 자산 폴더(scripts/brand/generate.py). 판을 올리면 주소가 바뀌어 옛 아이콘이 남지 않는다 */
export const RETAILTOK_BRAND_DIR = '/brand/retailtok/v1';
/** 탭 제목: '매장 · retailtok'. 대표·공개 홈은 서비스 이름만 */
export function brandTitle(service: string, space: BrandSpace, label?: string): string {
  const l = label ?? (space === 'retailtok' || space === 'pub' ? '' : spaceLabel[space]);
  return l ? `${l} · ${service}` : service;
}

/** 사업체 종류별 업무 공간 */
export const kindSpace: Record<OrgKind, SpaceKey> = { store: 'store', supplier: 'supplier', cooperative: 'coop' };

/**
 * 공간 주소의 앞이름. 내부 키는 그대로 두고 주소만 사업 명칭을 따른다(상품 런칭: funding → launch., 대표자 지시 2026-12-16).
 * 옛 주소 funding. 으로 들어오면 서버가 같은 경로로 launch. 에 보낸다(legacySpaceHosts).
 */
export const spaceHostLabel: Record<SpaceKey, string> = { admin: 'admin', store: 'store', supplier: 'supplier', coop: 'coop', community: 'community', funding: 'launch', campaign: 'campaign' };
/** 옛 공간 주소 앞이름 → 공간 */
export const legacySpaceHosts: Record<string, SpaceKey> = { funding: 'funding' };

/** 대표 주소에서 공간 주소를 만든다: https://o4o-retail.co.kr → https://store.o4o-retail.co.kr */
export function spaceOrigin(apexOrigin: string, space: SpaceKey): string {
  const u = new URL(apexOrigin);
  u.hostname = `${spaceHostLabel[space]}.${u.hostname}`;
  return u.origin;
}

/**
 * 화면이 처음 읽는 주소 체계. spaces 가 null 이면 한 주소에서 모든 화면을 낸다(개발·되돌리기).
 * 공간 주소가 대표 주소와 같으면 그 공간은 대표 주소에서 낸다(관리자만 나누는 체계, retailtok).
 */
export interface SiteInfo {
  /** 이 서버의 서비스(o4o-retail 구독제 SaaS, retailtok 모두의 AI용 매장 서비스) */
  service: 'o4o-retail' | 'retailtok';
  apex: string;
  publicOrigin: string;
  spaces: Record<SpaceKey, string> | null;
  /**
   * 이 서비스가 열지 않는 업무 공간(SPACES_OFF). 화면은 이 공간의 링크·메뉴를 내지 않는다.
   * 상품 런칭·캠페인을 약국 공동 공간(neture)으로 옮기는 서비스(retailtok, 대표자 결정 2026-12-17)가 쓴다.
   */
  offSpaces: SpaceKey[];
}

/**
 * 사업체 업무 항목 id(예전 탭 id). 웹 메뉴(workspaceMenu.tsx)·서버 처리할 일·첫 사용 안내(tab)·옛 주소(?tab=)가 같은 목록을 쓴다.
 * 이름을 바꾸면 서버와 웹 양쪽의 타입 검사가 어긋난 곳을 알려 준다.
 */
export const workItemIds = [
  'products',
  'excel',
  'orders',
  'ledger',
  'sales',
  'contents',
  'contents-shared',
  'channels',
  'channel-screen',
  'channel-calls',
  'customer-messages',
  'channel-site',
  'coops',
  'recruitments',
  'launches',
  'billing',
  'supplier-orders',
  'offers',
  'supplier-products',
  'supplier-contents',
  'supply-proposals',
  'supplier-recruitments',
  'supplier-launches',
  'campaigns',
  'coop-proposals',
  'coop-orders',
  'coop-members',
  'coop-materials',
  'coop-notices',
  'coop-profile',
  'assistant',
  'pc',
  'profile',
  'members',
  'activity',
  'contract',
] as const;
export type WorkItemId = (typeof workItemIds)[number];

/** 옛 업무 항목 id → 지금 id(상품 런칭 명칭 통일 2026-12-16). 옛 주소·북마크(?item=fundings)도 그대로 열린다 */
export const legacyWorkItemIds: Record<string, WorkItemId> = { fundings: 'launches', 'supplier-fundings': 'supplier-launches' };
