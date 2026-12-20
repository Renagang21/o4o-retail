import type { AdminPage, OrgKind } from '@o4o-retail/shared';
import { useState, type ReactNode } from 'react';
import { api, kindLabel, orgStatusLabel, roleLabel, type Product } from '../api';
import { AdminAuthEvents, AdminPayments, AdminUsers } from './AdminAccounts';
import { AdminAi } from './AdminAi';
import { AdminBilling } from './AdminBilling';
import { AdminCampaigns, AdminFundings } from './AdminCooperation';
import { AdminLegal, ContractsAdmin } from './AdminLegal';
import { AdminProductEdit } from './AdminProductEdit';
import { AdminProductCorrections } from './ProductCorrection';
import { AdminProductInfo } from './AdminProductInfo';
import { Badge, DataTable, Empty, ErrorNote, ListWorkspace, Pagination, Section, confirmDialog, formatDate, formatWon, listState, promptDialog, usePage, useListSelection, useAction, useListQuery, useLoad, type Column } from '../ui';
import { DetailDrawer } from '../parts/DetailDrawer';
import { ReviewButtons, TaskFilterSelect, TaskHistory, TaskMarkButtons, TaskStateBadge, matchesTaskFilter, runBulk, useDrawer, useTaskMarks, type TaskFilter } from '../parts/AdminTask';
import { AdminInquiries, AdminOverview, AdminPublicInquiries } from './AdminSupport';
import { AdminMail } from './MailPages';
import { AdminJobs } from './AdminJobs';
import { AdminCommunity } from './AdminCommunity';
import { AdminAlerts } from './AdminOps';
import { AdminStaff } from './AdminStaff';
import { useCan } from './adminNav';
import { isImeComposing } from '../a11y';
import { subscriptionOffered } from '../site';
import { AdminAudit, MyHandled } from './AdminHistory';
import { AdminConnections, AdminPurge, AdminSystem } from './AdminSystem';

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
          <MyHandled />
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
    case 'admin.system':
      return (
        <>
          <AdminSystem />
          <AdminConnections />
          <AdminJobs />
        </>
      );
    case 'admin.audit':
      return <AdminAudit />;
    case 'admin.purge':
      return <AdminPurge />;
    default:
      return <Empty>화면을 찾지 못했습니다.</Empty>;
  }
}

interface AdminOrgRow {
  id: string;
  kind: OrgKind;
  name: string;
  status: 'pending' | 'active' | 'suspended' | 'closed';
  createdAt: string;
  reviewedAt: string | null;
  closedAt: string | null;
  filesPurgedAt: string | null;
  bizNo: string | null;
  ceoName: string | null;
  phone: string | null;
  address: string | null;
  sandbox: boolean;
}

const bizNoText = (n: string | null) => (n ? n.replace(/^(\d{3})(\d{2})(\d{5})$/, '$1-$2-$3') : null);
const orgInfoText = (o: AdminOrgRow) =>
  [o.bizNo && `사업자 ${bizNoText(o.bizNo)}`, o.ceoName && `대표 ${o.ceoName}`, o.phone, o.address].filter(Boolean).join(' · ') || '사업체 정보 미입력';

