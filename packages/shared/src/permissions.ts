import type { MemberRole, OrgKind } from './index.js';

/**
 * 역할별 업무 권한. 한 곳에서만 정의한다(Core organization 계약).
 * 서버(requireOrg·내장 AI·외부 AI 도구 목록)와 웹(메뉴·단추)이 같은 표를 쓴다. 최종 거절은 언제나 서버 requireOrg.
 * 바꾸면 test/permissions.test.ts 의 고정 표가 깨진다: PR·CHECK 에 'Core 계약 변경(권한 의미)'과 소비처를 적는다.
 * 기능별 유료 권한(entitlement)은 두지 않는다 (ADR-0001 2장).
 */
export const permissions = {
  'org.read': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager', 'staff'] },
  /** 사업체 이름·주소·연락처 고치기 */
  'org.profile': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager'] },
  'members.read': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager'] },
  'members.invite': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager'] },
  'members.approve': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner'] },
  'products.submit': { kinds: ['store', 'supplier'], roles: ['owner', 'manager'] },
  'listings.read': { kinds: ['store'], roles: ['owner', 'manager', 'staff'] },
  'listings.write': { kinds: ['store'], roles: ['owner', 'manager'] },
  'orders.read': { kinds: ['store'], roles: ['owner', 'manager', 'staff'] },
  'orders.write': { kinds: ['store'], roles: ['owner', 'manager', 'staff'] },
  /** 발주 보내기·취소·받음 확인: 직원은 초안까지만(약국: 직원은 장바구니, 경영자가 결정) */
  'orders.submit': { kinds: ['store'], roles: ['owner', 'manager'] },
  /** 공급자가 받은 발주 */
  'supplier_orders.read': { kinds: ['supplier'], roles: ['owner', 'manager', 'staff'] },
  'supplier_orders.manage': { kinds: ['supplier'], roles: ['owner', 'manager'] },
  'cooperatives.apply': { kinds: ['store'], roles: ['owner'] },
  'billing.read': { kinds: ['store'], roles: ['owner', 'manager'] },
  /** 이용계약 보기·해지 신청(경영자 전용). 구독 해지(billing.manage)와 다르다 */
  'contract.read': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager'] },
  'contract.manage': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner'] },
  /** 결제수단 등록·해지는 경영자 전용 (WO 4장: 경영자 전용 결정/결제 보호) */
  'billing.manage': { kinds: ['store'], roles: ['owner'] },
  /** 상품 AI 자료(외부 AI 조사 결과) 제출 */
  'products.info.submit': { kinds: ['store', 'supplier'], roles: ['owner', 'manager'] },
  'offers.read': { kinds: ['supplier'], roles: ['owner', 'manager', 'staff'] },
  /** 공급자 상품 일괄 등록·공급가·재고 수정 */
  'offers.write': { kinds: ['supplier'], roles: ['owner', 'manager'] },
  /** 사진 거래장(거래명세서): 매장 경영자료라 직원은 제외 */
  'ledger.read': { kinds: ['store'], roles: ['owner', 'manager'] },
  'ledger.write': { kinds: ['store'], roles: ['owner', 'manager'] },
  /** 매장 판매·재고 수집(POS 내보내기 자료): 경영자료라 직원 제외. 수집 켜기·받을 항목은 경영자만 */
  'sales.read': { kinds: ['store'], roles: ['owner', 'manager'] },
  'sales.write': { kinds: ['store'], roles: ['owner', 'manager'] },
  'sales.settings': { kinds: ['store'], roles: ['owner'] },
  /** 콘텐츠 자료함: 공급자는 원본, 매장은 사본·제작물 */
  /** 콘텐츠: 매장 자기 자료, 공급자·협업체 원본(협업체 자료는 승인된 회원 매장에만 공유) */
  'content.read': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager', 'staff'] },
  'content.write': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager'] },
  /** 공급자·협업체 공유 콘텐츠 둘러보기·가져오기(사본). 매장만 */
  'content.import': { kinds: ['store'], roles: ['owner', 'manager'] },
  /** 공개 채널(QR·화면·홈페이지)은 매장 경영자·관리자가 켠다 */
  'channels.read': { kinds: ['store'], roles: ['owner', 'manager', 'staff'] },
  'channels.manage': { kinds: ['store'], roles: ['owner', 'manager'] },
  /** 태블릿 직원 호출 처리: 매장 누구나 */
  'consult.handle': { kinds: ['store'], roles: ['owner', 'manager', 'staff'] },
  /** 고객 문의(모두의 AI 매장 서비스): 매장 누구나 보고 답한다 */
  'messages.read': { kinds: ['store'], roles: ['owner', 'manager', 'staff'] },
  'messages.write': { kinds: ['store'], roles: ['owner', 'manager', 'staff'] },
  /** 판매 매장 모집: 공급자가 열고, 매장 경영자만 신청한다(약국과 같음) */
  'recruitments.read': { kinds: ['store', 'supplier'], roles: ['owner', 'manager', 'staff'] },
  'recruitments.manage': { kinds: ['supplier'], roles: ['owner', 'manager'] },
  'recruitments.apply': { kinds: ['store'], roles: ['owner'] },
  /** 매장 참여형 상품 런칭: 참여 의사 등록은 매장 경영자만 */
  'fundings.read': { kinds: ['store', 'supplier'], roles: ['owner', 'manager'] },
  'fundings.manage': { kinds: ['supplier'], roles: ['owner', 'manager'] },
  'fundings.join': { kinds: ['store'], roles: ['owner'] },
  /** 크리에이터 캠페인 */
  'campaigns.manage': { kinds: ['supplier'], roles: ['owner', 'manager'] },
  /** 매장 PC 연결·업무 요청: 내가 연결한 PC 에만 보낸다 */
  'pc.use': { kinds: ['store', 'supplier'], roles: ['owner', 'manager', 'staff'] },
  /** 다른 구성원이 연결한 PC 보기·해제 */
  'pc.manage': { kinds: ['store', 'supplier'], roles: ['owner', 'manager'] },
  'cooperatives.decide': { kinds: ['cooperative'], roles: ['owner', 'manager'] },
  /** 조합 소개·가입기준·운영 규칙·제공 기능 */
  'coop.profile': { kinds: ['cooperative'], roles: ['owner', 'manager'] },
  /** 조합 공급 조건: 공급자가 조합을 찾아 제안하고, 조합 운영진이 승인·반려한다 */
  'supply_proposals.read': { kinds: ['supplier'], roles: ['owner', 'manager', 'staff'] },
  'supply_proposals.manage': { kinds: ['supplier'], roles: ['owner', 'manager'] },
  'coop_proposals.read': { kinds: ['cooperative'], roles: ['owner', 'manager', 'staff'] },
  'coop_proposals.decide': { kinds: ['cooperative'], roles: ['owner', 'manager'] },
  /** 협업체 자체 발주 집계: 자기 조건으로 들어온 회원 매장 발주만(다른 협업체·연합 집계 없음) */
  'coop_orders.read': { kinds: ['cooperative'], roles: ['owner', 'manager'] },
  /** 협업체 공지: 운영진이 쓰고, 참여 매장 전원이 읽는다(확인 현황 추적은 2026-12-09 제거) */
  'coop_notices.manage': { kinds: ['cooperative'], roles: ['owner', 'manager'] },
  'coop_notices.read': { kinds: ['store'], roles: ['owner', 'manager', 'staff'] },
  /** 경영자 넘기기는 현재 경영자만 */
  'org.transfer': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner'] },
  /** 내장 업무 AI(대화·음성). 매장 구독이 제한되면 쓰지 못한다 */
  'ai.use': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner', 'manager', 'staff'] },
  /** 사업체 활동 기록(누가 무엇을 했는지) — 경영자만 */
  'activity.read': { kinds: ['store', 'supplier', 'cooperative'], roles: ['owner'] },
} as const satisfies Record<string, { kinds: readonly OrgKind[]; roles: readonly MemberRole[] }>;

export type Permission = keyof typeof permissions;

/** 사업체 종류·역할로 권한이 있는지(화면·신호 계산용. 요청 검증은 서버 requireOrg 가 한다) */
export function hasPermission(kind: OrgKind, role: MemberRole, p: Permission): boolean {
  const rule = permissions[p] as { kinds: readonly OrgKind[]; roles: readonly MemberRole[] };
  return rule.kinds.includes(kind) && rule.roles.includes(role);
}
