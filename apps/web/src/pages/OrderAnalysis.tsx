import { api, type MembershipView } from '../api';
import { DataTable, type Column } from '../parts/DataTable';
import { useListQuery } from '../parts/listQuery';
import { Empty, ErrorNote, Section, formatWon, useLoad } from '../ui';

interface Row {
  orders: number;
  quantity: number;
  amountWon: number;
}
interface Analysis {
  from: string;
  to: string;
  totals: Row;
  byCounterpart: (Row & { orgId: string; name: string })[];
  byProduct: (Row & { productId: string; name: string; barcode: string | null })[];
  byDay: { day: string; orders: number; amountWon: number }[];
}

const PRESETS = [
  ['7', '최근 7일'],
  ['30', '최근 30일'],
  ['90', '최근 90일'],
  ['365', '최근 1년'],
] as const;

const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const daysBefore = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const share = (part: number, total: number) => (total ? `${Math.round((part / total) * 1000) / 10}%` : '—');

/**
 * 발주 분석: 매장(공급자·상품별 발주) / 공급자(매장·상품별 판매). 보낸 발주 중 거절·취소를 뺀 것, 보낸 날 기준.
 * 기간은 주소에 남긴다(새로 고침·공유해도 같은 기간).
 */
export function OrderAnalysis({ m, side }: { m: MembershipView; side: 'store' | 'supplier' }) {
  const [q, setQ] = useListQuery(side === 'store' ? 'oana' : 'sana', { days: '30', from: '', to: '' });
  const custom = !!(q.from || q.to);
  const to = custom ? q.to || kstToday() : kstToday();
  const from = custom ? q.from || daysBefore(to, 29) : daysBefore(to, Number(q.days) - 1);
  const path = side === 'store' ? '/api/org/orders/analysis' : '/api/org/supplier-orders/analysis';
  const data = useLoad(() => api<Analysis>(`${path}?from=${from}&to=${to}`, { org: m.orgId }), [m.orgId, from, to]);
  const counterpart = side === 'store' ? '공급자' : '매장';
  const total = data.data?.totals.amountWon ?? 0;

  const money = <T extends Row>(): Column<T>[] => [
    { key: 'orders', header: '발주 수', num: true, cell: (r) => r.orders.toLocaleString(), sort: (r) => r.orders },
    { key: 'qty', header: '수량', num: true, cell: (r) => r.quantity.toLocaleString(), sort: (r) => r.quantity },
    { key: 'amount', header: '금액', num: true, cell: (r) => formatWon(r.amountWon), sort: (r) => r.amountWon },
    { key: 'share', header: '비중', num: true, cell: (r) => share(r.amountWon, total), sort: (r) => r.amountWon },
  ];

  return (
    <Section title={side === 'store' ? '발주 분석' : '판매 분석(받은 발주)'} aside={<span className="muted small">거절·취소 제외 · 보낸 날 기준 · 공급가 × 수량</span>}>
      <div className="row-actions" role="group" aria-label="분석 기간">
        {PRESETS.map(([d, label]) => (
          <button key={d} className={`btn btn-sm${!custom && q.days === d ? ' btn-primary' : ''}`} aria-pressed={!custom && q.days === d} onClick={() => setQ({ days: d, from: '', to: '' })}>
            {label}
          </button>
        ))}
        <label className="field">
          시작일
          <input type="date" value={from} max={to} onChange={(e) => setQ({ from: e.target.value, to })} />
        </label>
        <label className="field">
          끝일
          <input type="date" value={to} min={from} onChange={(e) => setQ({ from, to: e.target.value })} />
        </label>
      </div>
      <ErrorNote error={null} loads={[data]} />
      {data.data && (
        <>
          <div className="summary-row" aria-live="polite">
            <div>
              <strong>{data.data.totals.orders.toLocaleString()}</strong> 건
            </div>
            <div>
              <strong>{data.data.totals.quantity.toLocaleString()}</strong> 개
            </div>
            <div>
              <strong>{formatWon(data.data.totals.amountWon)}</strong>
            </div>
            <div className="muted small">
              {data.data.from} ~ {data.data.to}
            </div>
          </div>
          {data.data.totals.orders === 0 ? (
            <Empty>이 기간에 {side === 'store' ? '보낸' : '받은'} 발주가 없습니다.</Empty>
          ) : (
            <>
              <h3 className="h-sub">{counterpart}별</h3>
              <DataTable
                caption={`${counterpart}별 발주`}
                rows={data.data.byCounterpart}
                rowKey={(r) => r.orgId}
                defaultSort={{ key: 'amount', dir: 'desc' }}
                columns={[{ key: 'name', header: counterpart, cell: (r) => r.name, sort: (r) => r.name }, ...money<Analysis['byCounterpart'][number]>()]}
              />
              <h3 className="h-sub">상품별(금액 상위 50)</h3>
              <DataTable
                caption="상품별 발주"
                rows={data.data.byProduct}
                rowKey={(r) => r.productId}
                defaultSort={{ key: 'amount', dir: 'desc' }}
                columns={[
                  { key: 'name', header: '상품', cell: (r) => r.name, sort: (r) => r.name },
                  { key: 'barcode', header: '바코드', className: 'mono', cell: (r) => r.barcode ?? '—' },
                  ...money<Analysis['byProduct'][number]>(),
                ]}
              />
              <h3 className="h-sub">날짜별</h3>
              <DataTable
                caption="날짜별 발주"
                rows={data.data.byDay}
                rowKey={(r) => r.day}
                defaultSort={{ key: 'day', dir: 'desc' }}
                columns={[
                  { key: 'day', header: '날짜', cell: (r) => r.day, sort: (r) => r.day },
                  { key: 'orders', header: '발주 수', num: true, cell: (r) => r.orders.toLocaleString(), sort: (r) => r.orders },
                  { key: 'amount', header: '금액', num: true, cell: (r) => formatWon(r.amountWon), sort: (r) => r.amountWon },
                ]}
              />
            </>
          )}
        </>
      )}
    </Section>
  );
}