/** 사업 참여 승인: 업무 상태(대기·확인 중·보류·보완 요청 중), 상세 서랍, 승인·반려·보완 요청, 일괄 승인 */
function OrgApprovals() {
  const can = useCan();
  const [q, setQ] = useListQuery('approvals', { state: 'all', q: '', page: '1' });
  const orgs = useLoad(
    () => api<AdminPage<AdminOrgRow>>(`/api/admin/organizations?status=pending&size=50&page=${q.page}${q.q ? `&q=${encodeURIComponent(q.q)}` : ''}`),
    [q.page, q.q],
  );
  const marks = useTaskMarks('organization');
  const drawer = useDrawer<AdminOrgRow>();
  const action = useAction();
  const refresh = async () => {
    await Promise.all([orgs.reload(), marks.reload()]);
    drawer.bump();
  };
  const decide = (o: AdminOrgRow, decision: 'approve' | 'reject', reason?: string) =>
    action.run(async () => {
      await api(`/api/admin/organizations/${o.id}/${decision}`, { method: 'POST', body: reason ? { reason } : {} });
      drawer.close();
      await refresh();
    });
  const toggleSandbox = async (o: AdminOrgRow) => {
    const next = !o.sandbox;
    const ok = await confirmDialog(
      next
        ? `${o.name} 을(를) 시험·심사용으로 지정합니다. 공용 목록·이용실적에서 빠지고 실제 사업체와 거래·협력할 수 없게 됩니다. 계속할까요?`
        : `${o.name} 의 시험·심사용 지정을 풉니다. 승인하면 실제 사업체로 보입니다. 계속할까요?`,
    );
    if (!ok) return;
    void action.run(async () => {
      await api(`/api/admin/organizations/${o.id}/sandbox`, { method: 'POST', body: { sandbox: next } });
      await refresh();
      drawer.setOpen({ ...o, sandbox: next });
    });
  };
  const rows = (orgs.data?.items ?? []).filter((o) => matchesTaskFilter(q.state as TaskFilter, marks.byId.get(o.id)));
  const canReview = can('members.orgs.review');
  const columns: Column<AdminOrgRow>[] = [
    {
      key: 'name',
      header: '사업체',
      cell: (o) => (
        <>
          <button type="button" className="link" onClick={() => drawer.setOpen(o)}>
            {o.name}
          </button>{' '}
          {o.sandbox && <Badge tone="warn">시험·심사용</Badge>}
          <div className="muted small">{orgInfoText(o)}</div>
        </>
      ),
    },
    { key: 'kind', header: '종류', cell: (o) => kindLabel[o.kind] },
    { key: 'state', header: '업무 상태', cell: (o) => <TaskStateBadge mark={marks.byId.get(o.id)} /> },
    { key: 'createdAt', header: '신청', cell: (o) => <span className="muted">{formatDate(o.createdAt)}</span>, sort: (o) => o.createdAt },
  ];
  const { selected: picked, onChange: setPicked } = useListSelection([q, canReview, rows.map((o) => o.id)]);
  const pickedRows = rows.filter((o) => picked.has(o.id));
  return (
    <>
      <ListWorkspace
        title="사업 참여 승인"
        aside={orgs.data && (q.state !== 'all' ? `대기 ${orgs.data.total.toLocaleString()}곳 중 이 쪽에서 ${rows.length.toLocaleString()}곳` : `대기 ${orgs.data.total.toLocaleString()}곳`)}
        {...listState(orgs)}
        isEmpty={rows.length === 0}
        filterActive={!!q.q || q.state !== 'all'}
        emptyMessage="승인 대기 중인 사업체가 없습니다."
        noResultsMessage="조건에 맞는 신청이 없습니다."
        filters={
          <div className="form-inline">
            <input type="search" aria-label="사업체 이름·사업자번호 검색" placeholder="이름·사업자번호" defaultValue={q.q} onKeyDown={(e) => e.key === 'Enter' && !isImeComposing(e) && setQ({ q: e.currentTarget.value.trim(), page: '1' })} />
            <TaskFilterSelect value={q.state as TaskFilter} onChange={(v) => setQ({ state: v })} />
          </div>
        }
        selection={
          canReview
            ? {
                count: pickedRows.length,
                onClear: () => setPicked(new Set()),
                actions: (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={action.busy}
                onClick={async () => {
                  if (!(await confirmDialog(`고른 ${pickedRows.length}곳의 사업 참여를 승인합니다. 계속할까요?`))) return;
                  await runBulk(pickedRows, (o) => o.name, (o) => api(`/api/admin/organizations/${o.id}/approve`, { method: 'POST', body: {} }), '일괄 승인');
                  setPicked(new Set());
                  await refresh();
                }}
              >
                고른 신청 승인
              </button>
                ),
              }
            : undefined
        }
        pagination={orgs.data && <Pagination page={orgs.data.page} total={orgs.data.total} size={orgs.data.size} onChange={(p) => setQ({ page: String(p) })} />}
      >
        <ErrorNote error={action.error ?? marks.error} />
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(o) => o.id}
          caption="사업 참여 승인 대기"
          select={canReview ? { selected: picked, onChange: setPicked, label: (k) => `${rows.find((o) => o.id === k)?.name ?? ''} 고르기` } : undefined}
        />
      </ListWorkspace>
      {drawer.open && (
        <OrgDrawer
          org={drawer.open}
          version={drawer.version}
          onClose={drawer.close}
          footer={
            <>
              {canReview && (
                <>
                  <ReviewButtons
                    busy={action.busy}
                    approveConfirm={`${drawer.open.name} 의 사업 참여를 승인합니다. 계속할까요?`}
                    onApprove={() => decide(drawer.open!, 'approve')}
                    rejectPrompt={`${drawer.open.name} 의 사업 참여 신청을 반려합니다. 되돌릴 수 없고, 사유가 신청자에게 전달됩니다.`}
                    onReject={(reason) => decide(drawer.open!, 'reject', reason)}
                  />
                  <TaskMarkButtons kind="organization" id={drawer.open.id} mark={marks.byId.get(drawer.open.id)} onDone={refresh} />
                </>
              )}
              {can('admin.orgs.sandbox') && (
                <button type="button" className="btn btn-sm" disabled={action.busy} onClick={() => void toggleSandbox(drawer.open!)}>
                  {drawer.open.sandbox ? '시험용 풀기' : '시험·심사용 지정'}
                </button>
              )}
            </>
          }
        />
      )}
    </>
  );
}

