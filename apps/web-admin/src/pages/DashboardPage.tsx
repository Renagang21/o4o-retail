import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { won } from '@/lib/format';
import { getOfferApprovalStats, listOperatorOrders, listStoreApplications } from '@/lib/operator';

function Tile({ label, value, to }: { label: string; value: string | null; to: string }) {
  return (
    <Link
      to={to}
      className="block rounded-2xl border border-gray-200 bg-white p-5 hover:border-brand-500"
    >
      <span className="block text-sm text-gray-700">{label}</span>
      <span className="mt-1 block text-2xl font-bold text-gray-900">{value ?? '—'}</span>
    </Link>
  );
}

/** 현황 — 처리할 일(가입 · 공급 승인 대기)과 주문 합계. */
export function DashboardPage() {
  const applications = useQuery({
    queryKey: ['admin', 'applications', 'pending-count'],
    queryFn: () => listStoreApplications({ status: 'pending', page: 1 }),
  });
  const offers = useQuery({ queryKey: ['admin', 'offer-stats'], queryFn: getOfferApprovalStats });
  const orders = useQuery({
    queryKey: ['admin', 'orders', 'stats'],
    queryFn: () => listOperatorOrders({ page: 1, limit: 1 }),
  });
  const count = (n: number | undefined) => (n == null ? null : `${n.toLocaleString('ko-KR')}건`);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold text-gray-900">현황</h1>
      <section aria-labelledby="todo" className="space-y-3">
        <h2 id="todo" className="font-semibold text-gray-900">
          처리할 일
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Tile
            label="매장 가입 검토 대기"
            value={count(applications.data?.total)}
            to="/store-applications"
          />
          <Tile
            label="공급 상품 승인 대기"
            value={count(offers.data?.pending)}
            to="/offer-approvals"
          />
        </div>
      </section>
      <section aria-labelledby="orders" className="space-y-3">
        <h2 id="orders" className="font-semibold text-gray-900">
          주문
        </h2>
        <div className="grid gap-4 sm:grid-cols-4">
          <Tile label="전체 주문" value={count(orders.data?.stats.total)} to="/orders" />
          <Tile label="결제 완료" value={count(orders.data?.stats.paid)} to="/orders" />
          <Tile label="결제 대기" value={count(orders.data?.stats.pending)} to="/orders" />
          <Tile
            label="주문 금액"
            value={orders.data ? won(orders.data.stats.totalAmount) : null}
            to="/orders"
          />
        </div>
      </section>
      {(applications.isError || offers.isError || orders.isError) && (
        <p className="text-sm text-red-700">일부 현황을 불러오지 못했습니다.</p>
      )}
    </div>
  );
}
