import { productCategories, taxTypes } from './products.js';
import { z } from 'zod';
import { gtin } from './products.js';

export * from './products.js';
export * from './product-policy.js';
export * from './ledger.js';
export * from './content.js';
export * from './content-templates.js';
export * from './site.js';
export * from './cooperation.js';
export * from './legal.js';
export * from './pc.js';
export * from './ai.js';
export * from './ordering.js';
export * from './support.js';
export * from './channels.js';
export * from './activity.js';
export * from './spaces.js';
export * from './coop.js';
export * from './community.js';
export * from './mcp.js';
export * from './admin-work.js';
export * from './onboarding.js';

/**
 * API 계약: 서버(apps/api)와 화면(apps/web)이 함께 쓰는 입력 스키마와 상태 값.
 * 업무 규칙은 서버에서 다시 검증한다. 이 파일은 형식 계약만 담는다.
 */

export const orgKinds = ['store', 'supplier', 'cooperative'] as const;
export type OrgKind = (typeof orgKinds)[number];

/** 사업 참여 상태. 구독 상태와 별개다 (ADR-0001 2장). */
export const orgStatuses = ['pending', 'active', 'suspended', 'closed'] as const;
export type OrgStatus = (typeof orgStatuses)[number];

export const memberRoles = ['owner', 'manager', 'staff'] as const;
export type MemberRole = (typeof memberRoles)[number];

/** 사업체 종류·역할 이름(화면·메일·AI 안내 공통). 협동조합·상인회 등은 모두 '협업체'(coop.ts 협업체 유형) */
export const orgKindLabel: Record<OrgKind, string> = { store: '매장', supplier: '공급자', cooperative: '협업체' };
export const memberRoleLabel: Record<MemberRole, string> = { owner: '경영자', manager: '관리자', staff: '직원' };

/** 직원은 초대 → 수락(pending_approval) → 경영자 최종 승인(active) 순서로만 접근권을 얻는다. */
export const memberStatuses = ['pending_approval', 'active', 'revoked'] as const;
export type MemberStatus = (typeof memberStatuses)[number];

export const invitationStatuses = ['pending', 'accepted', 'revoked'] as const;
export type InvitationStatus = (typeof invitationStatuses)[number];

export const cooperativeMembershipStatuses = ['applied', 'approved', 'rejected', 'left', 'removed'] as const;
export type CooperativeMembershipStatus = (typeof cooperativeMembershipStatuses)[number];

/** 공통 상품 DB. 매장·공급자가 등록한 상품은 관리자 검수 전까지 unverified. */
export const productStatuses = ['unverified', 'verified', 'rejected'] as const;
export type ProductStatus = (typeof productStatuses)[number];

/**
 * 발주 상태. 초안(draft)은 매장 안에서만 보이고, 보내면(submitted) 공급자가 받는다.
 * 공급자 접수(accepted) → 출고(shipped) → 받음(delivered). 접수 전 거절(rejected)·취소(cancelled).
 * 대금은 O4O 밖에서 당사자끼리 주고받는다(O4O 는 돈을 받거나 옮기지 않음).
 */
export const orderStatuses = ['draft', 'submitted', 'accepted', 'shipped', 'delivered', 'rejected', 'cancelled'] as const;
export type OrderStatus = (typeof orderStatuses)[number];

const name = z.string().trim().min(1).max(120);
/** 상품 등록 바코드는 표준 GTIN 으로 정규화해 저장한다 (엑셀 대조와 같은 기준). */
const barcode = gtin;

/** 사업체 정보. 비우면 null. 사업자등록번호는 숫자 10자리(하이픈 허용) */
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
export const orgProfileInput = z.object({
  bizNo: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v.replace(/[-\s]/g, '') : null))
    .refine((v) => v === null || /^\d{10}$/.test(v), '사업자등록번호는 숫자 10자리입니다.'),
  ceoName: optText(50),
  phone: optText(30),
  address: optText(200),
  businessHours: optText(200),
});
export type OrgProfileInput = z.infer<typeof orgProfileInput>;
export const updateOrgProfileInput = orgProfileInput.partial().extend({ name: name.optional() });
export type UpdateOrgProfileInput = z.infer<typeof updateOrgProfileInput>;
export const changeMemberRoleInput = z.object({ role: z.enum(['manager', 'staff']) });

export const createOrganizationInput = z.object({
  kind: z.enum(orgKinds),
  name,
  profile: orgProfileInput.partial().optional(),
  /** 그 유형의 사업 참여 약관(시행 중·예정)에 동의한 판 ID. 약관이 게시돼 있으면 필수 */
  policyDocumentIds: z.array(z.uuid()).max(5).optional(),
});
export type CreateOrganizationInput = z.infer<typeof createOrganizationInput>;

