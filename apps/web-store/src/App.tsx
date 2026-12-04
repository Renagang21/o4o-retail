import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { LoginPage } from '@o4o-retail/web-shared/LoginPage';
import { AuthCard, TextLink } from '@o4o-retail/web-shared/ui';

const queryClient = new QueryClient();

/** 대표 진입(k-cosmetics.site) 주소 — 회원가입 · 비밀번호 찾기는 그쪽 화면을 쓴다. */
const MAIN_SITE = import.meta.env.VITE_MAIN_SITE_URL || 'https://k-cosmetics.site';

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
              description="K-Cosmetics 계정으로 매장 화면에 로그인합니다."
              defaultReturnPath="/"
            />
          </div>
        }
      />
      <Route
        path="*"
        element={
          <AuthCard title="K-Cosmetics 매장">
            <p className="text-sm text-gray-700">
              매장 화면을 준비하고 있습니다. <TextLink to="/login">로그인</TextLink>
            </p>
          </AuthCard>
        }
      />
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
