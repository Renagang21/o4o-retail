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
import { api, downloadFile, type MembershipView } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, formatWon, useAction, useLoad } from '../ui';

interface SupplyOffer {
  offerId: string;
  supplyPriceWon: number;
  stockState: StockState;
  listed: boolean;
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
  /** 공급자 발주 조건(안내용) */
  supplierTerms: { minOrderWon: number | null; orderNote: string | null; supplyTotalWon: number | null; shortWon: number | null } | null;
}

export const orderTone = (s: OrderStatus) =>
  s === 'delivered' ? 'ok' : s === 'rejected' || s === 'cancelled' ? 'bad' : s === 'draft' ? 'neutral' : 'warn';
const stockTone = (s: StockState) => (s === 'out' ? 'bad' : s === 'low' ? 'warn' : 'neutral');

/**
 * 발주: 공급 상품 찾기 → 공급자별 초안 → (경영자·관리자) 보내기 → 공급자 접수·출고 → 받음.
 * 대금은 O4O 밖에서 공급자와 직접 주고받는다.
 */
export function Orders({ m }: { m: MembershipView }) {
  const canSubmit = m.role !== 'staff';
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ProductCategory | ''>('');
  const offers = useLoad(() => {
    const p = new URLSearchParams();
    if (query) p.set('q', query);
    if (category) p.set('category', category);
    return api<SupplyOffer[]>(`/api/org/supply-offers${p.size ? `?${p}` : ''}`, { org: m.orgId });
  }, [m.orgId, query, category]);
  // 배송지(매장 주소)가 비어 있으면 보내기 전에 알린다
  const profile = useLoad(
    () => (canSubmit ? api<{ address: string | null }>('/api/org/profile', { org: m.orgId }) : Promise.resolve(null)),
    [m.orgId],
  );
  const noAddress = canSubmit && profile.data != null && !profile.data.address;
  // 발주 목록: 상태·기간으로 거르고 50건씩 더 본다
  const PAGE = 50;
  const [filter, setFilter] = useState<{ status: string; from: string; to: string }>({ status: '', from: '', to: '' });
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
  const [qty, setQty] = useState<Record<string, string>>({});
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const action = useAction();
  const requestIds = useRef<Record<string, string>>({});

  // 고른 상품을 공급자별로 묶는다 (발주는 공급자마다 하나)
  const picked = (offers.data ?? []).filter((o) => Number(qty[o.offerId]) > 0);
  const bySupplier = new Map<string, { name: string; supplier: SupplyOffer['supplier']; items: SupplyOffer[] }>();
  for (const o of picked) {
    const g = bySupplier.get(o.supplier.id) ?? { name: o.supplier.name, supplier: o.supplier, items: [] };
    g.items.push(o);
    bySupplier.set(o.supplier.id, g);
  }

  const makeDrafts = () =>
    action.run(async () => {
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
      }
      setQty({});
      show(last);
      await orders.reload();
    });

  const [edit, setEdit] = useState<Record<string, string>>({});
  const show = (d: OrderDetail | null) => {
    setDetail(d);
    setEdit({});
  };
  const open = (id: string) => action.run(async () => show(await api<OrderDetail>(`/api/org/orders/${id}`, { org: m.orgId })));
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
      show(await api<OrderDetail>(`/api/org/orders/${detail!.id}/${path}`, { method: 'POST', org: m.orgId, body }));
      await orders.reload();
    });

  return (
    <div className="stack">
      <Section title="공급 상품" aside={<span className="muted">대금은 공급자와 직접 주고받습니다</span>}>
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
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>상품 · 공급자</th>
                  <th className="num">공급가 · 재고</th>
                  <th className="num">수량</th>
                </tr>
              </thead>
              <tbody>
                {offers.data.map((o) => (
                  <tr key={o.offerId}>
                    <td>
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
                    </td>
                    <td className="num">
                      {formatWon(o.supplyPriceWon)}
                      <div>
                        <Badge tone={stockTone(o.stockState)}>{stockStateLabel[o.stockState]}</Badge>
                      </div>
                    </td>
                    <td className="num">
                      <input
                        className="input-sm num input-qty"
                        type="number"
                        min={0}
                        max={100000}
                        disabled={o.stockState === 'out'}
                        value={qty[o.offerId] ?? ''}
                        onChange={(e) => setQty({ ...qty, [o.offerId]: e.target.value })}
                        aria-label={`${o.product.name} 수량`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {bySupplier.size > 0 && (
          <div className="form-inline">
            <span>
              {[...bySupplier.values()].map((g) => `${g.name} ${g.items.length}개`).join(', ')} — 공급자마다 초안을 하나씩 만듭니다.
            </span>
            <button className="btn btn-primary" disabled={action.busy} onClick={makeDrafts}>
              발주 초안 만들기
            </button>
          </div>
        )}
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

      <Section
        title="발주 목록"
        aside={
          <button className="btn btn-sm" onClick={() => action.run(() => downloadFile('/api/org/orders/export', m.orgId, '발주내역.csv'))}>
            내려받기(CSV)
          </button>
        }
      >
        <div className="form-inline" role="search" aria-label="발주 목록 거르기">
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
          {(filter.status || filter.from || filter.to) && (
            <button className="btn btn-sm" onClick={() => setFilter({ status: '', from: '', to: '' })}>
              전체 보기
            </button>
          )}
        </div>
        {orders.data?.length === 0 && <Empty>{filter.status || filter.from || filter.to ? '조건에 맞는 발주가 없습니다.' : '발주가 없습니다.'}</Empty>}
        <ul className="plain list-click">
          {orderList.map((o) => (
            <li key={o.id}>
              <button className="row-btn" onClick={() => open(o.id)}>
                <span>{formatDate(o.submittedAt ?? o.createdAt)}</span>
                <Badge tone={orderTone(o.status)}>{orderStatusLabel[o.status]}</Badge>
                <span>{o.supplierName ?? '공급자 미정'}</span>
                <span className="muted">
                  {o.itemCount}개 품목{o.totalWon != null ? ` · ${formatWon(o.totalWon)}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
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
            더 보기
          </button>
        )}
        {detail && (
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
            <table className="table">
              <thead>
                <tr>
                  <th>상품</th>
                  <th className="num">수량</th>
                  <th className="num">공급가</th>
                  <th className="num">금액</th>
                </tr>
              </thead>
              <tbody>
                {detail.items.map((i) => (
                  <tr key={i.productId}>
                    <td>{i.name}</td>
                    <td className="num">
                      {detail.status === 'draft' ? (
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
                      )}
                    </td>
                    <td className="num">{formatWon(i.unitPriceWon)}</td>
                    <td className="num">{i.unitPriceWon == null ? '—' : formatWon(i.unitPriceWon * i.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {detail.status === 'draft' && Object.keys(edit).length > 0 && (
              <div className="form-inline">
                <span className="muted small">0 으로 두면 그 상품을 뺍니다.</span>
                <button className="btn" disabled={action.busy || draftItems.length === 0} onClick={saveDraft}>
                  수량 저장
                </button>
              </div>
            )}
            {detail.totalWon != null && <p>합계 {formatWon(detail.totalWon)} (보낼 때 공급가로 고정)</p>}
            {detail.memo && <p className="muted">메모: {detail.memo}</p>}
            {detail.carrier && (
              <p>
                출고: {detail.carrier} {detail.trackingNumber} {detail.shippedAt && `(${formatDate(detail.shippedAt)})`}
              </p>
            )}
            {detail.closeReason && <p className="muted">사유: {detail.closeReason}</p>}
            {detail.status === 'draft' && !canSubmit && <p className="muted">경영자·관리자가 확인하고 공급자에게 보냅니다.</p>}
            {canSubmit && (
              <div className="form-inline">
                {detail.status === 'draft' && (
                  <button
                    className="btn btn-primary"
                    disabled={action.busy || !detail.supplierOrgId || Object.keys(edit).length > 0}
                    title={Object.keys(edit).length > 0 ? '바꾼 수량을 먼저 저장하세요' : undefined}
                    // 지금 보고 있는 품목·수량을 함께 보낸다. 그 사이 바뀌었으면 서버가 거절한다(CART_CHANGED)
                    onClick={() => act('submit', { expected: detail.items.map((i) => ({ productId: i.productId, quantity: i.quantity })) })}
                  >
                    공급자에게 보내기
                  </button>
                )}
                {(detail.status === 'draft' || detail.status === 'submitted') && (
                  <button className="btn" disabled={action.busy} onClick={() => act('cancel', {})}>
                    {detail.status === 'draft' ? '초안 버리기' : '발주 취소'}
                  </button>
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
        )}
        <ErrorNote error={action.error ?? orders.error} loads={[orders]} />
      </Section>
    </div>
  );
}
