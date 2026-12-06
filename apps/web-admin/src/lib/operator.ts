/**
 * 화장품 운영자 — 매장 가입 심사 · 공급 상품 승인 · 주문 현황.
 * o4o-약국 @ 8d5e39cb (모두 `/api/v1/kcos-store/operator/*`, `kcos-store:operator` · `kcos-store:admin` · 활성 멤버십)
 *   가입 심사: `modules/service-store-application/service-store-application.routes.ts`
 *     승인하면 매장 조직 · 멤버십(active · store_owner)이 생긴다. 반려 사유 1~2000자.
 *   공급 상품 승인: `modules/neture/controllers/service-scoped-offer-approval.controller.ts`
 *     공급자 상품 등록 승인(Neture 운영자)이 먼저다 — 아니면 409 PRODUCT_NOT_APPROVED. 오류는 `{error:'CODE'}`.
 *   주문 현황: `modules/service-store/service-operator-order.routes.ts` (조회만)
 * 화장품 상품 정보 제안 검토(`lib/proposals.ts`) · 운영자 초대(`lib/staff.ts`, Admin)는 STAGE-3(o4o-약국 #1683 부터).
 * 공급자 승인 · 매장용 설명 검수 · 직접 등록 상품 승인 · 표준 제품 연결은 Neture 중앙이 한다(2026-12-06 결정).
 */
import { api } from '@o4o-retail/web-shared/api';
import type { AuthUser } from '@o4o-retail/web-shared/auth';

const OPERATOR = '/api/v1/kcos-store/operator';
export const OPERATOR_ROLES = ['kcos-store:operator', 'kcos-store:admin', 'platform:super_admin'];

/** 운영자 화면을 쓸 수 있는지 — 역할 + (플랫폼 관리자가 아니면) 활성 kcos-store 멤버십. */
export function operatorAccessOf(user: AuthUser | null): 'ok' | 'no-role' | 'no-membership' {
  const roles = user?.roles ?? [];
  if (!roles.some((r) => OPERATOR_ROLES.includes(r))) return 'no-role';
  if (roles.includes('platform:super_admin')) return 'ok';
  const active = user?.memberships?.some(
    (m) => m.serviceKey === 'kcos-store' && m.status === 'active',
  );
  return active ? 'ok' : 'no-membership';
}

