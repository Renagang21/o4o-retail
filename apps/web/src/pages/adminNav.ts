import { adminScreens as allScreens, legacyAdminAnchors, subscriptionAdminScreens, type AdminRole, type AdminScreen, type AdminSpace, type AdminWorkKey } from '@o4o-retail/shared';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { subscriptionOffered } from '../site';

/**
 * 관리자 화면 주소·메뉴(화면 등록부 adminScreens 하나를 쓴다).
 * - 주소가 화면이다: 새로 고침·뒤로 가기·알림 링크가 같은 화면을 연다.
 * - 메뉴에는 할 수 있는 업무가 하나라도 있는 화면만. 화면 안 쓰기 단추는 useCan 으로 거른다(서버도 같은 등록부로 막는다).
 */

export interface AdminAccess {
  userId: string;
  role: AdminRole;
  works: ReadonlySet<AdminWorkKey>;
}
export const AdminAccessContext = createContext<AdminAccess>({ userId: '', role: 'operator', works: new Set() });

/** 이 업무를 할 수 있나(화면 표시용. 판정은 서버가 한다) */
export function useCan() {
  const { works } = useContext(AdminAccessContext);
  return useCallback((key: AdminWorkKey) => works.has(key), [works]);
}

/** 이 서비스에 있는 화면: 구독이 없는 서비스(retailtok)는 구독·결제·이용료 화면이 없다(주소로 와도 홈으로) */
const adminScreens = () => (subscriptionOffered() ? allScreens : allScreens.filter((s) => !subscriptionAdminScreens.includes(s.id)));

export const canSeeScreen = (s: AdminScreen, works: ReadonlySet<AdminWorkKey>) => s.works.some((w) => works.has(w));

export function visibleScreens(space: AdminSpace, works: ReadonlySet<AdminWorkKey>) {
  return adminScreens().filter((s) => s.space === space && canSeeScreen(s, works));
}

/** 처음 들어올 곳: 전체 관리자는 관리자 홈, 운영자는 운영 홈 */
export const homePath = (role: AdminRole) => (role === 'admin' ? '/admin' : '/operations');

const trim = (p: string) => (p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p);

export function screenAt(path: string): AdminScreen | null {
  const p = trim(path);
  return adminScreens().find((s) => s.path === p) ?? null;
}

/**
 * 지금 주소를 화면 주소로 고친다(주소창만 바꾼다).
 * 옛 한 페이지 주소(/admin#admin-approvals)·관리자 주소의 맨 앞(/)·모르는 주소는 알맞은 화면으로.
 */
export function canonicalPath(role: AdminRole, loc: Pick<Location, 'pathname' | 'hash' | 'search'> = window.location): string {
  const hash = loc.hash.startsWith('#admin-') ? loc.hash.slice('#admin-'.length) : null;
  const legacy = hash ? legacyAdminAnchors[hash] : undefined;
  if (legacy) {
    const s = adminScreens().find((x) => x.id === legacy);
    if (s) return s.path;
  }
  const at = screenAt(loc.pathname);
  if (at) return at.path + loc.search;
  return homePath(role);
}

/** 관리자 화면 안의 이동(전체 다시 불러오지 않음) */
export function useAdminPath(): [string, (to: string) => void] {
  const [path, setPath] = useState(() => trim(window.location.pathname));
  useEffect(() => {
    const on = () => setPath(trim(window.location.pathname));
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const go = useCallback((to: string) => {
    if (to !== window.location.pathname + window.location.search) window.history.pushState(null, '', to);
    setPath(trim(new URL(to, window.location.origin).pathname));
    window.scrollTo(0, 0);
  }, []);
  return [path, go];
}

/** 화면 안의 일반 링크(<a href="/operations/...">)도 다시 불러오지 않고 옮긴다 */
export function isAdminHref(href: string) {
  try {
    const u = new URL(href, window.location.origin);
    return u.origin === window.location.origin && (u.pathname === '/admin' || u.pathname.startsWith('/admin/') || u.pathname === '/operations' || u.pathname.startsWith('/operations/'));
  } catch {
    return false;
  }
}
