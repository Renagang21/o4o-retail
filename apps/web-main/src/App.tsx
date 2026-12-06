import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { AccountPage } from '@/pages/AccountPage';
import { AccountCenterRedirect } from '@/pages/AccountCenterRedirect';
import { ChatgptConnectPage } from '@/pages/ChatgptConnectPage';
import { GuidePage } from '@/pages/GuidePage';
import { HomePage } from '@/pages/HomePage';
import { LoginPage } from '@o4o-retail/web-shared/LoginPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { PlaylistPlayerPage } from '@/pages/PlaylistPlayerPage';
import { PublicProductPage } from '@/pages/PublicProductPage';

const queryClient = new QueryClient();

/** 화면 경로. 가입 · 메일 링크 경로는 o4o-약국과 같이 Neture 계정 센터로 넘긴다. `/q` · `/play` 는 로그인 없는 공개 화면. */
export function AppRoutes() {
  return (
    <Routes>
      {/* 손님 · 매장 모니터용 공개 화면 — 계정 메뉴 없이 연다 */}
      <Route path="/q/:slug" element={<PublicProductPage />} />
      <Route path="/play/:id" element={<PlaylistPlayerPage />} />
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/guide" element={<GuidePage />} />
        <Route path="/chatgpt/connect" element={<ChatgptConnectPage />} />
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
