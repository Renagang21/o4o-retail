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
  items: { productId: string; name: string; barcode: string | null; supplierCode: string | null; stock: number | null; quantity: number; unitPriceWon: number | null }[];
}
interface Summary {
  toAccept: number;
  toShip: number;
  inTransit: number;
  lowStock: number;
  outOfStock: number;
}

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
          </div>
        </div>
      )}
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
            <button key={f.id || 'all'} role="tab" aria-selected={status === f.id} className={status === f.id ? 'is-active' : ''} onClick={() => setStatus(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        {list.data?.length === 0 && <Empty>해당하는 발주가 없습니다.</Empty>}
        <ul className="plain list-click">
          {list.data?.map((o) => (
            <li key={o.id}>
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
        <ErrorNote error={action.error ?? list.error} />
      </Section>
    </div>
  );
}
