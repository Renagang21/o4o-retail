/**
 * 관리자 업무 등록부 (IR-O4O-RETAIL-ADMIN-OPERATOR-FULL-RESTRUCTURE-V1 4·5·12장, Core 계약: 권한 의미).
 * 서버 판정(requireAdminWork)·화면 메뉴·운영자 담당 업무 선택이 모두 이 표 하나를 쓴다.
 * - 전체 관리자(admin): 모든 업무.
 * - 업무 운영자(operator): level 'operator' 업무 중 자기 담당 묶음(duty)에 든 것만. 'any' 는 로그인한 관리자·운영자 모두.
 * 바꾸면 test/admin-staff.test.ts 의 고정 표가 깨진다: PR·CHECK 에 'Core 계약 변경(권한 의미)'과 소비처를 적는다.
 */

export const adminRoles = ['admin', 'operator'] as const;
export type AdminRole = (typeof adminRoles)[number];
export const adminRoleLabel: Record<AdminRole, string> = { admin: '전체 관리자', operator: '업무 운영자' };

/** 운영자에게 맡기는 단위(담당 업무 묶음). 운영 홈은 묶음이 아니다(모든 운영자에게 열림) */
export const adminDuties = ['members', 'products', 'cooperation', 'content', 'support', 'usage'] as const;
export type AdminDuty = (typeof adminDuties)[number];
export const adminDutyLabel: Record<AdminDuty, string> = {
  members: '회원·사업체',
  products: '상품 운영',
  cooperation: '사업 운영',
  content: '콘텐츠 운영',
  support: '고객 지원',
  usage: '이용 현황',
};
export const adminDutyHint: Record<AdminDuty, string> = {
  members: '사업 참여 승인·반려·보완 요청, 정지·재개, 회원·사업체 보기',
  products: '상품 검수, 상품 AI 자료, 정보 정정 요청',
  cooperation: '상품 런칭 결정·입금 계좌·입금 기록, 캠페인·크리에이터',
  content: '커뮤니티 신고·포럼 요청·운영 글·글 관리, QR 막기',
  support: '회원 문의, 도입·제휴 문의, 메일·알림 발송 기록',
  usage: '구독·결제 내역·이용실적·지원사업·이용계약 현황(보기만)',
};

export type AdminWorkLevel = 'admin' | 'operator' | 'any';
export interface AdminWork {
  label: string;
  level: AdminWorkLevel;
  /** level 'operator' 일 때 필요한 담당 묶음 */
  duty?: AdminDuty;
}

const admin = (label: string): AdminWork => ({ label, level: 'admin' });
const op = (duty: AdminDuty, label: string): AdminWork => ({ label, level: 'operator', duty });
const any = (label: string): AdminWork => ({ label, level: 'any' });

export const adminWorks = {
  // 공통(운영 홈)
  'home.session': any('로그인 상태'),
  'home.overview': any('오늘 할 일'),
  'home.alerts': any('운영 알림'),
  'home.kakao': any('내 카카오톡 알림 연결'),
  'home.jobs': any('정기 작업 상태'),

  // 회원·사업체
  'members.orgs.read': op('members', '사업체 목록'),
  'members.orgs.review': op('members', '사업 참여 승인·반려·정지·재개'),
  'members.users.read': op('members', '회원 찾기'),

  // 상품 운영
  'products.read': op('products', '상품 검수 목록'),
  'products.review': op('products', '상품 검수 완료·반려·되돌리기'),
  'products.corrections': op('products', '정보 정정 요청 처리'),
  'products.info': op('products', '상품 AI 자료 검토'),

  // 사업 운영
  'cooperation.fundings': op('cooperation', '상품 런칭 검토·입금 기록'),
  'cooperation.funding_accounts': op('cooperation', '상품 런칭 참여금액 입금 계좌 검토'),
  'cooperation.campaigns': op('cooperation', '캠페인·크리에이터 숨김'),

  // 콘텐츠 운영
  'content.community': op('content', '커뮤니티 신고·글 관리·포럼 요청·운영 글'),
  'content.qr': op('content', 'QR 막기·풀기'),

  // 고객 지원
  'support.inquiries': op('support', '회원 문의·도입 문의 답변'),
  'support.mail': op('support', '메일·알림 발송 기록'),

  // 이용 현황(보기)
  'usage.billing': op('usage', '구독·결제 내역·지원사업 보기'),
  'usage.report': op('usage', '이용실적'),
  'usage.contracts': op('usage', '이용계약 현황'),
  'usage.ai': op('usage', 'AI 사용량'),

  // 전체 관리자 전용
  'admin.staff': admin('관리자·운영자 지정·해제'),
  'admin.orgs.sandbox': admin('시험·심사용 지정'),
  'admin.orgs.termination': admin('사업체 해지 지정·취소·즉시 해지'),
  'admin.users.withdraw': admin('회원 탈퇴 처리'),
  'admin.security': admin('로그인·보안 기록'),
  'admin.products.edit': admin('공통 상품 원장 고치기'),
  'admin.billing.refund': admin('환불'),
  'admin.billing.price': admin('이용료 가격·지원사업 등록'),
  'admin.billing.pg': admin('결제 연동 점검'),
  'admin.legal': admin('약관·사업자 정보'),
  'admin.community.forums': admin('포럼 직접 개설·보관'),
  'admin.ai': admin('AI 설정'),
  'admin.system': admin('시스템 상태·정기 작업 오류 알림'),
  'admin.audit': admin('감사 기록'),
  'admin.purge': admin('최종 삭제'),
} as const satisfies Record<string, AdminWork>;

