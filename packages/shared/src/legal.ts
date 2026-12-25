import { z } from 'zod';

/*
 * 약관 관리 (국내 표준약관·약관규제법 기준, 약국 O4O 정책 문서 구조 계승·보완).
 * - 약관 본문은 코드에 두지 않는다. 운영자가 관리 화면에서 판(version)으로 등록·게시한다.
 * - 판의 흐름: 초안(수정·삭제 가능) → 게시(공지 시작, 원문 잠금) → 시행일부터 적용 → 다음 판 시행 전날 적용 종료.
 * - 개정은 시행일 7일 전(일반), 30일 전(중대·이용자에게 불리한 변경)에 게시(공지)해야 한다.
 * - 처음 가입할 때만 동의를 받고, 개정은 접근을 막지 않는다. 개별 통지 후 동의·거절을 기록하고,
 *   시행일까지 거절하지 않으면 동의한 것으로 본다(간주 동의). 거절한 회원은 계약을 해지할 수 있다.
 */

export const policyKinds = ['terms', 'privacy', 'refund', 'participation'] as const;
export type PolicyKind = (typeof policyKinds)[number];
export const policyKindLabel: Record<PolicyKind, string> = {
  terms: '이용약관',
  privacy: '개인정보처리방침',
  refund: '해지·환불 정책',
  participation: '사업 참여 약관',
};
/**
 * 동의를 받는 문서. 개인정보처리방침과 해지·환불 정책은 공개 안내 문서로 동의 대상이 아니다
 * (개인정보 처리방침 작성지침 2026.4.: 처리방침은 동의를 받는 문서가 아님. 개정은 공지·통지만 한다).
 */
export const consentPolicyKinds: readonly PolicyKind[] = ['terms', 'participation'];
/** 가입 때 동의를 받는 문서(적용 대상 '전체'). 개인정보처리방침은 가입 화면에서 안내만 한다 */
export const signupPolicyKinds: readonly PolicyKind[] = ['terms'];
/** 가입할 수 있는 최소 나이(개인정보 보호법 제22조의2: 만 14세 미만은 법정대리인 동의가 필요해 가입을 받지 않는다) */
export const MIN_SIGNUP_AGE = 14;
/** 공개 주소 */
export const policyPath: Record<PolicyKind, string> = { terms: '/terms', privacy: '/privacy', refund: '/refund', participation: '/participation' };

/**
 * 서비스 시작 전 최종본의 제정일(대표자 승인 2026-12-21, o4o-management #47). 실제 게시일·시행일과 다른 '제정일'이다.
 * publishedThrough(한국 날짜)까지 게시한 판에만 쓴다. 그 뒤 새로 게시하는 판은 자기 게시일을 제정일로 본다(덮어쓰지 않음).
 * retailtok 은 정하지 않았다(화면도 바꾸지 않는다).
 */
export const policyLaunchEnactment: Partial<Record<'o4o-retail' | 'retailtok', { date: string; publishedThrough: string }>> = {
  'o4o-retail': { date: '2026-12-18', publishedThrough: '2026-12-21' },
};

/** 적용 대상(사업 참여자 유형). 'all' 은 모든 회원 */
export const policyAudiences = ['all', 'store', 'supplier', 'cooperative', 'creator'] as const;
export type PolicyAudience = (typeof policyAudiences)[number];
export const policyAudienceLabel: Record<PolicyAudience, string> = {
  all: '전체 회원',
  store: '매장',
  supplier: '공급자',
  cooperative: '협업체',
  creator: '크리에이터',
};
/** 사업 참여 약관의 적용 대상. 참여 약관은 사업 참여자 유형별로만 두고 '전체 회원'으로 두지 않는다(신청 화면이 유형별로 찾는다) */
export const participationAudiences: readonly PolicyAudience[] = ['store', 'supplier', 'cooperative', 'creator'];

/** 개정 종류와 최소 사전 공지 일수 */
export const policyChangeTypes = ['initial', 'minor', 'major'] as const;
export type PolicyChangeType = (typeof policyChangeTypes)[number];
export const policyChangeTypeLabel: Record<PolicyChangeType, string> = {
  initial: '최초 제정',
  minor: '일반 개정',
  major: '중대한 개정(이용자에게 불리)',
};
export const policyNoticeDays: Record<PolicyChangeType, number> = { initial: 0, minor: 7, major: 30 };

/** 화면에 보이는 판의 단계(날짜로 계산) */
export const policyPhases = ['draft', 'scheduled', 'current', 'ended', 'withdrawn'] as const;
export type PolicyPhase = (typeof policyPhases)[number];
export const policyPhaseLabel: Record<PolicyPhase, string> = {
  draft: '초안',
  scheduled: '시행 예정(공지 중)',
  current: '시행 중',
  ended: '적용 종료',
  withdrawn: '게시 취소',
};

/** 회원의 응답 상태 */
export const policyResponseStates = ['accepted', 'rejected', 'deemed', 'none'] as const;
export type PolicyResponseState = (typeof policyResponseStates)[number];
export const policyResponseStateLabel: Record<PolicyResponseState, string> = {
  accepted: '동의',
  rejected: '거절',
  deemed: '동의 간주(공지 후 거절 없음)',
  none: '응답 없음',
};

