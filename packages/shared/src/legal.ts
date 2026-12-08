import { z } from 'zod';

/*
 * 이용약관·개인정보처리방침 (약국 O4O 정책 문서 구조 계승).
 * 판(version)을 올려 게시하고, 사용자가 어느 판에 동의했는지 내용 해시와 함께 남긴다.
 * 다시 동의가 필요한 판이 게시되면 작업공간에 들어가기 전에 동의를 받는다.
 */

export const policyKinds = ['terms', 'privacy', 'refund'] as const;
export type PolicyKind = (typeof policyKinds)[number];
export const policyKindLabel: Record<PolicyKind, string> = { terms: '이용약관', privacy: '개인정보처리방침', refund: '해지·환불 정책' };
/** 가입·변경 때 따로 동의를 받는 문서. 해지·환불 정책은 공개 안내 문서(이용약관에서 인용)로 동의 대상이 아니다. */
export const consentPolicyKinds: readonly PolicyKind[] = ['terms', 'privacy'];
/** 공개 주소 */
export const policyPath: Record<PolicyKind, string> = { terms: '/terms', privacy: '/privacy', refund: '/refund' };

export const savePolicyInput = z.object({
  kind: z.enum(policyKinds),
  title: z.string().trim().min(1).max(120),
  content: z.string().trim().min(10).max(100_000),
  effectiveDate: z.iso.date(),
  changeReason: z.string().trim().max(500).default(''),
  /** 기존 이용자도 다시 동의해야 하는 변경인지 */
  requiresReacceptance: z.boolean().default(false),
});
export type SavePolicyInput = z.infer<typeof savePolicyInput>;

export const acceptPoliciesInput = z.object({ documentIds: z.array(z.uuid()).min(1).max(5) });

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
});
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