export type AdminWorkKey = keyof typeof adminWorks;

export interface AdminGrant {
  role: AdminRole;
  duties: readonly AdminDuty[];
}

/** 이 관리자·운영자가 그 업무를 할 수 있는가(화면 표시와 서버 판정이 같은 함수를 쓴다) */
export function canDoAdminWork(grant: AdminGrant | null | undefined, key: AdminWorkKey): boolean {
  if (!grant) return false;
  const work: AdminWork = adminWorks[key];
  if (grant.role === 'admin') return true;
  if (work.level === 'any') return true;
  if (work.level === 'admin') return false;
  return !!work.duty && grant.duties.includes(work.duty);
}

/** 담당 업무 값 정리: 알려진 묶음만, 중복 없이, 등록부 순서로 */
export function normalizeDuties(input: readonly string[]): AdminDuty[] {
  return adminDuties.filter((d) => input.includes(d));
}

/** 이 관리자·운영자가 할 수 있는 업무 키 전체(화면 메뉴·세션 응답) */
export function allowedAdminWorks(grant: AdminGrant | null | undefined): AdminWorkKey[] {
  return (Object.keys(adminWorks) as AdminWorkKey[]).filter((k) => canDoAdminWork(grant, k));
}

/**
 * 관리자 화면 등록부(IR 5장). 메뉴·주소·알림 링크가 이 표 하나를 쓴다.
 * - space 'admin' = 전체 관리자 업무(`/admin/...`), 'operations' = 업무 운영(`/operations/...`).
 * - works 중 하나라도 할 수 있으면 메뉴에 보인다. 화면 안의 쓰기 단추는 각 업무 키로 따로 거른다.
 */
export type AdminSpace = 'admin' | 'operations';
export interface AdminScreen {
  id: string;
  space: AdminSpace;
  path: string;
  label: string;
  group: string;
  works: readonly AdminWorkKey[];
}
const screen = (id: string, space: AdminSpace, path: string, group: string, label: string, works: AdminWorkKey[]): AdminScreen => ({ id, space, path, group, label, works });

