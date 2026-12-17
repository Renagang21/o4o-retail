import { z } from 'zod';

/*
 * 공급자·매장·크리에이터 협력 (약국 O4O 계승, IR 6장 이후).
 * - 판매 매장 모집: 공급자가 공급 상품의 취급 매장을 모집 → 매장 경영자가 신청 → 공급자가 승인·반려·종료.
 * - 매장 참여형 상품 런칭: 결제·주문이 아닌 '참여 의사' 등록. 입금·환불은 운영자가 오프라인 확인 후 기록하고,
 *   성공·실패도 운영자가 기록한다(자동 판정 없음). 공동구매는 약국에서 폐지되어 만들지 않는다.
 * - 크리에이터 캠페인: 공급자가 홍보 캠페인을 열고, 크리에이터(프로필을 만든 누구나)가 지원·납품한다.
 *   보상은 글로만 적고 O4O 는 돈을 중개하지 않는다. 연락처는 받지 않는다.
 */

const text = (max: number) => z.string().trim().max(max);
const won = z.number().int().min(0).max(1_000_000_000);

// ── 판매 매장 모집 ───────────────────────────────

export const recruitmentStatuses = ['recruiting', 'closed'] as const;
export type RecruitmentStatus = (typeof recruitmentStatuses)[number];
export const applicationStatuses = ['pending', 'approved', 'rejected', 'cancelled', 'terminated'] as const;
export type ApplicationStatus = (typeof applicationStatuses)[number];

export const saveRecruitmentInput = z.object({
  /** 공급자의 공급 상품(supplier_offers)에 있는 상품 */
  productId: z.uuid(),
  title: text(120).min(1),
  description: text(2000).default(''),
  /** 매장 공급가(원) */
  supplyPriceWon: won.min(1),
  /** 권장 소비자가(원). 승인 시 매장 취급상품 판매가가 비어 있으면 이 값으로 둔다 */
  consumerPriceWon: won.optional(),
  conditions: text(1000).default(''),
});
export type SaveRecruitmentInput = z.infer<typeof saveRecruitmentInput>;

export const applyRecruitmentInput = z.object({ message: text(500).default('') });
export const decideApplicationInput = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('approve') }),
  z.object({ decision: z.literal('reject'), reason: text(300).min(2) }),
  z.object({ decision: z.literal('terminate'), reason: text(300).min(2) }),
]);
export type DecideApplicationInput = z.infer<typeof decideApplicationInput>;

// ── 매장 참여형 상품 런칭 ──────────────────────────────

/** draft → submitted(운영자 검토) → recruiting → development(런칭 확정 기록) | closed(미달·중단) */
export const fundingStatuses = ['draft', 'submitted', 'recruiting', 'development', 'closed'] as const;
export type FundingStatus = (typeof fundingStatuses)[number];
export const FUNDING_NOTICE =
  '상품 런칭 참여는 결제가 아니라 참여 의사 등록입니다. 참여금액은 안내된 계좌로 직접 입금하며, 입금·환불은 운영자가 확인해 기록합니다. 런칭 확정 여부도 운영자가 확인해 알립니다.';

export const saveFundingInput = z
  .object({
    expectedVersion: z.number().int().min(1).optional(),
    title: text(120).min(1),
    summary: text(300).default(''),
    description: text(5000).default(''),
    productId: z.uuid().optional(),
    targetAmountWon: won.min(1),
    minPledgeWon: won.min(1),
    maxParticipants: z.number().int().min(1).max(10_000),
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    rewardText: text(1000).default(''),
  })
  .refine((v) => v.endsOn >= v.startsOn, { message: '종료일은 시작일 이후여야 합니다', path: ['endsOn'] });
export type SaveFundingInput = z.infer<typeof saveFundingInput>;

export const joinFundingInput = z.object({
  pledgeWon: won.min(1),
  /** 안내문(FUNDING_NOTICE)을 읽고 동의함 */
  agreed: z.literal(true),
});

export const reviewFundingInput = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('open') }),
  z.object({ decision: z.literal('return'), note: text(500).min(2) }),
  z.object({ decision: z.literal('met'), note: text(500).default('') }),
  z.object({ decision: z.literal('not_met'), note: text(500).min(2) }),
  z.object({ decision: z.literal('stop'), note: text(500).min(2) }),
]);

/** 상품 런칭 참여금액 입금 계좌 (공급자 지정 → 운영자 검토). 계좌번호는 숫자·하이픈만 */
export const fundingAccountInput = z.object({
  bankName: text(40).min(2),
  accountNumber: z.string().trim().regex(/^[0-9][0-9-]{5,28}[0-9]$/, '계좌번호는 숫자와 하이픈만 씁니다'),
  accountHolder: text(60).min(1),
  payeeName: text(80).min(1),
  payeeBizNo: z.string().trim().regex(/^\d{3}-?\d{2}-?\d{5}$/, '사업자등록번호 10자리').optional(),
  payeeRelation: text(200).default(''),
  changeReason: text(300).default(''),
});
export type FundingAccountInput = z.infer<typeof fundingAccountInput>;
export const reviewFundingAccountInput = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('approve'), note: text(300).default('') }),
  z.object({ decision: z.literal('reject'), note: text(300).min(2) }),
]);

