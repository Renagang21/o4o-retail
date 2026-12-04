import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { authErrorOf, serviceMembershipOf } from '@o4o-retail/web-shared/auth';
import { useRefreshSession, useSession } from '@o4o-retail/web-shared/session';
import { AuthCard, Notice, PrimaryButton } from '@o4o-retail/web-shared/ui';
import { dateText } from '@/lib/format';
import {
  STORE_ERROR_MESSAGES,
  cancelStoreApplication,
  getMyStoreApplication,
  type StoreApplication,
} from '@/lib/store';
import { ApplyStorePage } from '@/pages/ApplyStorePage';
import { STORE_APPLICATION_KEY } from './storeContext';

function Loading() {
  return (
    <AuthCard title="매장 화면">
      <p className="text-sm text-gray-700">불러오는 중…</p>
    </AuthCard>
  );
}

function PendingApplication({ application }: { application: StoreApplication }) {
  const client = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => cancelStoreApplication(application.id),
    onSuccess: () => client.invalidateQueries({ queryKey: STORE_APPLICATION_KEY }),
  });
  return (
    <AuthCard title="가입 신청을 검토하고 있습니다">
      <div className="space-y-4 text-sm text-gray-800">
        <p>
          {application.fields.businessName ?? '매장'} · {dateText(application.createdAt)} 신청.
          운영자가 사업자 정보를 확인한 뒤 승인하면 공급 상품을 주문할 수 있습니다.
        </p>
        {cancel.isError && (
          <Notice tone="error">{authErrorOf(cancel.error, STORE_ERROR_MESSAGES).message}</Notice>
        )}
        <button
          type="button"
          className="min-h-11 font-medium text-gray-700 underline"
          disabled={cancel.isPending}
          onClick={() => {
            if (window.confirm('가입 신청을 취소할까요?')) cancel.mutate();
          }}
        >
          신청 취소
        </button>
      </div>
    </AuthCard>
  );
}

/** 로그인 → 매장 승인(활성 멤버십) 확인 → 화면. 승인 전에는 가입 신청 · 검토 대기를 보인다. */
export function StoreGate({
  children,
  fallbackHeader,
}: {
  children: ReactNode;
  /** 매장 화면 밖(신청 · 대기 · 오류)에서 보일 머리글 */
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
  const refreshSession = useRefreshSession();
  const location = useLocation();
  const membership = serviceMembershipOf(user);
  const active = membership?.status === 'active';
  // 멤버십이 없거나 대기 중일 때만 가입 신청 상태를 본다(멈춘 계정은 신청하지 않는다).
  const canApply = !membership || membership.status === 'pending';
  const application = useQuery({
    queryKey: STORE_APPLICATION_KEY,
    queryFn: getMyStoreApplication,
    enabled: Boolean(user) && canApply,
    retry: false,
  });

  if (isLoading) return outside(<Loading />);
  if (!user) {
    const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?returnTo=${returnTo}`} replace />;
  }
  if (active) return <>{children}</>;
  if (!canApply) {
    return outside(
      <AuthCard title="매장 화면">
        <Notice tone="error">
          이 계정의 화장품 매장 이용이 멈춰 있습니다. 운영자에게 문의해 주세요.
        </Notice>
      </AuthCard>,
    );
  }
  if (application.isPending) return outside(<Loading />);
  if (application.isError) {
    return outside(
      <AuthCard title="매장 화면">
        <Notice tone="error">{authErrorOf(application.error, STORE_ERROR_MESSAGES).message}</Notice>
      </AuthCard>,
    );
  }

  const current = application.data;
  if (current?.status === 'pending') return outside(<PendingApplication application={current} />);
  if (current?.status === 'approved') {
    // 승인됐는데 세션에 아직 멤버십이 없다 — 세션을 다시 읽는다.
    return outside(
      <AuthCard title="매장 가입이 승인되었습니다">
        <PrimaryButton type="button" onClick={() => void refreshSession()}>
          매장 화면 열기
        </PrimaryButton>
      </AuthCard>,
    );
  }
  return outside(<ApplyStorePage previous={current} />);
}
