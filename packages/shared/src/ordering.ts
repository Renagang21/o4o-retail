import { productCategories } from './products.js';
import { z } from 'zod';
import type { OrderStatus } from './index.js';

/*
 * 매장 → 공급자 발주 (B2B). 약국 O4O 의 공급 상품 → 발주 작업대 → 주문 → 공급자 처리 흐름을 계승하되,
 * 대금 결제·정산은 O4O 밖에서 한다(상품 런칭·캠페인과 같은 원칙). 실제 발주 확정은 사람이 화면에서 한다.
 */

export const orderStatusLabel: Record<OrderStatus, string> = {
  draft: '작성 중',
  submitted: '보냄(공급자 확인 전)',
  accepted: '공급자 접수',
  shipped: '출고',
  delivered: '배송 완료',
  rejected: '공급자 거절',
  cancelled: '취소',
};

/** 재고 표시: 매장에는 숫자 대신 상태만 보인다(약국과 같음) */
export const stockStates = ['in_stock', 'low', 'out', 'untracked'] as const;
export type StockState = (typeof stockStates)[number];
export const STOCK_LOW_THRESHOLD = 10;
/** threshold: 공급자가 정한 ‘재고 적음’ 기준(없으면 10) */
export const stockState = (stock: number | null | undefined, threshold?: number | null): StockState =>
  stock === null || stock === undefined ? 'untracked' : stock <= 0 ? 'out' : stock <= (threshold ?? STOCK_LOW_THRESHOLD) ? 'low' : 'in_stock';
/** 공급자 설정. 보낸 값만 바꾼다. 발주 조건은 매장에 보여 주는 안내일 뿐 대금은 다루지 않는다 */
export const supplierSettingsInput = z.object({
  lowStockThreshold: z.number().int().min(1).max(100000).nullable().optional(),
  /** 최소 주문 금액(원, 공급가 합계 기준). 못 미쳐도 보낼 수는 있고 안내만 한다 */
  minOrderWon: z.number().int().min(1).max(100_000_000).nullable().optional(),
  /** 발주 안내(마감 시각·배송 요일 등) */
  orderNote: z.string().trim().max(300).nullable().optional(),
});
export const stockStateLabel: Record<StockState, string> = {
  in_stock: '재고 있음',
  low: '재고 적음',
  out: '품절',
  untracked: '재고 미표시',
};

export const supplyOfferQuery = z.object({
  q: z.string().trim().max(100).optional(),
  supplierOrgId: z.uuid().optional(),
  category: z.enum(productCategories).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  /** 앞에서 건너뛸 수(다음 쪽) */
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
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
/**
 * 보내기. expected 는 경영자가 화면에서 본 품목·수량이다.
 * 그 사이 다른 사람이 초안을 고쳤으면 보내지 않는다(CART_CHANGED).
 */
export const submitOrderInput = z.object({
  supplierOrgId: z.uuid().optional(),
  /** 조합 공급 조건으로 보낼 때 그 협동조합(회원 매장만). 비우면 일반 공급가 */
  cooperativeOrgId: z.uuid().nullable().optional(),
  /** 그 조합의 어느 조건인지(상시 조합가 또는 이벤트). 비우면 상시 조합가 */
  supplyProposalId: z.uuid().nullable().optional(),
  expected: z
    .array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(100000) }))
    .max(200)
    .optional(),
});
export type SubmitOrderInput = z.infer<typeof submitOrderInput>;

export const cancelOrderInput = z.object({ reason: reason.optional() });

/** 목록 쪽 나눔: before(앞 쪽 마지막 행의 시각)보다 이전 것을 limit 개 */
const pageQuery = {
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
};

export const supplierOrderQuery = z.object({
  status: z.enum(['submitted', 'accepted', 'shipped', 'delivered', 'rejected', 'cancelled']).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  ...pageQuery,
});

/** 매장 발주 목록: 상태(초안 포함)·기간(만든 날 기준)·쪽 나눔 */
export const storeOrderQuery = z.object({
  status: z.enum(['draft', 'submitted', 'accepted', 'shipped', 'delivered', 'rejected', 'cancelled']).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  ...pageQuery,
});
export type StoreOrderQuery = z.input<typeof storeOrderQuery>;
export type SupplierOrderQuery = z.input<typeof supplierOrderQuery>;