export const fundingEntryKinds = ['deposit', 'refund'] as const;
export const recordFundingEntryInput = z.object({
  participantId: z.uuid(),
  kind: z.enum(fundingEntryKinds),
  amountWon: won.min(1),
  note: text(300).default(''),
  /** 같은 기록의 재전송 방지 */
  requestId: z.uuid(),
});

// ── 크리에이터 캠페인 ────────────────────────────

const httpsUrl = z.url({ protocol: /^https$/ }).max(500);
export const creatorChannelKinds = ['instagram', 'youtube', 'blog', 'tiktok', 'other'] as const;

export const creatorProfileInput = z.object({
  displayName: text(40).min(1),
  bio: text(500).default(''),
  channels: z
    .array(z.object({ kind: z.enum(creatorChannelKinds), url: httpsUrl }))
    .min(1)
    .max(10),
  workLinks: z.array(httpsUrl).min(1).max(10),
  /** 스스로 적은 활동 지표(확인되지 않은 값) */
  selfMetrics: text(300).default(''),
  /** 처음 등록할 때 크리에이터 사업 참여 약관에 동의한 판 ID. 약관이 게시돼 있으면 필수 */
  policyDocumentIds: z.array(z.uuid()).max(5).optional(),
});
export type CreatorProfileInput = z.infer<typeof creatorProfileInput>;

export const campaignTypes = ['post', 'ugc'] as const;
export const campaignFulfillments = ['shipping', 'visit', 'none'] as const;
export const campaignStatuses = ['draft', 'open', 'closed'] as const;
export type CampaignStatus = (typeof campaignStatuses)[number];
export const participationStatuses = [
  'applied',
  'selected',
  'rejected',
  'withdrawn',
  'delivered',
  'revision_requested',
  'accepted',
] as const;
export type ParticipationStatus = (typeof participationStatuses)[number];

/** 크리에이터(사업체 없는 개인)에게 가는 캠페인 소식 */
export const creatorNoticeKinds = ['campaign.selected', 'campaign.rejected', 'campaign.revision', 'campaign.accepted', 'campaign.message', 'campaign.due_soon'] as const;
export type CreatorNoticeKind = (typeof creatorNoticeKinds)[number];
export const creatorNoticeKindLabel: Record<CreatorNoticeKind, string> = {
  'campaign.selected': '선정',
  'campaign.rejected': '미선정',
  'campaign.revision': '수정 요청',
  'campaign.accepted': '결과물 채택',
  'campaign.message': '공급자 메시지',
  'campaign.due_soon': '제출 마감 하루 전',
};

export const CAMPAIGN_NOTICE =
  '협찬·광고를 받은 게시물에는 "광고", "협찬" 등 경제적 이해관계를 밝혀야 합니다(표시·광고법, 추천·보증 심사지침). 건강·효능 표현은 관련 법령을 지켜야 합니다. 보상·이용 조건은 공급자와 크리에이터가 직접 정하며 O4O Retail 은 대금을 중개하지 않습니다.';

export const saveCampaignInput = z.object({
  expectedVersion: z.number().int().min(1).optional(),
  title: text(120).min(1),
  type: z.enum(campaignTypes),
  productId: z.uuid().optional(),
  description: text(3000).default(''),
  deliverable: text(500).min(1),
  headcount: z.number().int().min(1).max(100),
  recruitDays: z.number().int().min(1).max(30).default(7),
  deliveryDays: z.number().int().min(1).max(60),
  fulfillment: z.enum(campaignFulfillments),
  rewardText: text(500).min(1),
  /** 결과물 이용 범위 등 조건 (자유 기술) */
  conditions: text(1000).default(''),
});
export type SaveCampaignInput = z.infer<typeof saveCampaignInput>;

export const applyCampaignInput = z.object({ message: text(500).default('') });
export const decideParticipationInput = z.object({ decision: z.enum(['select', 'reject']) });
export const deliverInput = z.object({ links: z.array(httpsUrl).min(1).max(10), note: text(500).default('') });
export const reviewDeliveryInput = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('accept') }),
  z.object({ decision: z.literal('revision'), note: text(500).min(2) }),
]);
export const campaignMessageInput = z.object({ body: text(1000).min(1) });
/** 채택된 결과물을 공급자 콘텐츠(초안)로 가져오기 */
export const importDeliveryInput = z.object({ requestId: z.uuid(), rightsConfirmed: z.literal(true) });
