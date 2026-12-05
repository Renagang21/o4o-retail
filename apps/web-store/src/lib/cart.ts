/**
 * 장바구니 · 발주 확정 · 결제 — o4o-약국 @ 0471cc5f
 *   장바구니: `routes/cart/store-cart.routes.ts` (`/api/v1/store/cart/kcos-store/*`, 활성 멤버십 필요)
 *     같은 상품을 다시 담으면 서버는 줄을 새로 만든다 — 화면에서 이미 담긴 상품이면 수량만 늘린다.
 *   발주 확정: `POST /checkout-confirm-b2b` — 공급자마다 주문 하나, 같은 `paymentGroupId` 로 묶는다.
 *     배송지는 매장 조직 주소(가입 때 낸 주소 · 우편번호)를 쓴다 — 요청에 담지 않는다.
 *   결제: `services/payment/b2b/b2b-payment-controller.factory.ts` (`/api/v1/kcos-store/b2b/payments`)
 *     prepare → Toss v1 `requestPayment`(리다이렉트, orderId = paymentGroupId) → 성공 주소에서 confirm.
 *     Toss SDK 로더 출처: o4o-약국 `services/web-store/src/api/storeServiceSubscription.ts` loadTossSdk.
 */
import { api } from '@o4o-retail/web-shared/api';
import { SERVICE_KEY } from '@o4o-retail/web-shared/auth';
import type { CatalogItem } from './store';

const CART = `/api/v1/store/cart/${SERVICE_KEY}`;
const PAYMENTS = `/api/v1/${SERVICE_KEY}/b2b/payments`;
export const CART_QUERY_KEY = ['store', 'cart'] as const;
export const MAX_QUANTITY = 1000;

function dataOf<T>(body: unknown): T {
  return (body as { data?: T } | undefined)?.data as T;
}

export interface CartItem {
  id: string;
  supplierId: string | null;
  supplierProductOfferId: string | null;
  productName: string;
  quantity: number;
  priceSnapshot: number;
}

export interface SupplierGroup {
  supplierId: string;
  supplierName: string | null;
  items: CartItem[];
  itemCount: number;
  totalQuantity: number;
  displaySubtotal: number;
  shipping: {
    shippingFee: number;
    freeShippingApplied: boolean;
    freeShippingThreshold: number | null;
    remainingForFreeShipping: number | null;
    remoteAreaShippingFee: number | null;
    regionLabel: string | null;
    postalCodeRequired: boolean;
  };
  displayTotal: number;
}

export async function getCartGroups(): Promise<SupplierGroup[]> {
  const { data } = await api.get(`${CART}/groups`);
  return dataOf<{ groups?: SupplierGroup[] }>(data)?.groups ?? [];
}

async function listCartItems(): Promise<CartItem[]> {
  const { data } = await api.get(`${CART}/items`);
  return dataOf<{ items?: CartItem[] }>(data)?.items ?? [];
}

export async function updateCartQuantity(itemId: string, quantity: number) {
  await api.patch(`${CART}/items/${encodeURIComponent(itemId)}`, { quantity });
}

export async function removeCartItem(itemId: string) {
  await api.delete(`${CART}/items/${encodeURIComponent(itemId)}`);
}

/** 담기 — 이미 담긴 상품이면 수량을 늘린다(최대 1000). */
export async function addToCart(item: CatalogItem, quantity = 1) {
  const existing = (await listCartItems()).find(
    (row) => row.supplierProductOfferId === item.offerId,
  );
  if (existing) {
    await updateCartQuantity(existing.id, Math.min(existing.quantity + quantity, MAX_QUANTITY));
    return;
  }
  await api.post(`${CART}/items`, {
    sourceType: 'b2b',
    supplierProductOfferId: item.offerId,
    supplierId: item.supplierId,
    productName: item.productName,
    quantity,
    priceSnapshot: item.unitPrice,
    pricingSource: 'regular',
  });
}

