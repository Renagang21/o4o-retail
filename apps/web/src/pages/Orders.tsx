import {
  orderStatusLabel,
  orderStatuses,
  productCategories,
  productCategoryLabel,
  stockStateLabel,
  taxTypeLabel,
  type OrderStatus,
  type ProductCategory,
  type StockState,
  type TaxType,
} from '@o4o-retail/shared';
import { useRef, useState } from 'react';
import { OrderAnalysis } from './OrderAnalysis';
import { api, can, downloadFile, type MembershipView } from '../api';
import { Badge, DataTable, Empty, ErrorNote, ListWorkspace, Section, confirmDialog, formatDate, formatWon, listState, useAction, useListQuery, useLoad, usePage } from '../ui';
import { useOpenRecord } from '../parts/workTarget';
import { printOrderSheet } from '../print';

interface SupplyOffer {
  offerId: string;
  supplyPriceWon: number;
  stockState: StockState;
  listed: boolean;
  /** 내가 회원인 조합의 적용 중 공급가 */
  coopPrices: { cooperativeOrgId: string; name: string; unitPriceWon: number; proposalId: string; kind: 'regular' | 'event'; eventEndsOn: string | null }[];
  supplier: { id: string; name: string; minOrderWon: number | null; orderNote: string | null };
  product: {
    id: string;
    name: string;
    barcode: string | null;
    brand: string | null;
    category: ProductCategory | null;
    spec: string | null;
    taxType: TaxType | null;
  };
}
interface OrderSummary {
  id: string;
  status: OrderStatus;
  memo: string | null;
  supplierOrgId: string | null;
  supplierName: string | null;
  totalWon: number | null;
  itemCount: number;
  submittedAt: string | null;
  createdAt: string;
}
export interface OrderDetail extends OrderSummary {
  carrier: string | null;
  trackingNumber: string | null;
  shippedAt: string | null;
  acceptedAt: string | null;
  deliveredAt: string | null;
  closedAt: string | null;
  closeReason: string | null;
  /** 보낼 때 남긴 매장 배송지 */
  shipTo: { name: string; address: string | null; phone: string | null } | null;
  items: { productId: string; name: string; barcode: string | null; quantity: number; unitPriceWon: number | null }[];
  /** 공급자가 수량을 줄여 접수했을 때의 사유 */
  /** 공급자 발주 조건(안내용) */
  supplierTerms: { minOrderWon: number | null; orderNote: string | null; supplyTotalWon: number | null; shortWon: number | null } | null;
  /** 보낸 발주에서만: 공급자 연락처 */
  supplierContact?: { phone: string | null; address: string | null } | null;
  /** 조합 공급 조건으로 보낸 발주 */
  cooperativeName: string | null;
  shippingFeeWon: number | null;
}

/** 매장이 회원인 조합의 적용 중 공급 조건 */
export interface CoopTerms {
  proposalId: string;
  kind: 'regular' | 'event';
  eventStartsOn: string | null;
  eventEndsOn: string | null;
  cooperative: { id: string; name: string };
  supplier: { id: string; name: string };
  minOrderWon: number;
  shippingFeeWon: number;
  freeShippingOverWon: number | null;
  note: string;
  items: { offerId: string; productId: string; name: string; supplyPriceWon: number; unitPriceWon: number }[];
}

/** 조합 조건으로 본 이 초안의 합계·배송비·최소 주문 부족액 */
export function coopEstimate(t: CoopTerms, items: { productId: string; quantity: number; unitPriceWon: number | null }[], general: Map<string, number>) {
  const price = new Map(t.items.map((i) => [i.productId, i.unitPriceWon]));
  const total = items.reduce((a, i) => a + (price.get(i.productId) ?? general.get(i.productId) ?? i.unitPriceWon ?? 0) * i.quantity, 0);
  const shipping = t.freeShippingOverWon != null && total >= t.freeShippingOverWon ? 0 : t.shippingFeeWon;
  return { total, shipping, short: Math.max(0, t.minOrderWon - total), applied: items.filter((i) => price.has(i.productId)).length };
}

export const orderTone = (s: OrderStatus) =>
  s === 'delivered' ? 'ok' : s === 'rejected' || s === 'cancelled' ? 'bad' : s === 'draft' ? 'neutral' : 'warn';
const stockTone = (s: StockState) => (s === 'out' ? 'bad' : s === 'low' ? 'warn' : 'neutral');

