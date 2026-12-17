import { adminRoleLabel, adminDutyLabel, type AdminDuty, type AdminRole, type AdminSpace, type AdminWorkKey } from '@o4o-retail/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrandLogo, BrandMark, MainHomeLink } from '../brand';
import { SocialButton } from './SocialLogin';
import { api, ApiFailure, authClient, UNAUTHENTICATED_EVENT } from '../api';
import { WorkFooter } from '../public/PublicSite';
import { apexHref, serviceName, spacesOn } from '../site';
import { setTabIcon } from '../tabBrand';
import { ConfirmHost } from '../ui';
import { AdminScreenView } from './AdminPage';
import { AdminAccessContext, canSeeScreen, canonicalPath, homePath, isAdminHref, screenAt, useAdminPath, visibleScreens } from './adminNav';

interface AdminSession {
  user: { id: string; email: string; name: string };
  role: AdminRole;
  duties: AdminDuty[];
  works: AdminWorkKey[];
  sessionHours: number | null;
  absoluteHours?: number | null;
}

const ERRORS: Record<string, string> = {
  NOT_PLATFORM_ADMIN: '관리자·운영자로 지정된 계정이 아닙니다. 초대를 받았다면 대표 주소 My Home 에서 먼저 수락하세요.',
  ADMIN_SESSION_EXPIRED: '로그인한 지 24시간이 지나 다시 로그인해야 합니다.',
  SESSION_ENDED: '로그인이 끝났습니다(12시간 동안 쓰지 않았거나 다른 곳에서 로그아웃했습니다). 다시 로그인하세요.',
  signup_disabled: 'Google 계정이 회원 계정에 연결되어 있지 않습니다. 대표 주소 My Home 의 ‘내 정보’에서 Google 을 먼저 연결하세요.',
  account_not_linked: 'Google 계정이 회원 계정에 연결되어 있지 않습니다. 대표 주소 My Home 의 ‘내 정보’에서 Google 을 먼저 연결하세요.',
};

/**
 * 운영 관리(admin.) 화면. Google 로그인만 있다(이메일·카카오·비밀번호 재설정 없음).
 * 세션은 12시간이며, 일반 회원 로그인과 따로 관리한다.
 */
export function AdminApp() {
  // offline: 로그인은 됐을 수 있으나 서버에 닿지 못함(일시 오류). 로그인 화면을 띄우지 않고 다시 시도한다
  const [state, setState] = useState<{ loading: boolean; session: AdminSession | null; error: string | null; offline?: boolean }>({ loading: true, session: null, error: null });
  // 로그인 상태 다시 확인. api() 를 쓰지 않는다(401 이벤트가 다시 이 함수를 부르지 않게)
  const check = useCallback(async (reason?: string) => {
    let res: Response;
    try {
      res = await fetch('/api/admin/session', { credentials: 'include' });
    } catch {
      setState((s) => ({ ...s, loading: false, offline: true }));
      return;
    }
    const data = (await res.json().catch(() => null)) as (AdminSession & { error?: { code?: string; message?: string } }) | null;
    if (res.ok && data) setState({ loading: false, session: data, error: null });
    else if (res.status === 401) setState({ loading: false, session: null, error: ERRORS[data?.error?.code ?? ''] ?? (reason ? ERRORS[reason] : null) ?? null });
    else if (res.status === 403) setState({ loading: false, session: null, error: data?.error?.message ?? null });
    // 서버 일시 오류: 화면을 지우지 않는다(로그인이 끝난 것이 아니다)
    else setState((s) => ({ ...s, loading: false, offline: true }));
  }, []);
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('error');
    api<AdminSession>('/api/admin/session')
      .then((session) => setState({ loading: false, session, error: null }))
      .catch((e) => {
        if (e instanceof ApiFailure && (e.status === 401 || e.status === 403)) {
          setState({ loading: false, session: null, error: code ? (ERRORS[code] ?? '로그인하지 못했습니다. 다시 시도하세요.') : e.status === 403 ? e.message : null });
        } else setState({ loading: false, session: null, error: null, offline: true });
      });
  }, []);
  // 쓰는 중 업무 요청이 401 을 받으면 로그인 상태를 다시 확인하고, 끝났으면 이유를 알려 로그인 화면으로 간다
  useEffect(() => {
    const onUnauth = (ev: Event) => {
      const code = (ev as CustomEvent<{ code?: string }>).detail?.code;
      void check(code === 'ADMIN_SESSION_EXPIRED' ? code : 'SESSION_ENDED');
    };
    // 다른 탭에서 돌아오면 조용히 확인한다(오래 둔 화면에서 처리하다 실패하지 않게)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check('SESSION_ENDED');
    };
    window.addEventListener(UNAUTHENTICATED_EVENT, onUnauth);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(UNAUTHENTICATED_EVENT, onUnauth);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [check]);

  // 로그인 뒤에는 처음 연 화면(알림·메일 링크의 대기 목록, 목록 조건 포함)으로 돌아온다. 같은 사이트의 관리자 경로만
  const backTo = () => {
    const here = window.location.pathname + window.location.search;
    return isAdminHref(here) ? here : '/';
  };
  // 한 주소 방식(개발·시험)에는 관리자 전용 로그인이 없어 일반 로그인 뒤 /admin 으로 돌아온다
  const devSingle = !spacesOn();
  const signIn = async () => {
    if (devSingle) {
      window.location.href = `/login?next=${encodeURIComponent(backTo())}`;
      return;
    }
    const res = await fetch('/api/admin-auth/sign-in/social', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'google', callbackURL: backTo(), errorCallbackURL: '/' }),
    });
    const data = (await res.json().catch(() => null)) as { url?: string; message?: string } | null;
    if (data?.url) window.location.href = data.url;
    else setState((s) => ({ ...s, error: data?.message ?? 'Google 로그인을 시작하지 못했습니다.' }));
  };
  const signOut = async () => {
    if (devSingle) {
      await authClient.signOut();
      window.location.href = '/';
      return;
    }
    await fetch('/api/admin-auth/sign-out', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: '{}' });
    window.location.href = '/';
  };

  if (state.loading) return <div className="boot">불러오는 중…</div>;
  if (!state.session && state.offline) {
    return (
      <div className="auth">
        <div className="auth-panel">
          <BrandLogo caption="운영 관리" />
          <p className="note note-warn" role="alert">
            서버에 연결하지 못했습니다. 로그인은 그대로일 수 있습니다. 잠시 뒤 다시 시도하세요.
          </p>
          <button className="btn btn-primary" onClick={() => void check()}>
            다시 시도
          </button>
        </div>
      </div>
    );
  }
  if (!state.session) {
    return (
      <div className="auth">
        <div className="auth-panel">
          <BrandLogo caption="운영 관리" />
          <p className="auth-sub">플랫폼 운영자만 들어올 수 있습니다. Google 계정으로 로그인하세요.</p>
          {state.error && (
            <p className="note note-error" role="alert">
              {state.error}
            </p>
          )}
          <SocialButton provider="google" label="Google 계정으로 로그인" onClick={() => void signIn()} />
          <p className="muted small">
            처음이면 <a href={apexHref('/my/profile')}>대표 주소 My Home 의 ‘내 정보’</a>에서 Google 계정을 먼저 연결하세요. 쓰는 동안 로그인이 유지되며, 12시간 동안 쓰지 않거나 로그인 뒤 24시간이 지나면 다시 로그인합니다.
          </p>
        </div>
      </div>
    );
  }
  return <AdminShell session={state.session} onSignOut={() => void signOut()} />;
}

