import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { AccountPage } from '@/pages/AccountPage';
import { AccountCenterRedirect } from '@/pages/AccountCenterRedirect';
import { HomePage } from '@/pages/HomePage';
import { LoginPage } from '@o4o-retail/web-shared/LoginPage';
import { NotFoundPage } from '@/pages/NotFoundPage';

const queryClient = new QueryClient();

/** 화면 경로. 가입 · 메일 링크 경로는 o4o-약국과 같이 Neture 계정 센터로 넘긴다. */
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<AccountCenterRedirect path="/signup" />} />
        <Route path="/verify-email" element={<AccountCenterRedirect path="/verify-email" />} />
        <Route
          path="/forgot-password"
          element={<AccountCenterRedirect path="/forgot-password" />}
        />
        <Route path="/reset-password" element={<AccountCenterRedirect path="/reset-password" />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="*" element={<NotFoundPage />} />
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