function dataOf<T>(body: unknown): T {
  return (body as { data?: T } | undefined)?.data as T;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

// ── 매장 가입 심사 ─────────────────────────────────────────────

export type ApplicationStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface StoreApplication {
  id: string;
  status: ApplicationStatus;
  fields: Record<string, string>;
  organizationId: string | null;
  reviewReason: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  userEmail?: string | null;
  userName?: string | null;
}

export const APPLICATION_STATUS_LABEL: Record<ApplicationStatus, string> = {
  pending: '검토 대기',
  approved: '승인',
  rejected: '반려',
  cancelled: '신청 취소',
};

export const APPLICATION_PAGE_SIZE = 20;

export async function listStoreApplications(params: {
  status?: ApplicationStatus | '';
  page: number;
}): Promise<{ items: StoreApplication[]; total: number }> {
  const { data } = await api.get(`${OPERATOR}/store-applications`, {
    params: {
      limit: APPLICATION_PAGE_SIZE,
      offset: (params.page - 1) * APPLICATION_PAGE_SIZE,
      ...(params.status && { status: params.status }),
    },
  });
  const body = dataOf<{ items?: StoreApplication[]; total?: number }>(data) ?? {};
  return { items: body.items ?? [], total: body.total ?? 0 };
}

export async function getStoreApplication(id: string): Promise<StoreApplication> {
  const { data } = await api.get(`${OPERATOR}/store-applications/${encodeURIComponent(id)}`);
  return dataOf<StoreApplication>(data);
}

/** 사업자등록증 파일 — 내려받아 새 창에서 연다(파일은 공개 주소가 없다). */
export async function fetchApplicationDocument(id: string): Promise<Blob> {
  const { data } = await api.get(
    `${OPERATOR}/store-applications/${encodeURIComponent(id)}/document`,
    { responseType: 'blob', timeout: 60_000 },
  );
  return data as Blob;
}

export async function approveStoreApplication(id: string) {
  await api.post(`${OPERATOR}/store-applications/${encodeURIComponent(id)}/approve`, {});
}

export async function rejectStoreApplication(id: string, reason: string) {
  await api.post(`${OPERATOR}/store-applications/${encodeURIComponent(id)}/reject`, { reason });
}

// ── 공급 상품 승인 ─────────────────────────────────────────────

export type OfferApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface OfferApproval {
  id: string;
  offerId: string;
  approvalStatus: OfferApprovalStatus;
  reason: string | null;
  decidedAt: string | null;
  createdAt: string;
  productName: string | null;
  supplierName: string | null;
  brandName: string | null;
  regulatoryType: string | null;
  offerApprovalStatus: string | null;
  priceGeneral: number | null;
  imageUrl: string | null;
  completenessScore: number | null;
  priority: 'HIGH' | 'MEDIUM' | 'LOW' | null;
}

export const OFFER_STATUS_LABEL: Record<OfferApprovalStatus, string> = {
  pending: '승인 대기',
  approved: '승인',
  rejected: '반려',
};

export async function listOfferApprovals(params: {
  status: OfferApprovalStatus | 'all';
  search?: string;
  page: number;
}): Promise<{ items: OfferApproval[]; pagination: Pagination }> {
  const { data } = await api.get(`${OPERATOR}/offer-approvals`, {
    params: {
      status: params.status,
      page: params.page,
      limit: 20,
      ...(params.search && { search: params.search }),
    },
  });
  const body = data as { data?: OfferApproval[]; pagination?: Pagination };
  const items = body.data ?? [];
  return {
    items,
    pagination: body.pagination ?? { page: 1, limit: 20, total: items.length, totalPages: 1 },
  };
}

export interface OfferApprovalStats {
  pending: number;
  approved: number;
  rejected: number;
  total: number;
  todayPending: number;
}

export async function getOfferApprovalStats(): Promise<OfferApprovalStats> {
  const { data } = await api.get(`${OPERATOR}/offer-approvals/stats`);
  return dataOf<OfferApprovalStats>(data);
}

export async function decideOfferApproval(
  id: string,
  decision: 'approve' | 'reject',
  reason: string,
) {
  await api.post(
    `${OPERATOR}/offer-approvals/${encodeURIComponent(id)}/${decision}`,
    reason ? { reason } : {},
  );
}

// ── 주문 현황 ─────────────────────────────────────────────

export interface OperatorOrder {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string | null;
  totalAmount: number;
  itemCount: number;
  storeName: string | null;
  createdAt: string;
}

export interface OrderStats {
  total: number;
  paid: number;
  pending: number;
  cancelled: number;
  totalAmount: number;
}

export async function listOperatorOrders(params: {
  page: number;
  status?: string;
  search?: string;
  limit?: number;
}): Promise<{ items: OperatorOrder[]; stats: OrderStats; pagination: Pagination }> {
  const { data } = await api.get(`${OPERATOR}/orders`, {
    params: {
      page: params.page,
      limit: params.limit ?? 20,
      ...(params.status && { status: params.status }),
      ...(params.search && { search: params.search }),
    },
  });
  const body = data as { data?: OperatorOrder[]; stats?: OrderStats; pagination?: Pagination };
  const items = body.data ?? [];
  return {
    items,
    stats: body.stats ?? { total: 0, paid: 0, pending: 0, cancelled: 0, totalAmount: 0 },
    pagination: body.pagination ?? { page: 1, limit: 20, total: items.length, totalPages: 1 },
  };
}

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

export const OPERATOR_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  FORBIDDEN: '화장품 운영자 권한이 없습니다.',
  MEMBERSHIP_NOT_FOUND: '화장품 서비스 멤버십이 없습니다. 다시 로그인해 주세요.',
  MEMBERSHIP_NOT_ACTIVE: '화장품 서비스 멤버십이 활성 상태가 아닙니다.',
  STORE_APPLICATION_NOT_FOUND: '가입 신청을 찾을 수 없습니다.',
  STORE_APPLICATION_NOT_PENDING: '이미 처리된 신청입니다. 화면을 새로 고쳐 주세요.',
  STORE_APPLICATION_DOCUMENT_NOT_FOUND: '사업자등록증 파일이 없습니다.',
  STORE_APPLICATION_FIELD_REQUIRED:
    '신청서에 빠진 필수 항목이 있어 승인할 수 없습니다. 반려해 주세요.',
  SERVICE_NOT_PROVISIONED: '화장품 서비스 기본 설정이 아직 없습니다(통합 담당 확인 필요).',
  REASON_REQUIRED: '반려 사유를 입력해 주세요(2000자 이내).',
  APPROVAL_NOT_FOUND: '승인 요청을 찾을 수 없습니다.',
  NOT_PENDING: '이미 처리된 요청입니다. 화면을 새로 고쳐 주세요.',
  PRODUCT_NOT_APPROVED:
    '공급자 상품 등록 승인이 아직 끝나지 않았습니다(Neture 운영자가 먼저 승인).',
  SERVICE_NOT_REQUESTED: '공급자가 화장품 매장 공급을 신청하지 않은 상품입니다.',
  INVALID_INPUT: '입력 값을 확인해 주세요.',
  ORDER_LIST_FAILED: '주문을 불러오지 못했습니다.',
};
