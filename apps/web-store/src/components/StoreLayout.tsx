import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useLogout } from '@o4o-retail/web-shared/session';
import { StoreGate } from '@/store/StoreGate';
import { SiteFooter } from '@o4o-retail/web-shared/SiteFooter';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium ${
    isActive ? 'bg-brand-50 text-brand-700' : 'text-gray-700 hover:text-brand-700'
  }`;

function Header({ inGate }: { inGate: boolean }) {
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <header className="border-b border-gray-200 bg-white print:hidden">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex min-h-11 items-center gap-2 font-bold text-gray-900">
            <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full bg-brand-500" />
            K-Cosmetics 매장
          </span>
          {inGate && (
            <nav aria-label="매장 메뉴" className="flex flex-wrap items-center gap-1">
              <NavLink to="/" end className={navClass}>
                공급 상품
              </NavLink>
              <NavLink to="/playlists" className={navClass}>
                재생 목록
              </NavLink>
              <NavLink to="/services" className={navClass}>
                함께 쓰는 서비스
              </NavLink>
              <NavLink to="/cart" className={navClass}>
                장바구니
              </NavLink>
              <NavLink to="/orders" className={navClass}>
                주문 내역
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

/** 로그인 · 매장 승인을 거친 화면 틀. */
export function StoreLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-brand-50/40 text-gray-900 print:bg-white">
      <StoreGate fallbackHeader={<Header inGate={false} />}>
        <Header inGate />
        <main id="main" className="flex-1">
          <Outlet />
        </main>
      </StoreGate>
      <SiteFooter />
    </div>
  );
}
