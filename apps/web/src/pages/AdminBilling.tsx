import { useCan } from './adminNav';
import { useState, type FormEvent } from 'react';
import { api, downloadFile } from '../api';
import { Badge, DataTable, ErrorNote, ListWorkspace, confirmDialog, formatDate, listState, useAction, useLoad, usePage, useListQuery } from '../ui';

interface AdminBillingView {
  priceWon: number | null;
  priceHistory: { id: string; amountWon: number; effectiveFrom: string }[];
  subscriptions: {
    org_id: string;
    name: string;
    status: string;
    current_period_end: string | null;
    card: boolean;
    last_payment_status: string | null;
  }[];
}
const subStatus: Record<string, string> = {
  pending: '카드 등록 전',
  active: '이용 중',
  past_due: '결제 실패',
  canceled: '해지 예약',
  expired: '기간 종료',
};
const payStatus: Record<string, string> = { pending: '처리 중', done: '결제 완료', failed: '실패', canceled: '전액 취소', partial_canceled: '부분 취소', subsidized: '지원사업' };

interface Subsidy {
  id: string;
  orgName: string;
  programName: string;
  startsOn: string;
  endsOn: string;
  note: string | null;
  /** 이 기간으로 처리한(0원) 이용기간 수. 있으면 지울 수 없고 그 기간을 벗어나게 고칠 수 없다 */
  used: number;
}
interface Usage {
  days: number;
  from: string;
  to: string;
  rows: {
    org_id: string;
    name: string;
    kind: string;
    actions: number;
    active_days: number;
    last_at: string | null;
    orders: number;
    products: number;
    ledger: number;
    content: number;
    cooperation: number;
    mcp_writes: number;
    ai_requests: number;
    pc_tasks: number;
  }[];
}

