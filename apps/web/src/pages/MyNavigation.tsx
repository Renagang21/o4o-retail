import { useEffect, useRef, useState } from 'react';
import { hasPermission } from '@o4o-retail/shared';
import { kindLabel, roleLabel, type Me, type MembershipView } from '../api';
import { go } from '../public/PublicSite';
import { orgHref } from '../site';
import { liveMemberships, membershipStatus, recordVisit } from '../shell/places';

export const MY_VIEWS = [
  { path: '/my', label: '내 홈' },
  { path: '/my/start', label: '처음 시작하기' },
  { path: '/my/notifications', label: '알림' },
  { path: '/my/messages', label: '내 문의' },
  { path: '/my/services', label: '서비스 이용·신청' },
  { path: '/my/activity', label: '커뮤니티 활동' },
  { path: '/my/profile', label: '내 정보' },
  { path: '/my/ai', label: 'AI 연결' },
  { path: '/my/settings', label: '계정 설정' },
  { path: '/my/support', label: '문의·개선 요청' },
] as const;
export type MyPath = (typeof MY_VIEWS)[number]['path'];
export const isMyPath = (p: string): p is MyPath => MY_VIEWS.some((v) => v.path === p);


export const available = (me: Me) => liveMemberships(me).filter((m) => !membershipStatus(m));
export const pcAllowed = (m: MembershipView) => hasPermission(m.kind, m.role, 'pc.use');

const groups = [
  ['', ['/my', '/my/notifications', '/my/messages']],
  ['서비스', ['/my/services', '/my/activity']],
  ['연결 및 설정', ['/my/start', '/my/ai']],
  ['내 계정', ['/my/profile', '/my/settings', '/my/support']],
] as const;
const icons = {
  home: 'M3 10L12 3L21 10V21H15V14H9V21H3Z',
  work: 'M3 7H21V20H3Z M8 7V4H16V7M3 12Q12 16 21 12M12 12V15',
  chat: 'M4 4H20V17H10L4 21Z M8 9H16M8 13H13',
  bell: 'M4 17H20L18 14V9A6 6 0 0 0 6 9V14Z M10 20Q12 23 14 20',
  user: 'M16 8a4 4 0 1 1-8 0a4 4 0 1 1 8 0M4 21V19Q4 14 12 14T20 19V21',
  menu: 'M3 5H21M3 12H21M3 19H21',
};
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}

type Sheet = '전체 메뉴' | '업무 공간' | 'PC 연결';
export function MyNavigation({ me, path }: { me: Me | null; path: MyPath }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const orgs = me ? available(me) : [];
  const pcs = orgs.filter(pcAllowed);
  const single = orgs.length === 1 ? orgs[0] : undefined;
  useEffect(() => {
    const el = dialog.current;
    if (sheet && el && !el.open) el.showModal();
    if (el) el.scrollTop = 0;
  }, [sheet]);
  useEffect(() => { dialog.current?.close(); }, [path]);
  const count = !!me?.noticesUnread && <span className="dot-count">{me.noticesUnread}</span>;
  const jump = (m: MembershipView, pc: boolean, label: string) => (
    <a key={m.orgId} className="my-nav-item" href={orgHref(m.kind, m.orgId) + (pc ? '&item=pc' : '')}
       onClick={() => recordVisit('org:' + m.orgId)}>{label}</a>
  );
  const menu = (
    <nav className="mh-menu" aria-label="My Home 메뉴">
      {groups.map(([heading, paths]) => (
        <div key={heading}>
          {heading && <h3>{heading}</h3>}
          {paths.map((href) => (
            <a key={href} href={href} onClick={go(href)} aria-current={path === href ? 'page' : undefined}
               className={'my-nav-item' + (path === href ? ' is-active' : '')}>
              {MY_VIEWS.find((v) => v.path === href)?.label}
              {href === '/my/notifications' && count}
            </a>
          ))}
          {/* 공동 매장 찾기(대표 주소 /find): 일반 회원·사업 참여 회원 모두, PC 옆 메뉴·태블릿/휴대폰 전체 메뉴 공통 */}
          {heading === '' && <a className="my-nav-item" href="/find">매장 찾기</a>}
          {heading === '연결 및 설정' && pcs.length > 0 && (pcs.length === 1 && pcs[0]
            ? jump(pcs[0], true, 'PC 연결')
            : <button className="my-nav-item" onClick={() => setSheet('PC 연결')}>PC 연결</button>)}
        </div>
      ))}
    </nav>
  );
  return (
    <>
      <aside className="my-nav">{menu}</aside>
      <button className="btn mh-tablet" onClick={() => setSheet('전체 메뉴')}><Icon name="menu" /> 전체 메뉴</button>
      <nav className="mh-bottom" aria-label="하단 바로가기">
        <a href="/"><Icon name="home" />메인</a>
        {orgs.length > 1 ? <button onClick={() => setSheet('업무 공간')}><Icon name="work" />업무 공간</button>
          : single ? <a href={orgHref(single.kind, single.orgId)} onClick={() => recordVisit('org:' + single.orgId)}><Icon name="work" />업무 공간</a>
          : <a href="/my/messages" onClick={go('/my/messages')} aria-current={path === '/my/messages' ? 'page' : undefined}><Icon name="chat" />내 문의</a>}
        <a href="/my/notifications" onClick={go('/my/notifications')} aria-current={path === '/my/notifications' ? 'page' : undefined}><Icon name="bell" />알림{count}</a>
        <a href="/my" onClick={go('/my')} aria-current={path === '/my' ? 'page' : undefined}><Icon name="user" />My Home</a>
        <button onClick={() => setSheet('전체 메뉴')}><Icon name="menu" />전체 메뉴</button>
      </nav>
      <dialog className="mh-sheet" ref={dialog} aria-label={sheet ?? '메뉴'} onClose={() => setSheet(null)}
        onClick={(e) => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
        <div className="mh-sheet-inner">
          <header className="card-head"><h2>{sheet}</h2><button className="btn" onClick={() => dialog.current?.close()}>닫기</button></header>
          {sheet === '전체 메뉴' ? menu : (sheet === 'PC 연결' ? pcs : orgs).map((m) =>
            jump(m, sheet === 'PC 연결', m.name + ' · ' + kindLabel[m.kind] + ' · ' + roleLabel[m.role]))}
        </div>
      </dialog>
    </>
  );
}