export const inviteMemberInput = z.object({
  email: z.email().max(254),
  role: z.enum(['manager', 'staff']),
});
export type InviteMemberInput = z.infer<typeof inviteMemberInput>;

export const acceptInvitationInput = z.object({
  token: z.string().min(20).max(200),
});
export type AcceptInvitationInput = z.infer<typeof acceptInvitationInput>;


export const createProductInput = z.object({
  name,
  barcode: barcode.optional(),
  brand: z.string().trim().max(120).optional(),
});
export type CreateProductInput = z.infer<typeof createProductInput>;

export const reviewProductInput = z
  .object({
    decision: z.enum(['verified', 'rejected']),
    /** 반려 사유(신청한 사업체에 알린다). 반려 때는 필수 */
    reason: z.string().trim().max(300).optional(),
  })
  .refine((v) => v.decision !== 'rejected' || (v.reason?.length ?? 0) >= 2, { message: '반려 사유를 2자 이상 적어 주세요.', path: ['reason'] });
/** 사업 참여 승인·반려·정지·재개·즉시 해지. 반려·즉시 해지는 사유 필수(D6), 정지는 사유를 남길 수 있다 */
export const orgDecisions = ['approve', 'reject', 'suspend', 'reactivate', 'close'] as const;
export const orgDecisionInput = z.object({ reason: z.string().trim().max(500).optional() });
/** 처리 업무 표시: 확인 시작·내려놓기·보류(사유)·보완 요청(사유, 신청자 알림) */
export const adminTaskMarkInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('claim') }),
  z.object({ action: z.literal('release') }),
  z.object({ action: z.literal('hold'), reason: z.string().trim().min(2).max(500) }),
  z.object({ action: z.literal('needs_changes'), reason: z.string().trim().min(2).max(500) }),
]);
export type AdminTaskMarkInput = z.infer<typeof adminTaskMarkInput>;
/** 신청자가 보완을 마쳤다고 알림 */
/** 보완 응답. 사업 참여 신청이면 고친 사업체 정보(보낸 칸만)를 함께 받는다(승인 전에는 사업체 정보 화면을 쓸 수 없어서) */
export const reviewResubmitInput = z.object({ note: z.string().trim().min(2).max(500), profile: updateOrgProfileInput.omit({ businessHours: true }).optional() });
export type ReviewProductInput = z.infer<typeof reviewProductInput>;
/** 운영자 공통 상품 고치기(보낸 칸만). 바코드는 체크숫자 검사 후 저장 */
export const adminEditProductInput = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    brand: z.string().trim().max(100).nullable().optional(),
    barcode: z.string().trim().max(14).nullable().optional(),
    category: z.enum(productCategories).nullable().optional(),
    spec: z.string().trim().max(60).nullable().optional(),
    taxType: z.enum(taxTypes).nullable().optional(),
    reason: z.string().trim().min(2).max(300),
  })
  .refine((v) => [v.name, v.brand, v.barcode, v.category, v.spec, v.taxType].some((x) => x !== undefined), { message: '고칠 항목이 없습니다.' });
export type AdminEditProductInput = z.infer<typeof adminEditProductInput>;

/**
 * 공통 상품 정보 정정 요청(매장·공급자 → 운영자 검토). 바꾸자는 칸만 보낸다(빈 문자열 = 비우기).
 * 운영자가 반영하면 운영자 고치기와 같은 경로(바코드 검사·감사 기록)로 바뀐다.
 */
export const productCorrectionFields = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    brand: z.string().trim().max(100).optional(),
    barcode: z.string().trim().max(14).optional(),
    category: z.enum(productCategories).optional(),
    spec: z.string().trim().max(60).optional(),
    taxType: z.enum(taxTypes).optional(),
  })
  .strict();
export type ProductCorrectionFields = z.infer<typeof productCorrectionFields>;
export const productCorrectionInput = z.object({
  fields: productCorrectionFields.refine((v) => Object.values(v).some((x) => x !== undefined), { message: '바꿀 항목을 하나 이상 적어 주세요.' }),
  /** 왜 틀렸는지(포장 사진에 적힌 규격 등) */
  note: z.string().trim().min(2).max(500),
});
export type ProductCorrectionInput = z.infer<typeof productCorrectionInput>;
export const resolveProductCorrectionInput = z.object({
  decision: z.enum(['apply', 'reject']),
  /** 반영 때는 실제로 반영할 칸(요청 그대로가 아니어도 됨), 없으면 요청 그대로 */
  fields: productCorrectionFields.optional(),
  /** 요청한 사업체에 보이는 답변. 반려 때는 필수 */
  resolution: z.string().trim().max(300).optional(),
});
export type ResolveProductCorrectionInput = z.infer<typeof resolveProductCorrectionInput>;

