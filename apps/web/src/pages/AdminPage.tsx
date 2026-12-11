import type { OrgKind } from '@o4o-retail/shared';
import { useState, type ReactNode } from 'react';
import { api, kindLabel, type Product } from '../api';
import { AdminAuthEvents, AdminPayments, AdminUsers } from './AdminAccounts';
import { AdminAi } from './AdminAi';
import { AdminBilling } from './AdminBilling';
import { AdminCampaigns, AdminFundings } from './AdminCooperation';
import { AdminLegal } from './AdminLegal';
import { AdminProductEdit } from './AdminProductEdit';
import { AdminProductCorrections } from './ProductCorrection';
import { AdminProductInfo } from './AdminProductInfo';
import { Empty, ErrorNote, Section, formatDate, useAction, useLoad, confirmDialog } from '../ui';
import { AdminInquiries, AdminOverview, AdminPublicInquiries } from './AdminSupport';
import { AdminMail } from './MailPages';
import { AdminJobs } from './AdminJobs';
import { AdminCommunity } from './AdminCommunity';
import { AdminAlerts } from './AdminOps';

/** 운영 관리 바로가기: PC 는 왼쪽 메뉴, 1023px 이하는 '메뉴' 단추로 여는 서랍(AdminApp) */
export const adminNav: [string, string][] = [
  ['overview', '요약'],
  ['inquiries', '문의함'],
  ['users', '회원'],
  ['mail', '메일·알림톡'],
  ['approvals', '참여 승인'],
  ['products', '상품 검수'],
  ['orgs', '사업체'],
  ['productInfo', '상품 정보'],
  ['productEdit', '상품 고치기'],
  ['productCorrections', '정정 요청'],
  ['qr', 'QR'],
  ['cooperation', '펀딩·캠페인'],
  ['community', '커뮤니티'],
  ['ai', 'AI'],
  ['legal', '약관·사업자 정보'],
  ['billing', '이용료·환불'],
];

/** 바로가기: 그 묶음으로 옮기고 첫 제목에 포커스를 둔다(키보드·화면 읽기 사용자도 위치를 안다) */
export function goAdmin(id: string) {
  const el = document.getElementById(`admin-${id}`);
  if (!el) return;
  el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
}

function Anchor({ id, children }: { id: string; children?: ReactNode }) {
  return (
    <div id={`admin-${id}`} className="stack admin-anchor">
      {children}
    </div>
  );
}

