/**
 * 외부 AI 결과 보기(도구별). 업무 함수 결과는 화면용 그대로 두고, 외부 AI 로 보낼 때 도구마다 칸을 고른다
 * (WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1 R1-7). 공통 개인정보·내부 식별자 제거는 sanitize.ts 가 따로 한다.
 */
type Row = Record<string, unknown>;

/** 발주 목록 줄: 배송지·택배사·송장번호와 단계별 시각 묶음은 목록에서 빼고(상세 get_order 에서만) 일에 필요한 칸만 */
const ORDER_LIST_DROP = ['shipTo', 'carrier', 'trackingNumber', 'acceptedAt', 'shippedAt', 'deliveredAt', 'closedAt', 'memo'];
const orderListRow = (r: unknown) => {
  if (!r || typeof r !== 'object') return r;
  return Object.fromEntries(Object.entries(r as Row).filter(([k]) => !ORDER_LIST_DROP.includes(k)));
};

export const AI_VIEWS: Record<string, (out: unknown) => unknown> = {
  list_orders: (out) => (Array.isArray(out) ? out.map(orderListRow) : out),
  list_supplier_orders: (out) => {
    if (!out || typeof out !== 'object' || Array.isArray(out)) return out;
    const o = out as Row;
    return { ...o, orders: Array.isArray(o.orders) ? o.orders.map(orderListRow) : o.orders };
  },
};

export const aiView = (tool: string, out: unknown) => (AI_VIEWS[tool] ? AI_VIEWS[tool](out) : out);
