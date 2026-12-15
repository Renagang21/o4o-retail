import type { McpTool } from './define.js';

/**
 * 카카오 PlayMCP 도구 묶음(K2). 회원 역할로 MCP 를 나누지 않고 한 연결 주소에 모든 도구를 낸다.
 * - 공개 조회 3종은 mcp/play.ts 가 등록한다(로그인 없이). 여기 도구는 OAuth 로그인 뒤에만 실행된다(지연 인증).
 * - 도구 실행·권한 확인은 /mcp 와 같은 정의(mcp/tools/*)와 같은 등록(buildServer)을 쓴다. 바꾸는 것은 PlayMCP 기준의
 *   설명(영어 요약 + 서비스 영·국문 이름을 앞에 붙이고, 입력 규칙이 담긴 원래 설명은 뒤에 둔다. 1024자 이내)과 표시 이름(title)뿐이다.
 * - 도구 수 한도 20개(카카오). 공개 3 + 소비자 문의 2(mcp/play.ts) + workspace + 아래 = 그 안에서 유지한다(시험이 확인).
 */
export const PLAY_SERVICE = 'O4O Retail(오포오 리테일)';

export const PLAY_WORKSPACE = {
  title: '내 매장 확인',
  description: `Shows the signed-in ${PLAY_SERVICE} member's stores, roles and which tools each store can use. Call this first; other member tools need the orgId it returns.`,
};

export const PLAY_MEMBER_TOOLS: Record<string, { title: string; description: string }> = {
  get_today_tasks: {
    title: '오늘 할 일',
    description: `Lists today's work for one ${PLAY_SERVICE} store: orders to check, deliveries, customer requests and items waiting for the owner.`,
  },
  search_products: {
    title: '공통 상품 찾기',
    description: `Searches the ${PLAY_SERVICE} shared product catalog by barcode (exact), product name (partial) or category. Use it before adding a product to the store.`,
  },
  list_listings: {
    title: '판매 상품 보기',
    description: `Lists the products one ${PLAY_SERVICE} store sells and the store's own selling prices. Filter by name, brand or barcode; 200 rows per page.`,
  },
  add_listings: {
    title: '판매 상품 등록',
    description: `Adds shared catalog products to one ${PLAY_SERVICE} store's product list in one request (up to 200). Each row returns created, already or failed. Confirm the list with the user first.`,
  },
  update_listing_price: {
    title: '판매가 바꾸기',
    description: `Changes or clears the selling price of one product in a ${PLAY_SERVICE} store. Get listingId from list_listings and confirm the new price with the user first.`,
  },
  list_orders: {
    title: '발주 목록',
    description: `Lists one ${PLAY_SERVICE} store's purchase orders to suppliers with status, supplier and total. Filter by status or date.`,
  },
  create_order_draft: {
    title: '발주 초안 만들기',
    description: `Creates a purchase order draft to a supplier for one ${PLAY_SERVICE} store. It is not sent: the user reviews and sends it on the O4O Retail screen. Payment is made directly between the store and the supplier.`,
  },
  prepare_trade_document: {
    title: '거래명세서 사진 정리',
    description: `Prepares a supplier invoice (trade document) for one ${PLAY_SERVICE} store from a photo: the AI reads the photo and passes the items here. Nothing is saved to stock until the user confirms it on the screen.`,
  },
  list_customer_messages: {
    title: '고객 문의 보기',
    description: `Lists customer questions sent to one ${PLAY_SERVICE} store and the replies (latest 50). Set open to see only unanswered ones. Customer names and contacts are not shown.`,
  },
  reply_customer_message: {
    title: '고객 문의에 답하기',
    description: `Replies once to a customer question sent to one ${PLAY_SERVICE} store. Confirm the reply text with the user before sending; it cannot be edited later.`,
  },
  save_content_draft: {
    title: '매장 글 초안 저장',
    description: `Saves a draft post (product introduction, notice or event) for one ${PLAY_SERVICE} store. It is not published until the user publishes it on the screen.`,
  },
};

/** 그 도구의 PlayMCP 판(설명·표시 이름만 바꾼 사본). 묶음에 없으면 null */
export function playToolOf(t: McpTool): McpTool | null {
  const p = PLAY_MEMBER_TOOLS[t.name];
  if (!p) return null;
  return { ...t, description: `${p.description}\n\n${t.description}`, hints: { ...t.hints, title: p.title, idempotentHint: t.hints.idempotentHint ?? t.hints.readOnlyHint } };
}
