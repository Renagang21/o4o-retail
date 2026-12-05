/**
 * 내 매장 발주 내역 — o4o-약국 `modules/service-store/service-store.routes.ts` @ 0471cc5f
 *   (`/api/v1/kcos-store/store/orders*`, 활성 멤버십 필요). 결제 전 취소는 낸 사람만.
 * 공급자 처리 상태(`fulfillmentStatus`) · 송장(`shipment`)은 o4o-약국 #1680 부터 온다 — 없으면 결제 상태만 보인다.
 */
import { api } from '@o4o-retail/web-shared/api';
import { SERVICE_KEY } from '@o4o-retail/web-shared/auth';
import type { Pagination } from './store';

const ORDERS = `/api/v1/${SERVICE_KEY}/store/orders`;

export interface StoreOrderRow {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string | null;
  totalAmount: number;
  itemCount: number;
  createdAt: string;
  placedByMe: boolean;
  fulfillmentStatus?: string | null;
  shipment?: StoreOrderShipment | null;
}

export interface StoreOrderShipment {
  status: string | null;
  carrierName: string | null;
  trackingNumber: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
}

export interface StoreOrderDetail {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string | null;
  subtotal: number;
  shippingFee: number;
  discount: number;
  totalAmount: number;
  shippingAddress: Record<string, string | null> | null;
  items: {
    productId: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
  }[];
  paidAt: string | null;
  createdAt: string;
  fulfillmentStatus?: string | null;
  shipment?: StoreOrderShipment | null;
}

export const ORDER_STATUS_FILTERS = [
  ['', '전체'],
  ['pending_payment', '결제 대기'],
  ['paid', '결제 완료'],
  ['cancelled', '취소'],
  ['refunded', '환불'],
] as const;

export const ORDER_STATUS_LABEL: Readonly<Record<string, string>> = {
  created: '결제 대기',
  pending_payment: '결제 대기',
  paid: '결제 완료',
  preparing: '상품 준비 중',
  shipped: '배송 중',
  delivered: '배송 완료',
  cancelled: '취소',
  refunded: '환불',
};

const FULFILLMENT_STEPS = new Set(['preparing', 'shipped', 'delivered']);

/** 보일 상태 — 결제 완료 뒤에는 공급자 처리 단계(준비 · 배송 중 · 배송 완료)가 있으면 그것을, 아니면 주문 상태를. */
export function orderStatusText(order: {
  status: string;
  fulfillmentStatus?: string | null;
}): string {
  const step = order.fulfillmentStatus;
  const key = order.status === 'paid' && step && FULFILLMENT_STEPS.has(step) ? step : order.status;
  return ORDER_STATUS_LABEL[key] ?? key;
}

/** 결제 전 주문 — 다시 결제하거나 취소할 수 있다. */
export const isAwaitingPayment = (status: string) =>
  status === 'created' || status === 'pending_payment';

export async function listStoreOrders(params: {
  page: number;
  status?: string;
}): Promise<{ items: StoreOrderRow[]; pagination: Pagination }> {
  const { data } = await api.get(ORDERS, {
    params: { page: params.page, limit: 20, ...(params.status && { status: params.status }) },
  });
  const body = data as { data?: StoreOrderRow[]; pagination?: Pagination };
  const items = body.data ?? [];
  return {
    items,
    pagination: body.pagination ?? { page: 1, limit: 20, total: items.length, totalPages: 1 },
  };
}

export async function getStoreOrder(id: string): Promise<StoreOrderDetail> {
  const { data } = await api.get(`${ORDERS}/${encodeURIComponent(id)}`);
  return (data as { data: StoreOrderDetail }).data;
}

export async function cancelStoreOrder(id: string) {
  await api.post(`${ORDERS}/${encodeURIComponent(id)}/cancel`, {});
}

export const ORDER_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  ORDER_NOT_FOUND: '주문을 찾을 수 없습니다.',
  STORE_ACCESS_REQUIRED: '이 매장의 주문이 아닙니다.',
  ALREADY_PAID: '이미 결제된 주문은 여기서 취소할 수 없습니다. 공급자에게 문의해 주세요.',
  ORDER_NOT_CANCELLABLE: '지금 상태에서는 취소할 수 없습니다.',
  PAYMENT_IN_PROGRESS: '결제가 진행 중이라 취소할 수 없습니다. 잠시 뒤 다시 확인해 주세요.',
};
