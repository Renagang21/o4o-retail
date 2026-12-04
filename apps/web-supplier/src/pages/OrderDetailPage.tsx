import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { AuthCard, Notice, PrimaryButton, TextField, TextLink } from '@o4o-retail/web-shared/ui';
import { dateText, won } from '@/lib/format';
import {
  CARRIERS,
  ORDER_ERROR_MESSAGES,
  ORDER_STATUS_LABEL,
  getOrder,
  getShipment,
  registerShipment,
  updateOrderStatus,
} from '@/lib/orders';
import { SUPPLIER_ERROR_MESSAGES } from '@/lib/supplier';
import { useSupplier } from '@/supplier/supplierContext';

const MESSAGES = { ...SUPPLIER_ERROR_MESSAGES, ...ORDER_ERROR_MESSAGES };

function ShipmentForm({ orderId, onDone }: { orderId: string; onDone: () => void }) {
  const [carrier, setCarrier] = useState<string>(CARRIERS[0].code);
  const [tracking, setTracking] = useState('');
  const [touched, setTouched] = useState(false);
  const mutation = useMutation({
    mutationFn: () => {
      const picked = CARRIERS.find((c) => c.code === carrier) ?? CARRIERS[0];
      return registerShipment(orderId, {
        carrier_code: picked.code,
        carrier_name: picked.name,
        tracking_number: tracking.trim(),
      });
    },
    onSuccess: onDone,
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (tracking.trim()) mutation.mutate();
  }

  return (
    <form className="space-y-3" onSubmit={onSubmit} noValidate>
      <div className="space-y-1">
        <label htmlFor="carrier" className="block text-sm font-medium text-gray-800">
          택배사
        </label>
        <select
          id="carrier"
          className="block min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3"
          value={carrier}
          onChange={(e) => setCarrier(e.target.value)}
        >
          {CARRIERS.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <TextField
        label="송장 번호"
        inputMode="numeric"
        value={tracking}
        error={touched && !tracking.trim() ? '송장 번호를 입력해 주세요.' : null}
        onChange={(e) => setTracking(e.target.value)}
      />
      {mutation.isError && (
        <Notice tone="error">{authErrorOf(mutation.error, MESSAGES).message}</Notice>
      )}
      <PrimaryButton type="submit" busy={mutation.isPending}>
        송장 등록 · 발송
      </PrimaryButton>
    </form>
  );
}

export function OrderDetailPage() {
  const { orderId = '' } = useParams();
  const supplier = useSupplier();
  const client = useQueryClient();
  const order = useQuery({
    queryKey: ['supplier', 'order', orderId],
    queryFn: () => getOrder(orderId),
    retry: false,
  });
  const shipment = useQuery({
    queryKey: ['supplier', 'order', orderId, 'shipment'],
    queryFn: () => getShipment(orderId),
    enabled: order.isSuccess,
    retry: false,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['supplier'] });
  const status = useMutation({
    mutationFn: (next: 'preparing' | 'delivered') => updateOrderStatus(orderId, next),
    onSuccess: refresh,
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
        <Notice tone="error">{authErrorOf(order.error, MESSAGES).message}</Notice>
        <p className="mt-4 text-sm">
          <TextLink to="/orders">주문 목록</TextLink>
        </p>
      </AuthCard>
    );
  }

  const o = order.data;
  // 한 주문에 여러 공급자 상품이 섞일 수 있다 — 내 상품만 보여 준다(공급자 정보가 없으면 그대로).
  const items = o.items.filter((item) => !item.supplier_id || item.supplier_id === supplier.id);
  const ship = o.shipping;
  const canPrepare = o.status === 'paid' || o.status === 'created';
  const canShip = o.status === 'preparing';
  const canDeliver = o.status === 'shipped';

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <p className="text-sm">
        <TextLink to="/orders">← 주문 목록</TextLink>
      </p>
      <section className="rounded-2xl border border-gray-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-gray-900">주문 {o.order_number}</h1>
          <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700">
            {ORDER_STATUS_LABEL[o.status] ?? o.status}
          </span>
        </div>
        <p className="mt-1 text-sm text-gray-600">{dateText(o.created_at)}</p>

        <h2 className="mt-6 font-semibold text-gray-900">내 상품</h2>
        <ul className="mt-2 divide-y divide-gray-100">
          {items.map((item) => (
            <li key={item.id} className="flex justify-between gap-3 py-3 text-sm">
              <span className="text-gray-900">
                {item.product_name}
                {item.specification && (
                  <span className="text-gray-600"> · {item.specification}</span>
                )}
                <span className="text-gray-600"> × {item.quantity}</span>
              </span>
              <span className="shrink-0 font-medium">{won(item.total_price)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-6">
        <h2 className="font-semibold text-gray-900">배송지</h2>
        {ship ? (
          <dl className="mt-3 space-y-1 text-sm text-gray-800">
            <div>
              <dt className="sr-only">받는 분</dt>
              <dd>
                {ship.recipient_name} · {ship.phone}
              </dd>
            </div>
            <div>
              <dt className="sr-only">주소</dt>
              <dd>
                ({ship.postal_code}) {ship.address} {ship.address_detail}
              </dd>
            </div>
            {ship.delivery_note && (
              <div>
                <dt className="sr-only">배송 메모</dt>
                <dd className="text-gray-600">메모: {ship.delivery_note}</dd>
              </div>
            )}
          </dl>
        ) : (
          <p className="mt-2 text-sm text-gray-600">배송지 정보가 없습니다.</p>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6">
        <h2 className="font-semibold text-gray-900">처리</h2>
        {shipment.data && (
          <p className="text-sm text-gray-800">
            송장: {shipment.data.carrier_name} {shipment.data.tracking_number}
          </p>
        )}
        {status.isError && (
          <Notice tone="error">{authErrorOf(status.error, MESSAGES).message}</Notice>
        )}
        {canPrepare && (
          <PrimaryButton
            type="button"
            busy={status.isPending}
            onClick={() => status.mutate('preparing')}
          >
            상품 준비 시작
          </PrimaryButton>
        )}
        {canShip && <ShipmentForm orderId={o.id} onDone={refresh} />}
        {canDeliver && (
          <PrimaryButton
            type="button"
            busy={status.isPending}
            onClick={() => status.mutate('delivered')}
          >
            배송 완료로 바꾸기
          </PrimaryButton>
        )}
        {!canPrepare && !canShip && !canDeliver && (
          <p className="text-sm text-gray-600">지금은 처리할 일이 없습니다.</p>
        )}
      </section>
    </div>
  );
}
