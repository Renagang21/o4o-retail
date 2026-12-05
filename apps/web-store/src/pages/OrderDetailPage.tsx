import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { AuthCard, Notice, TextLink } from '@o4o-retail/web-shared/ui';
import { dateText, won } from '@/lib/format';
import { ORDER_ERROR_MESSAGES, getStoreOrder, orderStatusText } from '@/lib/orders';

export function OrderDetailPage() {
  const { orderId = '' } = useParams();
  const order = useQuery({
    queryKey: ['store', 'orders', 'detail', orderId],
    queryFn: () => getStoreOrder(orderId),
    retry: false,
  });

  if (order.isPending) {
    return (
      <AuthCard title="주문">
        <p className="text-sm text-gray-700">불러오는 중…</p>
      </AuthCard>
    );
  }
  if (order.isError) {
    return (
      <AuthCard title="주문">
        <Notice tone="error">{authErrorOf(order.error, ORDER_ERROR_MESSAGES).message}</Notice>
        <p className="mt-4 text-sm">
          <TextLink to="/orders">주문 내역</TextLink>
        </p>
      </AuthCard>
    );
  }

  const o = order.data;
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <p className="text-sm">
        <TextLink to="/orders">← 주문 내역</TextLink>
      </p>
      <section className="rounded-2xl border border-gray-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-gray-900">주문 {o.orderNumber}</h1>
          <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700">
            {orderStatusText(o)}
          </span>
        </div>
        <p className="mt-1 text-sm text-gray-600">
          {dateText(o.createdAt)}
          {o.paidAt && ` · 결제 ${dateText(o.paidAt)}`}
        </p>
        {o.shipment && (o.shipment.trackingNumber || o.shipment.carrierName) && (
          <dl aria-label="배송" className="mt-3 space-y-1 rounded-lg bg-gray-50 p-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-gray-700">택배</dt>
              <dd>
                {[o.shipment.carrierName, o.shipment.trackingNumber].filter(Boolean).join(' · ')}
              </dd>
            </div>
            {o.shipment.shippedAt && (
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-gray-700">출고</dt>
                <dd>{dateText(o.shipment.shippedAt)}</dd>
              </div>
            )}
            {o.shipment.deliveredAt && (
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-gray-700">배송 완료</dt>
                <dd>{dateText(o.shipment.deliveredAt)}</dd>
              </div>
            )}
          </dl>
        )}
        <ul className="mt-4 divide-y divide-gray-100">
          {o.items.map((item) => (
            <li key={item.productId} className="flex justify-between gap-3 py-3 text-sm">
              <span>
                {item.productName}
                <span className="text-gray-600">
                  {' '}
                  · {won(item.unitPrice)} × {item.quantity}
                </span>
              </span>
              <span className="shrink-0 font-medium">{won(item.subtotal)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-gray-100 pt-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-gray-700">상품 합계</dt>
            <dd>{won(o.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-gray-700">배송비</dt>
            <dd>{won(o.shippingFee)}</dd>
          </div>
          {o.discount > 0 && (
            <div className="flex justify-between">
              <dt className="text-gray-700">할인</dt>
              <dd>−{won(o.discount)}</dd>
            </div>
          )}
          <div className="flex justify-between font-semibold">
            <dt>합계</dt>
            <dd>{won(o.totalAmount)}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
