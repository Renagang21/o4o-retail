import { z } from 'zod';
import type { OrderStatus } from './index.js';

/*
 * 매장 → 공급자 발주 (B2B). 약국 O4O 의 공급 상품 → 발주 작업대 → 주문 → 공급자 처리 흐름을 계승하되,
 * 대금 결제·정산은 O4O 밖에서 한다(펀딩·캠페인과 같은 원칙). 실제 발주 확정은 사람이 화면에서 한다.
 */

export const orderStatusLabel: Record<OrderStatus, string> = {
  draft: '작성 중',
  submitted: '보냄(공급자 확인 전)',
  accepted: '공급자 접수',
  shipped: '출고',
  delivered: '받음',
  rejected: '공급자 거절',
  cancelled: '취소',
};

/** 재고 표시: 매장에는 숫자 대신 상태만 보인다(약국과 같음) */
export const stockStates = ['in_stock', 'low', 'out', 'untracked'] as const;
export type StockState = (typeof stockStates)[number];
export const STOCK_LOW_THRESHOLD = 10;
export const stockState = (stock: number | null | undefined): StockState =>
  stock === null || stock === undefined ? 'untracked' : stock <= 0 ? 'out' : stock <= STOCK_LOW_THRESHOLD ? 'low' : 'in_stock';
export const stockStateLabel: Record<StockState, string> = {
  in_stock: '재고 있음',
  low: '재고 적음',
  out: '품절',
  untracked: '재고 미표시',
};

export const supplyOfferQuery = z.object({
  q: z.string().trim().max(100).optional(),
  supplierOrgId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type SupplyOfferQuery = z.infer<typeof supplyOfferQuery>;

const reason = z.string().trim().min(2).max(300);
const orderItems = z
  .array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(100_000) }))
  .min(1)
  .max(200);

/** 초안 품목 바꾸기(초안일 때만) */
export const updateOrderDraftInput = z.object({
  items: orderItems,
  memo: z.string().trim().max(500).optional(),
});
export type UpdateOrderDraftInput = z.infer<typeof updateOrderDraftInput>;

/** 초안을 공급자에게 보낸다. 초안에 공급자가 없으면 여기서 정한다 */
export const submitOrderInput = z.object({
  supplierOrgId: z.uuid().optional(),
});
export type SubmitOrderInput = z.infer<typeof submitOrderInput>;

export const cancelOrderInput = z.object({ reason: reason.optional() });

export const supplierOrderQuery = z.object({
  status: z.enum(['submitted', 'accepted', 'shipped', 'delivered', 'rejected', 'cancelled']).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
export type SupplierOrderQuery = z.infer<typeof supplierOrderQuery>;

export const supplierOrderActions = ['accept', 'reject', 'ship', 'deliver', 'cancel'] as const;
export const supplierOrderActionInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('accept') }),
  z.object({ action: z.literal('reject'), reason }),
  z.object({
    action: z.literal('ship'),
    carrier: z.string().trim().min(1).max(60),
    trackingNumber: z.string().trim().max(60).optional(),
  }),
  z.object({ action: z.literal('deliver') }),
  z.object({ action: z.literal('cancel'), reason }),
]);
export type SupplierOrderActionInput = z.infer<typeof supplierOrderActionInput>;

/** 공급가·재고·판매 여부 여러 줄 수정(외부 AI 도구 포함). 공급자 코드나 상품 ID 로 찾는다 */
export const OFFER_BULK_MAX = 50;
export const updateOffersInput = z.object({
  requestId: z.uuid(),
  rows: z
    .array(
      z
        .object({
          offerId: z.uuid().optional(),
          supplierCode: z.string().trim().min(1).max(60).optional(),
          supplyPriceWon: z.number().int().min(1).max(100_000_000).optional(),
          stock: z.number().int().min(0).max(10_000_000).nullable().optional(),
          active: z.boolean().optional(),
        })
        .refine((r) => !!r.offerId !== !!r.supplierCode, { message: 'offerId 와 supplierCode 중 하나만 넣으세요' })
        .refine((r) => r.supplyPriceWon !== undefined || r.stock !== undefined || r.active !== undefined, {
          message: '바꿀 값(supplyPriceWon·stock·active)이 없습니다',
        }),
    )
    .min(1)
    .max(OFFER_BULK_MAX),
});
export type UpdateOffersInput = z.infer<typeof updateOffersInput>;

/* 알림 */
export const notificationKinds = [
  'order.submitted',
  'order.accepted',
  'order.rejected',
  'order.shipped',
  'order.delivered',
  'order.cancelled',
  'recruitment.applied',
  'recruitment.decided',
  'member.pending',
  'cooperative.applied',
  'cooperative.decided',
  'cooperative.notice',
  'inquiry.answered',
  'consult.requested',
  'billing.renewal',
  'billing.price_change',
  'billing.refund',
  'contract.termination',
] as const;
export type NotificationKind = (typeof notificationKinds)[number];

/** 알림 종류 이름 (알림 메일 제목·화면) */
export const notificationKindLabel: Record<NotificationKind, string> = {
  'order.submitted': '새 발주',
  'order.accepted': '발주 접수',
  'order.rejected': '발주 반려',
  'order.shipped': '출고',
  'order.delivered': '배송 완료',
  'order.cancelled': '발주 취소',
  'recruitment.applied': '판매 매장 신청',
  'recruitment.decided': '판매 매장 신청 결과',
  'member.pending': '구성원 승인 요청',
  'cooperative.applied': '협동조합 참여 신청',
  'cooperative.decided': '협동조합 참여 결과',
  'cooperative.notice': '협동조합 공지',
  'inquiry.answered': '문의 답변',
  'consult.requested': '매장 직원 호출',
  'billing.renewal': '자동결제 예정',
  'billing.price_change': '이용료 변경',
  'billing.refund': '이용료 환불',
  'contract.termination': '계약 해지',
};

/** 메일로도 알리는 알림 종류. 직원 호출은 매장 화면에서 바로 봐야 해 메일로 보내지 않는다 */
export const mailedNotificationKinds: readonly NotificationKind[] = notificationKinds.filter((k) => k !== 'consult.requested');
/** 법적 고지 성격의 알림. 메일 수신을 꺼도, 이메일 인증 전이어도 등록한 주소로 보낸다 */
export const requiredNoticeKinds: readonly NotificationKind[] = ['billing.renewal', 'billing.price_change', 'billing.refund', 'contract.termination'];

/** 메일 수신 설정 */
export const mailSettingsInput = z.object({ notifyEmail: z.boolean() });
