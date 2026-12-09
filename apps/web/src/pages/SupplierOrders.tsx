import { orderStatusLabel, type OrderStatus } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, downloadFile, type MembershipView } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, formatWon, useAction, useLoad } from '../ui';
import { orderTone } from './Orders';
import { printOrderSheet } from '../print';
import { guessColumn, readSpreadsheet, textOf, type SheetFile } from '../sheet';

/**
 * 송장 파일(발주 CSV 에 송장번호를 채운 것 등)의 줄을 화면의 발주와 맞춘다.
 * 발주번호는 CSV 처럼 앞 8자리여도 되고 전체 번호여도 된다. 두 건 이상에 맞는 번호는 쓰지 않는다.
 */
export function matchTrackingRows(orderIds: string[], sheet: Pick<SheetFile, 'header' | 'rows'>) {
  const idCol = guessColumn(sheet.header, /발주\s*번호|주문\s*번호/);
  const trCol = guessColumn(sheet.header, /송장/);
  const carCol = guessColumn(sheet.header, /택배/);
  if (idCol < 0 || trCol < 0) return { error: '‘발주번호’와 ‘송장번호’ 열이 있어야 합니다.' as const };
  const tracking: Record<string, string> = {};
  const missed: { row: number; value: string; why: string }[] = [];
  let carrier: string | undefined;
  for (const r of sheet.rows) {
    const key = textOf(r.cells[idCol] ?? null)?.toLowerCase();
    const no = textOf(r.cells[trCol] ?? null);
    if (!key || !no) continue; // 송장 없는 줄(상품 여러 줄 중 나머지 등)은 건너뛴다
    const hits = orderIds.filter((id) => id.toLowerCase().startsWith(key));
    if (hits.length !== 1) {
      missed.push({ row: r.row, value: key, why: hits.length ? '여러 발주와 겹침' : '화면에 없는 발주(출고 대기 목록에서 찾지 못함)' });
      continue;
    }
    const prev = tracking[hits[0]!];
    if (prev && prev !== no.slice(0, 60)) {
      missed.push({ row: r.row, value: key, why: '같은 발주에 다른 송장번호' });
      continue;
    }
    tracking[hits[0]!] = no.slice(0, 60);
    carrier ??= carCol >= 0 ? textOf(r.cells[carCol] ?? null) : undefined;
  }
  return { tracking, missed, carrier };
}

interface SupplierOrder {
  id: string;
  status: OrderStatus;
  storeName: string;
  totalWon: number | null;
  /** 조합 공급 조건으로 온 발주 */
  cooperativeName: string | null;
  shippingFeeWon: number | null;
  itemCount: number;
  memo: string | null;
  submittedAt: string;
}
interface SupplierOrderDetail extends SupplierOrder {
  carrier: string | null;
  trackingNumber: string | null;
  closeReason: string | null;
  shipTo: { name: string; address: string | null; phone: string | null } | null;
  adjustNote: string | null;
  items: {
    productId: string;
    name: string;
    barcode: string | null;
    supplierCode: string | null;
    stock: number | null;
    quantity: number;
    requestedQuantity: number | null;
    unitPriceWon: number | null;
  }[];
}
interface Summary {
  toAccept: number;
  toShip: number;
  inTransit: number;
  lowStock: number;
  outOfStock: number;
  lowStockThreshold: number;
  customThreshold: number | null;
  minOrderWon: number | null;
  orderNote: string | null;
}
interface BulkResult {
  done: number;
  failed: number;
  results: { orderId: string; ok: boolean; error?: { message: string } }[];
}
const bulkAction: Partial<Record<OrderStatus, { action: 'accept' | 'ship' | 'deliver'; label: string }>> = {
  submitted: { action: 'accept', label: '고른 발주 접수' },
  accepted: { action: 'ship', label: '고른 발주 출고' },
  shipped: { action: 'deliver', label: '고른 발주 배송 완료' },
};