/** 운영자: 구독 가격·매장 구독 현황·지원사업 기간·이용실적 */
export function AdminBilling() {
  const can = useCan();
  const canPrice = can('admin.billing.price');
  const canView = can('usage.billing');
  const billing = useLoad(() => (canView ? api<AdminBillingView>('/api/admin/billing') : Promise.resolve(null)), [canView]);
  const subsidies = useLoad(() => (canView ? api<Subsidy[]>('/api/admin/subsidies') : Promise.resolve(null)), [canView]);
  // 지원사업 등록용 매장 목록(가격·지원사업 등록 권한이 있을 때만)
  const stores = useLoad(
    async () =>
      !canPrice ? [] : (await api<{ items: { id: string; kind: string; name: string }[] }>('/api/admin/organizations?status=active&kind=store&size=200')).items,
    [canPrice],
  );
  // 조회 기간은 주소(?usage.days=·usage.from=·usage.to=)에 남는다
  const [lq, setLq] = useListQuery('usage', { days: '30', from: '', to: '' });
  const period = { days: Number(lq.days) || 30, from: lq.from, to: lq.to };
  const setPeriod = (p: { days: number; from: string; to: string }) => setLq({ days: String(p.days), from: p.from, to: p.to });
  const usageQuery = period.from && period.to ? `from=${period.from}&to=${period.to}` : `days=${period.days}`;
  const canUsage = can('usage.report');
  const usage = useLoad(() => (canUsage ? api<Usage>(`/api/admin/usage?${usageQuery}`) : Promise.resolve(null)), [usageQuery, canUsage]);
  const action = useAction();

  const setPrice = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const from = String(f.get('effectiveFrom') ?? '');
    void action.run(async () => {
      await api('/api/admin/billing/price', {
        method: 'POST',
        body: {
          amountWon: Number(f.get('amountWon')),
          ...(from ? { effectiveFrom: `${from}T00:00:00+09:00` } : {}),
        },
      });
      await billing.reload();
    });
  };

  const addSubsidy = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    void action
      .run(async () => {
        await api('/api/admin/subsidies', {
          method: 'POST',
          body: {
            orgId: f.get('orgId'),
            programName: f.get('programName'),
            startsOn: f.get('startsOn'),
            endsOn: f.get('endsOn'),
          },
        });
        await subsidies.reload();
      })
      .then((ok) => ok && form.reset());
  };

  const [priceOpen, setPriceOpen] = useState(false);
  const [subsidyOpen, setSubsidyOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const saveSubsidy = (e: FormEvent<HTMLFormElement>, id: string) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void action.run(async () => {
      await api(`/api/admin/subsidies/${id}`, {
        method: 'PATCH',
        body: { programName: f.get('programName'), startsOn: f.get('startsOn'), endsOn: f.get('endsOn') },
      });
      setEditing(null);
      await subsidies.reload();
    });
  };
  const removeSubsidy = async (s: Subsidy) => {
    if (!(await confirmDialog(`${s.orgName} 의 「${s.programName}」(${s.startsOn} ~ ${s.endsOn}) 기간을 지웁니다. 계속할까요?`, { danger: true, confirmLabel: '지우기' }))) return;
    await action.run(async () => {
      await api(`/api/admin/subsidies/${s.id}`, { method: 'DELETE' });
      await subsidies.reload();
    });
  };

  const subPage = usePage(billing.data?.subscriptions);
  const subsidyPage = usePage(subsidies.data);
  const usagePage = usePage(usage.data?.rows, usageQuery);
  const subTone = (st: string) => (st === 'active' ? 'ok' : st === 'past_due' ? 'bad' : st === 'pending' ? 'neutral' : 'warn');

  return (
    <div className="stack">
      <ErrorNote error={action.error} />
      {priceOpen && canPrice && (
        <section className="card">
          <form
            className="form form-inline"
            onSubmit={(e) => {
              setPrice(e);
            }}
          >
            <label>
              월 이용료(원)
              <input name="amountWon" type="number" min={0} required />
            </label>
            <label>
              적용 시작일 (비우면 즉시)
              <input name="effectiveFrom" type="date" />
            </label>
            <button className="btn btn-primary" disabled={action.busy}>
              가격 등록
            </button>
            <button type="button" className="btn" onClick={() => setPriceOpen(false)}>
              닫기
            </button>
          </form>
          <p className="muted small">이미 시작된 이용기간에는 다음 갱신부터 적용됩니다.</p>
        </section>
      )}
      <ListWorkspace
        title="구독 가격"
        aside={`현재 ${billing.data?.priceWon == null ? '미정' : `${billing.data.priceWon.toLocaleString('ko-KR')}원`}`}
        actions={
          canPrice && !priceOpen ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setPriceOpen(true)}>
              가격 등록
            </button>
          ) : undefined
        }
        {...listState(billing)}
        isEmpty={!billing.data?.priceHistory.length}
        emptyMessage="등록한 가격이 없습니다."
      >
        <DataTable
          caption="구독 가격 이력"
          rows={billing.data?.priceHistory ?? []}
          rowKey={(p) => p.id}
          columns={[
            { key: 'amount', header: '월 이용료', num: true, cell: (p) => `${p.amountWon.toLocaleString('ko-KR')}원` },
            { key: 'from', header: '적용 시작', className: 'muted', cell: (p) => formatDate(p.effectiveFrom) },
          ]}
        />
      </ListWorkspace>
      <ListWorkspace
        title="매장 구독 현황"
        aside={`${billing.data?.subscriptions.length ?? 0}곳`}
        {...listState(billing)}
        isEmpty={!billing.data?.subscriptions.length}
        emptyMessage="구독 정보가 있는 매장이 없습니다."
        pagination={subPage.pagination}
      >
        <DataTable
          caption="매장 구독 현황"
          rows={subPage.rows}
          rowKey={(s) => s.org_id}
          columns={[
            { key: 'name', header: '매장', sort: (s) => s.name, cell: (s) => s.name },
            { key: 'card', header: '카드', className: 'muted', cell: (s) => (s.card ? '카드 등록' : '카드 없음') },
            { key: 'pay', header: '마지막 결제', className: 'muted', cell: (s) => (s.last_payment_status ? payStatus[s.last_payment_status] : '—') },
            { key: 'status', header: '상태', cell: (s) => <Badge tone={subTone(s.status)}>{subStatus[s.status] ?? s.status}</Badge> },
            {
              key: 'end',
              header: '이용 종료',
              sort: (s) => s.current_period_end,
              className: 'muted',
              cell: (s) => (s.current_period_end ? `~${new Date(s.current_period_end).toLocaleDateString('ko-KR')}` : '—'),
            },
          ]}
        />
      </ListWorkspace>
      {subsidyOpen && canPrice && (
        <section className="card">
          <form
            className="form form-inline"
            onSubmit={(e) => {
              addSubsidy(e);
            }}
          >
            <label>
              매장
              <select name="orgId" required>
                {stores.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              사업명
              <input name="programName" required maxLength={120} />
            </label>
            <label>
              시작일
              <input name="startsOn" type="date" required />
            </label>
            <label>
              종료일
              <input name="endsOn" type="date" required />
            </label>
            <button className="btn btn-primary" disabled={action.busy}>
              등록
            </button>
            <button type="button" className="btn" onClick={() => setSubsidyOpen(false)}>
              닫기
            </button>
          </form>
          <p className="muted small">이 기간에 시작하는 이용기간은 매장에 청구하지 않고 지원사업 부담으로 기록합니다.</p>
        </section>
      )}
      <ListWorkspace
        title="지원사업 기간"
        actions={
          canPrice && !subsidyOpen ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setSubsidyOpen(true)}>
              지원사업 등록
            </button>
          ) : undefined
        }
        {...listState(subsidies)}
        isEmpty={!subsidies.data?.length}
        emptyMessage="등록한 지원사업 기간이 없습니다."
        pagination={subsidyPage.pagination}
      >
        <DataTable
          caption="지원사업 기간"
          rows={subsidyPage.rows}
          rowKey={(s) => s.id}
          columns={[
            { key: 'org', header: '매장', sort: (s) => s.orgName, cell: (s) => s.orgName },
            { key: 'program', header: '사업명', cell: (s) => s.programName },
            { key: 'used', header: '처리', num: true, cell: (s) => (s.used > 0 ? `${s.used}건` : '—') },
            { key: 'period', header: '기간', sort: (s) => s.startsOn, className: 'muted', cell: (s) => `${s.startsOn} ~ ${s.endsOn}` },
          ]}
          expand={(s) =>
            editing === s.id ? (
              <>
                <form className="form form-inline" onSubmit={(e) => saveSubsidy(e, s.id)}>
                  <label>
                    사업명
                    <input name="programName" required maxLength={120} defaultValue={s.programName} />
                  </label>
                  <label>
                    시작일
                    <input name="startsOn" type="date" required defaultValue={s.startsOn} />
                  </label>
                  <label>
                    종료일
                    <input name="endsOn" type="date" required defaultValue={s.endsOn} />
                  </label>
                  <button className="btn btn-primary" disabled={action.busy}>
                    저장
                  </button>
                  <button type="button" className="btn" onClick={() => setEditing(null)}>
                    취소
                  </button>
                </form>
                {s.used > 0 && <p className="small muted">이 기간으로 처리한 이용기간이 {s.used}건 있어, 그 기간을 벗어나게 줄일 수 없습니다.</p>}
              </>
            ) : null
          }
          menu={(s) => ({
            name: `${s.orgName} ${s.programName}`,
            actions: [
              { label: '고치기', hidden: !canPrice, onClick: () => setEditing(s.id) },
              // 처리한 이용기간이 있으면 지울 수 없다(서버도 거절)
              { label: '지우기', danger: true, hidden: !canPrice || s.used > 0, onClick: () => removeSubsidy(s) },
            ],
          })}
        />
      </ListWorkspace>
      <ListWorkspace
        title="이용실적"
        actions={
          <button
            type="button"
            className="btn btn-sm"
            disabled={action.busy}
            onClick={() => action.run(() => downloadFile(`/api/admin/usage?${usageQuery}&format=csv`, null, `이용실적-${usage.data?.from ?? ''}-${usage.data?.to ?? ''}.csv`))}
          >
            내려받기(CSV)
          </button>
        }
        filters={
          <>
            <select value={period.days} onChange={(e) => setPeriod({ days: Number(e.target.value), from: '', to: '' })} aria-label="기간">
              {[7, 30, 90, 365].map((d) => (
                <option key={d} value={d}>
                  최근 {d}일
                </option>
              ))}
            </select>
            <input type="date" aria-label="시작일" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} />
            <input type="date" aria-label="종료일" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} />
            {usage.data && (
              <span className="muted small">
                {usage.data.from} ~ {usage.data.to} (한국 날짜). 외부 AI 조회는 기록하지 않아 세지 않습니다.
              </span>
            )}
          </>
        }
        {...listState(usage)}
        isEmpty={!usage.data?.rows.length}
        emptyMessage="기간 내 이용 기록이 없습니다."
        pagination={usagePage.pagination}
      >
        <DataTable
          caption="이용실적"
          rows={usagePage.rows}
          rowKey={(r) => r.org_id}
          columns={[
            { key: 'name', header: '사업체', sort: (r) => r.name, cell: (r) => r.name },
            { key: 'actions', header: '업무 기록', num: true, sort: (r) => r.actions, cell: (r) => r.actions },
            { key: 'days', header: '이용일수', num: true, sort: (r) => r.active_days, cell: (r) => r.active_days },
            { key: 'orders', header: '발주', num: true, sort: (r) => r.orders, cell: (r) => r.orders },
            { key: 'products', header: '상품', num: true, sort: (r) => r.products, cell: (r) => r.products },
            { key: 'ledger', header: '거래장', num: true, sort: (r) => r.ledger, cell: (r) => r.ledger },
            { key: 'content', header: '콘텐츠·QR', num: true, sort: (r) => r.content, cell: (r) => r.content },
            { key: 'coop', header: '협력', num: true, sort: (r) => r.cooperation, cell: (r) => r.cooperation },
            { key: 'mcp', header: '외부 AI 쓰기', num: true, sort: (r) => r.mcp_writes, cell: (r) => r.mcp_writes },
            { key: 'ai', header: '업무 AI 요청', num: true, sort: (r) => r.ai_requests, cell: (r) => r.ai_requests },
            { key: 'pc', header: 'PC 업무 완료', num: true, sort: (r) => r.pc_tasks, cell: (r) => r.pc_tasks },
            { key: 'last', header: '마지막 이용', sort: (r) => r.last_at, className: 'muted', cell: (r) => (r.last_at ? formatDate(r.last_at) : '-') },
          ]}
        />
      </ListWorkspace>
    </div>
  );
}
