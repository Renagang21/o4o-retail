import { z } from 'zod';

/*
 * 협동조합 실운영 (대표자 결정 2026-12-09, 약국 협동조합·공급 제안 설계 참조).
 * - 조합 소개·업종·지역·가입기준·운영 규칙·제공 기능은 각 조합이 정한다.
 * - 가입은 매장 단위. 신청 때 동의한 가입기준 판(version)을 남기고, 기준이 바뀌면 다시 동의해야 승인된다.
 * - 회비·공동사업 대금은 O4O 밖에서 조합이 처리한다(받거나 정산하지 않는다).
 * - 조합 공급 조건: 공급자가 여러 조합에 한 번에 제안 → 조합마다 따로 승인·반려 → 활성 회원 매장의 발주에 적용.
 *   발주 대금은 O4O 밖에서 주고받는다.
 */

const text = (max: number) => z.string().trim().max(max);
const won = z.number().int().min(0).max(100_000_000);
const limitQty = z.number().int().min(1).max(1_000_000);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

export const supplyProposalKinds = ['regular', 'event'] as const;
export type SupplyProposalKind = (typeof supplyProposalKinds)[number];
export const supplyProposalKindLabel: Record<SupplyProposalKind, string> = { regular: '상시 조합가', event: '이벤트 공급' };

/**
 * 협업체 유형: 협동조합·상인회·세미프랜차이즈 등은 모두 같은 '협업체(cooperative)' 사업체로 운영하고
 * 유형은 표시·검색용 설정이다. 새 유형이 생겨도 권한·업무 도구(MCP)·OAuth 범위는 그대로다.
 */
export const collabTypes = ['cooperative', 'merchant_association', 'semi_franchise', 'other'] as const;
export type CollabType = (typeof collabTypes)[number];
export const collabTypeLabel: Record<CollabType, string> = {
  cooperative: '협동조합',
  merchant_association: '상인회',
  semi_franchise: '세미프랜차이즈',
  other: '기타 협업체',
};

export const coopIndustries = ['food', 'beauty', 'health', 'fashion', 'living', 'agri', 'local', 'pet', 'kids', 'etc'] as const;
export type CoopIndustry = (typeof coopIndustries)[number];
export const coopIndustryLabel: Record<CoopIndustry, string> = {
  food: '식품·음료',
  beauty: '화장품·미용',
  health: '건강·의료용품',
  fashion: '패션·잡화',
  living: '생활·주방',
  agri: '농수산·특산품',
  local: '지역 상점가',
  pet: '반려동물',
  kids: '유아·아동',
  etc: '기타',
};

export const koreanRegions = [
  '서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종',
  '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주', '전국',
] as const;
export type KoreanRegion = (typeof koreanRegions)[number];

/**
 * 협업체가 켜고 끄는 제공 기능(대표자 결정 2026-12-11, 8-1). 판정은 서버 http/coop-access.ts 한 곳.
 * - notices·materials: 끄면 회원 매장 화면과 협업체 메뉴에서 숨긴다(이미 쓴 글·자료는 지우지 않는다).
 * - community: 끄면 조합 포럼을 닫는다.
 * - supply: 끄면 새 공급 제안을 받지 않는다. 이미 승인된 조건은 끝날 때까지 유지한다.
 * 예전에 있던 activities(구현 없음)·recruitments(공급자 기능이라 가리킬 대상 없음)는 뺐다.
 * 저장된 설정에 남은 옛 키는 읽을 때 무시한다(입력은 zod 가 걸러 낸다).
 */
export const coopFeatureKeys = ['notices', 'materials', 'community', 'supply'] as const;
export type CoopFeatureKey = (typeof coopFeatureKeys)[number];
export const coopFeatureLabel: Record<CoopFeatureKey, string> = {
  notices: '공지',
  materials: '자료 공유',
  community: '협업체 전용 커뮤니티',
  supply: '협업체 공급 조건(공급자 제안 받기)',
};
export type CoopFeatures = Record<CoopFeatureKey, boolean>;
export const defaultCoopFeatures: CoopFeatures = { notices: true, materials: true, community: true, supply: true };
/** 저장된 설정(옛 키 포함 가능)을 지금 키로 읽는다. 없는 키는 켜짐 */
export const readCoopFeatures = (stored: Partial<Record<string, unknown>> | null | undefined): CoopFeatures =>
  Object.fromEntries(coopFeatureKeys.map((k) => [k, stored?.[k] !== false])) as CoopFeatures;

export const coopSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, '영문 소문자·숫자·하이픈 3~40자');

