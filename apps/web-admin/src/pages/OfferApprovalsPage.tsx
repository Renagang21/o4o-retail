import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice } from '@o4o-retail/web-shared/ui';
import { dateText, won } from '@/lib/format';
import {
  OFFER_STATUS_LABEL,
  OPERATOR_ERROR_MESSAGES,
  decideOfferApproval,
  listOfferApprovals,
  type OfferApproval,
  type OfferApprovalStatus,
} from '@/lib/operator';

const errorText = (error: unknown) => authErrorOf(error, OPERATOR_ERROR_MESSAGES).message;
const FILTERS: [OfferApprovalStatus | 'all', string][] = [
  ['pending', '승인 대기'],
  ['approved', '승인'],
  ['rejected', '반려'],
  ['all', '전체'],
];
const button =
  'inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium disabled:opacity-50';

function OfferRow({ offer }: { offer: OfferApproval }) {
  const client = useQueryClient();
  const [reason, setReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const decide = useMutation({
    mutationFn: (decision: 'approve' | 'reject') =>
      decideOfferApproval(offer.id, decision, decision === 'reject' ? reason.trim() : ''),
    onSuccess: () => client.invalidateQueries({ queryKey: ['admin'] }),
  });

  return (
    <li className="flex flex-wrap items-start gap-4 px-5 py-4">
      {offer.imageUrl ? (
        <img
          src={offer.imageUrl}
          alt=""
          className="h-16 w-16 shrink-0 rounded-lg border border-gray-200 object-cover"
        />
      ) : (
        <div aria-hidden="true" className="h-16 w-16 shrink-0 rounded-lg bg-gray-100" />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-medium text-gray-900">{offer.productName ?? '(이름 없음)'}</p>
        <p className="text-sm text-gray-600">
          {[offer.supplierName, offer.brandName].filter(Boolean).join(' · ')}
          {offer.priceGeneral != null && ` · 공급가 ${won(offer.priceGeneral)}`}
        </p>
        <p className="text-xs text-gray-500">
          {OFFER_STATUS_LABEL[offer.approvalStatus]} · {dateText(offer.createdAt)} 신청
          {offer.completenessScore != null && ` · 정보 충실도 ${offer.completenessScore}점`}
          {offer.offerApprovalStatus &&
            offer.offerApprovalStatus !== 'APPROVED' &&
            ' · 공급자 상품 등록 승인 전'}
        </p>
        {offer.reason && <p className="text-sm text-gray-700">사유: {offer.reason}</p>}
        {decide.isError && <Notice tone="error">{errorText(decide.error)}</Notice>}
      </div>
      {offer.approvalStatus === 'pending' && (
        <div className="w-full space-y-2 sm:w-auto">
          {rejecting ? (
            <form
              className="space-y-2"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                decide.mutate('reject');
              }}
            >
              <label htmlFor={`reason-${offer.id}`} className="block text-sm font-medium">
                반려 사유(선택)
              </label>
              <input
                id={`reason-${offer.id}`}
                maxLength={500}
                className="block min-h-11 w-full rounded-lg border border-gray-300 px-3"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className={`${button} border-red-300 bg-white text-red-700`}
                  disabled={decide.isPending}
                >
                  반려 확정
                </button>
                <button
                  type="button"
                  className={`${button} border-gray-300 bg-white text-gray-700`}
                  onClick={() => setRejecting(false)}
                >
                  그만두기
                </button>
              </div>
            </form>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                className={`${button} border-brand-600 bg-brand-600 text-white`}
                disabled={decide.isPending}
                aria-label={`${offer.productName ?? '상품'} 승인`}
                onClick={() => decide.mutate('approve')}
              >
                승인
              </button>
              <button
                type="button"
                className={`${button} border-gray-300 bg-white text-gray-800`}
                aria-label={`${offer.productName ?? '상품'} 반려`}
                onClick={() => setRejecting(true)}
              >
                반려
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** 공급 상품 승인 — 공급자가 화장품 매장 공급을 신청한 상품. 승인하면 매장 목록에 보인다. */
export function OfferApprovalsPage() {
  const [status, setStatus] = useState<OfferApprovalStatus | 'all'>('pending');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['admin', 'offers', status, search, page],
    queryFn: () => listOfferApprovals({ status, search, page }),
    placeholderData: keepPreviousData,
  });
  const pagination = list.data?.pagination;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">공급 상품 승인</h1>
        <p className="mt-1 text-sm text-gray-700">
          승인하면 화장품 매장의 공급 상품 목록에 보입니다. 반려하면 매장에서 바로 빠집니다.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="승인 상태">
          {FILTERS.map(([value, label]) => (
            <button
              key={value}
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
        <form
          role="search"
          className="flex flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(q.trim());
          }}
        >
          <label htmlFor="offer-search" className="sr-only">
            상품 · 공급자 검색
          </label>
          <input
            id="offer-search"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3"
            placeholder="상품명 · 바코드 · 공급자"
            maxLength={100}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button type="submit" className={`${button} border-gray-300 bg-white`}>
            검색
          </button>
        </form>
      </div>

      {list.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {list.isError && <Notice tone="error">{errorText(list.error)}</Notice>}
      {list.data && list.data.items.length === 0 && (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
          요청이 없습니다.
        </p>
      )}
      {list.data && list.data.items.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {list.data.items.map((offer) => (
            <OfferRow key={offer.id} offer={offer} />
          ))}
        </ul>
      )}
      {pagination && pagination.totalPages > 1 && (
        <nav aria-label="쪽" className="flex items-center justify-center gap-3">
          <button
            type="button"
            className={`${button} border-gray-300 bg-white`}
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            이전
          </button>
          <span className="text-sm text-gray-700">
            {pagination.page} / {pagination.totalPages}
          </span>
          <button
            type="button"
            className={`${button} border-gray-300 bg-white`}
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            다음
          </button>
        </nav>
      )}
    </div>
  );
}
