import { orderStatusLabel, type OrderStatus } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, downloadFile, type MembershipView } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, formatWon, useAction, useLoad } from '../ui';
import { orderTone } from './Orders';

interface SupplierOrder {
  id: string;
  status: OrderStatus;
  storeName: string;
  totalWon: number | null;
  itemCount: number;
  memo: string | null;
  submittedAt: string;
}
interface SupplierOrderDetail extends SupplierOrder {
  carrier: string | null;
  trackingNumber: string | null;
  closeReason: string | null;
  shipTo: { name: string; address: string | null; phone: string | null } | null;
  items: { productId: string; name: string; barcode: string | null; supplierCode: string | null; stock: number | null; quantity: number; unitPriceWon: number | null }[];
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
  const list = useLoad(() => api<SupplierOrder[]>(`/api/org/supplier-orders${status ? `?status=${status}` : ''}`, { org: m.orgId }), [m.orgId, status]);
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
    });
  const act = (body: Record<string, unknown>) =>
    action.run(async () => {
      const next = await api<SupplierOrderDetail>(`/api/org/supplier-orders/${detail!.id}`, { method: 'POST', org: m.orgId, body });
      setDetail(next);
      setReason('');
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
          <button className="btn btn-sm" onClick={() => action.run(() => downloadFile('/api/org/supplier-orders/export', m.orgId, '받은발주.csv'))}>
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
        {canManage && bulk && (list.data?.length ?? 0) > 0 && (
          <div className="form-inline">
            <button className="btn btn-sm" onClick={() => setPicked(picked.size === list.data!.length ? new Set() : new Set(list.data!.map((o) => o.id)))}>
              {picked.size === list.data!.length ? '모두 풀기' : '모두 고르기'}
            </button>
            {bulk.action === 'ship' && <input className="input-sm" placeholder="택배사" maxLength={60} value={bulkCarrier} onChange={(e) => setBulkCarrier(e.target.value)} aria-label="택배사(공통)" />}
            <button className="btn btn-primary btn-sm" disabled={action.busy || picked.size === 0 || (bulk.action === 'ship' && !bulkCarrier.trim())} onClick={runBulk}>
              {bulk.label} ({picked.size})
            </button>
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
                      <td className="num">{i.quantity}</td>
                      <td className="num">{formatWon(i.unitPriceWon)}</td>
                      <td className="num">{i.stock ?? '미표시'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>합계 {formatWon(detail.totalWon)} · 대금은 매장과 직접 주고받습니다.</p>
            <p>
              배송지:{' '}
              {detail.shipTo
                ? [detail.shipTo.address ?? '매장 주소 없음 — 매장에 확인하세요', detail.shipTo.phone && `전화 ${detail.shipTo.phone}`].filter(Boolean).join(' · ')
                : '—'}
            </p>
            {detail.memo && <p className="muted">매장 메모: {detail.memo}</p>}
            {detail.carrier && (
              <p>
                출고: {detail.carrier} {detail.trackingNumber}
              </p>
            )}
            {detail.closeReason && <p className="muted">사유: {detail.closeReason}</p>}
            {canManage && detail.status === 'submitted' && (
              <div className="form-inline">
                <button className="btn btn-primary" disabled={action.busy} onClick={() => act({ action: 'accept' })}>
                  접수(재고 차감)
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
