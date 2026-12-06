import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { LoginPage } from '@o4o-retail/web-shared/LoginPage';
import { AuthCard, TextLink } from '@o4o-retail/web-shared/ui';
import { AdminLayout } from '@/components/AdminLayout';
import { DashboardPage } from '@/pages/DashboardPage';
import { OfferApprovalsPage } from '@/pages/OfferApprovalsPage';
import { OrdersPage } from '@/pages/OrdersPage';
import { MembersPage } from '@/pages/MembersPage';
import { SiteSettingsPage } from '@/pages/SiteSettingsPage';
import { ProposalsPage } from '@/pages/ProposalsPage';
import { StaffPage } from '@/pages/StaffPage';
import { StoreApplicationDetailPage } from '@/pages/StoreApplicationDetailPage';
import { StoreApplicationsPage } from '@/pages/StoreApplicationsPage';

const queryClient = new QueryClient();

/** 대표 진입 주소 — 비밀번호 찾기는 그쪽 화면을 쓴다. */

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <div className="min-h-screen bg-brand-50/40">
            <LoginPage
              description="K-Cosmetics 운영자 계정으로 로그인합니다."
              defaultReturnPath="/"
            />
          </div>
        }
      />
      <Route element={<AdminLayout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/store-applications" element={<StoreApplicationsPage />} />
        <Route path="/store-applications/:id" element={<StoreApplicationDetailPage />} />
        <Route path="/offer-approvals" element={<OfferApprovalsPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/members" element={<MembersPage />} />
        <Route path="/site-settings" element={<SiteSettingsPage />} />
        <Route path="/proposals" element={<ProposalsPage />} />
        <Route path="/staff" element={<StaffPage />} />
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
