import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useLogout, useSession } from '@o4o-retail/web-shared/session';
import { ACCOUNT_CENTER } from '@o4o-retail/web-shared/site';
import { SiteFooter } from '@o4o-retail/web-shared/SiteFooter';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium ${
    isActive ? 'text-brand-700' : 'text-gray-700 hover:text-brand-700'
  }`;

function AccountNav() {
  const { user, isLoading } = useSession();
  const logout = useLogout();
  const navigate = useNavigate();
  if (isLoading) return <span className="min-h-11 w-24" aria-hidden="true" />;
  if (!user) {
    return (
      <>
        <NavLink to="/login" className={navClass}>
          로그인
        </NavLink>
        <a
          href={ACCOUNT_CENTER.signup}
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
        >
          회원가입
        </a>
      </>
    );
  }
  return (
    <>
      <NavLink to="/account" className={navClass}>
        내 계정
      </NavLink>
      <button
        type="button"
        className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-gray-700 hover:text-brand-700"
        onClick={() => {
          void logout().finally(() => navigate('/', { replace: true }));
        }}
      >
        로그아웃
      </button>
    </>
  );
}

export function Layout() {
  return (
    <div className="flex min-h-screen flex-col bg-brand-50/40 text-gray-900">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-white focus:px-3 focus:py-2"
      >
        본문으로 건너뛰기
      </a>
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-2">
          <Link to="/" className="inline-flex min-h-11 items-center gap-2 font-bold text-gray-900">
            <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full bg-brand-500" />
            K-Cosmetics
          </Link>
          <nav aria-label="계정" className="flex items-center gap-1">
            <NavLink to="/guide" className={navClass}>
              이용 안내
            </NavLink>
            <AccountNav />
          </nav>
        </div>
      </header>
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}
