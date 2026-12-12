import { z } from 'zod';
import type { Permission } from './permissions.js';
import type { WorkItemId } from './spaces.js';
import type { StorePurpose } from './index.js';

/*
 * 처음 시작하기(최초 사용자 안내) 계약. 서버(modules/getting-started.ts)가 실제 자료로 상태를 판단하고,
 * 화면(My Home '처음 시작하기'·사업체 홈)은 그대로 보인다. 안내를 읽었다는 이유로 완료가 되지 않는다.
 */

/** 시작 전 · 진행 중 · 완료 · 나중에 진행 · 해당 없음 · 재점검 필요 */
export const startStates = ['todo', 'doing', 'done', 'later', 'na', 'recheck'] as const;
export type StartState = (typeof startStates)[number];
export const startStateLabel: Record<StartState, string> = {
  todo: '시작 전',
  doing: '진행 중',
  done: '완료',
  later: '나중에 진행',
  na: '해당 없음',
  recheck: '재점검 필요',
};

/** 회원이 직접 고르는 표시. hidden 은 항목 키 '*' 에만(안내 묶음 접기) */
export const startMarks = ['later', 'na', 'hidden'] as const;
export type StartMark = (typeof startMarks)[number];

export interface StartItem {
  key: string;
  label: string;
  hint: string;
  state: StartState;
  /** 선택 항목(하지 않아도 안내가 끝난다) */
  optional: boolean;
  /** 실제 상태 설명(예: 마지막 통신 시각). 없으면 null */
  detail: string | null;
  /** 이 항목을 하러 가는 곳: 사업체 업무 항목 또는 My Home 주소 */
  tab: WorkItemId | null;
  href: string | null;
  /** 회원이 고를 수 있는 표시(나중에·해당 없음). 자동 판단 항목은 고를 수 없다 */
  marks: ('later' | 'na')[];
}

/** 사업체별 첫 업무. how: web(웹에서만) · both(ChatGPT 에서 조회·초안, 마무리는 웹) */
export interface FirstTask {
  key: string;
  label: string;
  tab: WorkItemId | null;
  how: 'web' | 'both';
  /** ChatGPT 에게 할 수 있는 말(how=both) */
  ask: string | null;
  /** O4O 웹에서 마무리하는 일 */
  finish: string;
}

export interface StartOrg {
  orgId: string;
  name: string;
  kind: 'store' | 'supplier' | 'cooperative';
  role: 'owner' | 'manager' | 'staff';
  items: StartItem[];
  firstTasks: FirstTask[];
  /** 필수 항목이 모두 완료·해당 없음이다 */
  complete: boolean;
  /** 회원이 안내를 접었다 */
  hidden: boolean;
  /** 매장 이용 목적(고르기 전이면 null, 매장이 아니면 null). 목적별로 필수 단계가 달라진다 */
  purposes: StorePurpose[] | null;
  /** 재점검 필요 항목 수(접어도 알린다) */
  recheck: number;
}

export interface GettingStarted {
  personal: StartItem[];
  personalHidden: boolean;
  personalComplete: boolean;
  orgs: StartOrg[];
  /** 승인 대기·정지 등으로 아직 업무를 시작할 수 없는 사업체 */
  waiting: { orgId: string; name: string; kind: 'store' | 'supplier' | 'cooperative'; reason: string }[];
}

export const startMarkInput = z.object({
  /** 'me' 또는 사업체 id */
  scope: z.union([z.literal('me'), z.uuid()]),
  /** 항목 키, 또는 안내 묶음 전체 '*' */
  key: z.string().regex(/^(\*|[a-z][a-z0-9-]{0,39})$/),
  /** null 이면 표시를 지운다 */
  mark: z.enum(startMarks).nullable(),
});
export type StartMarkInput = z.infer<typeof startMarkInput>;

/** ChatGPT 연결 안내 설정(공개). 앱 목록 공개 주소가 정해지기 전에는 null */
export interface AiConnectConfig {
  chatgptAppUrl: string | null;
  mcpUrl: string;
}

// ── PC 업무 프로그램 매뉴얼 ─────────────────────────

export const MANUAL_BODY_MAX = 30_000;
export const MANUALS_PER_ORG_MAX = 200;

export const programManualInput = z.object({
  programName: z.string().trim().min(1, '프로그램 이름을 적어 주세요.').max(80),
  programVersion: z.string().trim().max(40).default(''),
  title: z.string().trim().min(1, '제목을 적어 주세요.').max(120),
  body: z.string().trim().min(1, '내용을 적어 주세요.').max(MANUAL_BODY_MAX, `내용은 ${MANUAL_BODY_MAX.toLocaleString('ko-KR')}자까지입니다.`),
  sourceNote: z.string().trim().max(300).default(''),
});
export type ProgramManualInput = z.infer<typeof programManualInput>;

export interface ProgramManualView {
  id: string;
  programName: string;
  programVersion: string;
  title: string;
  sourceNote: string;
  /** 목록에는 없고 하나 보기에만 */
  body?: string;
  createdByName: string;
  updatedAt: string;
  createdAt: string;
  /** 지금 회원이 고치거나 지울 수 있다 */
  canEdit: boolean;
}