interface OrgDetail {
  org: AdminOrgRow & { terminationReason: string | null; contractEndsOn: string | null };
  members: { userId: string; name: string; email: string; role: string; status: string }[];
  subscription: { status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; cardSummary: string | null; failedAttempts: number; agreedAmountWon: number | null } | null;
  recentPayments: { id: string; amountWon: number; status: string; refundedWon: number; approvedAt: string | null; createdAt: string }[];
  inquiries: Record<string, number>;
  contract: { terminationRequestedAt: string | null; terminationReason: string | null; contractEndsOn: string | null; dataPurgeOn: string | null; closedAt: string | null; filesPurgedAt: string | null };
}

/** 사업체 상세 서랍: 요약(상태·구성원·구독·결제·계약·문의) · 처리 이력 */
function OrgDrawer({ org, version, onClose, footer }: { org: AdminOrgRow; version: number; onClose: () => void; footer?: ReactNode }) {
  const d = useLoad(() => api<OrgDetail>(`/api/admin/organizations/${org.id}/detail`), [org.id, version]);
  const x = d.data;
  const summary = (
    <>
      <ErrorNote error={d.error} loads={[d]} />
      <dl className="kv">
        <dt>상태</dt>
        <dd>
          {orgStatusLabel[org.status]} {org.sandbox && <Badge tone="warn">시험·심사용</Badge>}
        </dd>
        <dt>종류</dt>
        <dd>{kindLabel[org.kind]}</dd>
        <dt>사업자 정보</dt>
        <dd>{orgInfoText(org)}</dd>
        <dt>신청</dt>
        <dd>{formatDate(org.createdAt)}</dd>
        {x && subscriptionOffered() && (
          <>
            <dt>구독</dt>
            <dd>
              {x.subscription
                ? `${x.subscription.status}${x.subscription.currentPeriodEnd ? ` · ${formatDate(x.subscription.currentPeriodEnd)}까지` : ''}${x.subscription.cancelAtPeriodEnd ? ' · 기간 끝에 해지' : ''}${x.subscription.failedAttempts ? ` · 결제 실패 ${x.subscription.failedAttempts}회` : ''}`
                : '구독 없음'}
            </dd>
            <dt>최근 결제</dt>
            <dd>{x.recentPayments.length ? x.recentPayments.map((p) => `${formatDate(p.createdAt)} ${formatWon(p.amountWon)} ${p.status}${p.refundedWon ? ` (환불 ${formatWon(p.refundedWon)})` : ''}`).join('\n') : '없음'}</dd>
          </>
        )}
        {x && (
          <>
            <dt>계약</dt>
            <dd>
              {x.contract.closedAt
                ? `해지 ${formatDate(x.contract.closedAt)}${x.contract.filesPurgedAt ? ' · 파일 정리됨' : ''}`
                : x.contract.contractEndsOn
                  ? `종료일 ${x.contract.contractEndsOn}${x.contract.terminationReason ? ` · ${x.contract.terminationReason}` : ''}`
                  : '이용 중(해지 지정 없음)'}
            </dd>
            <dt>문의</dt>
            <dd>{Object.keys(x.inquiries).length ? Object.entries(x.inquiries).map(([k, n]) => `${k === 'open' ? '대기' : k === 'answered' ? '답변' : '종료'} ${n}`).join(' · ') : '없음'}</dd>
          </>
        )}
      </dl>
    </>
  );
  // 서랍 탭 안의 보조 목록: 카드 틀(ListWorkspace) 없이 표만, 비면 안내 한 줄
  const members =
    x &&
    (x.members.length ? (
      <DataTable
        rows={x.members}
        rowKey={(m) => m.userId}
        caption="구성원"
        columns={[
          {
            key: 'name',
            header: '이름',
            cell: (m) => (
              <>
                {m.name}
                <div className="muted small">{m.email}</div>
              </>
            ),
          },
          { key: 'role', header: '역할', cell: (m) => roleLabel[m.role as keyof typeof roleLabel] ?? m.role },
          { key: 'status', header: '상태', cell: (m) => <Badge tone={m.status === 'active' ? 'ok' : 'neutral'}>{m.status}</Badge> },
        ]}
      />
    ) : (
      <Empty>구성원이 없습니다.</Empty>
    ));
  return (
    <DetailDrawer
      title={org.name}
      subtitle={kindLabel[org.kind]}
      onClose={onClose}
      footer={footer}
      tabs={[
        { id: 'summary', label: '요약', content: summary },
        { id: 'members', label: '구성원', content: members ?? <ErrorNote error={d.error} loads={[d]} /> },
        { id: 'history', label: '처리 이력', content: <TaskHistory kind="organization" id={org.id} version={version} /> },
      ]}
    />
  );
}