export const supplierOrderActions = ['accept', 'reject', 'ship', 'deliver', 'cancel'] as const;
export const supplierOrderActionInput = z.discriminatedUnion('action', [
  /** 접수는 발주 그대로만 받는다(일부 수량 접수는 2026-12-09 제거: 예전 화면이 보낸 adjust 는 400 으로 거절) */
  z.strictObject({ action: z.literal('accept') }),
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

/**
 * 받은 발주 여러 건을 한 번에 접수·출고·배송 완료. 출고는 택배사 공통, 송장 번호는 건마다.
 * 건마다 따로 처리하고 결과를 돌려준다(한 건 실패가 나머지를 막지 않음).
 */
export const SUPPLIER_BULK_MAX = 50;
export const supplierOrderBulkInput = z.object({
  action: z.enum(['accept', 'ship', 'deliver']),
  carrier: z.string().trim().min(1).max(60).optional(),
  items: z
    .array(z.object({ orderId: z.uuid(), trackingNumber: z.string().trim().max(60).optional() }))
    .min(1)
    .max(SUPPLIER_BULK_MAX),
});
export type SupplierOrderBulkInput = z.infer<typeof supplierOrderBulkInput>;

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
  'message.received',
  'billing.renewal',
  'billing.price_change',
  'billing.refund',
  'billing.failed',
  'billing.expired',
  'contract.termination',
  'deadline.soon',
  'campaign.applied',
  'campaign.delivered',
  'campaign.message',
  'org.status',
  'org.owner_changed',
  'funding.reviewed',
  'funding.joined',
  'product.reviewed',
  'supply.proposed',
  'supply.decided',
  'review.needs_changes',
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
  'cooperative.applied': '협업체 참여 신청',
  'cooperative.decided': '협업체 참여 결과',
  'cooperative.notice': '협업체 공지',
  'inquiry.answered': '문의 답변',
  'consult.requested': '매장 직원 호출',
  'message.received': '고객 문의',
  'deadline.soon': '마감 하루 전',
  'campaign.applied': '캠페인 참여 신청',
  'campaign.delivered': '캠페인 결과물 제출',
  'campaign.message': '캠페인 메시지',
  'org.status': '사업 참여 상태',
  'org.owner_changed': '경영자 변경',
  'funding.reviewed': '상품 런칭 검토 결과',
  'funding.joined': '상품 런칭 참여',
  'product.reviewed': '상품 검수 결과',
  'review.needs_changes': '운영자 보완 요청',
  'supply.proposed': '조합 공급 조건 제안',
  'supply.decided': '조합 공급 조건 결과',
  'billing.renewal': '자동결제 예정',
  'billing.price_change': '이용료 변경',
  'billing.refund': '이용료 환불',
  'billing.failed': '자동결제 실패',
  'billing.expired': '구독 만료',
  'contract.termination': '계약 해지',
};

/**
 * 외부 AI(MCP) 결과에 넣는 알림 종류(허용 목록). 결제·구독·계약·상품 런칭·캠페인·사업체 상태 알림은
 * 외부 AI 안에서 다루지 않는다(OpenAI 플러그인 지침: 앱 밖 결제·구독 유도 금지). 새 종류는 기본으로 빠진다.
 */
export const aiNotificationKinds: readonly NotificationKind[] = [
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
  'product.reviewed',
  'supply.proposed',
  'supply.decided',
  'review.needs_changes',
  'message.received',
];

/** 메일로도 알리는 알림 종류. 직원 호출은 매장 화면에서 바로 봐야 해 메일로 보내지 않는다 */
export const mailedNotificationKinds: readonly NotificationKind[] = notificationKinds.filter((k) => k !== 'consult.requested');
/** 법적 고지 성격의 알림. 메일 수신을 꺼도, 이메일 인증 전이어도 등록한 주소로 보낸다 */
export const requiredNoticeKinds: readonly NotificationKind[] = [
  'billing.renewal',
  'billing.price_change',
  'billing.refund',
  'billing.failed',
  'billing.expired',
  'contract.termination',
  // 사업 참여 승인·거절·이용 제한, 경영자 변경: 회원의 권리·의무에 중대한 영향을 주는 개별 통지(이용약관 제6조)
  'org.status',
  'org.owner_changed',
];

/** 메일 수신 설정 */
export const mailSettingsInput = z.object({ notifyEmail: z.boolean() });

/** 내 알림(사업체 범위 밖, 본인에게): 구성원 승인·해제·역할 변경, 매장이 내 문의에 답함, 사업 참여 반려(닫힌 사업체 알림은 볼 수 없어서) */
export const userNoticeKinds = ['member.approved', 'member.revoked', 'member.role', 'community.forum_request', 'store_message.replied', 'org.rejected'] as const;
export type UserNoticeKind = (typeof userNoticeKinds)[number];
export const userNoticeKindLabel: Record<UserNoticeKind, string> = {
  'member.approved': '구성원 승인',
  'member.revoked': '구성원 권한 해제',
  'member.role': '역할 변경',
  'community.forum_request': '포럼 개설 신청',
  'store_message.replied': '매장 답변',
  'org.rejected': '사업 참여 반려',
};

/** My Home 개인 설정(서버 저장). 공간 키: `org:<사업체 id>` · `space:<공동 공간>` */
export const homePlaceKey = z.string().regex(/^(org:[0-9a-f-]{36}|space:[a-z]{2,20})$/);
export const HOME_PIN_LIMIT = 12;
export const HOME_RECENT_LIMIT = 8;
export const homePrefsInput = z
  .object({
    /** 즐겨찾기 하나 켜기·끄기(다른 기기에서 동시에 바꿔도 서로 덮어쓰지 않는다) */
    pin: homePlaceKey.optional(),
    unpin: homePlaceKey.optional(),
    /** 이동 한 번을 최근 목록 맨 앞에 */
    visit: homePlaceKey.optional(),
  })
  .refine((v) => v.pin !== undefined || v.unpin !== undefined || v.visit !== undefined, '바꿀 값이 없습니다.');