/**
 * 매뉴얼에 넣지 않을 민감정보를 찾는다(흔한 형태만, 서버·화면 공용). 찾으면 그 이유 목록.
 * 완전한 검사가 아니다: 화면에서도 넣지 말 것을 안내한다.
 */
export function manualSensitiveFindings(text: string): string[] {
  const out: string[] = [];
  if (/(?<!\d)\d{6}\s?-\s?[1-4]\d{6}(?!\d)/.test(text)) out.push('주민등록번호로 보이는 값');
  if (/(비밀\s?번호|패스\s?워드|암호|password|passwd|\bpw\b|\bpin\b)\s*[:=：]\s*\S+/i.test(text)) out.push('비밀번호로 보이는 값');
  if (/(?<!\d)(?:\d{4}[-\s]){3}\d{4}(?!\d)/.test(text)) out.push('카드번호로 보이는 값');
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) out.push('인증서·개인 키');
  return out;
}

/** 첫 업무 안내 정의(사업체 종류별). 권한이 있는 것만 보인다. 실제 구현된 업무만 둔다 */
export const firstTaskDefs: Record<'store' | 'supplier' | 'cooperative', (FirstTask & { perm: Permission })[]> = {
  store: [
    { key: 'today', label: '오늘 할 일 보기', tab: null, how: 'both', perm: 'org.read', ask: '오늘 우리 매장에서 처리할 일 알려 줘', finish: '처리는 각 업무 화면에서 합니다.' },
    { key: 'search', label: '상품 검색', tab: 'products', how: 'both', perm: 'listings.read', ask: '우리 매장 취급상품에서 수분크림 찾아 줘', finish: '취급상품 추가·가격 확정은 웹 취급상품 화면에서 확인합니다.' },
    { key: 'order-draft', label: '발주 초안 만들기', tab: 'orders', how: 'both', perm: 'orders.write', ask: '지난달 많이 팔린 상품으로 발주 초안 만들어 줘', finish: '공급자에게 보내기는 경영자·관리자가 웹 발주 화면에서 합니다. 대금은 공급자와 직접 주고받습니다.' },
    { key: 'guide', label: '상품 안내 콘텐츠', tab: 'contents', how: 'both', perm: 'content.write', ask: '이 상품 매장 안내문 초안을 써서 O4O 에 저장해 줘', finish: '공개·QR 연결은 웹 콘텐츠·QR 화면에서 합니다.' },
    { key: 'qr-tv', label: 'QR·TV 화면 활용', tab: 'channels', how: 'web', perm: 'channels.manage', ask: null, finish: 'QR 만들기·TV 화면 구성·켜기는 웹에서 합니다.' },
    { key: 'pc', label: '매장 PC 연결', tab: 'pc', how: 'web', perm: 'pc.use', ask: null, finish: 'PC 연결 프로그램 설치·연결·업무 확인은 웹 매장 PC 화면에서 합니다. ChatGPT 연결에는 PC 업무가 들어 있지 않습니다.' },
  ],
  supplier: [
    { key: 'product-register', label: '상품 등록', tab: 'supplier-products', how: 'both', perm: 'products.submit', ask: '이 상품표를 O4O 상품 등록 전에 검사해 줘', finish: '운영자 검수 뒤 공통 상품이 됩니다. 결과는 웹 상품 등록 화면에서 봅니다.' },
    { key: 'offers', label: '공급 상품 관리', tab: 'offers', how: 'both', perm: 'offers.write', ask: '품절인 공급 상품과 재고 적은 상품 보여 줘', finish: '공급가·재고 일괄 수정은 확인 단계를 거칩니다. 엑셀 일괄 등록은 웹에서 합니다.' },
    { key: 'orders', label: '매장 발주 확인', tab: 'supplier-orders', how: 'both', perm: 'supplier_orders.read', ask: '접수 대기 중인 발주 보여 줘', finish: '발주 접수·출고 기록은 웹 받은 발주 화면에서 합니다.' },
    { key: 'proposal', label: '협업체 공급 제안', tab: 'supply-proposals', how: 'both', perm: 'supply_proposals.manage', ask: '내 공급 제안 진행 상태 알려 줘', finish: '제안 작성·보내기·철회는 웹에서 합니다.' },
  ],
  cooperative: [
    { key: 'members', label: '회원 매장 관리', tab: 'coop-members', how: 'both', perm: 'cooperatives.decide', ask: '우리 조합 참여 매장 목록 보여 줘', finish: '가입 승인·거절은 웹 참여 매장 화면에서 합니다.' },
    { key: 'notices', label: '공지·자료', tab: 'coop-notices', how: 'both', perm: 'coop_notices.manage', ask: '최근에 보낸 조합 공지 보여 줘', finish: '공지 작성·보내기와 자료 올리기는 웹에서 합니다.' },
    { key: 'supply', label: '공급 조건(공급 제안)', tab: 'coop-proposals', how: 'both', perm: 'coop_proposals.read', ask: '검토 대기 중인 공급 제안 보여 줘', finish: '제안 승인·거절은 웹 공급 제안 화면에서 합니다.' },
    { key: 'joint', label: '공동 발주 집계', tab: 'coop-orders', how: 'both', perm: 'coop_orders.read', ask: '이번 달 조합 조건 발주를 매장별로 합계 내 줘', finish: '집계표 내려받기는 웹 발주 집계 화면에서 합니다.' },
  ],
};
