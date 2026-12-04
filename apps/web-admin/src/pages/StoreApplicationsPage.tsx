import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice } from '@o4o-retail/web-shared/ui';
import { dateText } from '@/lib/format';
import {
  APPLICATION_PAGE_SIZE,
  APPLICATION_STATUS_LABEL,
  OPERATOR_ERROR_MESSAGES,
  listStoreApplications,
  type ApplicationStatus,
} from '@/lib/operator';

const FILTERS: [ApplicationStatus | '', string][] = [
  ['pending', '검토 대기'],
  ['approved', '승인'],
  ['rejected', '반려'],
  ['', '전체'],
];

const pageButton = 'min-h-11 rounded-lg border border-gray-300 bg-white px-4 disabled:opacity-50';

/** 매장 가입 신청 — 먼저 낸 순서. */
export function StoreApplicationsPage() {
  const [status, setStatus] = useState<ApplicationStatus | ''>('pending');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['admin', 'applications', status, page],
    queryFn: () => listStoreApplications({ status, page }),
    placeholderData: keepPreviousData,
  });
  const totalPages = Math.max(1, Math.ceil((list.data?.total ?? 0) / APPLICATION_PAGE_SIZE));

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold text-gray-900">매장 가입 신청</h1>
      <div className="flex flex-wrap gap-2" role="group" aria-label="신청 상태">
        {FILTERS.map(([value, label]) => (
          <button
            key={value || 'all'}
            type="button"
            aria-pressed={status === value}
            className={`min-h-11 rounded-full border px-4 text-sm font-medium ${
              status === value
                ? 'border-brand-600 bg-brand-50 text-brand-700'
                : 'border-gray-300 bg-white text-gray-700'
            }`}
            onClick={() => {
              setStatus(value);
              setPage(1);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {list.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {list.isError && (
        <Notice tone="error">{authErrorOf(list.error, OPERATOR_ERROR_MESSAGES).message}</Notice>
      )}
      {list.data && list.data.items.length === 0 && (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
          신청이 없습니다.
        </p>
      )}
      {list.data && list.data.items.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {list.data.items.map((a) => (
            <li key={a.id}>
              <Link
                to={`/store-applications/${a.id}`}
                className="flex min-h-11 flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-brand-50"
              >
                <span>
                  <span className="block font-medium text-gray-900">
                    {a.fields.businessName ?? '(상호 없음)'}
                  </span>
                  <span className="block text-sm text-gray-600">
                    {a.fields.representativeName ?? ''} · {a.userEmail ?? ''} ·{' '}
                    {dateText(a.createdAt)}
                  </span>
                </span>
                <span className="text-sm font-medium text-gray-800">
                  {APPLICATION_STATUS_LABEL[a.status]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {totalPages > 1 && (
        <nav aria-label="쪽" className="flex items-center justify-center gap-3">
          <button
            type="button"
            className={pageButton}
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            이전
          </button>
          <span className="text-sm text-gray-700">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            className={pageButton}
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            다음
          </button>
        </nav>
      )}
    </div>
  );
}