/**
 * 로그인한 뒤의 운영 관리: 주소가 곧 화면이다(화면 등록부). 전체 관리자는 /admin·/operations 둘 다, 운영자는 /operations 만.
 * 보고 있는 화면의 자료만 불러온다.
 */
function AdminShell({ session, onSignOut }: { session: AdminSession; onSignOut: () => void }) {
  // 처음 들어온 주소를 화면 주소로(옛 #admin-구역 링크, 관리자 주소 맨 앞, 모르는 주소)
  useState(() => {
    const to = canonicalPath(session.role);
    if (to !== window.location.pathname + window.location.search || window.location.hash) window.history.replaceState(null, '', to);
    return true;
  });
  const [path, go] = useAdminPath();
  const works = useMemo(() => new Set(session.works), [session.works]);
  const access = useMemo(() => ({ userId: session.user.id, role: session.role, works }), [session.user.id, session.role, works]);
  const screen = screenAt(path);
  const space: AdminSpace = screen?.space ?? (path.startsWith('/admin') ? 'admin' : 'operations');
  const allowed = !!screen && canSeeScreen(screen, works);
  // 두 업무환경을 다 쓸 수 있으면 머리글에 전환(업무 운영자만인 계정은 전체 관리자 쪽이 없다)
  const spaces = (['admin', 'operations'] as const).filter((sp) => visibleScreens(sp, works).length > 0);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    document.title = `${screen?.label ?? '운영 관리'} · ${serviceName()} 운영 관리`;
    setTabIcon('admin');
    // 화면을 옮기면 제목으로 포커스(키보드·화면 읽기 사용자도 위치를 안다). 처음 들어올 때는 옮기지 않는다
    if (first.current) first.current = false;
    else heading.current?.focus({ preventScroll: true });
  }, [path, screen?.label]);
  // 화면 안 일반 링크(<a href="/operations/...">)도 다시 불러오지 않고 옮긴다
  const onClick = (e: React.MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as HTMLElement).closest('a');
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    const href = a.getAttribute('href');
    if (!href || !isAdminHref(href)) return;
    e.preventDefault();
    go(href);
  };
  return (
    <AdminAccessContext.Provider value={access}>
      <div className="shell admin-shell">
        <AdminSide session={session} space={space} current={screen?.id ?? null} go={go} onSignOut={onSignOut} />
        <main className="main" onClick={onClick}>
          <ConfirmHost />
          <div className="page">
            {spaces.length > 1 && (
              <nav className="space-switch" aria-label="업무환경 바꾸기(머리글)">
                {spaces.map((sp) => (
                  <button key={sp} type="button" aria-current={space === sp ? 'page' : undefined} onClick={() => space !== sp && go(sp === 'admin' ? '/admin' : '/operations')}>
                    {sp === 'admin' ? '전체 관리자' : '업무 운영'}
                  </button>
                ))}
              </nav>
            )}
            <header className="page-head">
              <div>
                {screen && screen.group !== screen.label && <p className="muted small">{screen.space === 'admin' ? '전체 관리자' : '업무 운영'} · {screen.group}</p>}
                <h1 ref={heading} tabIndex={-1}>
                  {screen?.label ?? '화면을 찾지 못했습니다'}
                </h1>
              </div>
              <MainHomeLink />
            </header>
            {!screen ? (
              <p className="note note-info">
                없는 주소입니다. <a href={homePath(session.role)}>처음 화면으로</a>
              </p>
            ) : !allowed ? (
              <p className="note note-warn" role="alert">
                이 화면은 맡은 업무가 아닙니다. 필요하면 전체 관리자에게 담당 업무 지정을 요청하세요. <a href={homePath(session.role)}>처음 화면으로</a>
              </p>
            ) : (
              <div className="stack" key={screen.id}>
                <AdminScreenView id={screen.id} />
              </div>
            )}
          </div>
          <WorkFooter />
        </main>
      </div>
    </AdminAccessContext.Provider>
  );
}

