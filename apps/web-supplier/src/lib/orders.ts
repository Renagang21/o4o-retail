/**
 * 공급자 주문 처리 — o4o-약국 `controllers/supplier-order.controller.ts` @ 0471cc5f.
 * 화장품 매장 주문만(`serviceKey=kcos-store`, o4o-약국 #1654 의 서버 범위 필터).
 * 택배사 목록 출처: o4o-약국 `services/web-neture/src/lib/api/store.ts` CARRIERS.
 */
import { api } from '@o4o-retail/web-shared/api';
import { SERVICE_KEY } from '@o4o-retail/web-shared/auth';
import { getSupplierOrganizationId } from './supplier';

const ORDERS = '/api/v1/neture/supplier/orders';

function headers(): Record<string, string> {
  const id = getSupplierOrganizationId();
  return id ? { 'X-Organization-Id': id } : {};
}

export type OrderStatus =
  | 'created'
  | 'pending_payment'
  | 'paid'
  | 'preparing'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'refunded';

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  created: '주문 접수',
  pending_payment: '결제 대기',
  paid: '결제 완료',
  preparing: '상품 준비 중',
  shipped: '배송 중',
  delivered: '배송 완료',
  cancelled: '취소',
  refunded: '환불',
};

export interface ShippingAddress {
  recipient_name?: string;
  phone?: string;
  postal_code?: string;
  address?: string;
  address_detail?: string;
  delivery_note?: string;
}

export interface SupplierOrderRow {
  id: string;
  order_number: string;
  status: OrderStatus;
  final_amount: number;
  created_at: string;
  service_key: string | null;
  buyer_organization_name: string | null;
  test_payment: boolean;
  item_count: number;
}

export interface SupplierOrderItem {
  id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  supplier_id?: string | null;
  specification?: string | null;
  brand_name?: string | null;
}

export interface SupplierOrderDetail {
  id: string;
  order_number: string;
  status: OrderStatus;
  total_amount: number;
  shipping_fee: number;
  final_amount: number;
  shipping: ShippingAddress | null;
  orderer_name: string | null;
  orderer_phone: string | null;
  note: string | null;
  created_at: string;
  items: SupplierOrderItem[];
}

export interface Shipment {
  carrier_code: string;
  carrier_name: string;
  tracking_number: string;
}

export const CARRIERS = [
  { code: 'cj', name: 'CJ대한통운' },
  { code: 'hanjin', name: '한진택배' },
  { code: 'lotte', name: '롯데택배' },
  { code: 'logen', name: '로젠택배' },
  { code: 'post', name: '우체국택배' },
  { code: 'other', name: '기타' },
] as const;

export const ORDER_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  INVALID_TRANSITION: '지금 상태에서는 바꿀 수 없습니다. 화면을 새로 고쳐 주세요.',
  SHIPMENT_REQUIRED: '송장을 먼저 등록해 주세요.',
  FULFILLMENT_NOT_PAYMENT_READY: '결제가 끝난 주문만 처리할 수 있습니다.',
  SHIPMENT_EXISTS: '이미 송장을 등록했습니다.',
  INVALID_STATE: '상품 준비 중인 주문에만 송장을 등록할 수 있습니다.',
  ORDER_NOT_FOUND: '주문을 찾을 수 없습니다.',
  INVALID_SERVICE_KEY: '주문 범위를 확인하지 못했습니다.',
};

export async function listKcosOrders(params: {
  page: number;
  status?: string;
  q?: string;
}): Promise<{
  items: SupplierOrderRow[];
  meta: { page: number; total: number; totalPages: number };
}> {
  const { data } = await api.get(ORDERS, {
    headers: headers(),
    params: {
      serviceKey: SERVICE_KEY,
      page: params.page,
      limit: 20,
      ...(params.status && { status: params.status }),
      ...(params.q && { q: params.q }),
    },
  });
  const body = data as {
    data?: SupplierOrderRow[];
    meta?: { page: number; total: number; totalPages: number };
  };
  // 서버 범위 필터 전(o4o-약국 #1654 배포 전)에도 다른 업종 주문을 보이지 않게 한 번 더 거른다.
  const items = (body.data ?? []).filter((o) => o.service_key === SERVICE_KEY);
  return { items, meta: body.meta ?? { page: 1, total: items.length, totalPages: 1 } };
}

export async function getOrder(id: string): Promise<SupplierOrderDetail> {
  const { data } = await api.get(`${ORDERS}/${encodeURIComponent(id)}`, { headers: headers() });
  return (data as { data: SupplierOrderDetail }).data;
}

export async function updateOrderStatus(id: string, status: 'preparing' | 'delivered') {
  await api.patch(`${ORDERS}/${encodeURIComponent(id)}/status`, { status }, { headers: headers() });
}

export async function getShipment(orderId: string): Promise<Shipment | null> {
  const { data } = await api.get(`${ORDERS}/${encodeURIComponent(orderId)}/shipment`, {
    headers: headers(),
  });
  return ((data as { data?: Shipment | null }).data ?? null) as Shipment | null;
}

export async function registerShipment(orderId: string, shipment: Shipment) {
  await api.post(`${ORDERS}/${encodeURIComponent(orderId)}/shipment`, shipment, {
    headers: headers(),
  });
}
