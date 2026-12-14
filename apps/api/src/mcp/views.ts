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

/**
 * 발주 상세: 배송지·공급자 연락처·택배사·송장번호는 AI(외부·내장)에 보내지 않는다(대표자 결정 2026-12-14).
 * 상태와 단계별 시각(접수·출고·배송 완료)은 그대로 주고, 배송 상세는 O4O 발주 화면에서 본다.
 */
const ORDER_DETAIL_DROP = ['shipTo', 'supplierContact', 'carrier', 'trackingNumber'];
export const orderDetail = (out: unknown) => {
  if (!out || typeof out !== 'object' || Array.isArray(out)) return out;
  return Object.fromEntries(Object.entries(out as Row).filter(([k]) => !ORDER_DETAIL_DROP.includes(k)));
};

/** 홈페이지 자료: 매장 주소·전화·영업시간은 {{필드}} 자리표시로 들어가므로 값은 보내지 않는다 */
const siteKit = (out: unknown) => {
  if (!out || typeof out !== 'object' || Array.isArray(out)) return out;
  const o = out as Row;
  const store = o.store && typeof o.store === 'object' ? (o.store as Row) : null;
  return store ? { ...o, store: { name: store.name, siteTitle: store.siteTitle, siteIntro: store.siteIntro } } : o;
};

export const AI_VIEWS: Record<string, (out: unknown) => unknown> = {
  list_orders: (out) => (Array.isArray(out) ? out.map(orderListRow) : out),
  get_order: orderDetail,
  get_supplier_order: orderDetail,
  get_site_kit: siteKit,
  list_supplier_orders: (out) => {
    if (!out || typeof out !== 'object' || Array.isArray(out)) return out;
    const o = out as Row;
    return { ...o, orders: Array.isArray(o.orders) ? o.orders.map(orderListRow) : o.orders };
  },
};

export const aiView = (tool: string, out: unknown) => (AI_VIEWS[tool] ? AI_VIEWS[tool](out) : out);