export const coopProfileInput = z.object({
  /** 처음 한 번 정하고 바꾸지 않는다(공개 주소) */
  slug: coopSlug.optional(),
  /** 협업체 유형(표시·검색용). 비우면 협동조합 */
  collabType: z.enum(collabTypes).default('cooperative'),
  intro: text(2000).default(''),
  industry: z.enum(coopIndustries),
  region: z.enum(koreanRegions),
  contact: text(200).default(''),
  /** 가입기준·운영 규칙: 바꾸면 판 번호가 오르고, 이후 승인은 새 판 동의가 필요하다 */
  eligibility: text(4000).default(''),
  policyText: text(8000).default(''),
  features: z.object(Object.fromEntries(coopFeatureKeys.map((k) => [k, z.boolean()])) as Record<CoopFeatureKey, z.ZodBoolean>),
  published: z.boolean(),
});
export type CoopProfileInput = z.infer<typeof coopProfileInput>;

export const coopApplicationInput = z.object({
  cooperativeOrgId: z.uuid(),
  /** 조합이 묻는 내용에 대한 답(가입 사유 등) */
  answer: text(2000).default(''),
  /** 동의한 가입기준·운영 규칙 판(조합이 소개를 등록한 경우 필수) */
  agreedVersion: z.number().int().min(1).optional(),
});

export const coopDirectoryQuery = z.object({
  q: text(60).optional(),
  industry: z.enum(coopIndustries).optional(),
  collabType: z.enum(collabTypes).optional(),
  region: z.enum(koreanRegions).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  size: z.coerce.number().int().min(5).max(50).default(20),
  /** supply: 공급 조건 제안을 받는 조합만 */
  purpose: z.enum(['join', 'supply']).default('join'),
});
export type CoopDirectoryQuery = z.infer<typeof coopDirectoryQuery>;

// ── 조합 공급 조건 제안 ──

export const supplyProposalStatuses = ['pending', 'approved', 'rejected', 'withdrawn', 'ended'] as const;
export type SupplyProposalStatus = (typeof supplyProposalStatuses)[number];
export const supplyProposalStatusLabel: Record<SupplyProposalStatus, string> = {
  pending: '검토 대기',
  approved: '적용 중',
  rejected: '반려',
  withdrawn: '철회',
  ended: '종료',
};

export const supplyTerms = z.object({
  /** 최소 주문 금액(원). 없으면 0 */
  minOrderWon: won.default(0),
  /** 배송비(원) */
  shippingFeeWon: won.default(0),
  /** 이 금액 이상이면 배송비 없음. 없으면 비움 */
  freeShippingOverWon: won.nullable().default(null),
});
export type SupplyTerms = z.infer<typeof supplyTerms>;

export const supplyProposalBulkInput = z
  .object({
    /** 재시도해도 한 번만 등록되도록 화면이 만든 값 */
    requestKey: z.uuid(),
    /** 상품별 공급가(모든 조합 공통). 이벤트면 수량 한도(발주 접수 기준, 비우면 한도 없음)를 줄 수 있다 */
    items: z
      .array(
        z.object({
          offerId: z.uuid(),
          unitPriceWon: won.min(1),
          totalLimit: limitQty.nullable().optional(),
          perStoreLimit: limitQty.nullable().optional(),
          perOrderLimit: limitQty.nullable().optional(),
        }),
      )
      .min(1)
      .max(200),
    /** 기간 한정 이벤트 공급(약국 이벤트 공급 설계 참조). 없으면 상시 조합 공급가 */
    event: z.object({ startsOn: isoDate, endsOn: isoDate }).refine((e) => e.endsOn >= e.startsOn, { message: '끝나는 날이 시작일보다 빠릅니다.', path: ['endsOn'] }).optional(),
    /** 공통 공급 조건 */
    terms: supplyTerms,
    note: text(1000).default(''),
    cooperatives: z
      .array(
        z.object({
          cooperativeOrgId: z.uuid(),
          /** 이 조합만 다르게 줄 조건·상품별 가격(없으면 공통) */
          terms: supplyTerms.optional(),
          prices: z.record(z.uuid(), won.min(1)).optional(),
        }),
      )
      .min(1)
      .max(200),
  })
  .refine((v) => new Set(v.items.map((i) => i.offerId)).size === v.items.length, { message: '같은 상품이 두 번 있습니다.' })
  .refine((v) => v.event || v.items.every((i) => i.totalLimit == null && i.perStoreLimit == null && i.perOrderLimit == null), {
    message: '수량 한도는 이벤트 공급에서만 정할 수 있습니다.',
    path: ['items'],
  })
  .refine((v) => new Set(v.cooperatives.map((c) => c.cooperativeOrgId)).size === v.cooperatives.length, { message: '같은 조합이 두 번 있습니다.' });
export type SupplyProposalBulkInput = z.infer<typeof supplyProposalBulkInput>;

export const proposalDecisionInput = z.object({ note: text(500).optional() });

// ── 협업체 자체 발주 집계(자기 조건으로 들어온 회원 매장 발주만. 다른 협업체·연합 집계 없음) ──

export const coopOrderSummaryBy = ['product', 'store', 'supplier'] as const;
export type CoopOrderSummaryBy = (typeof coopOrderSummaryBy)[number];
export const coopOrderSummaryQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  by: z.enum(coopOrderSummaryBy).default('product'),
});
export type CoopOrderSummaryQuery = z.infer<typeof coopOrderSummaryQuery>;
