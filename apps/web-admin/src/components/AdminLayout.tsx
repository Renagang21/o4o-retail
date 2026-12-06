import type { ReactNode } from 'react';
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useLogout, useSession } from '@o4o-retail/web-shared/session';
import { AuthCard, Notice } from '@o4o-retail/web-shared/ui';
import { operatorAccessOf } from '@/lib/operator';
import { canManageOperators } from '@/lib/staff';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium ${
    isActive ? 'bg-brand-50 text-brand-700' : 'text-gray-700 hover:text-brand-700'
  }`;

function Header({ withNav }: { withNav: boolean }) {
  const { user } = useSession();
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <header className="border-b border-gray-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex min-h-11 items-center gap-2 font-bold text-gray-900">
            <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full bg-brand-500" />
            K-Cosmetics 운영자
          </span>
          {withNav && (
            <nav aria-label="운영자 메뉴" className="flex flex-wrap items-center gap-1">
              <NavLink to="/" end className={navClass}>
                현황
              </NavLink>
              <NavLink to="/store-applications" className={navClass}>
                매장 가입
              </NavLink>
              <NavLink to="/members" className={navClass}>
                회원 신청
              </NavLink>
              <NavLink to="/offer-approvals" className={navClass}>
                공급 상품
              </NavLink>
              <NavLink to="/orders" className={navClass}>
                주문
              </NavLink>
              <NavLink to="/proposals" className={navClass}>
                상품 정보 제안
              </NavLink>
              {canManageOperators(user) && (
                <NavLink to="/staff" className={navClass}>
                  운영자 관리
                </NavLink>
              )}
              <NavLink to="/site-settings" className={navClass}>
                사이트 정보
              </NavLink>
            </nav>
          )}
        </div>
        <button
          type="button"
          className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-gray-700 hover:text-brand-700"
          onClick={() => {
            void logout().finally(() => navigate('/login', { replace: true }));
          }}
        >
          로그아웃
        </button>
      </div>
    </header>
  );
}

const DENIED_TEXT = {
  'no-role':
    '이 계정에는 화장품 운영자 권한이 없습니다. 운영자는 관리자의 초대로 지정됩니다 — 초대 메일을 받았다면 Neture에서 수락한 뒤 다시 로그인해 주세요.',
  'no-membership':
    '화장품 서비스 멤버십이 활성 상태가 아닙니다. 초대를 수락한 직후라면 로그아웃 뒤 다시 로그인해 주세요.',
} as const;

/** 로그인 · 운영자 권한(역할 + 활성 멤버십)을 거친 화면 틀. 권한 판정은 서버가 다시 한다. */
export function AdminLayout() {
  const { user, isLoading } = useSession();
  const location = useLocation();
  const shell = (withNav: boolean, body: ReactNode) => (
    <div className="flex min-h-screen flex-col bg-brand-50/40 text-gray-900">
      <Header withNav={withNav} />
      <main id="main" className="flex-1">
        {body}
      </main>
    </div>
  );

  if (isLoading) {
    return shell(
      false,
      <AuthCard title="운영자 화면">
        <p className="text-sm text-gray-700">불러오는 중…</p>
      </AuthCard>,
    );
  }
  if (!user) {
    const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?returnTo=${returnTo}`} replace />;
  }
  const access = operatorAccessOf(user);
  if (access !== 'ok') {
    return shell(
      false,
      <AuthCard title="운영자 화면">
        <Notice tone="error">{DENIED_TEXT[access]}</Notice>
      </AuthCard>,
    );
  }
  return shell(true, <Outlet />);
}
