import type { OrgKind } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, kindLabel, type Product } from '../api';
import { AdminBilling } from './AdminBilling';
import { AdminCampaigns, AdminFundings } from './AdminCooperation';
import { AdminLegal } from './AdminLegal';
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
        <QrBlock />
        <AdminFundings />
        <AdminCampaigns />
        <AdminLegal />
        <AdminBilling />
      </div>
    </div>
  );
}

/** 신고된 QR 막기: 공개 주소(/pub/q/코드)의 코드로 찾는다. 막힌 QR 은 매장이 다시 켤 수 없다. */
function QrBlock() {
  const [code, setCode] = useState('');
  const [reason, setReason] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const action = useAction();
  const parsed = code.trim().split('/').pop() ?? '';
  const run = (decision: 'block' | 'unblock') =>
    action.run(async () => {
      await api(`/api/admin/qr-codes/${encodeURIComponent(parsed)}/${decision}`, { method: 'POST', body: decision === 'block' ? { reason } : {} });
      setDone(decision === 'block' ? `${parsed} 을(를) 막았습니다.` : `${parsed} 막기를 풀었습니다.`);
    });
  return (
    <Section title="신고된 QR 막기">
      <div className="form form-inline">
        <label>
          QR 주소 또는 코드
          <input value={code} placeholder="https://…/pub/q/AbCd1234" onChange={(e) => setCode(e.target.value)} />
        </label>
        <label>
          이유
          <input value={reason} maxLength={200} placeholder="피싱 신고" onChange={(e) => setReason(e.target.value)} />
        </label>
        <button className="btn btn-primary" disabled={action.busy || !parsed || reason.trim().length < 2} onClick={() => void run('block')}>
          막기
        </button>
        <button className="btn" disabled={action.busy || !parsed} onClick={() => void run('unblock')}>
          풀기
        </button>
      </div>
      <ErrorNote error={action.error} />
      {done && <p className="small muted">{done}</p>}
    </Section>
  );
}
