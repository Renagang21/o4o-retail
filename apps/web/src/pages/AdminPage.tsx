import type { OrgKind } from '@o4o-retail/shared';
import { useState, type ReactNode } from 'react';
import { api, kindLabel, type Product } from '../api';
import { AdminAuthEvents, AdminPayments, AdminUsers } from './AdminAccounts';
import { AdminAi } from './AdminAi';
import { AdminBilling } from './AdminBilling';
import { AdminCampaigns, AdminFundings } from './AdminCooperation';
import { AdminLegal, ContractsAdmin } from './AdminLegal';
import { AdminProductEdit } from './AdminProductEdit';
import { AdminProductCorrections } from './ProductCorrection';
import { AdminProductInfo } from './AdminProductInfo';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad, confirmDialog } from '../ui';
import { AdminInquiries, AdminOverview, AdminPublicInquiries } from './AdminSupport';
import { AdminMail } from './MailPages';
import { AdminJobs } from './AdminJobs';
import { AdminCommunity } from './AdminCommunity';
import { AdminAlerts } from './AdminOps';
import { AdminStaff } from './AdminStaff';
import { useCan } from './adminNav';

/**
 * 관리자 화면 하나(화면 등록부 id → 내용). 보고 있는 화면의 자료만 불러온다.
 * 같은 부품을 두 업무환경이 함께 쓰고, 쓰기 단추는 부품 안에서 업무 키로 거른다.
 */
export function AdminScreenView({ id }: { id: string }): ReactNode {
  switch (id) {
    case 'ops.home':
      return (
        <>
          <AdminOverview />
          <AdminAlerts />
        </>
      );
    case 'members.approvals':
      return <OrgApprovals />;
    case 'members.orgs':
      return <OrgStatusAdmin />;
    case 'members.users':
      return <AdminUsers />;
    case 'products.review':
      return <ProductReview />;
    case 'products.info':
      return <AdminProductInfo />;
    case 'products.corrections':
      return <AdminProductCorrections />;
    case 'cooperation.fundings':
      return <AdminFundings />;
    case 'cooperation.campaigns':
      return <AdminCampaigns />;
    case 'content.community':
      return <AdminCommunity />;
    case 'content.qr':
      return <QrBlock />;
    case 'support.inquiries':
      return (
        <>
          <AdminInquiries />
          <AdminPublicInquiries />
        </>
      );
    case 'support.mail':
      return <AdminMail />;
    case 'usage.billing':
      return (
        <>
          <AdminBilling />
          <AdminPayments />
        </>
      );
    case 'usage.contracts':
      return <ContractsAdmin />;
    case 'usage.ai':
      return <AdminAi usageOnly />;
    case 'admin.home':
      return (
        <>
          <AdminOverview />
          <AdminAlerts />
          <AdminJobs />
        </>
      );
    case 'admin.staff':
      return <AdminStaff />;
    case 'admin.users':
      return <AdminUsers />;
    case 'admin.security':
      return <AdminAuthEvents />;
    case 'admin.orgs':
      return (
        <>
          <OrgStatusAdmin />
          <ContractsAdmin />
        </>
      );
    case 'admin.billing':
      return (
        <>
          <AdminBilling />
          <AdminPayments />
        </>
      );
    case 'admin.legal':
      return <AdminLegal />;
    case 'admin.products':
      return <AdminProductEdit />;
    case 'admin.ai':
      return <AdminAi />;
    default:
      return <Empty>화면을 찾지 못했습니다.</Empty>;
  }
}

interface PendingOrg {
  id: string;
  kind: OrgKind;
  name: string;
  createdAt: string;
  bizNo: string | null;
  ceoName: string | null;
  phone: string | null;
  address: string | null;
  sandbox: boolean;
}

