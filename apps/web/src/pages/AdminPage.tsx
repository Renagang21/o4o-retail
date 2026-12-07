import type { OrgKind } from '@o4o-retail/shared';
import { api, kindLabel, type Product } from '../api';
import { AdminBilling } from './AdminBilling';
import { AdminProductInfo } from './AdminProductInfo';
import { Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';

/** 플랫폼 운영자: 사업 참여 승인·상품 검수·구독과 지원사업 */
export function AdminPage() {
  const orgs = useLoad(() => api<{ id: string; kind: OrgKind; name: string; createdAt: string }[]>('/api/admin/organizations?status=pending'), []);
  const products = useLoad(() => api<(Product & { createdAt: string })[]>('/api/admin/products?status=unverified'), []);
  const action = useAction();

  return (
    <div className="page">
      <header className="page-head">
        <h1>운영 관리</h1>
      </header>
      <ErrorNote error={action.error ?? orgs.error ?? products.error} />
      <div className="stack">
        <Section title="사업 참여 승인 대기" aside={<span className="muted">{orgs.data?.length ?? 0}건</span>}>
          {orgs.data?.length === 0 && <Empty>승인 대기 중인 사업체가 없습니다.</Empty>}
          <table className="table">
            <tbody>
              {orgs.data?.map((o) => (
                <tr key={o.id}>
                  <td>{o.name}</td>
                  <td>{kindLabel[o.kind]}</td>
                  <td className="muted">{formatDate(o.createdAt)}</td>
                  <td className="actions">
                    <button
                      className="btn btn-sm btn-primary"
                      disabled={action.busy}
                      onClick={() =>
                        action.run(async () => {
                          await api(`/api/admin/organizations/${o.id}/approve`, { method: 'POST' });
                          await orgs.reload();
                        })
                      }
                    >
                      승인
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        <Section title="상품 검수 대기" aside={<span className="muted">{products.data?.length ?? 0}건</span>}>
          {products.data?.length === 0 && <Empty>검수 대기 중인 상품이 없습니다.</Empty>}
          <table className="table">
            <tbody>
              {products.data?.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.name}
                    {p.brand && <span className="muted"> · {p.brand}</span>}
                  </td>
                  <td className="mono">{p.barcode ?? '—'}</td>
                  <td className="actions">
                    {(['verified', 'rejected'] as const).map((d) => (
                      <button
                        key={d}
                        className={`btn btn-sm ${d === 'verified' ? 'btn-primary' : ''}`}
                        disabled={action.busy}
                        onClick={() =>
                          action.run(async () => {
                            await api(`/api/admin/products/${p.id}/review`, { method: 'POST', body: { decision: d } });
                            await products.reload();
                          })
                        }
                      >
                        {d === 'verified' ? '검수 완료' : '반려'}
                      </button>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        <AdminProductInfo />
        <AdminBilling />
      </div>
    </div>
  );
}
