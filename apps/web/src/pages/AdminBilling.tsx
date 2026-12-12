import { useCan } from './adminNav';
import { useState, type FormEvent } from 'react';
import { api, downloadFile } from '../api';
import { Empty, ErrorNote, Section, confirmDialog, formatDate, useAction, useLoad } from '../ui';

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
  const [period, setPeriod] = useState<{ days: number; from: string; to: string }>({ days: 30, from: '', to: '' });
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

  return (
    <div className="stack">
      <ErrorNote error={action.error ?? billing.error ?? subsidies.error ?? usage.error} loads={[billing, subsidies, usage]} />
      <Section
        title="구독 가격"
        aside={<span className="muted">현재 {billing.data?.priceWon == null ? '미정' : `${billing.data.priceWon.toLocaleString('ko-KR')}원`}</span>}
      >
        {canPrice && (
        <form className="form form-inline" onSubmit={setPrice}>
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
        </form>
        )}
        <p className="muted">이미 시작된 이용기간에는 다음 갱신부터 적용됩니다.</p>
        <table className="table table-stack">
          <tbody>
            {billing.data?.priceHistory.map((p) => (
              <tr key={p.id}>
                <td>{p.amountWon.toLocaleString('ko-KR')}원</td>
                <td className="muted">{formatDate(p.effectiveFrom)}부터</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="매장 구독 현황" aside={<span className="muted">{billing.data?.subscriptions.length ?? 0}곳</span>}>
        {billing.data?.subscriptions.length === 0 && <Empty>구독 정보가 있는 매장이 없습니다.</Empty>}
        <table className="table table-stack">
          <tbody>
            {billing.data?.subscriptions.map((s) => (
              <tr key={s.org_id}>
                <td>{s.name}</td>
                <td>{subStatus[s.status] ?? s.status}</td>
                <td className="muted">{s.current_period_end ? `~${new Date(s.current_period_end).toLocaleDateString('ko-KR')}` : '—'}</td>
                <td className="muted">{s.card ? '카드 등록' : '카드 없음'}</td>
                <td className="muted">{s.last_payment_status ? payStatus[s.last_payment_status] : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="지원사업 기간">
        {canPrice && (
        <form className="form form-inline" onSubmit={addSubsidy}>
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
        </form>
        )}
        <p className="muted">이 기간에 시작하는 이용기간은 매장에 청구하지 않고 지원사업 부담으로 기록합니다.</p>
        <table className="table table-stack">
          <tbody>
            {subsidies.data?.map((s) =>
              editing === s.id ? (
                <tr key={s.id}>
                  <td>{s.orgName}</td>
                  <td colSpan={3}>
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
                  </td>
                </tr>
              ) : (
                <tr key={s.id}>
                  <td>{s.orgName}</td>
                  <td>{s.programName}</td>
                  <td className="muted">
                    {s.startsOn} ~ {s.endsOn}
                    {s.used > 0 && ` · 처리 ${s.used}건`}
                  </td>
                  <td>
                    {canPrice && (
                      <span className="form-inline">
                        <button className="btn btn-sm" onClick={() => setEditing(s.id)}>
                          고치기
                        </button>
                        <button className="btn btn-sm" disabled={action.busy || s.used > 0} title={s.used > 0 ? '처리한 이용기간이 있어 지울 수 없습니다' : undefined} onClick={() => void removeSubsidy(s)}>
                          지우기
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </Section>
      <Section
        title="이용실적"
        aside={
          <span className="form-inline">
            <select value={period.days} onChange={(e) => setPeriod({ days: Number(e.target.value), from: '', to: '' })} aria-label="기간">
              {[7, 30, 90, 365].map((d) => (
                <option key={d} value={d}>
                  최근 {d}일
                </option>
              ))}
            </select>
            <input type="date" aria-label="시작일" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} />
            <input type="date" aria-label="종료일" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} />
            <button className="btn btn-sm" disabled={action.busy} onClick={() => action.run(() => downloadFile(`/api/admin/usage?${usageQuery}&format=csv`, null, `이용실적-${usage.data?.from ?? ''}-${usage.data?.to ?? ''}.csv`))}>
              내려받기(CSV)
            </button>
          </span>
        }
      >
        {usage.data && (
          <p className="muted small">
            {usage.data.from} ~ {usage.data.to} (한국 날짜). 외부 AI 조회는 기록하지 않아 세지 않습니다.
          </p>
        )}
        {usage.data?.rows.length === 0 && <Empty>기간 내 이용 기록이 없습니다.</Empty>}
        <table className="table table-cards">
          <thead>
            <tr>
              <th>사업체</th>
              <th>업무 기록</th>
              <th>이용일수</th>
              <th>발주</th>
              <th>상품</th>
              <th>거래장</th>
              <th>콘텐츠·QR</th>
              <th>협력</th>
              <th>외부 AI 쓰기</th>
              <th>업무 AI 요청</th>
              <th>PC 업무 완료</th>
              <th>마지막 이용</th>
            </tr>
          </thead>
          <tbody>
            {usage.data?.rows.map((r) => (
              <tr key={r.org_id}>
                <td>{r.name}</td>
                <td>{r.actions}</td>
                <td>{r.active_days}</td>
                <td>{r.orders}</td>
                <td>{r.products}</td>
                <td>{r.ledger}</td>
                <td>{r.content}</td>
                <td>{r.cooperation}</td>
                <td>{r.mcp_writes}</td>
                <td>{r.ai_requests}</td>
                <td>{r.pc_tasks}</td>
                <td className="muted">{r.last_at ? formatDate(r.last_at) : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
}
