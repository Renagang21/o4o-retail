import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { LoginPage } from '@o4o-retail/web-shared/LoginPage';
import { AuthCard, TextLink } from '@o4o-retail/web-shared/ui';
import { siteUrl } from '@o4o-retail/web-shared/site';
import { SupplierLayout } from '@/components/SupplierLayout';
import { CosmeticInfoPage } from '@/pages/CosmeticInfoPage';
import { DirectProductPage } from '@/pages/DirectProductPage';
import { NewProductPage } from '@/pages/NewProductPage';
import { OrderDetailPage } from '@/pages/OrderDetailPage';
import { OrdersPage } from '@/pages/OrdersPage';
import { ProductMaterialsPage } from '@/pages/ProductMaterialsPage';
import { ProductsPage } from '@/pages/ProductsPage';
import { SupplierHomePage } from '@/pages/SupplierHomePage';

const queryClient = new QueryClient();

/** 대표 진입 주소 — 회원가입 · 비밀번호 찾기는 그쪽 화면을 쓴다. */
const MAIN_SITE = import.meta.env.VITE_MAIN_SITE_URL || siteUrl();

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <div className="min-h-screen bg-brand-50/40">
            <LoginPage
              signupHref={`${MAIN_SITE}/signup`}
              forgotPasswordHref={`${MAIN_SITE}/forgot-password`}
              description="K-Cosmetics 계정으로 공급자 화면에 로그인합니다."
              defaultReturnPath="/"
            />
          </div>
        }
      />
      <Route element={<SupplierLayout />}>
        <Route path="/" element={<SupplierHomePage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/products/new" element={<NewProductPage />} />
        <Route path="/products/new/direct" element={<DirectProductPage />} />
        <Route path="/products/cosmetic/:masterId" element={<CosmeticInfoPage />} />
        <Route path="/products/:offerId/materials" element={<ProductMaterialsPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
        <Route
          path="*"
          element={
            <AuthCard title="페이지를 찾을 수 없습니다">
              <p className="text-sm text-gray-700">
                주소를 확인해 주세요. <TextLink to="/">처음으로</TextLink>
              </p>
            </AuthCard>
          }
        />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
