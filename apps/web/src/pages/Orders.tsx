import type { OrderStatus } from '@o4o-retail/shared';
import { useRef, useState } from 'react';
import { api, type MembershipView, type Product } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';

interface Listing {
  id: string;
  product: Product;
}
interface OrderSummary {
  id: string;
  status: OrderStatus;
  memo: string | null;
  createdAt: string;
}
interface OrderDetail extends OrderSummary {
  items: { productId: string; name: string; quantity: number }[];
}

const statusLabel: Record<OrderStatus, string> = { draft: '초안', submitted: '발주 요청', cancelled: '취소' };

/** 주문 초안: 실제 발주·결제가 아니다. 취급상품만 담을 수 있다. */
export function Orders({ m }: { m: MembershipView }) {
  // 반려된 상품은 주문할 수 없으므로 고를 목록에서 뺀다 (서버도 거부한다).
  const listings = useLoad(
    async () => (await api<Listing[]>('/api/org/listings', { org: m.orgId })).filter((l) => l.product.status !== 'rejected'),
    [m.orgId],
  );
  const orders = useLoad(() => api<OrderSummary[]>('/api/org/orders', { org: m.orgId }), [m.orgId]);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [memo, setMemo] = useState('');
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const action = useAction();
  // 같은 작성 내용의 재전송(이중 클릭·재시도)은 서버에서 하나로 처리된다.
  const requestId = useRef(crypto.randomUUID());

  const items = Object.entries(qty)
    .map(([productId, v]) => ({ productId, quantity: Number(v) }))
    .filter((i) => Number.isInteger(i.quantity) && i.quantity > 0);

  const submit = () =>
    action.run(async () => {
      const order = await api<OrderDetail>('/api/org/orders', {
        method: 'POST',
        org: m.orgId,
        body: { requestId: requestId.current, items, ...(memo.trim() ? { memo: memo.trim() } : {}) },
      });
      requestId.current = crypto.randomUUID();
      setQty({});
      setMemo('');
      setDetail(order);
      await orders.reload();
    });

  return (
    <div className="stack">
      <Section title="주문 초안 작성" aside={<span className="muted">실제 발주·결제는 하지 않습니다</span>}>
        {listings.data?.length === 0 && <Empty>취급상품이 없습니다. "취급상품" 탭에서 먼저 추가하세요.</Empty>}
        {listings.data && listings.data.length > 0 && (
          <>
            <table className="table">
              <thead>
                <tr>
                  <th>상품</th>
                  <th className="num">수량</th>
                </tr>
              </thead>
              <tbody>
                {listings.data.map((l) => (
                  <tr key={l.id}>
                    <td>{l.product.name}</td>
                    <td className="num">
                      <input
                        className="input-sm num"
                        type="number"
                        min={0}
                        max={100000}
                        value={qty[l.product.id] ?? ''}
                        onChange={(e) => setQty({ ...qty, [l.product.id]: e.target.value })}
                        aria-label={`${l.product.name} 수량`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="form-inline">
              <input placeholder="메모(선택)" value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={500} />
              <button className="btn btn-primary" disabled={action.busy || items.length === 0} onClick={submit}>
                초안 저장 ({items.length}개 상품)
              </button>
            </div>
          </>
        )}
        <ErrorNote error={action.error ?? listings.error} />
      </Section>

      <Section title="저장된 초안">
        {orders.data?.length === 0 && <Empty>저장된 주문 초안이 없습니다.</Empty>}
        <ul className="plain list-click">
          {orders.data?.map((o) => (
            <li key={o.id}>
              <button
                className="row-btn"
                onClick={() => action.run(async () => setDetail(await api<OrderDetail>(`/api/org/orders/${o.id}`, { org: m.orgId })))}
              >
                <span>{formatDate(o.createdAt)}</span>
                <Badge>{statusLabel[o.status]}</Badge>
                <span className="muted">{o.memo}</span>
              </button>
            </li>
          ))}
        </ul>
        {detail && (
          <div className="detail">
            <h3>
              {formatDate(detail.createdAt)} 초안 <Badge>{statusLabel[detail.status]}</Badge>
            </h3>
            <ul className="plain">
              {detail.items.map((i) => (
                <li key={i.productId}>
                  {i.name} × {i.quantity}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>
    </div>
  );
}