/** 사업 참여 승인 대기. 시험·심사용 지정은 승인 전에만, 전체 관리자만 바꾼다 */
function OrgApprovals() {
  const can = useCan();
  const orgs = useLoad(() => api<PendingOrg[]>('/api/admin/organizations?status=pending'), []);
  const action = useAction();
  const toggleSandbox = async (o: PendingOrg) => {
    const next = !o.sandbox;
    const ok = await confirmDialog(
      next
        ? `${o.name} 을(를) 시험·심사용으로 지정합니다. 공용 목록·이용실적에서 빠지고 실제 사업체와 거래·협력할 수 없게 됩니다. 계속할까요?`
        : `${o.name} 의 시험·심사용 지정을 풉니다. 승인하면 실제 사업체로 보입니다. 계속할까요?`,
    );
    if (!ok) return;
    void action.run(async () => {
      await api(`/api/admin/organizations/${o.id}/sandbox`, { method: 'POST', body: { sandbox: next } });
      await orgs.reload();
    });
  };
  return (
    <Section title="사업 참여 승인 대기" aside={<span className="muted">{orgs.data?.length ?? 0}건</span>}>
      <ErrorNote error={action.error ?? orgs.error} loads={[orgs]} />
      {orgs.data?.length === 0 && <Empty>승인 대기 중인 사업체가 없습니다.</Empty>}
      <table className="table table-stack">
        <tbody>
          {orgs.data?.map((o) => (
            <tr key={o.id}>
              <td>
                {o.name} {o.sandbox && <Badge tone="warn">시험·심사용</Badge>}
                <div className="muted small">
                  {[o.bizNo && `사업자 ${o.bizNo.replace(/^(\d{3})(\d{2})(\d{5})$/, '$1-$2-$3')}`, o.ceoName && `대표 ${o.ceoName}`, o.phone, o.address]
                    .filter(Boolean)
                    .join(' · ') || '사업체 정보 미입력'}
                </div>
              </td>
              <td>{kindLabel[o.kind]}</td>
              <td className="muted">{formatDate(o.createdAt)}</td>
              <td className="actions">
                {can('members.orgs.review') && (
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
                )}
                {can('admin.orgs.sandbox') && (
                  <button className="btn btn-sm" disabled={action.busy} onClick={() => void toggleSandbox(o)}>
                    {o.sandbox ? '시험용 풀기' : '시험·심사용 지정'}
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

/** 상품 검수 대기 */
function ProductReview() {
  const products = useLoad(() => api<(Product & { createdAt: string })[]>('/api/admin/products?status=unverified'), []);
  const action = useAction();
  return (
    <Section title="상품 검수 대기" aside={<span className="muted">{products.data?.length ?? 0}건</span>}>
      <ErrorNote error={action.error ?? products.error} loads={[products]} />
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
  sandbox: boolean;
}

/** 참여 사업체 정지·재개·해지. 해지는 되돌리지 않고, 7일 뒤 사진·이미지 파일을 지운다. */
function OrgStatusAdmin() {
  const can = useCan();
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
              <td>
                {o.name} {o.sandbox && <Badge tone="warn">시험·심사용</Badge>}
              </td>
              <td>{kindLabel[o.kind]}</td>
              <td className="small muted">
                {o.status === 'closed'
                  ? `해지 ${o.closedAt ? formatDate(o.closedAt) : ''}${o.filesPurgedAt ? ' · 파일 정리됨' : ' · 7일 뒤 파일 정리'}`
                  : o.reviewedAt && formatDate(o.reviewedAt)}
              </td>
              <td className="actions">
                {can('members.orgs.review') && o.status === 'active' && (
                  <button className="btn btn-sm" disabled={action.busy} onClick={() => decide(o, 'suspend')}>
                    정지
                  </button>
                )}
                {can('members.orgs.review') && o.status === 'suspended' && (
                  <button className="btn btn-sm" disabled={action.busy} onClick={() => decide(o, 'reactivate')}>
                    재개
                  </button>
                )}
                {can('admin.orgs.termination') && o.status !== 'closed' && (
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
