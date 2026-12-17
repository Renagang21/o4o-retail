import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { authClient, type Me } from '../api';
import { BrandMark, MainHomeLink } from '../brand';
import { apexHref, currentSpace, serviceName, spacesOn } from '../site';
import { placesOf, recordVisit, type Place } from './places';

/*
 * 모든 화면 공통 상단 바(약국 O4O 대표 홈·My Home 상단 구성 참고):
 * 로고(대표 홈) · [지금 공간 이름] … 서비스 전환 · My Home · 계정 메뉴(이름 → My Home·내 정보·로그아웃).
 * 운영 관리(admin.) 링크는 두지 않는다. 운영자는 admin. 주소로 바로 들어간다.
 */

/**
 * 바깥을 누르거나 Esc 를 누르면 닫히는 작은 펼침 메뉴.
 * 키보드: 열면 첫 항목으로 포커스, ↑↓·Home·End 로 이동, Esc 는 닫고 단추로 포커스를 돌려준다, Tab 은 닫고 다음으로 간다.
 */
export function Dropdown({ label, title, children, className = '' }: { label: ReactNode; title: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const items = () => Array.from(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"], a.dd-item, button.dd-item') ?? []);
  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const onKey = (e: ReactKeyboardEvent) => {
    const list = items();
    if (!list.length) return;
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      e.preventDefault();
      list[(i + list.length) % list.length]?.focus();
    };
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Tab') setOpen(false);
  };
  return (
    <div className={`dd ${className}`} ref={ref}>
      <button
        ref={btn}
        type="button"
        className="dd-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {label}
      </button>
      {open && (
        <div ref={panel} className="dd-panel" role="menu" aria-label={title} onClick={() => setOpen(false)} onKeyDown={onKey}>
          {children}
        </div>
      )}
    </div>
  );
}

export function PlaceLink({ p, className = 'dd-item' }: { p: Place; className?: string }) {
  return (
    <a role={className === 'dd-item' ? 'menuitem' : undefined} className={className} href={p.href} onClick={() => recordVisit(p.key)}>
      <span className="dd-item-label">{p.label}</span>
      <span className="dd-item-meta">
        {p.meta}
        {p.status && className === 'dd-item' && ` · ${p.status.label}`}
      </span>
    </a>
  );
}

/** 서비스 전환: 내 사업체와 함께 쓰는 공간으로 바로 간다 */
export function ServiceSwitcher({ me }: { me: Me }) {
  const places = placesOf(me);
  const orgs = places.filter((p) => p.group === '내 사업체');
  const shared = places.filter((p) => p.group === '함께 쓰는 공간');
  return (
    <Dropdown label={<>서비스 ▾</>} title="서비스 전환" className="dd-services">
      <div className="dd-group">내 사업체</div>
      {orgs.length ? orgs.map((p) => <PlaceLink key={p.key} p={p} />) : <span className="dd-empty">참여 중인 사업체가 없습니다</span>}
      <div className="dd-group">함께 쓰는 공간</div>
      {shared.map((p) => (
        <PlaceLink key={p.key} p={p} />
      ))}
      <a role="menuitem" className="dd-item dd-foot" href={apexHref('/my/services')}>
        서비스 이용·신청 →
      </a>
    </Dropdown>
  );
}

export async function signOutToHome() {
  await authClient.signOut();
  localStorage.removeItem('o4o-retail.activeOrg');
  window.location.href = apexHref('/');
}

/** 계정 메뉴: 이름 → My Home · 내 정보 · 로그아웃 */
export function AccountMenu({ me }: { me: Me }) {
  return (
    <Dropdown
      label={
        <>
          <span className="dd-avatar" aria-hidden="true">
            {me.user.name.slice(0, 1)}
          </span>
          <span className="dd-name">{me.user.name}</span> ▾
        </>
      }
      title="계정 메뉴"
      className="dd-account"
    >
      <div className="dd-who">
        <strong>{me.user.name}</strong>
        <span className="muted small">{me.user.email}</span>
      </div>
      <a role="menuitem" className="dd-item" href={apexHref('/my')}>
        My Home
      </a>
      <a role="menuitem" className="dd-item" href={apexHref('/my/profile')}>
        내 정보
      </a>
      <a role="menuitem" className="dd-item" href={apexHref('/my/settings')}>
        계정 설정
      </a>
      <button role="menuitem" type="button" className="dd-item" onClick={() => void signOutToHome()}>
        로그아웃
      </button>
    </Dropdown>
  );
}

/** 로그인한 회원의 오른쪽 메뉴 묶음(대표 홈 상단에도 같은 것을 쓴다) */
export function UserMenus({ me }: { me: Me }) {
  return (
    <div className="user-menus">
      <ServiceSwitcher me={me} />
      <a className="btn btn-sm my-home-btn" href={apexHref('/my')}>
        My Home
        {!!me.noticesUnread && <span className="dot-count" aria-label={`새 알림 ${me.noticesUnread}`}>{me.noticesUnread}</span>}
      </a>
      <AccountMenu me={me} />
    </div>
  );
}

/** My Home·업무 공간 상단 바 */
export function TopBar({ me, spaceName }: { me: Me | null; spaceName?: string | undefined }) {
  return (
    <header className="topbar">
      <a className="brand topbar-brand" href={currentSpace() === 'single' && !spacesOn() ? '/about' : apexHref('/')} aria-label={`${serviceName()} 대표 홈`}>
        <BrandMark />
      </a>
      <MainHomeLink />
      {spaceName && <span className="topbar-space">{spaceName}</span>}
      <span className="topbar-gap" />
      {me && <UserMenus me={me} />}
    </header>
  );
}
