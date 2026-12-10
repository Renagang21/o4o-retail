import { useEffect, useState } from 'react';
import { BrandLogo, BrandMark } from '../brand';
import { SocialButton } from './SocialLogin';
import { api, ApiFailure, authClient } from '../api';
import { WorkFooter } from '../public/PublicSite';
import { apexHref, spacesOn } from '../site';
import { ConfirmHost } from '../ui';
import { AdminPage } from './AdminPage';

interface AdminSession {
  user: { id: string; email: string; name: string };
  sessionHours: number | null;
}

const ERRORS: Record<string, string> = {
  NOT_PLATFORM_ADMIN: '플랫폼 운영자로 등록된 계정이 아닙니다.',
  signup_disabled: 'Google 계정이 O4O Retail 회원 계정에 연결되어 있지 않습니다. 대표 주소 My Home 의 ‘내 정보’에서 Google 을 먼저 연결하세요.',
  account_not_linked: 'Google 계정이 O4O Retail 회원 계정에 연결되어 있지 않습니다. 대표 주소 My Home 의 ‘내 정보’에서 Google 을 먼저 연결하세요.',
};

/**
 * 운영 관리(admin.) 화면. Google 로그인만 있다(이메일·카카오·비밀번호 재설정 없음).
 * 세션은 12시간이며, 일반 회원 로그인과 따로 관리한다.
 */
export function AdminApp() {
  const [state, setState] = useState<{ loading: boolean; session: AdminSession | null; error: string | null }>({ loading: true, session: null, error: null });
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('error');
    api<AdminSession>('/api/admin/session')
      .then((session) => setState({ loading: false, session, error: null }))
      .catch((e) => setState({ loading: false, session: null, error: code ? (ERRORS[code] ?? '로그인하지 못했습니다. 다시 시도하세요.') : e instanceof ApiFailure && e.status !== 401 ? e.message : null }));
  }, []);

  // 한 주소 방식(개발·시험)에는 관리자 전용 로그인이 없어 일반 로그인 뒤 /admin 으로 돌아온다
  const devSingle = !spacesOn();
  const signIn = async () => {
    if (devSingle) {
      window.location.href = `/login?next=${encodeURIComponent('/admin')}`;
      return;
    }
    const res = await fetch('/api/admin-auth/sign-in/social', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'google', callbackURL: '/', errorCallbackURL: '/' }),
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

  // 운영자 알림 링크(#admin-approvals 등)로 왔으면 그 구역으로 내린다
  const signedIn = !!state.session;
  useEffect(() => {
    if (!signedIn || !window.location.hash) return;
    const t = window.setTimeout(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' }), 400);
    return () => window.clearTimeout(t);
  }, [signedIn]);

  if (state.loading) return <div className="boot">불러오는 중…</div>;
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
            처음이면 <a href={apexHref('/my/profile')}>대표 주소 My Home 의 ‘내 정보’</a>에서 Google 계정을 먼저 연결하세요. 로그인은 12시간 동안 유지됩니다.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="shell">
      <aside className="side">
        <a className="brand" href="/">
          <BrandMark /> <small className="space-name">운영 관리</small>
        </a>
        <nav className="side-links">
          <a href={apexHref('/about')}>대표 화면</a>
          <a href={apexHref('/terms')}>이용약관</a>
          <a href={apexHref('/privacy')}>개인정보처리방침</a>
        </nav>
        <div className="side-foot">
          <span title={state.session.user.email}>{state.session.user.name}</span>
          <button className="link" onClick={() => void signOut()}>
            로그아웃
          </button>
        </div>
      </aside>
      <main className="main">
        <ConfirmHost />
        <AdminPage />
        <WorkFooter />
      </main>
    </div>
  );
}