const draftFields = {
  title: z.string().trim().min(1).max(120),
  content: z.string().trim().min(10).max(200_000),
  effectiveDate: z.iso.date(),
  changeType: z.enum(policyChangeTypes),
  changeReason: z.string().trim().max(2000),
  /** 운영자가 쓰는 신구 대조 설명(조항별 변경 요약). 본문 줄 단위 비교는 자동으로 만든다 */
  comparison: z.string().trim().max(20_000),
};
export const savePolicyInput = z
  .object({
    kind: z.enum(policyKinds),
    audience: z.enum(policyAudiences).default('all'),
    ...draftFields,
    changeType: draftFields.changeType.default('initial'),
    changeReason: draftFields.changeReason.default(''),
    comparison: draftFields.comparison.default(''),
  })
  .refine((v) => v.kind !== 'participation' || participationAudiences.includes(v.audience), {
    path: ['audience'],
    message: '사업 참여 약관은 매장·공급자·협업체·크리에이터 가운데 적용 대상을 골라야 합니다.',
  });
export type SavePolicyInput = z.infer<typeof savePolicyInput>;
/** 초안 고치기: 보낸 항목만 바꾼다. 종류·적용 대상은 바꾸지 않는다(새 초안으로 만든다) */
export const updatePolicyInput = z.object(draftFields).partial();

export const acceptPoliciesInput = z.object({
  /** 동의할 약관 판. 동의할 판이 없고 나이 확인만 하는 경우 비울 수 있다 */
  documentIds: z.array(z.uuid()).max(10).default([]),
  /** 만 14세 이상 확인(가입·첫 동의 화면) */
  ageConfirmed: z.literal(true).optional(),
});
export const policyResponseInput = z.object({ documentId: z.uuid(), decision: z.enum(['accepted', 'rejected']) });

/** 하단 사업자 정보. 비어 있으면 화면에 표시하지 않는다(값을 코드에 두지 않음). */
const opt = (max: number) => z.string().trim().max(max).default('');
export const legalProfileInput = z.object({
  companyName: opt(80),
  representative: opt(40),
  bizNo: opt(20),
  mailOrderNo: opt(60),
  address: opt(200),
  phone: opt(40),
  fax: opt(40),
  email: opt(120),
  privacyOfficer: opt(60),
  hosting: opt(80),
  /** 고객센터 운영시간, 예: 평일 10:00~17:00 (점심 12:00~13:00, 주말·공휴일 휴무) */
  supportHours: opt(80),
  /**
   * 공개 체험(Demo) 계정 로그인 정보(o4o-management #45 8057240074). 대표자가 공개를 승인한 Demo 전용 값만 적는다.
   * 하단 사업자 정보로는 내보내지 않는다. 서버가 보호(DEMO_PROTECT)·Demo 지정·비밀번호 일치를 확인했을 때만
   * 로그인 화면의 '공용 체험 계정으로 둘러보기' 버튼에 쓴다(/api/public/features 의 demoLogin)
   */
  demoLoginEmail: opt(120),
  demoLoginPassword: opt(128),
});
/** 하단 사업자 정보(/api/public/legal-profile)로 내보내지 않는 칸 */
export const legalProfilePrivateKeys = ['demoLoginEmail', 'demoLoginPassword'] as const;
export type LegalProfileInput = z.infer<typeof legalProfileInput>;

/** PG(결제대행) 신청 전 공개 화면 점검 항목 */
export const pgReadinessKeys = [
  'profile.companyName',
  'profile.representative',
  'profile.bizNo',
  'profile.mailOrderNo',
  'profile.address',
  'profile.phone',
  'profile.email',
  'profile.privacyOfficer',
  'profile.supportHours',
  'policy.terms',
  'policy.privacy',
  'policy.refund',
  'price',
  'toss',
] as const;
export type PgReadinessKey = (typeof pgReadinessKeys)[number];

/*
 * 계약 해지(사업체 이용계약 종료)는 구독 해지와 다르다.
 * - 구독 해지: 다음 자동결제만 멈춘다. 사업체·자료는 그대로이고 다시 결제하면 이어서 쓴다.
 * - 계약 해지: 경영자가 신청하면 자료 반환 기간(계약 종료일까지) 동안 그대로 쓰며 자료를 내려받고,
 *   종료일 다음 날 사업체가 종료된다. 종료 뒤 파기 유예 기간이 지나면 사진·첨부 파일을 파기한다.
 *   법령상 보관 의무가 있는 기록은 그 기간 보관한 뒤 파기한다.
 */
