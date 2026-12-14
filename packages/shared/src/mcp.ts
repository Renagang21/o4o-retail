/**
 * 외부 AI(MCP) 연결의 OAuth 동의 범위와 그 설명(서버·동의 화면·도구 문서가 같은 원본을 쓴다).
 * 범위는 큰 묶음일 뿐이고, 실제로 할 수 있는 일은 호출 때마다 사업체 종류·역할 권한 표로 서버가 판정한다.
 * ChatGPT 는 처음 연결 때 요청한 범위를 계속 쓰므로(추가 요청 없음) 플러그인은 처음부터 모든 범위를 요청한다.
 */
export const MCP_SCOPES = ['retail:read', 'retail:write', 'ledger:read', 'ledger:write', 'content:read', 'content:write', 'pc:use'] as const;
export type McpScopeName = (typeof MCP_SCOPES)[number];

/** 연결이 끊기지 않게 갱신 토큰을 받는 OIDC 범위 */
export const MCP_OFFLINE_SCOPE = 'offline_access';

/** 동의 화면·AI 연결 화면·도구 문서에 쓰는 설명. 시험이 도구 목록과 어긋나지 않는지 확인한다 */
export const mcpScopeLabels: Record<McpScopeName, string> = {
  'retail:read':
    '내 사업체(매장·공급자·협업체)의 상품·취급상품·공급 상품, 발주와 받은 발주·발주 분석, 오늘 할 일, 협업체 공지·회원·공급 제안, 판매 매장 모집, 업무 요약 보기',
  'retail:write':
    '취급상품 등록·판매가 수정, 발주 초안 작성·수정, 공급 상품 등록과 공급가·재고 수정, 상품 AI 자료 제출, 매장 QR 상품 안내 저장, 직원 호출 처리 완료, 판매 매장 모집 신청·결정 요청, 운영자 문의 (발주 보내기·결제·승인·게시는 화면에서 직접)',
  'ledger:read': '매장 거래장(거래명세서 기록)과 매장 판매·재고 기록 보기',
  'ledger:write': '거래명세서 사진을 읽어 거래장 초안 작성 (확정은 화면에서 직접)',
  'content:read': '콘텐츠 자료함·공급자 공유 자료·홈페이지 디자인 자료·QR 코드와 TV 화면 목록 보기',
  'content:write': '콘텐츠와 매장 홈페이지의 비공개 초안 저장 (공개·QR·TV·홈페이지 게시는 화면에서 직접)',
  'pc:use': '내 지정 매장 PC 에 업무 요청·결과 보기 (이미 실행 중인 프로그램에서 일함. 웹 열기·창 조작은 화면에서 확인해야 실행)',
};

export const oauthBaseScopeLabels: Record<string, string> = {
  offline_access: '다시 로그인하지 않아도 연결 유지(연결 해제 전까지)',
  openid: '로그인 확인',
  profile: '이름 보기',
  email: '이메일 보기',
};
