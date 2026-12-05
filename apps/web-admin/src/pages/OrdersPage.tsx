import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice } from '@o4o-retail/web-shared/ui';
import { dateText, won } from '@/lib/format';
import { OPERATOR_ERROR_MESSAGES, ORDER_STATUS_LABEL, listOperatorOrders } from '@/lib/operator';

const FILTERS: [string, string][] = [
  ['', '전체'],
  ['pending_payment', '결제 대기'],
  ['paid', '결제 완료'],
  ['cancelled', '취소'],
];
const button =
  'inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium disabled:opacity-50';

/** 주문 현황 — 화장품 매장 발주(조회만). 처리는 공급자가 한다. */
export function OrdersPage() {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const orders = useQuery({
    queryKey: ['admin', 'orders', status, search, page],
    queryFn: () => listOperatorOrders({ page, status, search }),
    placeholderData: keepPreviousData,
  });
  const pagination = orders.data?.pagination;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">주문 현황</h1>
        <p className="mt-1 text-sm text-gray-700">
          화장품 매장이 낸 발주입니다. 상품 준비 · 배송은 공급자가 처리합니다.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="주문 상태">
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
        <form
          role="search"
          className="flex flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(q.trim());
          }}
        >
          <label htmlFor="order-search" className="sr-only">
            주문 번호 검색
          </label>
          <input
            id="order-search"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3"
            placeholder="주문 번호"
            maxLength={60}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button type="submit" className={button}>
            검색
          </button>
        </form>
      </div>

      {orders.data && (
        <p className="text-sm text-gray-700">
          전체 {orders.data.stats.total}건 · 결제 완료 {orders.data.stats.paid}건 · 결제 대기{' '}
          {orders.data.stats.pending}건 · 취소 {orders.data.stats.cancelled}건 · 금액{' '}
          {won(orders.data.stats.totalAmount)}
        </p>
      )}
      {orders.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {orders.isError && (
        <Notice tone="error">{authErrorOf(orders.error, OPERATOR_ERROR_MESSAGES).message}</Notice>
      )}
      {orders.data && orders.data.items.length === 0 && (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
          주문이 없습니다.
        </p>
      )}
      {orders.data && orders.data.items.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-700">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  주문 번호
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  매장
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  상태
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  금액
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  주문일
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {orders.data.items.map((o) => (
                <tr key={o.id}>
                  <td className="px-4 py-3 font-medium text-gray-900">{o.orderNumber}</td>
                  <td className="px-4 py-3">{o.storeName ?? '—'}</td>
                  <td className="px-4 py-3">{ORDER_STATUS_LABEL[o.status] ?? o.status}</td>
                  <td className="px-4 py-3 text-right">{won(o.totalAmount)}</td>
                  <td className="px-4 py-3 text-gray-600">{dateText(o.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pagination && pagination.totalPages > 1 && (
        <nav aria-label="쪽" className="flex items-center justify-center gap-3">
          <button
            type="button"
            className={button}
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
            className={button}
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