interface ReviewProduct extends Product {
  createdAt: string;
  submittedByOrgId: string | null;
}

/** 상품 검수: 업무 상태, 상세 서랍, 검수 완료·반려(사유)·보완 요청, 일괄 검수 완료 */
function ProductReview() {
  const can = useCan();
  const [q, setQ] = useListQuery('review', { state: 'all' });
  const products = useLoad(() => api<ReviewProduct[]>('/api/admin/products?status=unverified'), []);
  const marks = useTaskMarks('product');
  const drawer = useDrawer<ReviewProduct>();
  const action = useAction();
  const refresh = async () => {
    await Promise.all([products.reload(), marks.reload()]);
    drawer.bump();
  };
  const review = (p: ReviewProduct, decision: 'verified' | 'rejected', reason?: string) =>
    action.run(async () => {
      await api(`/api/admin/products/${p.id}/review`, { method: 'POST', body: { decision, ...(reason ? { reason } : {}) } });
      drawer.close();
      await refresh();
    });
  const canReview = can('products.review');
  const rows = (products.data ?? []).filter((p) => matchesTaskFilter(q.state as TaskFilter, marks.byId.get(p.id)));
  const page = usePage(rows, q.state);
  const { selected: picked, onChange: setPicked } = useListSelection([q, canReview, page.rows.map((p) => p.id)]);
  const pickedRows = page.rows.filter((p) => picked.has(p.id));
  return (
    <>
      <ListWorkspace
        title="상품 검수"
        aside={products.data && `대기 ${products.data.length.toLocaleString()}개`}
        {...listState(products)}
        isEmpty={rows.length === 0}
        filterActive={q.state !== 'all'}
        emptyMessage="검수 대기 중인 상품이 없습니다."
        noResultsMessage="이 상태의 상품이 없습니다."
        filters={<TaskFilterSelect value={q.state as TaskFilter} onChange={(v) => setQ({ state: v })} />}
        pagination={page.pagination}
        selection={
          canReview
            ? {
                count: pickedRows.length,
                onClear: () => setPicked(new Set()),
                actions: (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={action.busy}
                onClick={async () => {
                  if (!(await confirmDialog(`고른 ${pickedRows.length}개 상품을 검수 완료합니다. 같은 바코드의 검수 상품이 있으면 실패로 남습니다. 계속할까요?`))) return;
                  await runBulk(pickedRows, (p) => p.name, (p) => api(`/api/admin/products/${p.id}/review`, { method: 'POST', body: { decision: 'verified' } }), '일괄 검수 완료');
                  setPicked(new Set());
                  await refresh();
                }}
              >
                고른 상품 검수 완료
              </button>
                ),
              }
            : undefined
        }
      >
        <ErrorNote error={action.error ?? marks.error} />
        <DataTable
          rows={page.rows}
          rowKey={(p) => p.id}
          caption="상품 검수 대기"
          select={canReview ? { selected: picked, onChange: setPicked, label: (k) => `${rows.find((p) => p.id === k)?.name ?? ''} 고르기` } : undefined}
          columns={[
            {
              key: 'name',
              header: '상품',
              cell: (p) => (
                <>
                  <button type="button" className="link" onClick={() => drawer.setOpen(p)}>
                    {p.name}
                  </button>
                  {p.brand && <span className="muted"> · {p.brand}</span>}
                </>
              ),
              sort: (p) => p.name,
            },
            { key: 'barcode', header: '바코드', cell: (p) => <span className="mono">{p.barcode ?? '—'}</span> },
            { key: 'state', header: '업무 상태', cell: (p) => <TaskStateBadge mark={marks.byId.get(p.id)} /> },
            { key: 'createdAt', header: '요청', cell: (p) => <span className="muted">{formatDate(p.createdAt)}</span>, sort: (p) => p.createdAt },
          ]}
        />
      </ListWorkspace>
      {drawer.open && (
        <DetailDrawer
          title={drawer.open.name}
          subtitle={drawer.open.brand ?? undefined}
          onClose={drawer.close}
          tabs={[
            {
              id: 'summary',
              label: '요약',
              content: (
                <dl className="kv">
                  <dt>바코드</dt>
                  <dd className="mono">{drawer.open.barcode ?? '—'}</dd>
                  <dt>브랜드</dt>
                  <dd>{drawer.open.brand ?? '—'}</dd>
                  <dt>규격</dt>
                  <dd>{drawer.open.spec ?? '—'}</dd>
                  <dt>요청</dt>
                  <dd>{formatDate(drawer.open.createdAt)}</dd>
                  <dt>업무 상태</dt>
                  <dd>
                    <TaskStateBadge mark={marks.byId.get(drawer.open.id)} />
                  </dd>
                </dl>
              ),
            },
            { id: 'history', label: '처리 이력', content: <TaskHistory kind="product" id={drawer.open.id} version={drawer.version} /> },
          ]}
          footer={
            canReview && (
              <>
                <ReviewButtons
                  busy={action.busy}
                  approveLabel="검수 완료"
                  onApprove={() => review(drawer.open!, 'verified')}
                  rejectPrompt={`「${drawer.open.name}」을(를) 반려합니다. 사유가 등록을 요청한 사업체에 전달됩니다.`}
                  onReject={(reason) => review(drawer.open!, 'rejected', reason)}
                />
                <TaskMarkButtons kind="product" id={drawer.open.id} mark={marks.byId.get(drawer.open.id)} onDone={refresh} />
              </>
            )
          }
        />
      )}
    </>
  );
}