export const createListingInput = z.object({
  productId: z.uuid(),
  /** 매장 판매가(원). 매장 경영자료이며 공통 상품 DB로 공유하지 않는다. */
  priceWon: z.number().int().min(0).max(100_000_000).optional(),
});
export type CreateListingInput = z.infer<typeof createListingInput>;
/** 취급상품 판매가 고치기(null = 비우기) */
export const updateListingInput = z.object({
  priceWon: z.number().int().min(0).max(100_000_000).nullable(),
});
export type UpdateListingInput = z.infer<typeof updateListingInput>;

export const createOrderDraftInput = z.object({
  /** 같은 요청의 재전송을 하나의 초안으로 처리하기 위한 멱등성 키 */
  requestId: z.uuid(),
  supplierOrgId: z.uuid().optional(),
  memo: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        productId: z.uuid(),
        quantity: z.number().int().min(1).max(100_000),
      }),
    )
    .min(1)
    .max(200),
});
export type CreateOrderDraftInput = z.infer<typeof createOrderDraftInput>;

export const subscriptionStatuses = ['pending', 'active', 'past_due', 'canceled', 'expired'] as const;
export type SubscriptionStatus = (typeof subscriptionStatuses)[number];

export const paymentStatuses = ['pending', 'done', 'failed', 'canceled', 'partial_canceled', 'subsidized'] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];

/** 토스 카드 등록창 successUrl 로 돌아온 값 */
export const registerCardInput = z.object({
  authKey: z.string().min(1).max(300),
  customerKey: z.string().min(2).max(300),
  /** 정기결제(매월 자동 청구) 안내를 보고 동의했는지. 카드 등록창을 열기 전에 받는다 */
  agreeRecurring: z.literal(true, { error: '정기결제 안내에 동의해야 카드를 등록할 수 있습니다.' }),
});
export type RegisterCardInput = z.infer<typeof registerCardInput>;

export const setPriceInput = z.object({
  amountWon: z.number().int().min(0).max(10_000_000),
  /** 생략하면 즉시 적용 */
  effectiveFrom: z.iso.datetime({ offset: true }).optional(),
});
export type SetPriceInput = z.infer<typeof setPriceInput>;

const isoDate = z.iso.date();
export const createSubsidyInput = z
  .object({
    orgId: z.uuid(),
    programName: z.string().trim().min(1).max(120),
    startsOn: isoDate,
    endsOn: isoDate,
    note: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.endsOn >= v.startsOn, { message: '종료일은 시작일 이후여야 합니다', path: ['endsOn'] });
export type CreateSubsidyInput = z.infer<typeof createSubsidyInput>;
/** 지원사업 기간 고치기(사업체는 바꾸지 않는다) */
export const updateSubsidyInput = z
  .object({
    programName: z.string().trim().min(1).max(120),
    startsOn: isoDate,
    endsOn: isoDate,
    note: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.endsOn >= v.startsOn, { message: '종료일은 시작일 이후여야 합니다', path: ['endsOn'] });

/** 오류 응답 형식. 외부 AI도 같은 형식을 받아 다음 조치를 안내한다. */
export interface ApiError {
  error: {
    code: string;
    message: string;
    nextAction?: string;
    details?: unknown;
  };
}

/** 활성 사업체를 지정하는 요청 헤더 */
export const ORG_HEADER = 'x-org-id';
export * from './sales.js';

/**
 * 매장 이용 목적: 첫 사용 안내를 첫 발주 위주가 아니라 매장이 고른 목적별로 보인다(WO-O4O-RETAIL-FINAL-IMPROVEMENT-V1).
 * 고른 목적의 단계는 필수, 나머지는 선택으로 보인다.
 */
export const storePurposes = ['ordering', 'promotion', 'ledger', 'sales', 'coop', 'automation'] as const;
export type StorePurpose = (typeof storePurposes)[number];
export const storePurposeLabel: Record<StorePurpose, string> = {
  ordering: '공급자에게 발주',
  promotion: '손님 안내·홍보(QR·홈페이지·TV)',
  ledger: '매입 거래명세서 정리',
  sales: '판매·재고 분석',
  coop: '협업체(협동조합·상인회 등) 참여',
  automation: '매장 PC 반복 작업 맡기기',
};
export const storePurposesInput = z.object({ purposes: z.array(z.enum(storePurposes)).max(storePurposes.length) });
export * from './sheet-layouts.js';
export * from './permissions.js';
export * from './redirect.js';