export interface CreatedOrder {
  orderId: string;
  orderNumber: string;
  supplierId: string;
  totalAmount: number;
  itemCount: number;
}

export interface CheckoutResult {
  paymentGroupId: string | null;
  groupTotalAmount: number;
  createdOrders: CreatedOrder[];
  failedItems: { itemId: string; productName: string; reason: string; code: string }[];
}

export async function confirmCheckout(note: string): Promise<CheckoutResult> {
  const { data } = await api.post(`${CART}/checkout-confirm-b2b`, note ? { note } : {});
  const result = dataOf<Partial<CheckoutResult>>(data) ?? {};
  return {
    paymentGroupId: result.paymentGroupId ?? null,
    groupTotalAmount: result.groupTotalAmount ?? 0,
    createdOrders: result.createdOrders ?? [],
    failedItems: result.failedItems ?? [],
  };
}

// ── 결제 ─────────────────────────────────────────────

export type PaymentTarget = { paymentGroupId: string } | { orderId: string };

interface Prepared {
  paymentId: string;
  amount: number;
  clientKey: string;
  isTestMode: boolean;
  paymentGroupId?: string;
  orderCount?: number;
  orderId?: string;
  orderNumber?: string;
}

interface TossClient {
  requestPayment(
    method: string,
    options: {
      amount: number;
      orderId: string;
      orderName: string;
      successUrl: string;
      failUrl: string;
    },
  ): Promise<void>;
}

/** Toss v1 결제 SDK — CDN 스크립트(의존성 추가 없음). */
export async function loadTossSdk(clientKey: string): Promise<TossClient> {
  const w = window as unknown as { TossPayments?: (key: string) => TossClient };
  if (!w.TossPayments) {
    await new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>('script[data-toss-sdk="v1"]');
      const script = existing ?? document.createElement('script');
      script.addEventListener('load', () => resolve());
      script.addEventListener('error', () => reject(new Error('결제 창을 불러오지 못했습니다.')));
      if (!existing) {
        script.src = 'https://js.tosspayments.com/v1/payment';
        script.async = true;
        script.dataset.tossSdk = 'v1';
        document.head.appendChild(script);
      }
    });
  }
  if (!w.TossPayments) throw new Error('결제 창을 불러오지 못했습니다.');
  return w.TossPayments(clientKey);
}

/**
 * 결제 시작 — 준비 뒤 Toss 결제 창으로 넘어간다(성공 · 실패 주소로 돌아온다).
 * Toss 주문 번호: 묶음 결제는 paymentGroupId, 한 건 결제는 주문 번호(서버 규칙과 같다).
 */
export async function startPayment(target: PaymentTarget, orderName: string) {
  const origin = window.location.origin;
  const failUrl = `${origin}/payment/fail`;
  const successBase = `${origin}/payment/success`;
  const { data } = await api.post(`${PAYMENTS}/prepare`, {
    ...target,
    successUrl: successBase,
    failUrl,
  });
  const prepared = dataOf<Prepared>(data);
  const tossOrderId =
    'paymentGroupId' in target ? target.paymentGroupId : (prepared.orderNumber ?? '');
  const query = new URLSearchParams({ paymentId: prepared.paymentId });
  if ('paymentGroupId' in target) query.set('paymentGroupId', target.paymentGroupId);
  else query.set('targetOrderId', target.orderId);
  const toss = await loadTossSdk(prepared.clientKey);
  await toss.requestPayment('카드', {
    amount: prepared.amount,
    orderId: tossOrderId,
    orderName,
    successUrl: `${successBase}?${query.toString()}`,
    failUrl,
  });
}

export interface ConfirmedPayment {
  status: string;
  paidAmount: number;
  alreadyPaid?: boolean;
}

export async function confirmPayment(input: {
  paymentId: string;
  paymentKey: string;
  target: PaymentTarget;
}): Promise<ConfirmedPayment> {
  const { data } = await api.post(`${PAYMENTS}/confirm`, {
    paymentId: input.paymentId,
    paymentKey: input.paymentKey,
    ...input.target,
  });
  return dataOf<ConfirmedPayment>(data);
}

