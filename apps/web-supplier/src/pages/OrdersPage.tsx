import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice } from '@o4o-retail/web-shared/ui';
import {
  ORDER_ERROR_MESSAGES,
  ORDER_STATUS_LABEL,
  listKcosOrders,
  type OrderStatus,
} from '@/lib/orders';
import { dateText, won } from '@/lib/format';
import { SUPPLIER_ERROR_MESSAGES } from '@/lib/supplier';

const FILTERS: Array<{ value: string; label: string }> = [
  { value: '', label: '전체' },
  { value: 'paid', label: '결제 완료' },
  { value: 'preparing', label: '상품 준비 중' },
  { value: 'shipped', label: '배송 중' },
  { value: 'delivered', label: '배송 완료' },
];

export function OrdersPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [keyword, setKeyword] = useState('');
  const [q, setQ] = useState('');
  const orders = useQuery({
    queryKey: ['supplier', 'orders', page, status, q],
    queryFn: () => listKcosOrders({ page, status: status || undefined, q: q || undefined }),
    placeholderData: keepPreviousData,
    retry: false,
  });

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setQ(keyword.trim());
  }

  const meta = orders.data?.meta;

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">주문</h1>
        <p className="mt-2 text-sm text-gray-700">
          화장품 매장(K-Cosmetics)에서 들어온 내 상품 주문입니다.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="주문 상태">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={status === f.value}
            className={`min-h-11 rounded-full border px-4 text-sm ${
              status === f.value
                ? 'border-brand-600 bg-brand-50 font-semibold text-brand-700'
                : 'border-gray-300 bg-white text-gray-700'
            }`}
            onClick={() => {
              setStatus(f.value);
              setPage(1);
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      <form className="flex gap-2" role="search" onSubmit={onSearch}>
        <label htmlFor="order-search" className="sr-only">
          주문 검색
        </label>
        <input
          id="order-search"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3"
          placeholder="주문번호 · 주문자 · 매장명"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <button
          type="submit"
          className="min-h-11 rounded-lg border border-gray-300 bg-white px-4 font-medium"
        >
          검색
        </button>
      </form>

      {orders.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {orders.isError && (
        <Notice tone="error">
          {
            authErrorOf(orders.error, { ...SUPPLIER_ERROR_MESSAGES, ...ORDER_ERROR_MESSAGES })
              .message
          }
        </Notice>
      )}
      {orders.data && orders.data.items.length === 0 && <Notice>주문이 없습니다.</Notice>}

      {orders.data && orders.data.items.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {orders.data.items.map((order) => (
            <li key={order.id}>
              <Link
                to={`/orders/${order.id}`}
                className="grid gap-1 p-4 hover:bg-brand-50/50 sm:grid-cols-[1fr_auto] sm:items-center"
              >
                <div>
                  <p className="font-medium text-gray-900">
                    {order.buyer_organization_name ?? '매장'} · {order.order_number}
                  </p>
                  <p className="text-sm text-gray-600">
                    {dateText(order.created_at)} · 상품 {order.item_count}종
                    {order.test_payment && ' · 테스트 결제'}
                  </p>
                </div>
                <div className="flex items-center gap-3 sm:justify-end">
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-800">
                    {ORDER_STATUS_LABEL[order.status as OrderStatus] ?? order.status}
                  </span>
                  <span className="font-semibold text-gray-900">{won(order.final_amount)}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {meta && meta.totalPages > 1 && (
        <nav aria-label="쪽" className="flex items-center justify-center gap-3">
          <button
            type="button"
            className="min-h-11 rounded-lg border border-gray-300 bg-white px-4 disabled:opacity-50"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            이전
          </button>
          <span className="text-sm text-gray-700">
            {meta.page} / {meta.totalPages}
          </span>
          <button
            type="button"
            className="min-h-11 rounded-lg border border-gray-300 bg-white px-4 disabled:opacity-50"
            disabled={page >= meta.totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            다음
          </button>
        </nav>
      )}
    </div>
  );
}
