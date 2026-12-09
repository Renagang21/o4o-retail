import { z } from 'zod';

/*
 * 협동조합 공지 · 문의함 · 경영자 이전 · 탈퇴 요청.
 * 탈퇴·폐업은 자료를 지우지 않고 운영자가 확인해 처리한다(약국: 운영자 2단계 처리, 법정 보관 자료 유지).
 * 실제 파기 범위·보관 기간은 약관 확정 후 정한다.
 */

export const createCoopNoticeInput = z.object({
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().min(1).max(5000),
  /** 참여 매장의 확인 표시를 받을지 */
  requiresAck: z.boolean().default(false),
});
export type CreateCoopNoticeInput = z.infer<typeof createCoopNoticeInput>;

export const inquiryCategories = ['question', 'improvement', 'error', 'withdrawal'] as const;
export type InquiryCategory = (typeof inquiryCategories)[number];
export const inquiryCategoryLabel: Record<InquiryCategory, string> = {
  question: '이용 문의',
  improvement: '개선 요청',
  error: '오류 신고',
  withdrawal: '회원 탈퇴 요청',
};
export const inquiryStatuses = ['open', 'answered', 'closed'] as const;
export type InquiryStatus = (typeof inquiryStatuses)[number];
export const inquiryStatusLabel: Record<InquiryStatus, string> = { open: '답변 대기', answered: '답변 완료', closed: '처리 완료' };

export const createInquiryInput = z.object({
  category: z.enum(inquiryCategories),
  /** 어느 사업체 업무에 관한 것인지(선택). 내가 속한 사업체만 */
  orgId: z.uuid().optional(),
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().min(5).max(5000),
});
export type CreateInquiryInput = z.infer<typeof createInquiryInput>;

export const answerInquiryInput = z.object({
  answer: z.string().trim().min(2).max(5000),
  /** closed: 처리까지 끝남(탈퇴 처리 등) */
  status: z.enum(['answered', 'closed']).default('answered'),
});
export type AnswerInquiryInput = z.infer<typeof answerInquiryInput>;

export const transferOwnerInput = z.object({
  membershipId: z.uuid(),
  /** 실수 방지: 받는 사람 이메일을 다시 적는다 */
  confirmEmail: z.email().max(254),
});
export type TransferOwnerInput = z.infer<typeof transferOwnerInput>;

/** 회원 탈퇴: 확인 문구를 직접 입력해야 한다. 회원 정보는 익명화하고 법정 보존 정보만 분리 보관한다 */
export const withdrawAccountInput = z.object({
  confirm: z.literal('탈퇴', { error: '확인란에 ‘탈퇴’ 라고 입력하세요.' }),
  reason: z.string().trim().max(500).default(''),
});
export const adminWithdrawInput = z.object({ reason: z.string().trim().min(1, '처리 사유를 적어 주세요.').max(500) });
export const adminUserQuery = z.object({ q: z.string().trim().max(120).default(''), withdrawn: z.enum(['include', 'only', 'exclude']).default('exclude') });

// ── 로그인 전 공개 문의(도입·제휴) ──

export const publicInquiryKinds = ['store', 'supplier', 'cooperative', 'collaborator', 'homepage', 'partnership', 'other'] as const;
export type PublicInquiryKind = (typeof publicInquiryKinds)[number];
export const publicInquiryKindLabel: Record<PublicInquiryKind, string> = {
  store: '매장 도입',
  supplier: '공급자 입점',
  cooperative: '협동조합 도입',
  collaborator: '협업체 사업 문의',
  homepage: '홈페이지 비표준 작업(독자 도메인 직접 연결·맞춤 제작)',
  partnership: '제휴',
  other: '기타',
};
/** 공개 문의 보관 기간: 접수 후 1년 지나면 지운다(개인정보: 이름·연락처) */
export const PUBLIC_INQUIRY_RETENTION_DAYS = 365;
export const PUBLIC_INQUIRY_PRIVACY_NOTICE =
  '수집 항목: 이름, 이메일, 전화번호(선택), 회사·매장명, 문의 내용 / 목적: 도입·제휴 문의 답변 / 보관: 접수 후 1년 뒤 파기. 동의하지 않으면 문의를 접수할 수 없습니다.';

export const createPublicInquiryInput = z.object({
  kind: z.enum(publicInquiryKinds),
  companyName: z.string().trim().min(1).max(100),
  contactName: z.string().trim().min(1).max(50),
  email: z.email().max(200),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\- ]{8,20}$/)
    .optional()
    .or(z.literal('').transform(() => undefined)),
  message: z.string().trim().min(5).max(3000),
  agreePrivacy: z.literal(true),
  /** 자동 등록 막기: 사람에게는 보이지 않는 칸. 값이 있으면 접수한 척하고 버린다 */
  website: z.string().max(200).optional(),
});
export type CreatePublicInquiryInput = z.input<typeof createPublicInquiryInput>;

export const handlePublicInquiryInput = z.object({
  status: z.enum(['answered', 'closed']),
  note: z.string().trim().max(2000).optional(),
});

// ── 협업체 사업 안내(협동조합 외: 소개·문의만, 대표자 결정 2026-12-09 C1) ──
export const collaboratorTypes = [
  { key: 'merchants', label: '상인회', body: '회원 상점 공지·자료 공유, 공동 홍보 콘텐츠, 상점별 홈페이지·QR 안내.' },
  { key: 'franchise', label: '프랜차이즈 희망 사업자', body: '가맹 희망 매장 모집, 표준 상품·콘텐츠 배포, 공급 조건 운영.' },
  { key: 'federation', label: '연합회·협회', body: '소속 사업자 공지·확인, 교육 자료 공유, 커뮤니티 공간.' },
  { key: 'street', label: '상점가·골목상권', body: '상점가 공동 안내 페이지, 행사 콘텐츠, 매장별 QR·TV 안내.' },
  { key: 'brand', label: '공동 브랜드', body: '참여 매장의 공동 상품 소개, 공급자 공급 조건, 판매 매장 모집.' },
  { key: 'specialty', label: '지역 특산품', body: '특산품 상품 정보·사진 공유, 판매 매장 모집, 다국어 상품 안내.' },
  { key: 'partner', label: '협력 매장 네트워크', body: '협력 매장 간 자료·콘텐츠 공유, 공동 공급 조건, 커뮤니티.' },
  { key: 'tourism', label: '관광 매장', body: '외국어 상품 안내, QR·태블릿 안내, 관광객용 홈페이지.' },
] as const;