export const CART_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  SERVICE_MEMBERSHIP_REQUIRED: '승인된 매장만 주문할 수 있습니다.',
  VALIDATION_ERROR: '수량은 1~1000 사이로 입력해 주세요.',
  NOT_FOUND: '장바구니에서 찾을 수 없는 상품입니다. 화면을 새로 고쳐 주세요.',
  STORE_POSTAL_CODE_REQUIRED:
    '매장 우편번호가 없어 배송비를 계산할 수 없습니다. 운영자에게 매장 주소 확인을 요청해 주세요.',
  STORE_ORGANIZATION_NOT_FOUND: '매장 정보를 찾을 수 없습니다.',
  AMBIGUOUS_STORE_ORGANIZATION: '매장이 여러 곳입니다. 운영자에게 문의해 주세요.',
  FOREIGN_STORE_ORGANIZATION: '이 매장으로 주문할 권한이 없습니다.',
  ORDER_NOT_PAYABLE: '결제할 수 없는 주문입니다. 주문 내역을 확인해 주세요.',
  PAYMENT_GROUP_NOT_PAYABLE: '결제할 수 없는 발주입니다. 주문 내역을 확인해 주세요.',
  PAYMENT_GROUP_NOT_FOUND: '발주를 찾을 수 없습니다.',
  ORDER_NOT_FOUND: '주문을 찾을 수 없습니다.',
  PAYMENT_AMOUNT_MISMATCH: '결제 금액이 주문 금액과 다릅니다. 다시 결제해 주세요.',
  PAYMENT_ALREADY_PROCESSING: '결제를 처리하고 있습니다. 잠시 뒤 주문 내역을 확인해 주세요.',
  PAYMENT_RESULT_PENDING: '결제 결과를 확인하고 있습니다. 잠시 뒤 주문 내역을 확인해 주세요.',
  PAID_ORDER_NOT_PAYABLE: '이미 결제된 주문입니다.',
  DUPLICATE_PAYMENT: '이미 결제된 주문입니다.',
  PAYMENT_CONFIRM_ERROR: '결제를 확정하지 못했습니다. 주문 내역에서 다시 결제해 주세요.',
  PAYMENT_NOT_FOUND: '결제 정보를 찾을 수 없습니다.',
  NOT_B2B_CHECKOUT_ORDER: '매장 발주로 만든 주문만 여기서 결제할 수 있습니다.',
  PAYMENT_AMOUNT_NOT_INTEGER: '결제 금액이 올바르지 않습니다. 다시 결제해 주세요.',
  PAYMENT_TARGET_MISMATCH: '결제 대상이 주문과 맞지 않습니다. 주문 내역에서 다시 결제해 주세요.',
  INSUFFICIENT_STOCK: '재고가 모자란 상품이 있습니다. 수량을 줄여 주세요.',
};

export const FAILED_ITEM_TEXT: Readonly<Record<string, string>> = {
  MISSING_OFFER: '더 이상 공급되지 않는 상품',
  OFFER_NOT_APPROVED: '공급 승인이 빠진 상품',
  UNSUPPORTED_CART_ITEM_SOURCE: '주문할 수 없는 상품',
  GROUP_PARTIAL_FAILURE: '같은 공급자 상품 중 문제가 있어 함께 빠짐',
  ORDER_CREATE_FAILED: '주문을 만들지 못함',
  INSUFFICIENT_STOCK: '재고가 모자람',
  INVALID_PRICE: '공급가가 올바르지 않음',
  INVALID_QUANTITY: '수량이 올바르지 않음',
  PRODUCT_INACTIVE: '판매를 멈춘 상품',
  SUPPLIER_INACTIVE: '공급을 멈춘 공급자 상품',
  SUPPLIER_MISMATCH: '공급자 정보가 맞지 않는 상품',
  MISSING_SUPPLIER: '공급자 정보가 없는 상품',
};