export const adminScreens: readonly AdminScreen[] = [
  // 업무 운영(모든 관리자·운영자. 담당 묶음만 보인다)
  screen('ops.home', 'operations', '/operations', '운영 홈', '오늘 할 일', ['home.overview']),
  screen('members.approvals', 'operations', '/operations/members/approvals', adminDutyLabel.members, '사업 참여 승인', ['members.orgs.review']),
  screen('members.orgs', 'operations', '/operations/members/orgs', adminDutyLabel.members, '사업체', ['members.orgs.read']),
  screen('members.users', 'operations', '/operations/members/users', adminDutyLabel.members, '회원 찾기', ['members.users.read']),
  screen('products.review', 'operations', '/operations/products/review', adminDutyLabel.products, '상품 검수', ['products.review']),
  screen('products.info', 'operations', '/operations/products/info', adminDutyLabel.products, '상품 AI 자료', ['products.info']),
  screen('products.corrections', 'operations', '/operations/products/corrections', adminDutyLabel.products, '정보 정정 요청', ['products.corrections']),
  screen('cooperation.fundings', 'operations', '/operations/cooperation/fundings', adminDutyLabel.cooperation, '상품 런칭', ['cooperation.fundings', 'cooperation.funding_accounts']),
  screen('cooperation.campaigns', 'operations', '/operations/cooperation/campaigns', adminDutyLabel.cooperation, '캠페인·크리에이터', ['cooperation.campaigns']),
  screen('content.community', 'operations', '/operations/content/community', adminDutyLabel.content, '커뮤니티', ['content.community']),
  screen('content.qr', 'operations', '/operations/content/qr', adminDutyLabel.content, 'QR 막기', ['content.qr']),
  screen('support.inquiries', 'operations', '/operations/support/inquiries', adminDutyLabel.support, '문의함', ['support.inquiries']),
  screen('support.mail', 'operations', '/operations/support/mail', adminDutyLabel.support, '메일·알림 기록', ['support.mail']),
  screen('usage.billing', 'operations', '/operations/usage/billing', adminDutyLabel.usage, '구독·결제·이용실적', ['usage.billing', 'usage.report']),
  screen('usage.contracts', 'operations', '/operations/usage/contracts', adminDutyLabel.usage, '이용계약 현황', ['usage.contracts']),
  screen('usage.ai', 'operations', '/operations/usage/ai', adminDutyLabel.usage, 'AI 사용량', ['usage.ai']),

  // 전체 관리자
  screen('admin.home', 'admin', '/admin', '관리자 홈', '관리자 홈', ['admin.system']),
  screen('admin.staff', 'admin', '/admin/staff', '계정·권한', '관리자·운영자', ['admin.staff']),
  screen('admin.users', 'admin', '/admin/users', '계정·권한', '회원 탈퇴', ['admin.users.withdraw']),
  screen('admin.security', 'admin', '/admin/security', '계정·권한', '로그인·보안 기록', ['admin.security']),
  screen('admin.orgs', 'admin', '/admin/orgs', '사업·정책', '사업체 해지·시험용', ['admin.orgs.termination', 'admin.orgs.sandbox']),
  screen('admin.billing', 'admin', '/admin/billing', '사업·정책', '이용료·환불', ['admin.billing.price', 'admin.billing.refund']),
  screen('admin.legal', 'admin', '/admin/legal', '사업·정책', '약관·사업자 정보', ['admin.legal']),
  screen('admin.products', 'admin', '/admin/products', '공통 관리', '공통 상품 고치기', ['admin.products.edit']),
  screen('admin.ai', 'admin', '/admin/ai', '시스템', 'AI 설정', ['admin.ai']),
  screen('admin.system', 'admin', '/admin/system', '시스템', '시스템 상태', ['admin.system']),
  screen('admin.audit', 'admin', '/admin/audit', '시스템', '감사 기록', ['admin.audit']),
  screen('admin.purge', 'admin', '/admin/purge', '시스템', '최종 삭제', ['admin.purge']),
];

/** 구독을 운영하는 서비스에만 있는 관리자 화면(retailtok 은 구독·이용료가 없다) */
export const subscriptionAdminScreens: readonly string[] = ['usage.billing', 'admin.billing'];

export function adminScreen(id: string): AdminScreen {
  const s = adminScreens.find((x) => x.id === id);
  if (!s) throw new Error(`알 수 없는 관리자 화면: ${id}`);
  return s;
}

/** 옛 관리자 주소(한 페이지 + #admin-구역)를 새 화면 주소로 */
export const legacyAdminAnchors: Record<string, string> = {
  overview: 'ops.home',
  inquiries: 'support.inquiries',
  users: 'members.users',
  mail: 'support.mail',
  approvals: 'members.approvals',
  products: 'products.review',
  orgs: 'members.orgs',
  productInfo: 'products.info',
  productEdit: 'admin.products',
  productCorrections: 'products.corrections',
  qr: 'content.qr',
  cooperation: 'cooperation.fundings',
  community: 'content.community',
  ai: 'admin.ai',
  legal: 'admin.legal',
  billing: 'admin.billing',
};

/**
 * 오늘 할 일 건수(/api/admin/overview) → 처리하는 업무·화면·이름.
 * 운영자 홈은 담당 업무의 건수만 받고(서버가 거른다), 건수를 누르면 그 화면이 열린다. 알림 메일·카카오톡도 같은 표를 쓴다.
 */
