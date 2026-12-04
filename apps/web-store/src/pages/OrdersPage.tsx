import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice } from '@o4o-retail/web-shared/ui';
import { CART_ERROR_MESSAGES, startPayment } from '@/lib/cart';
import { dateText, won } from '@/lib/format';
import {
  ORDER_ERROR_MESSAGES,
  ORDER_STATUS_FILTERS,
  ORDER_STATUS_LABEL,
  cancelStoreOrder,
  isAwaitingPayment,
  listStoreOrders,
  type StoreOrderRow,
} from '@/lib/orders';

const MESSAGES = { ...CART_ERROR_MESSAGES, ...ORDER_ERROR_MESSAGES };
const smallButton =
  'inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-800 hover:border-brand-500 disabled:opacity-50';

function OrderActions({ order }: { order: StoreOrderRow }) {
  const client = useQueryClient();
  const pay = useMutation({
    mutationFn: () => startPayment({ orderId: order.id }, `K-Cosmetics 발주 ${order.orderNumber}`),
  });
  const cancel = useMutation({
    mutationFn: () => cancelStoreOrder(order.id),
    onSuccess: () => client.invalidateQueries({ queryKey: ['store', 'orders'] }),
  });
  if (!isAwaitingPayment(order.status) || !order.placedByMe) return null;
  const error = pay.error ?? cancel.error;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={smallButton}
        disabled={pay.isPending}
        onClick={() => pay.mutate()}
      >
        {pay.isPending ? '결제 창 여는 중…' : '결제하기'}
      </button>
      <button
        type="button"
        className={smallButton}
        disabled={cancel.isPending}
        onClick={() => {
          if (window.confirm(`주문 ${order.orderNumber}을 취소할까요?`)) cancel.mutate();
        }}
      >
        주문 취소
      </button>
      {error && (
        <p className="w-full text-sm text-red-700">{authErrorOf(error, MESSAGES).message}</p>
      )}
    </div>
  );
}

/** 주문 내역 — 결제 대기 주문은 여기서 다시 결제하거나 취소한다. */
export function OrdersPage() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const orders = useQuery({
    queryKey: ['store', 'orders', status, page],
    queryFn: () => listStoreOrders({ page, status }),
    placeholderData: keepPreviousData,
  });
  const pagination = orders.data?.pagination;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold text-gray-900">주문 내역</h1>
      <div className="flex flex-wrap gap-2" role="group" aria-label="주문 상태">
        {ORDER_STATUS_FILTERS.map(([value, label]) => (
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

      {orders.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {orders.isError && (
        <Notice tone="error">{authErrorOf(orders.error, MESSAGES).message}</Notice>
      )}
      {orders.data && orders.data.items.length === 0 && (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
          주문이 없습니다.
        </p>
      )}
      {orders.data && orders.data.items.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {orders.data.items.map((order) => (
            <li key={order.id} className="space-y-2 px-5 py-4">
              <Link
                to={`/orders/${order.id}`}
                className="flex min-h-11 flex-wrap items-center justify-between gap-3 hover:text-brand-700"
              >
                <span>
                  <span className="block font-medium text-gray-900">주문 {order.orderNumber}</span>
                  <span className="block text-sm text-gray-600">
                    {dateText(order.createdAt)} · 상품 {order.itemCount}개 ·{' '}
                    {ORDER_STATUS_LABEL[order.status] ?? order.status}
                  </span>
                </span>
                <span className="font-semibold">{won(order.totalAmount)}</span>
              </Link>
              <OrderActions order={order} />
            </li>
          ))}
        </ul>
      )}

      {pagination && pagination.totalPages > 1 && (
        <nav aria-label="쪽" className="flex items-center justify-center gap-3">
          <button
            type="button"
            className={smallButton}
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
            className={smallButton}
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
