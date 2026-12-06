import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { useSession } from '@o4o-retail/web-shared/session';
import { ACCOUNT_CENTER } from '@o4o-retail/web-shared/site';
import { AuthCard, Notice } from '@o4o-retail/web-shared/ui';
import { dateText } from '@/lib/format';
import {
  STAFF_ERROR_MESSAGES,
  canManageOperators,
  getStaff,
  inviteOperator,
  manageInvitation,
  removeOperator,
} from '@/lib/staff';

const errorText = (error: unknown) => authErrorOf(error, STAFF_ERROR_MESSAGES).message;
const button =
  'inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium disabled:opacity-50';
const who = (p: { name: string | null; email: string }) =>
  p.name ? `${p.name} · ${p.email}` : p.email;

/** 운영자 관리 — 화장품 Admin 이 화장품 운영자를 초대 · 해제한다. 초대받은 사람이 수락해야 운영자가 된다. */
export function StaffPage() {
  const { user } = useSession();
  const client = useQueryClient();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const allowed = canManageOperators(user);
  const staff = useQuery({
    queryKey: ['admin', 'staff', query],
    queryFn: () => getStaff(query),
    enabled: allowed,
    retry: false,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['admin', 'staff'] });
  const invite = useMutation({
    mutationFn: (userId: string) => inviteOperator(userId),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (userId: string) => removeOperator(userId),
    onSuccess: refresh,
  });
  const manage = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'resend' | 'cancel' }) =>
      manageInvitation(id, action),
    onSuccess: refresh,
  });
  const failure = [invite, remove, manage].find((m) => m.isError)?.error;

  if (!allowed) {
    return (
      <AuthCard title="운영자 관리">
        <Notice tone="error">화장품 Admin 만 운영자를 관리할 수 있습니다.</Notice>
      </AuthCard>
    );
  }

  const data = staff.data;
  const operatorIds = new Set(data?.operators.map((o) => o.userId));
  const candidates = data?.candidates.filter((c) => !operatorIds.has(c.userId)) ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">운영자 관리</h1>
        <p className="mt-1 text-sm text-gray-700">
          화장품 서비스 회원을 운영자로 초대합니다. 초대받은 사람이{' '}
          <a
            className="font-medium text-brand-700 underline"
            href={ACCOUNT_CENTER.operatorInvite}
            target="_blank"
            rel="noreferrer"
          >
            Neture 계정 센터
          </a>
          에서 수락하고 다시 로그인하면 운영자 화면을 쓸 수 있습니다.
        </p>
      </div>

      {staff.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {staff.isError && <Notice tone="error">{errorText(staff.error)}</Notice>}
      {failure != null && <Notice tone="error">{errorText(failure)}</Notice>}
      {invite.isSuccess && (
        <Notice tone="success">초대를 보냈습니다. 수락하면 운영자 목록에 나타납니다.</Notice>
      )}

      {data && (
        <>
          <section aria-labelledby="ops" className="rounded-2xl border border-gray-200 bg-white">
            <h2 id="ops" className="border-b border-gray-100 px-5 py-3 font-semibold text-gray-900">
              운영자 {data.operators.length}명
            </h2>
            {data.operators.length === 0 ? (
              <p className="px-5 py-4 text-sm text-gray-700">아직 운영자가 없습니다.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {data.operators.map((o) => (
                  <li key={o.userId} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-gray-900">{who(o)}</p>
                      <p className="text-xs text-gray-600">
                        {o.assignedAt && `${dateText(o.assignedAt)} 지정`}
                        {!o.effective && ' · 지금은 권한 기간 밖'}
                        {o.membershipStatus &&
                          o.membershipStatus !== 'active' &&
                          ' · 회원 상태 확인 필요'}
                      </p>
                    </div>
                    {o.userId !== user?.id && (
                      <button
                        type="button"
                        className={`${button} border-red-300 bg-white text-red-700`}
                        disabled={remove.isPending}
                        aria-label={`${who(o)} 운영자 해제`}
                        onClick={() => {
                          if (window.confirm(`${who(o)} 의 운영자 권한을 해제할까요?`)) {
                            remove.mutate(o.userId);
                          }
                        }}
                      >
                        해제
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {data.invitations.length > 0 && (
            <section
              aria-labelledby="invites"
              className="rounded-2xl border border-gray-200 bg-white"
            >
              <h2
                id="invites"
                className="border-b border-gray-100 px-5 py-3 font-semibold text-gray-900"
              >
                수락 대기 초대
              </h2>
              <ul className="divide-y divide-gray-100">
                {data.invitations.map((inv) => (
                  <li key={inv.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-gray-900">{inv.invited_email}</p>
                      <p className="text-xs text-gray-600">{dateText(inv.expires_at)} 까지 유효</p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className={`${button} border-gray-300 bg-white`}
                        disabled={manage.isPending}
                        aria-label={`${inv.invited_email} 초대 다시 보내기`}
                        onClick={() => manage.mutate({ id: inv.id, action: 'resend' })}
                      >
                        다시 보내기
                      </button>
                      <button
                        type="button"
                        className={`${button} border-gray-300 bg-white text-gray-700`}
                        disabled={manage.isPending}
                        aria-label={`${inv.invited_email} 초대 취소`}
                        onClick={() => manage.mutate({ id: inv.id, action: 'cancel' })}
                      >
                        취소
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <section
        aria-labelledby="invite"
        className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5"
      >
        <h2 id="invite" className="font-semibold text-gray-900">
          운영자 초대
        </h2>
        <form
          role="search"
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(q.trim());
          }}
        >
          <label htmlFor="staff-search" className="sr-only">
            회원 검색
          </label>
          <input
            id="staff-search"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3"
            placeholder="이름 · 이메일 (2자 이상)"
            maxLength={100}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button type="submit" className={`${button} border-gray-300 bg-white`}>
            검색
          </button>
        </form>
        {query.length >= 2 && data && candidates.length === 0 && (
          <p className="text-sm text-gray-700">
            찾는 회원이 없습니다. 화장품 서비스 가입이 승인된 회원만 초대할 수 있습니다.
          </p>
        )}
        {candidates.length > 0 && (
          <ul className="divide-y divide-gray-100">
            {candidates.map((c) => (
              <li key={c.userId} className="flex flex-wrap items-center gap-3 py-3">
                <p className="min-w-0 flex-1 font-medium text-gray-900">{who(c)}</p>
                <button
                  type="button"
                  className={`${button} border-brand-600 bg-brand-600 text-white`}
                  disabled={invite.isPending}
                  aria-label={`${who(c)} 초대`}
                  onClick={() => invite.mutate(c.userId)}
                >
                  초대
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
