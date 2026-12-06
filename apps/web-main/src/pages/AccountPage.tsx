import { useMutation } from '@tanstack/react-query';
import { Navigate } from 'react-router-dom';
import { useRefreshSession, useSession } from '@o4o-retail/web-shared/session';
import { AuthCard, Notice } from '@o4o-retail/web-shared/ui';
import {
  authErrorOf,
  serviceMembershipOf,
  type ServiceMembership,
} from '@o4o-retail/web-shared/auth';
import { ChatgptConnections } from '@/components/ChatgptConnections';
import { JOIN_ERROR_MESSAGES, requestServiceJoin } from '@/lib/membership';
import { siteHost, siteUrl } from '@o4o-retail/web-shared/site';

const MEMBERSHIP_LABEL: Record<string, string> = {
  active: '이용 중',
  pending: '승인 대기',
  rejected: '반려',
  suspended: '이용 정지',
};

function membershipText(membership: ServiceMembership | null): string {
  if (!membership) return '아직 신청하지 않았습니다';
  return MEMBERSHIP_LABEL[membership.status] ?? membership.status;
}

/** 일반 회원 이용 신청 — 아직 신청하지 않았거나 반려 · 정지된 경우만 버튼을 보인다. */
function JoinRequest({ membership }: { membership: ServiceMembership | null }) {
  const refreshSession = useRefreshSession();
  const join = useMutation({
    mutationFn: () => requestServiceJoin(),
    onSuccess: () => void refreshSession(),
  });
  if (membership && (membership.status === 'active' || membership.status === 'pending')) {
    return null;
  }
  return (
    <div className="space-y-2">
      <p>
        화장품 관련자(일반 회원):{' '}
        {membership ? '다시 신청할 수 있습니다.' : 'K-Cosmetics 이용을 신청합니다.'} 운영자 승인 뒤
        이용할 수 있습니다.
      </p>
      <button
        type="button"
        className="inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 font-medium text-gray-800 hover:border-brand-500 disabled:opacity-50"
        disabled={join.isPending || join.isSuccess}
        onClick={() => join.mutate()}
      >
        {membership ? '다시 이용 신청' : 'K-Cosmetics 이용 신청'}
      </button>
      {join.isSuccess && (
        <Notice tone="success">
          {join.data.message ?? '신청했습니다. 운영자 승인 뒤 이용할 수 있습니다.'}
        </Notice>
      )}
      {join.isError && (
        <Notice tone="error">{authErrorOf(join.error, JOIN_ERROR_MESSAGES).message}</Notice>
      )}
    </div>
  );
}

export function AccountPage() {
  const { user, isLoading, isError } = useSession();
  if (isLoading) {
    return (
      <AuthCard title="내 계정">
        <p className="text-sm text-gray-700">불러오는 중…</p>
      </AuthCard>
    );
  }
  if (isError) {
    return (
      <AuthCard title="내 계정">
        <Notice tone="error">계정 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</Notice>
      </AuthCard>
    );
  }
  if (!user) return <Navigate to="/login?returnTo=%2Faccount" replace />;

  const membership = serviceMembershipOf(user);
  const name = user.displayName || user.nickname || user.email || '사용자';

  return (
    <AuthCard title="내 계정">
      <dl className="divide-y divide-gray-100 text-sm">
        <div className="flex justify-between gap-4 py-3">
          <dt className="text-gray-600">이름</dt>
          <dd className="font-medium text-gray-900">{name}</dd>
        </div>
        <div className="flex justify-between gap-4 py-3">
          <dt className="text-gray-600">이메일</dt>
          <dd className="break-all text-gray-900">{user.email ?? '—'}</dd>
        </div>
        <div className="flex justify-between gap-4 py-3">
          <dt className="text-gray-600">K-Cosmetics 이용</dt>
          <dd className="text-gray-900">{membershipText(membership)}</dd>
        </div>
      </dl>

      {(user.pendingPolicyAcceptances?.length ?? 0) > 0 && (
        <div className="mt-4">
          <Notice>
            바뀐 이용약관 동의가 필요합니다.{' '}
            <a className="font-medium underline" href="https://neture.co.kr">
              Neture
            </a>
            에서 로그인해 동의해 주세요.
          </Notice>
        </div>
      )}

      <section className="mt-6 space-y-2" aria-labelledby="next">
        <h2 id="next" className="font-semibold text-gray-900">
          다음 단계
        </h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
          <li>
            화장품 매장 경영자:{' '}
            <a className="font-medium underline" href={siteUrl('store')}>
              매장 화면({siteHost('store')})
            </a>
            에서 매장 가입을 신청합니다.
          </li>
          <li>
            화장품 공급자:{' '}
            <a className="font-medium underline" href={siteUrl('supplier')}>
              공급자 화면({siteHost('supplier')})
            </a>
            에서 공급자 등록을 합니다.
          </li>
        </ul>
        <div className="pt-2 text-sm text-gray-700">
          <JoinRequest membership={membership} />
        </div>
      </section>
      <ChatgptConnections />
    </AuthCard>
  );
}
