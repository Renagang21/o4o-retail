import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useLogout } from '@o4o-retail/web-shared/session';
import { SupplierGate } from '@/supplier/SupplierGate';
import { useSupplier } from '@/supplier/supplierContext';
import { SiteFooter } from '@o4o-retail/web-shared/SiteFooter';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium ${
    isActive ? 'bg-brand-50 text-brand-700' : 'text-gray-700 hover:text-brand-700'
  }`;

function SupplierNav() {
  const supplier = useSupplier();
  return (
    <nav aria-label="공급자 메뉴" className="flex flex-wrap items-center gap-1">
      <NavLink to="/" end className={navClass}>
        홈
      </NavLink>
      {supplier.status === 'ACTIVE' && (
        <>
          <NavLink to="/products" className={navClass}>
            상품
          </NavLink>
          <NavLink to="/orders" className={navClass}>
            주문
          </NavLink>
        </>
      )}
    </nav>
  );
}

function Header({ inGate }: { inGate: boolean }) {
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <header className="border-b border-gray-200 bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex min-h-11 items-center gap-2 font-bold text-gray-900">
            <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full bg-brand-500" />
            K-Cosmetics 공급자
          </span>
          {inGate && <SupplierNav />}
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

/** 로그인 · 공급자 확인을 거친 화면 틀. */
export function SupplierLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-brand-50/40 text-gray-900">
      <SupplierGate fallbackHeader={<Header inGate={false} />}>
        <Header inGate />
        <main id="main" className="flex-1">
          <Outlet />
        </main>
      </SupplierGate>
      <SiteFooter />
    </div>
  );
}
