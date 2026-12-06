import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { LoginPage } from '@o4o-retail/web-shared/LoginPage';
import { AuthCard, TextLink } from '@o4o-retail/web-shared/ui';
import { StoreLayout } from '@/components/StoreLayout';
import { PlaylistsPage } from '@/pages/PlaylistsPage';
import { SharedServicesPage } from '@/pages/SharedServicesPage';
import { CartPage } from '@/pages/CartPage';
import { CatalogPage } from '@/pages/CatalogPage';
import { OrderDetailPage } from '@/pages/OrderDetailPage';
import { OrdersPage } from '@/pages/OrdersPage';
import { PaymentFailPage, PaymentSuccessPage } from '@/pages/PaymentResultPage';
import { PopPage } from '@/pages/PopPage';
import { ProductDetailPage } from '@/pages/ProductDetailPage';
import { SignagePage } from '@/pages/SignagePage';

const queryClient = new QueryClient();

/** 대표 진입 주소 — 회원가입 · 비밀번호 찾기는 그쪽 화면을 쓴다. */

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <div className="min-h-screen bg-brand-50/40">
            <LoginPage
              description="K-Cosmetics 계정으로 매장 화면에 로그인합니다."
              defaultReturnPath="/"
            />
          </div>
        }
      />
      <Route element={<StoreLayout />}>
        <Route path="/" element={<CatalogPage />} />
        <Route path="/products/:offerId" element={<ProductDetailPage />} />
        <Route path="/products/:offerId/signage" element={<SignagePage />} />
        <Route path="/products/:offerId/pop" element={<PopPage />} />
        <Route path="/playlists" element={<PlaylistsPage />} />
        <Route path="/services" element={<SharedServicesPage />} />
        <Route path="/cart" element={<CartPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
        <Route path="/payment/success" element={<PaymentSuccessPage />} />
        <Route path="/payment/fail" element={<PaymentFailPage />} />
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