const filters: { id: OrderStatus | ''; label: string }[] = [
  { id: 'submitted', label: '접수 대기' },
  { id: 'accepted', label: '출고 대기' },
  { id: 'shipped', label: '출고됨' },
  { id: '', label: '전체' },
];

/** 공급자: 매장에서 받은 발주 처리 (접수 → 출고 → 배송 완료, 접수 전 거절, 접수 후 취소) */
export function SupplierOrders({ m }: { m: MembershipView }) {
  const canManage = m.role !== 'staff';
  const [status, setStatus] = useState<OrderStatus | ''>('submitted');
  const summary = useLoad(() => api<Summary>('/api/org/supplier-orders/summary', { org: m.orgId }), [m.orgId]);
  // 50건씩 보고 ‘더 보기’로 이어서(요약의 접수 대기 건수가 50건을 넘어도 모두 처리할 수 있게)
  const PAGE = 50;
  const pageUrl = (before?: string) => {
    const p = new URLSearchParams({ limit: String(PAGE) });
    if (status) p.set('status', status);
    if (before) p.set('before', before);
    return `/api/org/supplier-orders?${p}`;
  };
  const [more, setMore] = useState<SupplierOrder[]>([]);
  const [morePageFull, setMorePageFull] = useState(true);
  const first = useLoad(async () => {
    setMore([]);
    setMorePageFull(true);
    return api<SupplierOrder[]>(pageUrl(), { org: m.orgId });
  }, [m.orgId, status]);
  const list = { ...first, data: first.data ? [...first.data, ...more] : null };
  const hasMore = first.data?.length === PAGE && morePageFull;
  // 부분 접수: 줄마다 접수 수량(바꾼 줄만), 사유
  const [acceptQty, setAcceptQty] = useState<Record<string, string>>({});
  const [adjustNote, setAdjustNote] = useState('');
  const [detail, setDetail] = useState<SupplierOrderDetail | null>(null);
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');
  const [reason, setReason] = useState('');
  const action = useAction();
  // 여러 건 처리: 고른 발주, 건별 송장 번호, 결과
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkCarrier, setBulkCarrier] = useState('');
  const [bulkTracking, setBulkTracking] = useState<Record<string, string>>({});
  const [bulkResult, setBulkResult] = useState<BulkResult | null>(null);
  const [fileNote, setFileNote] = useState<{ ok: number; missed: { row: number; value: string; why: string }[]; error?: string } | null>(null);
  const loadTrackingFile = (file: File) =>
    action.run(async () => {
      const sheet = await readSpreadsheet(file, [/발주\s*번호/, /송장/]);
      const r = matchTrackingRows((list.data ?? []).map((o) => o.id), sheet);
      if ('error' in r) return setFileNote({ ok: 0, missed: [], error: r.error });
      setBulkTracking({ ...bulkTracking, ...r.tracking });
      setPicked(new Set([...picked, ...Object.keys(r.tracking)]));
      if (r.carrier && !bulkCarrier.trim()) setBulkCarrier(r.carrier.slice(0, 60));
      setFileNote({ ok: Object.keys(r.tracking).length, missed: r.missed });
    });
  const bulk = status ? bulkAction[status] : undefined;
  const togglePick = (id: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    setPicked(next);
  };
  const runBulk = () =>
    action.run(async () => {
      if (!bulk) return;
      const items = [...picked].map((orderId) => ({ orderId, ...(bulk.action === 'ship' && bulkTracking[orderId]?.trim() ? { trackingNumber: bulkTracking[orderId]!.trim() } : {}) }));
      const res = await api<BulkResult>('/api/org/supplier-orders/bulk', {
        method: 'POST',
        org: m.orgId,
        body: { action: bulk.action, ...(bulk.action === 'ship' ? { carrier: bulkCarrier.trim() } : {}), items },
      });
      setBulkResult(res);
      // 실패한 건만 고른 채로 남긴다
      setPicked(new Set(res.results.filter((r) => !r.ok).map((r) => r.orderId)));
      await Promise.all([list.reload(), summary.reload()]);
    });
  const [threshold, setThreshold] = useState('');
  const saveThreshold = () =>
    action.run(async () => {
      await api('/api/org/supplier-settings', { method: 'POST', org: m.orgId, body: { lowStockThreshold: threshold.trim() ? Number(threshold) : null } });
      setThreshold('');
      await summary.reload();
    });

  const open = (id: string) =>
    action.run(async () => {
      setDetail(await api<SupplierOrderDetail>(`/api/org/supplier-orders/${id}`, { org: m.orgId }));
      setReason('');
      setAcceptQty({});
      setAdjustNote('');
    });
  // 바꾼 줄만 보낸다. 늘리거나 숫자가 아니면 막는다
  const adjust = Object.entries(acceptQty)
    .map(([productId, v]) => ({ productId, quantity: Number(v), orig: detail?.items.find((i) => i.productId === productId)?.quantity ?? 0 }))
    .filter((a) => a.quantity !== a.orig)
    .map(({ productId, quantity }) => ({ productId, quantity }));
  const adjustInvalid = Object.entries(acceptQty).some(([productId, v]) => {
    const n = Number(v);
    const orig = detail?.items.find((i) => i.productId === productId)?.quantity ?? 0;
    return v === '' || !Number.isInteger(n) || n < 0 || n > orig;
  });
  const act = (body: Record<string, unknown>) =>
    action.run(async () => {
      const next = await api<SupplierOrderDetail>(`/api/org/supplier-orders/${detail!.id}`, { method: 'POST', org: m.orgId, body });
      setDetail(next);
      setReason('');
      setAcceptQty({});
      setAdjustNote('');
      // 처리한 발주가 목록에서 사라지지 않도록 새 상태의 목록으로 옮긴다
      if (status && filters.some((f) => f.id === next.status)) setStatus(next.status);
      await Promise.all([list.reload(), summary.reload()]);
    });

  return (
    <div className="stack">
      {summary.data && (
        <div className="summary-row">
          <div>
            <strong>{summary.data.toAccept}</strong> 접수 대기
          </div>
          <div>
            <strong>{summary.data.toShip}</strong> 출고 대기
          </div>
          <div>
            <strong>{summary.data.inTransit}</strong> 배송 중
          </div>
          <div>
            <strong>{summary.data.lowStock}</strong> 재고 적음 · <strong>{summary.data.outOfStock}</strong> 품절
            <div className="muted small">
              재고 {summary.data.lowStockThreshold}개 이하를 ‘재고 적음’으로 매장에 보입니다{summary.data.customThreshold == null ? '(기본값)' : ''}.
            </div>
            {canManage && (
              <form
                className="form-inline"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveThreshold();
                }}
              >
                <input
                  className="input-sm num"
                  type="number"
                  min={1}
                  max={100000}
                  placeholder={String(summary.data.lowStockThreshold)}
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  aria-label="재고 적음 기준"
                />
                <button className="btn btn-sm" disabled={action.busy}>
                  {threshold.trim() ? '기준 바꾸기' : '기본값(10)으로'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
      {summary.data && canManage && <OrderTermsForm m={m} summary={summary.data} onSaved={() => void summary.reload()} />}
      <Section
        title="받은 발주"
        aside={
          <button
            className="btn btn-sm"
            disabled={action.busy}
            title="지금 고른 상태대로 내려받습니다"
            onClick={() => void action.run(() => downloadFile(`/api/org/supplier-orders/export${status ? `?status=${status}` : ''}`, m.orgId, '받은발주.csv'))}
          >
            내려받기(CSV)
          </button>
        }
      >
        <div className="tabs tabs-sm" role="tablist">
          {filters.map((f) => (
            <button
              key={f.id || 'all'}
              role="tab"
              aria-selected={status === f.id}
              className={status === f.id ? 'is-active' : ''}
              onClick={() => {
                setStatus(f.id);
                setPicked(new Set());
                setBulkResult(null);
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
        {list.data?.length === 0 && <Empty>해당하는 발주가 없습니다.</Empty>}
        <ul className="plain list-click">
          {list.data?.map((o) => (
            <li key={o.id} className={canManage && bulk ? 'row-pick' : undefined}>
              {canManage && bulk && (
                <input type="checkbox" checked={picked.has(o.id)} onChange={(e) => togglePick(o.id, e.target.checked)} aria-label={`${o.storeName} 발주 고르기`} />
              )}
              {canManage && bulk?.action === 'ship' && picked.has(o.id) && (
                <input
                  className="input-sm"
                  placeholder="송장 번호"
                  maxLength={60}
                  value={bulkTracking[o.id] ?? ''}
                  onChange={(e) => setBulkTracking({ ...bulkTracking, [o.id]: e.target.value })}
                  aria-label={`${o.storeName} 송장 번호`}
                />
              )}
              <button className="row-btn" onClick={() => open(o.id)}>
                <span>{formatDate(o.submittedAt)}</span>
                <Badge tone={orderTone(o.status)}>{orderStatusLabel[o.status]}</Badge>
                <span>{o.storeName}</span>
                <span className="muted">
                  {o.itemCount}개 품목 · {formatWon(o.totalWon)}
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
                const last = list.data![list.data!.length - 1]!;
                const page = await api<SupplierOrder[]>(pageUrl(last.submittedAt), { org: m.orgId });
                setMore([...more, ...page]);
                setMorePageFull(page.length === PAGE);
              })
            }
          >
            더 보기
          </button>
        )}
        {canManage && bulk && (list.data?.length ?? 0) > 0 && (
          <div className="form-inline">
            <button className="btn btn-sm" onClick={() => setPicked(picked.size === list.data!.length ? new Set() : new Set(list.data!.map((o) => o.id)))}>
              {picked.size === list.data!.length ? '모두 풀기' : '모두 고르기'}
            </button>
            {bulk.action === 'ship' && <input className="input-sm" placeholder="택배사" maxLength={60} value={bulkCarrier} onChange={(e) => setBulkCarrier(e.target.value)} aria-label="택배사(공통)" />}
            {bulk.action === 'ship' && (
              <label className="btn btn-sm" title="발주 CSV 에 송장번호를 채운 파일(엑셀·CSV). 파일은 이 브라우저 안에서만 읽습니다.">
                송장 파일로 채우기
                <input
                  type="file"
                  accept=".csv,.txt,.xlsx,.xls"
                  hidden
                  aria-label="송장 파일"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void loadTrackingFile(f);
                  }}
                />
              </label>
            )}
            <button className="btn btn-primary btn-sm" disabled={action.busy || picked.size === 0 || (bulk.action === 'ship' && !bulkCarrier.trim())} onClick={runBulk}>
              {bulk.label} ({picked.size})
            </button>
          </div>
        )}
        {fileNote && bulk?.action === 'ship' && (
          <div className={`note ${fileNote.error || fileNote.missed.length ? 'note-warn' : 'note-info'}`} role="status">
            {fileNote.error ?? `${fileNote.ok}건에 송장번호를 채우고 골랐습니다. 확인한 뒤 ‘${bulk.label}’을 누르세요.`}
            {fileNote.missed.length > 0 && (
              <ul>
                {fileNote.missed.slice(0, 20).map((x) => (
                  <li key={x.row}>
                    {x.row}줄 {x.value} — {x.why}
                  </li>
                ))}
                {fileNote.missed.length > 20 && <li>외 {fileNote.missed.length - 20}줄</li>}
              </ul>
            )}
          </div>
        )}
        {bulkResult && (
          <div className={`note ${bulkResult.failed ? 'note-error' : 'note-info'}`} role="status">
            {bulkResult.done}건 처리했습니다.
            {bulkResult.failed > 0 && (
              <>
                {' '}
                {bulkResult.failed}건은 처리하지 못했습니다(고른 채로 남겨 두었습니다):
                <ul>
                  {bulkResult.results
                    .filter((r) => !r.ok)
                    .map((r) => (
                      <li key={r.orderId}>
                        {list.data?.find((o) => o.id === r.orderId)?.storeName ?? r.orderId.slice(0, 8)} — {r.error?.message}
                      </li>
                    ))}
                </ul>
              </>
            )}
          </div>
        )}
        {detail && (
          <div className="detail">
            <h3>
              {detail.storeName} <Badge tone={orderTone(detail.status)}>{orderStatusLabel[detail.status]}</Badge>
            </h3>
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>상품</th>
                    <th>공급자 코드</th>
                    <th className="num">수량</th>
                    <th className="num">공급가</th>
                    <th className="num">현재 재고</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((i) => (
                    <tr key={i.productId}>
                      <td>
                        {i.name}
                        <div className="muted small">{i.barcode}</div>
                      </td>
                      <td>{i.supplierCode ?? '—'}</td>
                      <td className="num">
                        {canManage && detail.status === 'submitted' ? (
                          <input
                            className="input-sm num input-qty"
                            type="number"
                            min={0}
                            max={i.quantity}
                            value={acceptQty[i.productId] ?? String(i.quantity)}
                            onChange={(e) => setAcceptQty({ ...acceptQty, [i.productId]: e.target.value })}
                            aria-label={`${i.name} 접수 수량`}
                          />
                        ) : i.requestedQuantity != null ? (
                          <span title={`요청 ${i.requestedQuantity}개`}>
                            <s className="muted">{i.requestedQuantity}</s> → {i.quantity === 0 ? '품절' : i.quantity}
                          </span>
                        ) : (
                          i.quantity
                        )}
                      </td>
                      <td className="num">{formatWon(i.unitPriceWon)}</td>
                      <td className="num">{i.stock ?? '미표시'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              합계 {formatWon(detail.totalWon)}
              {detail.shippingFeeWon != null && ` + 배송비 ${formatWon(detail.shippingFeeWon)}`} · 대금은 매장과 직접 주고받습니다.
            </p>
            {detail.cooperativeName && <p className="small muted">{detail.cooperativeName} 조합 공급 조건(승인된 조건의 가격·배송비)으로 온 발주입니다.</p>}
            <p>
              배송지:{' '}
              {detail.shipTo
                ? [detail.shipTo.address ?? '매장 주소 없음 — 매장에 확인하세요', detail.shipTo.phone && `전화 ${detail.shipTo.phone}`].filter(Boolean).join(' · ')
                : '—'}
            </p>
            {detail.adjustNote && <p className="muted">수량 바꾼 사유: {detail.adjustNote}</p>}
            <button
              className="btn btn-sm"
              onClick={() =>
                printOrderSheet({
                  id: detail.id,
                  statusLabel: orderStatusLabel[detail.status],
                  submittedAt: detail.submittedAt,
                  from: detail.shipTo ?? { name: detail.storeName },
                  to: { name: m.name },
                  items: detail.items.map((i) => ({ ...i, code: i.supplierCode })),
                  totalWon: detail.totalWon,
                  cooperativeName: detail.cooperativeName,
                  shippingFeeWon: detail.shippingFeeWon,
                  memo: detail.memo,
                  adjustNote: detail.adjustNote,
                })
              }
            >
              발주서 인쇄
            </button>
            {detail.memo && <p className="muted">매장 메모: {detail.memo}</p>}
            {detail.carrier && (
              <p>
                출고: {detail.carrier} {detail.trackingNumber}
              </p>
            )}
            {detail.closeReason && <p className="muted">사유: {detail.closeReason}</p>}
            {canManage && detail.status === 'submitted' && (
              <div className="form-inline">
                {adjust.length > 0 && (
                  <input
                    placeholder="수량을 바꾼 사유(매장에 보냄)"
                    value={adjustNote}
                    maxLength={300}
                    onChange={(e) => setAdjustNote(e.target.value)}
                    aria-label="수량 바꾼 사유"
                  />
                )}
                <button
                  className="btn btn-primary"
                  disabled={action.busy || adjustInvalid || (adjust.length > 0 && adjustNote.trim().length < 2)}
                  title={adjust.length ? '줄인 수량으로 접수하고 매장에 알립니다. 0 은 품절로 뺍니다' : undefined}
                  onClick={() => act(adjust.length ? { action: 'accept', adjust, note: adjustNote.trim() } : { action: 'accept' })}
                >
                  {adjust.length ? `일부 수량으로 접수(${adjust.length}줄 바꿈)` : '접수(재고 차감)'}
                </button>
                <input placeholder="거절 사유" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} aria-label="거절 사유" />
                <button className="btn" disabled={action.busy || reason.trim().length < 2} onClick={() => act({ action: 'reject', reason: reason.trim() })}>
                  거절
                </button>
              </div>
            )}
            {canManage && detail.status === 'accepted' && (
              <>
                <div className="form-inline">
                  <input placeholder="택배사" value={carrier} onChange={(e) => setCarrier(e.target.value)} maxLength={60} aria-label="택배사" />
                  <input placeholder="송장번호(선택)" value={tracking} onChange={(e) => setTracking(e.target.value)} maxLength={60} aria-label="송장번호" />
                  <button
                    className="btn btn-primary"
                    disabled={action.busy || !carrier.trim()}
                    onClick={() => act({ action: 'ship', carrier: carrier.trim(), ...(tracking.trim() ? { trackingNumber: tracking.trim() } : {}) })}
                  >
                    출고 기록
                  </button>
                </div>
                <div className="form-inline">
                  <input placeholder="취소 사유" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} aria-label="취소 사유" />
                  <button className="btn" disabled={action.busy || reason.trim().length < 2} onClick={() => act({ action: 'cancel', reason: reason.trim() })}>
                    접수 취소(재고 되돌림)
                  </button>
                </div>
              </>
            )}
            {canManage && detail.status === 'shipped' && (
              <button className="btn" disabled={action.busy} onClick={() => act({ action: 'deliver' })}>
                배송 완료로 표시
              </button>
            )}
          </div>
        )}
        <ErrorNote error={action.error ?? list.error} loads={[list]} />
      </Section>
    </div>
  );
}

/** 공급자 발주 조건(매장 화면에 안내만 한다. 대금은 O4O 밖에서 주고받는다) */
function OrderTermsForm({ m, summary, onSaved }: { m: MembershipView; summary: Summary; onSaved: () => void }) {
  const [min, setMin] = useState(summary.minOrderWon == null ? '' : String(summary.minOrderWon));
  const [note, setNote] = useState(summary.orderNote ?? '');
  const save = useAction();
  const [saved, setSaved] = useState(false);
  return (
    <Section title="발주 조건 안내">
      <p className="muted small">매장이 공급 상품을 고르고 발주를 보낼 때 보입니다. 최소 금액에 못 미쳐도 발주는 보낼 수 있고, 부족한 금액만 안내합니다.</p>
      <form
        className="form-inline"
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          const t = min.replace(/[,\s원]/g, '');
          void save
            .run(() =>
              api('/api/org/supplier-settings', {
                method: 'POST',
                org: m.orgId,
                body: { minOrderWon: t ? Number(t) : null, orderNote: note.trim() || null },
              }),
            )
            .then((ok) => {
              if (ok) {
                setSaved(true);
                onSaved();
              }
            });
        }}
      >
        <label>
          최소 주문 금액(원)
          <input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} placeholder="없음" />
        </label>
        <label className="grow">
          안내
          <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="예: 오후 2시까지 받은 발주는 당일 출고, 토요일 휴무" />
        </label>
        <button className="btn btn-sm" disabled={save.busy}>
          저장
        </button>
        {saved && <span className="muted small" role="status">저장했습니다.</span>}
      </form>
      <ErrorNote error={save.error} />
    </Section>
  );
}