export const adminOverviewItems = {
  orgsPending: { work: 'members.orgs.review', screen: 'members.approvals', label: '승인 대기 사업체' },
  productsUnverified: { work: 'products.review', screen: 'products.review', label: '검수 대기 상품' },
  productInfoPending: { work: 'products.info', screen: 'products.info', label: '상품 AI 자료 검토 대기' },
  fundingsSubmitted: { work: 'cooperation.fundings', screen: 'cooperation.fundings', label: '상품 런칭 승인 대기' },
  fundingAccountsPending: { work: 'cooperation.funding_accounts', screen: 'cooperation.fundings', label: '상품 런칭 계좌 확인 대기' },
  inquiriesOpen: { work: 'support.inquiries', screen: 'support.inquiries', label: '답변 대기 문의' },
  withdrawalsOpen: { work: 'admin.users.withdraw', screen: 'admin.users', label: '탈퇴 요청' },
  publicInquiriesOpen: { work: 'support.inquiries', screen: 'support.inquiries', label: '공개 문의(협업체·홈페이지)' },
  // A4 에서 더한 5종
  productCorrectionsPending: { work: 'products.corrections', screen: 'products.corrections', label: '정보 정정 요청' },
  communityReportsOpen: { work: 'content.community', screen: 'content.community', label: '커뮤니티 신고' },
  forumRequestsPending: { work: 'content.community', screen: 'content.community', label: '포럼 개설 요청' },
  paymentsPastDue: { work: 'usage.billing', screen: 'usage.billing', label: '결제 실패(갱신 미납) 사업체' },
  terminationsDue: { work: 'usage.contracts', screen: 'usage.contracts', label: '7일 안에 계약 종료' },
} as const satisfies Record<string, { work: AdminWorkKey; screen: string; label: string }>;
export type AdminOverviewKey = keyof typeof adminOverviewItems;

/**
 * 처리 업무 종류(IR 12-3 업무 상태). 대기 중인 신청·요청 하나하나가 '업무'다.
 * - 상태: 대기(표시 없음) → 확인 중(담당자) → 보류(사유) → 완료(실제 처리: 승인·반려·보완 요청 등).
 *   확인 중·보류는 `admin_task_marks` 에 두고, 실제 처리가 끝나면 표시를 지운다(처리 이력은 감사 기록).
 * - 보완 요청(changes): 신청한 사업체에 사유를 알리고 '보완 요청 중' 으로 둔다. 신청자가 '보완했습니다'를 보내면 다시 대기.
 *   상품 런칭은 원래 '돌려보내기'(초안으로)가 보완 요청이라 여기서 따로 두지 않는다.
 * - key 는 감사 기록 target_type 과 같다(처리 이력을 그대로 찾는다). history 는 다른 대상으로 남는 기록을 함께 찾는 방법.
 */
export interface AdminTaskKind {
  label: string;
  work: AdminWorkKey;
  screen: string;
  /** 보완 요청을 쓸 수 있는가(신청한 사업체가 있는 업무) */
  changes?: boolean;
  /** 이 업무의 처리 기록이 다른 대상으로 남는 경우: 그 대상과 detail 안의 칸 */
  history?: { targetType: string; detailKey: string };
}
export const adminTaskKinds = {
  organization: { label: '사업 참여 신청', work: 'members.orgs.review', screen: 'members.approvals', changes: true },
  product: { label: '상품 검수', work: 'products.review', screen: 'products.review', changes: true },
  product_info_submission: { label: '상품 AI 자료', work: 'products.info', screen: 'products.info' },
  product_correction: { label: '정보 정정 요청', work: 'products.corrections', screen: 'products.corrections', history: { targetType: 'product', detailKey: 'correctionId' } },
  funding: { label: '상품 런칭 검토', work: 'cooperation.fundings', screen: 'cooperation.fundings' },
  funding_account: { label: '상품 런칭 참여금액 입금 계좌', work: 'cooperation.funding_accounts', screen: 'cooperation.fundings' },
  community_forum_request: { label: '포럼 개설 요청', work: 'content.community', screen: 'content.community' },
  community_report: { label: '커뮤니티 신고', work: 'content.community', screen: 'content.community', history: { targetType: 'community_post', detailKey: 'reportId' } },
  inquiry: { label: '회원 문의', work: 'support.inquiries', screen: 'support.inquiries' },
  public_inquiry: { label: '도입·제휴 문의', work: 'support.inquiries', screen: 'support.inquiries' },
} as const satisfies Record<string, AdminTaskKind>;
export type AdminTaskKindKey = keyof typeof adminTaskKinds;
export const adminTaskKindKeys = Object.keys(adminTaskKinds) as AdminTaskKindKey[];

/** 표시 상태(대기는 표시가 없는 것) */
export const adminTaskMarkStates = ['in_review', 'on_hold', 'needs_changes'] as const;
export type AdminTaskMarkState = (typeof adminTaskMarkStates)[number];
export const adminTaskStateLabel: Record<'pending' | AdminTaskMarkState, string> = {
  pending: '대기',
  in_review: '확인 중',
  on_hold: '보류',
  needs_changes: '보완 요청 중',
};

/** 관리자 목록 쪽 나누기(전체 수 + 쪽 번호). 응답은 { items, total, page, size } */
export const ADMIN_PAGE_SIZES = [20, 50, 100] as const;
export interface AdminPage<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}