interface BlockedQr {
  code: string;
  label: string;
  targetType: string;
  url: string | null;
  blockedAt: string;
  blockedReason: string | null;
  orgName: string;
}

/** 신고된 QR 막기: 공개 주소(/pub/q/코드)의 코드로 찾는다. 막힌 QR 은 매장이 다시 켤 수 없다. 아래에 막아 둔 QR 목록 */
function QrBlock() {
  const [code, setCode] = useState('');
  const [reason, setReason] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const action = useAction();
  const blocked = useLoad(() => api<BlockedQr[]>('/api/admin/qr-codes/blocked'), []);
  const parsed = code.trim().split('/').pop() ?? '';
  const run = (target: string, decision: 'block' | 'unblock', why = reason) =>
    action.run(async () => {
      await api(`/api/admin/qr-codes/${encodeURIComponent(target)}/${decision}`, { method: 'POST', body: decision === 'block' ? { reason: why } : {} });
      setDone(decision === 'block' ? `${target} 을(를) 막았습니다.` : `${target} 막기를 풀었습니다.`);
      await blocked.reload();
    });
  const unblock = async (q: BlockedQr) => {
    if (!(await confirmDialog(`${q.orgName} 의 QR 「${q.label}」(${q.code}) 막기를 풉니다. 매장이 다시 켤 수 있게 됩니다. 계속할까요?`))) return;
    await run(q.code, 'unblock');
  };
  const columns: Column<BlockedQr>[] = [
    { key: 'label', header: 'QR', cell: (q) => <>{q.label} <span className="muted small">{q.code}</span></> },
    { key: 'org', header: '사업체', cell: (q) => q.orgName, sort: (q) => q.orgName },
    { key: 'reason', header: '막은 이유', cell: (q) => q.blockedReason ?? '—' },
    { key: 'at', header: '막은 때', cell: (q) => formatDate(q.blockedAt), sort: (q) => q.blockedAt },
  ];
  const page = usePage(blocked.data);
  return (
    <>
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
          <button className="btn btn-primary" disabled={action.busy || !parsed || reason.trim().length < 2} onClick={() => void run(parsed, 'block')}>
            막기
          </button>
          <button className="btn" disabled={action.busy || !parsed} onClick={() => void run(parsed, 'unblock')}>
            풀기
          </button>
        </div>
        <ErrorNote error={action.error} />
        {done && <p className="small muted">{done}</p>}
      </Section>
      <ListWorkspace
        title="막아 둔 QR"
        aside={blocked.data && `${blocked.data.length}개`}
        {...listState(blocked)}
        isEmpty={!blocked.data?.length}
        emptyMessage="막아 둔 QR 이 없습니다."
        pagination={page.pagination}
      >
        <DataTable
          rows={page.rows}
          columns={columns}
          rowKey={(q) => q.code}
          caption="막아 둔 QR"
          menu={(q) => ({ name: q.label, actions: [], inline: { label: '풀기', onClick: () => void unblock(q) } })}
        />
      </ListWorkspace>
    </>
  );
}