/** 플랫폼 운영자: 사업 참여 승인·상품 검수·구독과 지원사업 */
export function AdminPage() {
  const orgs = useLoad(() => api<
      { id: string; kind: OrgKind; name: string; createdAt: string; bizNo: string | null; ceoName: string | null; phone: string | null; address: string | null }[]
    >('/api/admin/organizations?status=pending'), []);
  const products = useLoad(() => api<(Product & { createdAt: string })[]>('/api/admin/products?status=unverified'), []);
  const action = useAction();

  return (
    <div className="page">
      <header className="page-head">
        <h1>운영 관리</h1>
      </header>
      <ErrorNote error={action.error ?? orgs.error ?? products.error} loads={[orgs, products]} />
      <div className="stack">
        <Anchor id="overview">
          <AdminAlerts />
          <AdminOverview />
          <AdminJobs />
        </Anchor>
        <Anchor id="inquiries">
          <AdminInquiries />
          <AdminPublicInquiries />
        </Anchor>
        <Anchor id="users">
          <AdminUsers />
          <AdminAuthEvents />
        </Anchor>
        <Anchor id="mail">
          <AdminMail />
        </Anchor>
        <Anchor id="community">
          <AdminCommunity />
        </Anchor>
        <Anchor id="approvals" />
        <Section title="사업 참여 승인 대기" aside={<span className="muted">{orgs.data?.length ?? 0}건</span>}>
          {orgs.data?.length === 0 && <Empty>승인 대기 중인 사업체가 없습니다.</Empty>}
          <table className="table table-stack">
            <tbody>
              {orgs.data?.map((o) => (
                <tr key={o.id}>
                  <td>
                    {o.name}
                    <div className="muted small">
                      {[o.bizNo && `사업자 ${o.bizNo.replace(/^(\d{3})(\d{2})(\d{5})$/, '$1-$2-$3')}`, o.ceoName && `대표 ${o.ceoName}`, o.phone, o.address]
                        .filter(Boolean)
                        .join(' · ') || '사업체 정보 미입력'}
                    </div>
                  </td>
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
        <Anchor id="products" />
        <Section title="상품 검수 대기" aside={<span className="muted">{products.data?.length ?? 0}건</span>}>
          {products.data?.length === 0 && <Empty>검수 대기 중인 상품이 없습니다.</Empty>}
          <table className="table table-stack">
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
        <Anchor id="orgs">
          <OrgStatusAdmin />
        </Anchor>
        <Anchor id="productInfo">
          <AdminProductInfo />
        </Anchor>
        <Anchor id="productEdit">
          <AdminProductEdit />
        </Anchor>
        <Anchor id="productCorrections">
          <AdminProductCorrections />
        </Anchor>
        <Anchor id="qr">
          <QrBlock />
        </Anchor>
        <Anchor id="cooperation">
          <AdminFundings />
          <AdminCampaigns />
        </Anchor>
        <Anchor id="ai">
          <AdminAi />
        </Anchor>
        <Anchor id="legal">
          <AdminLegal />
        </Anchor>
        <Anchor id="billing">
          <AdminBilling />
          <AdminPayments />
        </Anchor>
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

type OrgStatus = 'active' | 'suspended' | 'closed';
interface AdminOrg {
  id: string;
  kind: OrgKind;
  name: string;
  status: OrgStatus;
  reviewedAt: string | null;
  closedAt: string | null;
  filesPurgedAt: string | null;
}

/** 참여 사업체 정지·재개·해지. 해지는 되돌리지 않고, 7일 뒤 사진·이미지 파일을 지운다. */
function OrgStatusAdmin() {
  const [status, setStatus] = useState<OrgStatus>('active');
  const list = useLoad(() => api<AdminOrg[]>(`/api/admin/organizations?status=${status}`), [status]);
  const action = useAction();
  const decide = async (o: AdminOrg, decision: 'suspend' | 'reactivate' | 'close') => {
    if (decision === 'close' && !(await confirmDialog(`${o.name} 을(를) 해지합니다. 되돌릴 수 없고, 7일 뒤 거래명세서 사진·콘텐츠 이미지 파일이 지워집니다. 계속할까요?`))) return;
    void action.run(async () => {
      await api(`/api/admin/organizations/${o.id}/${decision}`, { method: 'POST' });
      await list.reload();
    });
  };
  return (
    <Section
      title="참여 사업체 관리"
      aside={
        <select aria-label="사업체 상태" value={status} onChange={(e) => setStatus(e.target.value as OrgStatus)}>
          <option value="active">이용 중</option>
          <option value="suspended">정지</option>
          <option value="closed">해지</option>
        </select>
      }
    >
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {list.data?.length === 0 && <Empty>해당 사업체가 없습니다.</Empty>}
      <table className="table table-stack">
        <tbody>
          {list.data?.map((o) => (
            <tr key={o.id}>
              <td>{o.name}</td>
              <td>{kindLabel[o.kind]}</td>
              <td className="small muted">
                {o.status === 'closed'
                  ? `해지 ${o.closedAt ? formatDate(o.closedAt) : ''}${o.filesPurgedAt ? ' · 파일 정리됨' : ' · 7일 뒤 파일 정리'}`
                  : o.reviewedAt && formatDate(o.reviewedAt)}
              </td>
              <td className="actions">
                {o.status === 'active' && (
                  <button className="btn btn-sm" disabled={action.busy} onClick={() => decide(o, 'suspend')}>
                    정지
                  </button>
                )}
                {o.status === 'suspended' && (
                  <button className="btn btn-sm" disabled={action.busy} onClick={() => decide(o, 'reactivate')}>
                    재개
                  </button>
                )}
                {o.status !== 'closed' && (
                  <button className="btn btn-sm" disabled={action.busy} onClick={() => decide(o, 'close')}>
                    해지
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
