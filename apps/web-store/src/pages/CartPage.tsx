import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice, PrimaryButton, TextLink } from '@o4o-retail/web-shared/ui';
import {
  CART_ERROR_MESSAGES,
  CART_QUERY_KEY,
  FAILED_ITEM_TEXT,
  MAX_QUANTITY,
  confirmCheckout,
  getCartGroups,
  removeCartItem,
  startPayment,
  updateCartQuantity,
  type CartItem,
  type CheckoutResult,
} from '@/lib/cart';
import { won } from '@/lib/format';

const errorText = (error: unknown) => authErrorOf(error, CART_ERROR_MESSAGES).message;
const smallButton =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-800 hover:border-brand-500 disabled:opacity-50';

function CartRow({ item }: { item: CartItem }) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: CART_QUERY_KEY });
  const quantity = useMutation({
    mutationFn: (next: number) => updateCartQuantity(item.id, next),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: () => removeCartItem(item.id), onSuccess: refresh });
  const busy = quantity.isPending || remove.isPending;
  const error = quantity.error ?? remove.error;

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="font-medium text-gray-900">{item.productName}</p>
        <p className="text-sm text-gray-600">{won(item.priceSnapshot)}</p>
        {error && <p className="mt-1 text-sm text-red-700">{errorText(error)}</p>}
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={smallButton}
          aria-label={`${item.productName} 하나 빼기`}
          disabled={busy || item.quantity <= 1}
          onClick={() => quantity.mutate(item.quantity - 1)}
        >
          −
        </button>
        <span className="min-w-8 text-center" aria-label={`${item.productName} 수량`}>
          {item.quantity}
        </span>
        <button
          type="button"
          className={smallButton}
          aria-label={`${item.productName} 하나 더`}
          disabled={busy || item.quantity >= MAX_QUANTITY}
          onClick={() => quantity.mutate(item.quantity + 1)}
        >
          +
        </button>
        <button
          type="button"
          className={smallButton}
          disabled={busy}
          onClick={() => remove.mutate()}
        >
          빼기
        </button>
      </div>
    </li>
  );
}

function CheckoutDone({ result }: { result: CheckoutResult }) {
  const pay = useMutation({
    mutationFn: () =>
      startPayment(
        { paymentGroupId: result.paymentGroupId ?? '' },
        `K-Cosmetics 발주 ${result.createdOrders.length}건`,
      ),
  });
  return (
    <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6">
      <h2 className="text-lg font-semibold text-gray-900">발주를 만들었습니다</h2>
      {result.createdOrders.length > 0 && (
        <ul className="divide-y divide-gray-100 text-sm">
          {result.createdOrders.map((order) => (
            <li key={order.orderId} className="flex justify-between gap-3 py-2">
              <span>
                주문 {order.orderNumber} · 상품 {order.itemCount}개
              </span>
              <span className="font-medium">{won(order.totalAmount)}</span>
            </li>
          ))}
        </ul>
      )}
      {result.failedItems.length > 0 && (
        <Notice tone="error">
          주문에 넣지 못한 상품이 있습니다.
          <ul className="mt-1 list-disc pl-5">
            {result.failedItems.map((item) => (
              <li key={item.itemId}>
                {item.productName} — {FAILED_ITEM_TEXT[item.code] ?? item.reason}
              </li>
            ))}
          </ul>
        </Notice>
      )}
      {result.paymentGroupId ? (
        <>
          <p className="text-base font-semibold text-gray-900">
            결제할 금액 {won(result.groupTotalAmount)}
          </p>
          {pay.isError && <Notice tone="error">{errorText(pay.error)}</Notice>}
          <PrimaryButton type="button" busy={pay.isPending} onClick={() => pay.mutate()}>
            결제하기
          </PrimaryButton>
          <p className="text-sm text-gray-600">
            지금 결제하지 않으면 <TextLink to="/orders">주문 내역</TextLink>에서 결제할 수 있습니다.
          </p>
        </>
      ) : (
        <p className="text-sm text-gray-700">
          만들어진 발주가 없습니다. <TextLink to="/">공급 상품</TextLink>
        </p>
      )}
    </section>
  );
}

/** 장바구니 — 공급자별로 묶어 배송비 · 합계를 보이고, 발주를 확정한 뒤 한 번에 결제한다. */
export function CartPage() {
  const client = useQueryClient();
  const cart = useQuery({ queryKey: CART_QUERY_KEY, queryFn: getCartGroups });
  const [note, setNote] = useState('');
  const checkout = useMutation({
    mutationFn: () => confirmCheckout(note.trim()),
    onSuccess: () => client.invalidateQueries({ queryKey: CART_QUERY_KEY }),
  });

  const groups = cart.data ?? [];
  const grandTotal = groups.reduce((sum, g) => sum + g.displayTotal, 0);

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold text-gray-900">장바구니</h1>

      {checkout.data && <CheckoutDone result={checkout.data} />}

      {cart.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {cart.isError && <Notice tone="error">{errorText(cart.error)}</Notice>}
      {cart.isSuccess && groups.length === 0 && !checkout.data && (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
          장바구니가 비어 있습니다. <TextLink to="/">공급 상품</TextLink>
        </p>
      )}

      {groups.map((group) => (
        <section
          key={group.supplierId}
          aria-label={`${group.supplierName ?? '공급자'} 상품`}
          className="rounded-2xl border border-gray-200 bg-white p-6"
        >
          <h2 className="font-semibold text-gray-900">{group.supplierName ?? '공급자'}</h2>
          <ul className="mt-2 divide-y divide-gray-100">
            {group.items.map((item) => (
              <CartRow key={item.id} item={item} />
            ))}
          </ul>
          <dl className="mt-3 space-y-1 border-t border-gray-100 pt-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-gray-700">상품 합계</dt>
              <dd>{won(group.displaySubtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-700">
                배송비
                {group.shipping.regionLabel && ` (${group.shipping.regionLabel})`}
              </dt>
              <dd>
                {group.shipping.freeShippingApplied ? '무료' : won(group.shipping.shippingFee)}
              </dd>
            </div>
            {!group.shipping.freeShippingApplied &&
              group.shipping.remainingForFreeShipping != null &&
              group.shipping.remainingForFreeShipping > 0 && (
                <p className="text-xs text-gray-600">
                  {won(group.shipping.remainingForFreeShipping)} 더 담으면 무료 배송
                </p>
              )}
            <div className="flex justify-between font-semibold">
              <dt>공급자 합계</dt>
              <dd>{won(group.displayTotal)}</dd>
            </div>
          </dl>
        </section>
      ))}

      {groups.length > 0 && (
        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6">
          <p className="flex justify-between text-lg font-bold text-gray-900">
            <span>예상 합계</span>
            <span>{won(grandTotal)}</span>
          </p>
          <p className="text-sm text-gray-600">
            금액은 발주를 확정할 때 공급가로 다시 계산합니다. 공급자마다 주문이 하나씩 만들어지고 한
            번에 결제합니다. 배송지는 가입 때 낸 매장 주소입니다.
          </p>
          <div className="space-y-1">
            <label htmlFor="order-note" className="block text-sm font-medium text-gray-800">
              요청 사항(선택)
            </label>
            <textarea
              id="order-note"
              rows={2}
              maxLength={500}
              className="block w-full rounded-lg border border-gray-300 px-3 py-2"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {checkout.isError && <Notice tone="error">{errorText(checkout.error)}</Notice>}
          <PrimaryButton type="button" busy={checkout.isPending} onClick={() => checkout.mutate()}>
            발주 확정
          </PrimaryButton>
        </section>
      )}
    </div>
  );
}
