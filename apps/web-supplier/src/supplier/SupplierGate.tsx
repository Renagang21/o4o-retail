import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { useSession } from '@o4o-retail/web-shared/session';
import { AuthCard, Notice } from '@o4o-retail/web-shared/ui';
import {
  SUPPLIER_ERROR_MESSAGES,
  fetchSupplierState,
  setSupplierOrganizationId,
} from '@/lib/supplier';
import { RegisterSupplierPage } from '@/pages/RegisterSupplierPage';
import { SUPPLIER_STATE_KEY, SupplierContext } from './supplierContext';

function Loading() {
  return (
    <AuthCard title="공급자 화면">
      <p className="text-sm text-gray-700">불러오는 중…</p>
    </AuthCard>
  );
}

/** 로그인 → 공급자 선택 · 등록 → 화면. */
export function SupplierGate({
  children,
  fallbackHeader,
}: {
  children: ReactNode;
  /** 공급자 화면 밖(등록 · 선택 · 오류)에서 보일 머리글 */
  fallbackHeader?: ReactNode;
}) {
  const outside = (node: ReactNode) => (
    <>
      {fallbackHeader}
      <main id="main" className="flex-1">
        {node}
      </main>
    </>
  );
  const { user, isLoading } = useSession();
  const location = useLocation();
  const client = useQueryClient();
  const state = useQuery({
    queryKey: SUPPLIER_STATE_KEY,
    queryFn: fetchSupplierState,
    enabled: Boolean(user),
    retry: false,
  });

  if (isLoading) return outside(<Loading />);
  if (!user) {
    const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?returnTo=${returnTo}`} replace />;
  }
  if (state.isPending) return outside(<Loading />);
  if (state.isError) {
    return outside(
      <AuthCard title="공급자 화면">
        <Notice tone="error">{authErrorOf(state.error, SUPPLIER_ERROR_MESSAGES).message}</Notice>
      </AuthCard>,
    );
  }

  const current = state.data;
  if (current.kind === 'none') return outside(<RegisterSupplierPage />);
  if (current.kind === 'choose') {
    return outside(
      <AuthCard
        title="공급자 선택"
        description="이 계정은 여러 공급자에 속해 있습니다. 작업할 공급자를 고르세요."
      >
        <ul className="space-y-2">
          {current.candidates.map((candidate) => (
            <li key={candidate.organizationId}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between rounded-lg border border-gray-200 px-4 py-2 text-left hover:border-brand-500"
                onClick={() => {
                  setSupplierOrganizationId(candidate.organizationId);
                  void client.invalidateQueries({ queryKey: ['supplier'] });
                }}
              >
                <span className="font-medium text-gray-900">{candidate.organizationName}</span>
                <span className="text-xs text-gray-600">{candidate.status}</span>
              </button>
            </li>
          ))}
        </ul>
      </AuthCard>,
    );
  }
  return <SupplierContext.Provider value={current.profile}>{children}</SupplierContext.Provider>;
}