/**
 * 발주: 공급 상품 찾기 → 공급자별 초안 → (경영자·관리자) 보내기 → 공급자 접수·출고 → 받음.
 * 대금은 O4O 밖에서 공급자와 직접 주고받는다.
 */
export function Orders({ m }: { m: MembershipView }) {
  const canSubmit = can(m, 'orders.submit');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ProductCategory | ''>('');
  // 공급 상품은 서버가 이름순 100개씩 준다. 100개가 꽉 차면 ‘더 보기’로 같은 조건의 다음 100개를 이어 붙인다
  const OFFER_PAGE = 100;
  const offerUrl = (offset = 0) => {
    const p = new URLSearchParams();
    if (query) p.set('q', query);
    if (category) p.set('category', category);
    if (offset) p.set('offset', String(offset));
    return `/api/org/supply-offers${p.size ? `?${p}` : ''}`;
  };
  const [moreOffers, setMoreOffers] = useState<SupplyOffer[]>([]);
  const [offersFull, setOffersFull] = useState(false);
  const firstOffers = useLoad(async () => {
    setMoreOffers([]);
    const rows = await api<SupplyOffer[]>(offerUrl(), { org: m.orgId });
    setOffersFull(rows.length === OFFER_PAGE);
    return rows;
  }, [m.orgId, query, category]);
  const offers = { ...firstOffers, data: firstOffers.data ? [...firstOffers.data, ...moreOffers] : null };
  const moreAction = useAction();
  const loadMoreOffers = () =>
    moreAction.run(async () => {
      const shown = offers.data ?? [];
      const rows = await api<SupplyOffer[]>(offerUrl(shown.length), { org: m.orgId });
      const seen = new Set(shown.map((o) => o.offerId));
      setMoreOffers([...moreOffers, ...rows.filter((o) => !seen.has(o.offerId))]);
      setOffersFull(rows.length === OFFER_PAGE);
    });
  // 배송지(매장 주소)가 비어 있으면 보내기 전에 알린다
  const profile = useLoad(
    () => (canSubmit ? api<{ address: string | null }>('/api/org/profile', { org: m.orgId }) : Promise.resolve(null)),
    [m.orgId],
  );
  const noAddress = canSubmit && profile.data != null && !profile.data.address;
  // 발주 목록: 상태·기간으로 거르고 50건씩 더 본다
  const PAGE = 50;
  // 상태·기간 조건은 주소(?orders.status= 등)에 남아 새로 고침·뒤로 가기에도 같은 목록이 열린다
  const [filter, setFilter] = useListQuery('orders', { status: '', from: '', to: '' });
  const listQuery = (before?: string) => {
    const p = new URLSearchParams({ limit: String(PAGE) });
    if (filter.status) p.set('status', filter.status);
    if (filter.from) p.set('from', filter.from);
    if (filter.to) p.set('to', filter.to);
    if (before) p.set('before', before);
    return `/api/org/orders?${p}`;
  };
  const [more, setMore] = useState<OrderSummary[]>([]);
  const [morePageFull, setMorePageFull] = useState(true);
  const orders = useLoad(async () => {
    setMore([]);
    setMorePageFull(true);
    return api<OrderSummary[]>(listQuery(), { org: m.orgId });
  }, [m.orgId, filter.status, filter.from, filter.to]);
  const orderList = [...(orders.data ?? []), ...more];
  const hasMore = orders.data?.length === PAGE && morePageFull;
  const orderPage = usePage(orderList, filter);
  const filtered = !!(filter.status || filter.from || filter.to);
  // 담은 상품: 검색·분류를 바꿔도 남도록 공급 상품 정보와 함께 따로 보관한다
  const [cart, setCart] = useState<Record<string, { offer: SupplyOffer; qty: string }>>({});
  const qtyOf = (offerId: string) => cart[offerId]?.qty ?? '';
  const setQty = (o: SupplyOffer, v: string) =>
    setCart((c) => {
      const next = { ...c };
      if (v === '' || Number(v) <= 0) delete next[o.offerId];
      else next[o.offerId] = { offer: o, qty: v };
      return next;
    });
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const action = useAction();
  const draftAction = useAction();
  const [cancelReason, setCancelReason] = useState('');
  const requestIds = useRef<Record<string, string>>({});

  // 고른 상품을 공급자별로 묶는다 (발주는 공급자마다 하나)
  const picked = Object.values(cart)
    .filter((c) => Number(c.qty) > 0)
    .map((c) => c.offer);
  const qty: Record<string, string> = Object.fromEntries(Object.entries(cart).map(([k, v]) => [k, v.qty]));
  const bySupplier = new Map<string, { name: string; supplier: SupplyOffer['supplier']; items: SupplyOffer[] }>();
  for (const o of picked) {
    const g = bySupplier.get(o.supplier.id) ?? { name: o.supplier.name, supplier: o.supplier, items: [] };
    g.items.push(o);
    bySupplier.set(o.supplier.id, g);
  }

  const makeDrafts = () =>
    draftAction.run(async () => {
      let last: OrderDetail | null = null;
      for (const [supplierOrgId, g] of bySupplier) {
        requestIds.current[supplierOrgId] ??= crypto.randomUUID();
        last = await api<OrderDetail>('/api/org/orders', {
          method: 'POST',
          org: m.orgId,
          body: {
            requestId: requestIds.current[supplierOrgId],
            supplierOrgId,
            items: g.items.map((o) => ({ productId: o.product.id, quantity: Number(qty[o.offerId]) })),
          },
        });
        delete requestIds.current[supplierOrgId];
        // 이 공급자 초안은 만들었으니 담은 목록에서 바로 뺀다(뒤 공급자에서 실패해 다시 눌러도 중복되지 않게)
        const done = new Set(g.items.map((o) => o.offerId));
        setCart((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !done.has(k))));
      }
      show(last);
      await orders.reload();
    });

  const [edit, setEdit] = useState<Record<string, string>>({});
  // 초안을 보낼 때 고르는 공급 조건(일반 공급가 또는 회원 조합 조건의 proposalId: 상시·이벤트)
  const [coopChoice, setCoopChoice] = useState('');
  const coopTerms = useLoad(
    () =>
      detail?.status === 'draft' && detail.supplierOrgId && canSubmit
        ? api<CoopTerms[]>(`/api/org/coop-supply-terms?supplierOrgId=${detail.supplierOrgId}`, { org: m.orgId })
        : Promise.resolve([] as CoopTerms[]),
    [m.orgId, detail?.id, detail?.status],
  );
  const show = (d: OrderDetail | null) => {
    setDetail(d);
    setEdit({});
    setCoopChoice('');
  };
  const open = (id: string) => action.run(async () => show(await api<OrderDetail>(`/api/org/orders/${id}`, { org: m.orgId })));
  // 알림에서 연 발주(?orders.open=): 열지 못하면 아래쪽 오류 대신 목록 위에 안내한다
  const record = useOpenRecord('orders', !offers.loading && !profile.loading && !orders.loading, async (id) => {
    const ok = await open(id);
    if (!ok) action.clear();
    return ok;
  }, '발주를');
  const draftItems = (detail?.items ?? [])
    .map((i) => ({ productId: i.productId, quantity: Number(edit[i.productId] ?? i.quantity) }))
    .filter((i) => Number.isInteger(i.quantity) && i.quantity > 0);
  const saveDraft = () =>
    action.run(async () => {
      show(await api<OrderDetail>(`/api/org/orders/${detail!.id}/items`, { method: 'POST', org: m.orgId, body: { items: draftItems } }));
      await orders.reload();
    });
  const act = (path: string, body: unknown = {}) =>
    action.run(async () => {
      const id = detail!.id;
      try {
        show(await api<OrderDetail>(`/api/org/orders/${id}/${path}`, { method: 'POST', org: m.orgId, body }));
      } catch (e) {
        // 그사이 공급자가 처리했으면(예: 접수한 뒤 취소 시도) 지금 상태로 다시 보여 주고 안내는 그대로 띄운다
        await api<OrderDetail>(`/api/org/orders/${id}`, { org: m.orgId }).then(show, () => undefined);
        await orders.reload();
        throw e;
      }
      await orders.reload();
    });

  return (
    <div className="stack">
      <Section title="공급 상품" aside={<span className="muted">대금은 공급자와 직접 주고받습니다</span>}>
        <p className="small muted">
          종이 주문전표·발주 메모는 연결한 외부 AI(ChatGPT·Claude 등)에 사진을 보여 주고 “발주 초안으로 만들어 줘”라고 하면 공급 상품을 찾아 초안을 만듭니다. 보내기 전에 아래 초안을 사진과 대조하세요.
        </p>
        <form
          className="form-inline"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(q.trim());
          }}
        >
          <input placeholder="상품명·브랜드·바코드" value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} aria-label="공급 상품 검색" />
          <select value={category} onChange={(e) => setCategory(e.target.value as ProductCategory | '')} aria-label="상품 분류">
            <option value="">전체 분류</option>
            {productCategories.map((c) => (
              <option key={c} value={c}>
                {productCategoryLabel[c]}
              </option>
            ))}
          </select>
          <button className="btn">찾기</button>
        </form>
        {offers.data?.length === 0 && <Empty>찾는 공급 상품이 없습니다. 승인된 공급자가 검수된 상품을 판매 중일 때 보입니다.</Empty>}
        {offers.data && offers.data.length > 0 && (
          <DataTable
            caption="공급 상품"
            rows={offers.data}
            rowKey={(o) => o.offerId}
            columns={[
              {
                key: 'product',
                header: '상품 · 공급자',
                cell: (o) => (
                  <>
                    {o.product.name} {o.listed && <Badge tone="ok">취급 중</Badge>}
                    <div className="muted small">
                      {[
                        o.supplier.name,
                        o.product.brand,
                        o.product.spec,
                        o.product.category && productCategoryLabel[o.product.category],
                        o.product.taxType === 'exempt' && taxTypeLabel.exempt,
                        o.product.barcode,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </>
                ),
              },
              {
                key: 'price',
                header: '공급가 · 재고',
                num: true,
                cell: (o) => (
                  <>
                    {formatWon(o.supplyPriceWon)}
                    {o.coopPrices.map((c) => (
                      <div key={c.proposalId} className="small muted" title="조합 공급 조건으로 보낼 때의 공급가">
                        {c.name} {c.kind === 'event' && `이벤트(~${c.eventEndsOn}) `}
                        {formatWon(c.unitPriceWon)}
                      </div>
                    ))}
                    <div>
                      <Badge tone={stockTone(o.stockState)}>{stockStateLabel[o.stockState]}</Badge>
                    </div>
                  </>
                ),
              },
              {
                key: 'qty',
                header: '수량',
                num: true,
                cell: (o) => (
                  <input
                    className="input-sm num input-qty"
                    type="number"
                    min={0}
                    max={100000}
                    disabled={o.stockState === 'out'}
                    value={qtyOf(o.offerId)}
                    onChange={(e) => setQty(o, e.target.value)}
                    aria-label={`${o.product.name} 수량`}
                  />
                ),
              },
            ]}
          />
        )}
        {offersFull && (offers.data?.length ?? 0) <= 10_000 && (
          <div className="row-actions">
            <button className="btn btn-sm" disabled={moreAction.busy} onClick={() => void loadMoreOffers()}>
              공급 상품 더 보기
            </button>
          </div>
        )}
        <ErrorNote error={moreAction.error} />
        {bySupplier.size > 0 && (
          <div className="cart" aria-label="담은 상품">
            <ul className="small">
              {picked.map((o) => (
                <li key={o.offerId}>
                  {o.product.name} × {qty[o.offerId]} <span className="muted">({o.supplier.name})</span>{' '}
                  <button className="link" onClick={() => setQty(o, '')} aria-label={`${o.product.name} 빼기`}>
                    빼기
                  </button>
                </li>
              ))}
            </ul>
            <div className="form-inline">
              <span>
                {[...bySupplier.values()].map((g) => `${g.name} ${g.items.length}개`).join(', ')} — 공급자마다 초안을 하나씩 만듭니다.
              </span>
              <button className="btn btn-primary" disabled={draftAction.busy} onClick={makeDrafts}>
                발주 초안 만들기
              </button>
            </div>
          </div>
        )}
        <ErrorNote error={draftAction.error} />
        {[...bySupplier.values()]
          .filter((g) => g.supplier.minOrderWon != null || g.supplier.orderNote)
          .map((g) => {
            const sum = g.items.reduce((a, o) => a + o.supplyPriceWon * Number(qty[o.offerId]), 0);
            const short = g.supplier.minOrderWon != null ? g.supplier.minOrderWon - sum : 0;
            return (
              <p key={g.supplier.id} className="note small">
                <strong>{g.name}</strong>
                {g.supplier.minOrderWon != null && (
                  <> · 최소 주문 {formatWon(g.supplier.minOrderWon)} {short > 0 ? `— ${formatWon(short)} 더 담으면 맞습니다` : '— 맞음'}</>
                )}
                {g.supplier.orderNote && <> · {g.supplier.orderNote}</>}
              </p>
            );
          })}
        <ErrorNote error={offers.error} loads={[offers]} />
      </Section>

      {record.missing && (
        <p id="orders-record" className="note note-warn record-anchor" role="status">
          {record.missing}
        </p>
      )}
      <ListWorkspace
        title="발주 목록"
        actions={
          <button className="btn btn-sm" disabled={action.busy}
            title="지금 거르기 조건(상태·기간)대로 내려받습니다. 초안은 빠집니다"
            onClick={() => {
              // 화면에서 고른 상태·기간 그대로(초안은 보낸 발주가 아니라 CSV 에 없음)
              const p = new URLSearchParams();
              if (filter.status && filter.status !== 'draft') p.set('status', filter.status);
              if (filter.from) p.set('from', filter.from);
              if (filter.to) p.set('to', filter.to);
              void action.run(() => downloadFile(`/api/org/orders/export${p.size ? `?${p}` : ''}`, m.orgId, '발주내역.csv'));
            }}
          >
            내려받기(CSV)
          </button>
        }
        filters={
          <>
            <select aria-label="상태" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
              <option value="">모든 상태</option>
              {orderStatuses.map((st) => (
                <option key={st} value={st}>
                  {orderStatusLabel[st]}
                </option>
              ))}
            </select>
            <label>
              시작일 <input type="date" value={filter.from} onChange={(e) => setFilter({ ...filter, from: e.target.value })} />
            </label>
            <label>
              종료일 <input type="date" value={filter.to} onChange={(e) => setFilter({ ...filter, to: e.target.value })} />
            </label>
            {filtered && (
              <button className="btn btn-sm" onClick={() => setFilter({ status: '', from: '', to: '' })}>
                전체 보기
              </button>
            )}
          </>
        }
        {...listState(orders)}
        isEmpty={orderList.length === 0}
        filterActive={filtered}
        emptyMessage="발주가 없습니다."
        noResultsMessage="조건에 맞는 발주가 없습니다."
        pagination={
          <>
            {orderPage.pagination}
            {hasMore && (
              <button
                className="btn btn-sm"
                disabled={action.busy}
                onClick={() =>
                  action.run(async () => {
                    const last = orderList[orderList.length - 1]!;
                    const page = await api<OrderSummary[]>(listQuery(last.createdAt), { org: m.orgId });
                    setMore([...more, ...page]);
                    setMorePageFull(page.length === PAGE);
                  })
                }
              >
                이전 발주 더 불러오기
              </button>
            )}
          </>
        }
      >
        <DataTable
          caption="발주 목록"
          rows={orderPage.rows}
          rowKey={(o) => o.id}
          columns={[
            { key: 'supplier', header: '공급자', cell: (o) => o.supplierName ?? '공급자 미정' },
            { key: 'items', header: '품목·금액', className: 'muted', cell: (o) => `${o.itemCount}개 품목${o.totalWon != null ? ` · ${formatWon(o.totalWon)}` : ''}` },
            { key: 'status', header: '상태', cell: (o) => <Badge tone={orderTone(o.status)}>{orderStatusLabel[o.status]}</Badge> },
            { key: 'date', header: '날짜', className: 'muted', cell: (o) => formatDate(o.submittedAt ?? o.createdAt) },
          ]}
          menu={(o) => ({ name: o.supplierName ?? '발주', actions: [], inline: { label: '열기', onClick: () => open(o.id) } })}
          rowClassName={(o) => (detail?.id === o.id ? 'is-picked' : undefined)}
        />
      </ListWorkspace>
      {detail && (
        <section className="card record-anchor" id="orders-record" aria-label="발주 상세">
          <div className="detail">
            <h3>
              {detail.supplierName ?? '공급자 미정'} <Badge tone={orderTone(detail.status)}>{orderStatusLabel[detail.status]}</Badge>
            </h3>
            {detail.supplierTerms && (
              <p className="note small">
                공급자 안내
                {detail.supplierTerms.minOrderWon != null && (
                  <>
                    {' '}
                    · 최소 주문 {formatWon(detail.supplierTerms.minOrderWon)}
                    {detail.status === 'draft' && detail.supplierTerms.shortWon != null &&
                      (detail.supplierTerms.shortWon > 0 ? ` — 지금 공급가 합계로 ${formatWon(detail.supplierTerms.shortWon)} 부족(보낼 수는 있습니다)` : ' — 맞음')}
                  </>
                )}
                {detail.supplierTerms.orderNote && <> · {detail.supplierTerms.orderNote}</>}
              </p>
            )}
            {detail.status === 'draft' && noAddress && (
              <p className="note note-warn small" role="status">
                매장 주소가 비어 있어 공급자가 배송지를 알 수 없습니다. ‘사업체 정보’에서 주소와 전화를 먼저 적어 주세요.
              </p>
            )}
            {detail.shipTo && (
              <p className="small muted">
                배송지: {[detail.shipTo.name, detail.shipTo.address ?? '주소 없음', detail.shipTo.phone].filter(Boolean).join(' · ')}
              </p>
            )}
            {detail.supplierContact && (
              <p className="small muted">
                공급자 연락처: {[detail.supplierContact.phone ?? '전화 없음', detail.supplierContact.address].filter(Boolean).join(' · ')}
              </p>
            )}
            {detail.status !== 'draft' && (
              <button
                className="btn btn-sm"
                onClick={() =>
                  printOrderSheet({
                    id: detail.id,
                    statusLabel: orderStatusLabel[detail.status],
                    submittedAt: detail.submittedAt,
                    from: detail.shipTo ?? { name: m.name },
                    to: { name: detail.supplierName ?? '공급자', ...detail.supplierContact },
                    items: detail.items,
                    totalWon: detail.totalWon,
                    cooperativeName: detail.cooperativeName,
                    shippingFeeWon: detail.shippingFeeWon,
                    memo: detail.memo,
                  })
                }
              >
                발주서 인쇄
              </button>
            )}
            <DataTable
              caption="발주 품목"
              rows={detail.items}
              rowKey={(i) => i.productId}
              columns={[
                { key: 'name', header: '상품', cell: (i) => i.name },
                {
                  key: 'qty',
                  header: '수량',
                  num: true,
                  cell: (i) =>
                    detail.status === 'draft' ? (
                      <input
                        className="input-sm num"
                        type="number"
                        min={0}
                        max={100000}
                        value={edit[i.productId] ?? String(i.quantity)}
                        onChange={(e) => setEdit({ ...edit, [i.productId]: e.target.value })}
                        aria-label={`초안 ${i.name} 수량`}
                      />
                    ) : (
                      i.quantity
                    ),
                },
                { key: 'unit', header: '공급가', num: true, cell: (i) => formatWon(i.unitPriceWon) },
                { key: 'sum', header: '금액', num: true, cell: (i) => (i.unitPriceWon == null ? '—' : formatWon(i.unitPriceWon * i.quantity)) },
              ]}
            />
            {detail.status === 'draft' && Object.keys(edit).length > 0 && (
              <div className="form-inline">
                <span className="muted small">0 으로 두면 그 상품을 뺍니다.</span>
                <button className="btn" disabled={action.busy || draftItems.length === 0} onClick={saveDraft}>
                  수량 저장
                </button>
              </div>
            )}
            {detail.totalWon != null && (
              <p>
                합계 {formatWon(detail.totalWon)} (보낼 때 공급가로 고정)
                {detail.shippingFeeWon != null && ` + 배송비 ${formatWon(detail.shippingFeeWon)}`}
              </p>
            )}
            {detail.memo && <p className="muted">메모: {detail.memo}</p>}
            {detail.carrier && (
              <p>
                출고: {detail.carrier} {detail.trackingNumber} {detail.shippedAt && `(${formatDate(detail.shippedAt)})`}
              </p>
            )}
            {detail.closeReason && <p className="muted">사유: {detail.closeReason}</p>}
            {detail.cooperativeName && (
              <p className="small">
                <Badge tone="ok">{detail.cooperativeName} 조합 조건</Badge> 배송비 {formatWon(detail.shippingFeeWon ?? 0)}
              </p>
            )}
            {detail.status === 'draft' && canSubmit && (coopTerms.data?.length ?? 0) > 0 && (
              <fieldset className="choice-list">
                <legend>적용할 공급 조건</legend>
                <label className="check">
                  <input type="radio" name="coop-terms" checked={coopChoice === ''} onChange={() => setCoopChoice('')} /> 일반 공급가
                </label>
                {coopTerms.data!.map((t) => {
                  const general = new Map((offers.data ?? []).filter((o) => o.supplier.id === detail.supplierOrgId).map((o) => [o.product.id, o.supplyPriceWon]));
                  const est = coopEstimate(t, detail.items, general);
                  return (
                    <label key={t.proposalId} className="check">
                      <input type="radio" name="coop-terms" checked={coopChoice === t.proposalId} onChange={() => setCoopChoice(t.proposalId)} />{' '}
                      <strong>{t.cooperative.name}</strong> {t.kind === 'event' ? `이벤트 공급(${t.eventStartsOn}~${t.eventEndsOn})` : '조합 조건'} — 예상 {formatWon(est.total)} + 배송비 {formatWon(est.shipping)}
                      <span className="muted small">
                        {' '}
                        (조합가 적용 {est.applied}/{detail.items.length}개 · 최소 주문 {formatWon(t.minOrderWon)}
                        {t.freeShippingOverWon != null && ` · ${formatWon(t.freeShippingOverWon)} 이상 무료 배송`})
                      </span>
                      {est.short > 0 && <Badge tone="warn">{formatWon(est.short)} 부족</Badge>}
                      {t.note && <div className="muted small">{t.note}</div>}
                    </label>
                  );
                })}
                <p className="muted small">
                  보낼 때 서버가 조합 회원 자격과 조건을 다시 확인합니다. 조건에 없는 상품은 일반 공급가로 계산됩니다. 이벤트 공급은 기간과 수량 한도(전체·매장당·1회)를 넘으면 보내지 않습니다.
                </p>
              </fieldset>
            )}
            {detail.status === 'draft' && !canSubmit && <p className="muted">경영자·관리자가 확인하고 공급자에게 보냅니다.</p>}
            {canSubmit && (
              <div className="form-inline">
                {detail.status === 'draft' && (
                  <button
                    className="btn btn-primary"
                    disabled={action.busy || !detail.supplierOrgId || Object.keys(edit).length > 0}
                    title={Object.keys(edit).length > 0 ? '바꾼 수량을 먼저 저장하세요' : undefined}
                    // 지금 보고 있는 품목·수량을 함께 보낸다. 그 사이 바뀌었으면 서버가 거절한다(CART_CHANGED)
                    onClick={() =>
                      act('submit', {
                        cooperativeOrgId: coopTerms.data?.find((t) => t.proposalId === coopChoice)?.cooperative.id ?? null,
                        supplyProposalId: coopChoice || null,
                        expected: detail.items.map((i) => ({ productId: i.productId, quantity: i.quantity })) })
                    }
                  >
                    공급자에게 보내기
                  </button>
                )}
                {detail.status === 'draft' && (
                  <button
                    className="btn"
                    disabled={action.busy}
                    onClick={async () => {
                      if (await confirmDialog('이 초안을 버릴까요?', { confirmLabel: '초안 버리기', danger: true })) await act('cancel', {});
                    }}
                  >
                    초안 버리기
                  </button>
                )}
                {detail.status === 'submitted' && (
                  <>
                    <input
                      placeholder="취소 사유(공급자에게 보냄)"
                      value={cancelReason}
                      maxLength={300}
                      onChange={(e) => setCancelReason(e.target.value)}
                      aria-label="발주 취소 사유"
                    />
                    <button
                      className="btn"
                      disabled={action.busy || cancelReason.trim().length < 2}
                      onClick={async () => {
                        if (await confirmDialog('공급자에게 보낸 발주를 취소할까요? 공급자에게 사유와 함께 알림이 갑니다.', { confirmLabel: '발주 취소', danger: true })) {
                          await act('cancel', { reason: cancelReason.trim() });
                          setCancelReason('');
                        }
                      }}
                    >
                      발주 취소
                    </button>
                  </>
                )}
                {detail.status === 'shipped' && (
                  <button className="btn btn-primary" disabled={action.busy} onClick={() => act('received')}>
                    받았어요
                  </button>
                )}
              </div>
            )}
            {detail.status === 'draft' && !detail.supplierOrgId && (
              <p className="muted">공급자를 정하지 않은 옛 초안입니다. 위 공급 상품에서 다시 담아 주세요.</p>
            )}
          </div>
        </section>
      )}
      <ErrorNote error={action.error} />
      <OrderAnalysis m={m} side="store" />
    </div>
  );
}
