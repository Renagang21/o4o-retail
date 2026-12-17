import { permissions, spaceLabel } from '@o4o-retail/shared';
import { api, kindLabel, orgStatusLabel, roleLabel, type Me, type MembershipView } from '../api';
import { orgHref, spaceHref, spaceOff, splitSpaces } from '../site';

/*
 * My Home 과 상단 서비스 전환이 함께 쓰는 '갈 수 있는 업무 공간' 목록.
 * - 내 사업체: 소속(해제되지 않은) 사업체마다 하나. 실제 업무 권한은 각 공간의 API 가 다시 확인한다.
 * - 함께 쓰는 공간: 커뮤니티(로그인 회원 누구나), 크리에이터 캠페인(사업체 없이 개인도), 상품 런칭(매장·공급자 소속이 있을 때).
 * 운영 관리(admin.)는 여기에 넣지 않는다(대표 홈·My Home 에 관리자 링크 없음).
 */

export type PlaceGroup = '내 사업체' | '함께 쓰는 공간';
export interface Place {
  /** 즐겨찾기·최근 이동 저장 키: org:<id> · space:<공간> */
  key: string;
  label: string;
  meta: string;
  href: string;
  group: PlaceGroup;
  /** 승인 대기·정지 등 바로 일할 수 없는 상태 */
  status?: { label: string; tone: 'warn' | 'bad' };
}

export const SHARED_SPACES = ['community', 'funding', 'campaign'] as const;
export type SharedSpace = (typeof SHARED_SPACES)[number];

export const sharedHelp: Record<SharedSpace, string> = {
  community: '포럼·공지·자료. 사업체 없이도 참여합니다.',
  funding: '매장 참여형 상품 런칭. 공급업체가 상품 정보와 참여 조건을 제안하고 매장이 검토해 참여합니다.',
  campaign: '크리에이터 캠페인 지원·납품. 개인도 프로필만 만들면 참여합니다.',
};

/** 상품 런칭 업무 항목(workspaceMenu 의 space: 'funding' 항목과 같은 id, e2e 가 확인한다) */
const fundingItem: Partial<Record<MembershipView['kind'], string>> = { store: 'launches', supplier: 'supplier-launches' };

/**
 * 공동 공간 주소. 공간 주소가 나뉜 체계(SaaS)는 그 공간의 주소,
 * 대표 주소 하나에서 업무를 하는 체계(retailtok·개발용 한 주소)는 대표 주소의 진입 값:
 * 커뮤니티 ?go=community, 크리에이터 캠페인 ?go=creator, 상품 런칭은 상품 런칭에 참여하는 첫 사업체의 상품 런칭 업무.
 */
export function sharedHref(s: SharedSpace, orgs: MembershipView[] = []) {
  if (splitSpaces()) return spaceHref(s, '/');
  if (s === 'community') return '/?go=community';
  if (s === 'campaign') return '/?go=creator';
  // 일할 수 있는 사업체 먼저, 같으면 매장 먼저
  const rank = (o: MembershipView) => (o.memberStatus === 'active' && o.orgStatus === 'active' ? 0 : 2) + (o.kind === 'store' ? 0 : 1);
  const m = orgs.filter((o) => fundingItem[o.kind]).sort((x, y) => rank(x) - rank(y))[0];
  return m ? `/?org=${encodeURIComponent(m.orgId)}&item=${fundingItem[m.kind]}` : '/';
}

/** 이 서비스에서 보여 줄 공동 공간(꺼진 공간 제외), 상품 런칭은 참여할 수 있는 사업체가 있을 때만 */
export const sharedSpacesFor = (canFund: boolean) => SHARED_SPACES.filter((s) => !spaceOff(s) && (s !== 'funding' || canFund));

export const liveMemberships = (me: Me) => me.memberships.filter((m) => m.memberStatus !== 'revoked');

export function membershipStatus(m: MembershipView): Place['status'] {
  if (m.memberStatus === 'pending_approval') return { label: '구성원 승인 대기', tone: 'warn' };
  if (m.orgStatus !== 'active') return { label: orgStatusLabel[m.orgStatus], tone: m.orgStatus === 'pending' ? 'warn' : 'bad' };
  if (m.serviceLimited) return { label: '이용 제한', tone: 'warn' };
  return undefined;
}

export function placesOf(me: Me): Place[] {
  const orgs = liveMemberships(me);
  const places: Place[] = orgs.map((m) => ({
    key: `org:${m.orgId}`,
    label: m.name,
    meta: `${kindLabel[m.kind]} · ${roleLabel[m.role]}`,
    href: orgHref(m.kind, m.orgId),
    group: '내 사업체',
    status: membershipStatus(m),
  }));
  const canFund = orgs.some((m) => (permissions['fundings.read'].kinds as readonly string[]).includes(m.kind));
  for (const s of sharedSpacesFor(canFund)) {
    places.push({ key: `space:${s}`, label: spaceLabel[s], meta: sharedHelp[s], href: sharedHref(s, orgs), group: '함께 쓰는 공간' });
  }
  return places;
}

export interface HomePrefs {
  pinned: string[];
  recent: string[];
}

/** 이동 한 번을 서버의 '최근 이동'에 남긴다. 페이지를 떠나도 보내지도록 keepalive 로 보낸다(실패해도 이동은 막지 않는다) */
export function recordVisit(key: string) {
  try {
    void fetch('/api/me/preferences', {
      method: 'POST',
      credentials: 'include',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visit: key }),
    }).catch(() => undefined);
  } catch {
    /* 최근 이동 기록은 선택 사항 */
  }
}

export const loadPrefs = () => api<HomePrefs>('/api/me/preferences');
/** 한 곳씩만 켜고 끈다 — 다른 기기에서 바꾼 즐겨찾기를 덮어쓰지 않는다. */
export const setPinned = (key: string, on: boolean) => api<HomePrefs>('/api/me/preferences', { method: 'POST', body: on ? { pin: key } : { unpin: key } });