/** 해지 신청일부터 계약 종료일까지 최소 일수(자료 반환 기간) */
export const CONTRACT_RETURN_DAYS = 30;
/** 계약 종료일부터 파일 파기 예정일까지 일수 */
export const CONTRACT_PURGE_DAYS = 7;
/** 계약 종료 며칠 전에 다시 알릴지 */
export const CONTRACT_REMINDER_DAYS = 7;
/** 자동결제 며칠 전에 알릴지 */
export const RENEWAL_NOTICE_DAYS = 7;
/** 이용료 인상은 며칠 전에 알려야 하는지 */
export const PRICE_INCREASE_NOTICE_DAYS = 30;
/**
 * 이용료 인상·무료(0원)→유료 전환 동의를 받는 기간: 그 구독에 오른 금액이 처음 결제되는 날 전 30일 안.
 * 이 기간 밖에서 받은 동의, 구독 신청 때 받은 포괄 동의는 쓰지 않는다(전자상거래법 시행령 제20조의2, 지침 8).
 */
export const PRICE_CONSENT_WINDOW_DAYS = 30;
export const priceConsentInput = z.object({
  /** 동의 요청 화면에 보인 결제 예정 시각과 금액(그 사이 바뀌면 409) */
  chargeAt: z.iso.datetime({ offset: true }),
  amountWon: z.number().int().min(0).max(10_000_000),
  decision: z.enum(['accepted', 'rejected']),
});

export const requestTerminationInput = z.object({
  reason: z.string().trim().max(1000).default(''),
  /** 자료 반환(내려받기)·파기 안내를 확인했는지 */
  acknowledged: z.literal(true, { error: '자료 반환·파기 안내를 확인해 주세요.' }),
});
export const adminTerminationInput = z.object({
  endsOn: z.iso.date(),
  reason: z.string().trim().min(1).max(1000),
});

/** 법령상 보관하는 기록 (개인정보처리방침·이용약관과 맞춘다. 기간은 법령 기준) */
export const legalRetention: { item: string; period: string; basis: string }[] = [
  { item: '계약·청약철회 기록', period: '5년', basis: '전자상거래법' },
  { item: '대금결제·재화 공급 기록', period: '5년', basis: '전자상거래법' },
  { item: '소비자 불만·분쟁 처리 기록', period: '3년', basis: '전자상거래법' },
  { item: '접속 기록', period: '3개월', basis: '통신비밀보호법' },
];

/** 운영자 환불 실행. amountWon 이 없으면 basis 에 따라 계산한 금액(전액·일할) */
export const refundPaymentInput = z.object({
  basis: z.enum(['full', 'prorated', 'custom']),
  amountWon: z.number().int().positive().optional(),
  reason: z.string().trim().min(1, '환불 사유를 적어 주세요.').max(200),
  /** 환불과 함께 구독을 지금 끝낸다(중도해지) */
  endSubscription: z.boolean().default(false),
});
/** 결제일로부터 이 기간 안이면 전액 환불 대상(사용하지 않은 경우, 해지·환불 정책 제6조) */
export const FULL_REFUND_DAYS = 7;

/** 약관 관리 기본 목록에 필요한 판 정보(서버 /api/admin/policies 한 행) */
export interface PolicyListItem {
  id: string;
  kind: PolicyKind;
  audience: PolicyAudience;
  version: number;
  title: string;
  contentHash: string;
  phase: PolicyPhase;
  publishedAt: string | Date | null;
}

/** 한국 날짜(YYYY-MM-DD) */
const kstDate = (at: string | Date) => new Date(new Date(at).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);

/** 판의 제정일: 서비스 시작 전 최종본은 정한 날, 그 뒤 게시한 판은 자기 게시일. 게시 전이면 없음 */
export function policyEnactedOn(doc: Pick<PolicyListItem, 'publishedAt'>, service: 'o4o-retail' | 'retailtok'): string | null {
  if (!doc.publishedAt) return null;
  const published = kstDate(doc.publishedAt);
  const launch = policyLaunchEnactment[service];
  return launch && published <= launch.publishedThrough ? launch.date : published;
}

/**
 * 약관 관리 기본 목록(o4o-management #47): 지금 적용 중인 판만, 종류·제목·원문 해시가 모두 같은 판(역할별로 같은 본문을 게시한
 * 사업 참여 약관)은 한 행으로 묶는다. 본문이 다른 판이나 뒤에 개정한 판은 해시가 달라 따로 남는다. 종료·초안·예약 판은 '모든 판'에서 본다.
 * 원문·동의 기록은 판마다 그대로이고 묶음은 화면 표시일 뿐이다.
 */
export function groupCurrentPolicies<T extends PolicyListItem>(rows: T[]): { key: string; kind: PolicyKind; docs: T[] }[] {
  const groups = new Map<string, { key: string; kind: PolicyKind; docs: T[] }>();
  for (const r of rows) {
    if (r.phase !== 'current') continue;
    const key = `${r.kind}:${r.title}:${r.contentHash}`;
    const g = groups.get(key) ?? { key, kind: r.kind, docs: [] };
    g.docs.push(r);
    groups.set(key, g);
  }
  const order = (k: PolicyKind) => policyKinds.indexOf(k);
  const audienceOrder = (a: PolicyAudience) => policyAudiences.indexOf(a);
  return [...groups.values()]
    .map((g) => ({ ...g, docs: g.docs.sort((a, b) => audienceOrder(a.audience) - audienceOrder(b.audience)) }))
    .sort((a, b) => order(a.kind) - order(b.kind) || a.key.localeCompare(b.key));
}