/**
 * 운영 관리 왼쪽 메뉴. PC(1024px 이상)는 늘 보이고, 그보다 좁으면 위쪽 줄의 '메뉴' 단추로 여는 서랍이 된다.
 * 서랍: 열면 첫 메뉴로 포커스, Esc·바깥 누름·메뉴 고르기로 닫고 단추로 포커스를 돌려준다.
 */
function AdminSide({
  session,
  space,
  current,
  go,
  onSignOut,
}: {
  session: AdminSession;
  space: AdminSpace;
  current: string | null;
  go: (to: string) => void;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLDivElement>(null);
  const works = useMemo(() => new Set(session.works), [session.works]);
  const screens = visibleScreens(space, works);
  const groups = screens.reduce<{ group: string; items: typeof screens }[]>((acc, s) => {
    const last = acc[acc.length - 1];
    if (last && last.group === s.group) last.items = [...last.items, s];
    else acc.push({ group: s.group, items: [s] });
    return acc;
  }, []);
  const other: AdminSpace = space === 'admin' ? 'operations' : 'admin';
  const canOther = visibleScreens(other, works).length > 0;
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    drawer.current?.querySelector<HTMLElement>('button, a')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  const roleText = session.role === 'admin' ? adminRoleLabel.admin : `${adminRoleLabel.operator} · ${session.duties.map((d) => adminDutyLabel[d]).join(', ') || '담당 없음'}`;
  return (
    <aside className={`side admin-side${open ? ' is-open' : ''}`}>
      <div className="side-top">
        <a className="brand" href={homePath(session.role)}>
          <BrandMark /> <small className="space-name">{space === 'admin' ? '전체 관리자' : '업무 운영'}</small>
        </a>
        <button ref={button} type="button" className="btn btn-sm side-menu-btn" aria-expanded={open} aria-controls="admin-drawer" onClick={() => (open ? close() : setOpen(true))}>
          ☰ 메뉴
        </button>
      </div>
      {open && <button type="button" className="side-backdrop" aria-label="메뉴 닫기" tabIndex={-1} onClick={() => close()} />}
      <div id="admin-drawer" ref={drawer} className="side-drawer">
        <nav className="side-nav" aria-label={space === 'admin' ? '전체 관리자 메뉴' : '업무 운영 메뉴'}>
          {groups.map((g) => (
            <div key={g.group} className="side-nav" role="group" aria-label={g.group}>
              {(g.items.length > 1 || g.items[0]!.label !== g.group) && <div className="side-group">{g.group}</div>}
              {g.items.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-current={current === s.id ? 'page' : undefined}
                  onClick={() => {
                    close(false);
                    go(s.path);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        {canOther && (
          <nav className="side-switch side-nav" aria-label="업무환경 바꾸기">
            <button
              type="button"
              onClick={() => {
                close(false);
                go(other === 'admin' ? '/admin' : '/operations');
              }}
            >
              {other === 'admin' ? '→ 전체 관리자 업무' : '→ 업무 운영(처리할 일)'}
            </button>
          </nav>
        )}
        <nav className="side-links" aria-label="공개 안내">
          <a href={apexHref('/about')}>대표 화면</a>
          <a href={apexHref('/terms')}>이용약관</a>
          <a href={apexHref('/privacy')}>개인정보처리방침</a>
        </nav>
        <p className="side-role">{roleText}</p>
        <div className="side-foot">
          <span title={session.user.email}>{session.user.name}</span>
          <button className="link" onClick={onSignOut}>
            로그아웃
          </button>
        </div>
      </div>
    </aside>
  );
}