type OrgStatus = 'active' | 'suspended' | 'closed';

/** 참여 사업체: 상태별 목록(검색·쪽 나누기), 상세 서랍, 정지·재개(사유)·즉시 해지(전체 관리자, 사유 필수 D6) */
function OrgStatusAdmin() {
  const can = useCan();
  const [q, setQ] = useListQuery('orgs', { status: 'active', q: '', page: '1' });
  const status = q.status as OrgStatus;
  const list = useLoad(
    () => api<AdminPage<AdminOrgRow>>(`/api/admin/organizations?status=${status}&size=50&page=${q.page}${q.q ? `&q=${encodeURIComponent(q.q)}` : ''}`),
    [status, q.page, q.q],
  );
  const drawer = useDrawer<AdminOrgRow>();
  const action = useAction();
  const decide = async (o: AdminOrgRow, decision: 'suspend' | 'reactivate' | 'close') => {
    let reason: string | null = '';
    if (decision === 'close') {
      reason = await promptDialog(
        `${o.name} 을(를) 즉시 해지합니다. 되돌릴 수 없고, 7일 뒤 거래명세서 사진·콘텐츠 이미지 파일이 지워집니다. 보통은 '이용계약 현황'에서 종료일을 정하는 해지 지정을 씁니다.`,
        { label: '즉시 해지 사유', required: true, multiline: true, danger: true, confirmLabel: '즉시 해지' },
      );
    } else if (decision === 'suspend') {
      reason = await promptDialog(`${o.name} 의 이용을 정지합니다. 사업체 관리자에게 알림이 갑니다.`, { label: '정지 사유', multiline: true, confirmLabel: '정지' });
    } else if (!(await confirmDialog(`${o.name} 의 이용 정지를 풉니다. 계속할까요?`))) {
      return;
    }
    if (reason === null) return;
    void action.run(async () => {
      await api(`/api/admin/organizations/${o.id}/${decision}`, { method: 'POST', body: reason ? { reason } : {} });
      drawer.close();
      await list.reload();
    });
  };
  const buttons = (o: AdminOrgRow) => (
    <>
      {can('members.orgs.review') && o.status === 'active' && (
        <button className="btn btn-sm" disabled={action.busy} onClick={() => void decide(o, 'suspend')}>
          정지
        </button>
      )}
      {can('members.orgs.review') && o.status === 'suspended' && (
        <button className="btn btn-sm" disabled={action.busy} onClick={() => void decide(o, 'reactivate')}>
          재개
        </button>
      )}
      {can('admin.orgs.termination') && o.status !== 'closed' && (
        <button className="btn btn-sm btn-danger" disabled={action.busy} onClick={() => void decide(o, 'close')}>
          즉시 해지
        </button>
      )}
    </>
  );
  return (
    <>
      <ListWorkspace
        title="참여 사업체"
        aside={list.data && `${list.data.total.toLocaleString()}곳`}
        {...listState(list)}
        isEmpty={!list.data?.items.length}
        filterActive={!!q.q}
        emptyMessage="해당 상태의 사업체가 없습니다."
        noResultsMessage="찾는 사업체가 없습니다."
        pagination={list.data && <Pagination page={list.data.page} total={list.data.total} size={list.data.size} onChange={(p) => setQ({ page: String(p) })} />}
        filters={
          <div className="form-inline">
            <input type="search" aria-label="사업체 이름·사업자번호 검색" placeholder="이름·사업자번호" defaultValue={q.q} onKeyDown={(e) => e.key === 'Enter' && !isImeComposing(e) && setQ({ q: e.currentTarget.value.trim(), page: '1' })} />
            <select aria-label="사업체 상태" value={status} onChange={(e) => setQ({ status: e.target.value, page: '1' })}>
              <option value="active">이용 중</option>
              <option value="suspended">정지</option>
              <option value="closed">해지</option>
            </select>
          </div>
        }
      >
        <ErrorNote error={action.error} />
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(o) => o.id}
          caption="참여 사업체"
          menu={(o) => ({
            name: o.name,
            actions: [
              { label: '상세 보기', onClick: () => drawer.setOpen(o) },
              { label: '이용 정지', hidden: !can('members.orgs.review') || o.status !== 'active', onClick: () => void decide(o, 'suspend') },
              { label: '정지 풀기(재개)', hidden: !can('members.orgs.review') || o.status !== 'suspended', onClick: () => void decide(o, 'reactivate') },
              { label: '즉시 해지', danger: true, hidden: !can('admin.orgs.termination') || o.status === 'closed', onClick: () => void decide(o, 'close') },
            ],
          })}
          columns={[
            {
              key: 'name',
              header: '사업체',
              cell: (o) => (
                <>
                  <button type="button" className="link" onClick={() => drawer.setOpen(o)}>
                    {o.name}
                  </button>{' '}
                  {o.sandbox && <Badge tone="warn">시험·심사용</Badge>}
                </>
              ),
            },
            { key: 'kind', header: '종류', cell: (o) => kindLabel[o.kind] },
            { key: 'status', header: '상태', cell: (o) => <Badge tone={o.status === 'active' ? 'ok' : o.status === 'suspended' ? 'warn' : 'neutral'}>{orgStatusLabel[o.status]}</Badge> },
            {
              key: 'when',
              header: status === 'closed' ? '해지' : '승인',
              cell: (o) => (
                <span className="small muted">
                  {o.status === 'closed'
                    ? `${o.closedAt ? formatDate(o.closedAt) : ''}${o.filesPurgedAt ? ' · 파일 정리됨' : ' · 7일 뒤 파일 정리'}`
                    : o.reviewedAt && formatDate(o.reviewedAt)}
                </span>
              ),
            },
          ]}
        />
      </ListWorkspace>
      {drawer.open && <OrgDrawer org={drawer.open} version={drawer.version} onClose={drawer.close} footer={buttons(drawer.open)} />}
    </>
  );
}
