import { useState } from 'react';
import { api } from '../api';
import { Badge, DataTable, ErrorNote, ListWorkspace, formatDate, formatWon, listState, promptDialog, useAction, useLoad, usePage, type RowAction } from '../ui';
import { FundingBadge } from './Cooperation';

interface AdminFunding {
  id: string;
  status: string;
  title: string;
  summary: string;
  supplierName: string;
  targetAmountWon: number;
  startsOn: string;
  endsOn: string;
  operatorNote: string | null;
  totals: { participants: number; pledgedWon: number; depositedWon: number; refundedWon: number };
  account: Account | null;
  pendingAccount: Account | null;
}
interface Account {
  id: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  payeeName: string;
  payeeBizNo: string | null;
  payeeRelation: string;
  changeReason: string;
}
const accountText = (a: Account) =>
  `${a.bankName} ${a.accountNumber} · 예금주 ${a.accountHolder} · 수취 ${a.payeeName}${a.payeeBizNo ? ` (${a.payeeBizNo})` : ''}${a.payeeRelation ? ` · 관계: ${a.payeeRelation}` : ''}`;
interface Participant {
  id: string;
  storeName: string;
  pledgeWon: number;
  withdrawnAt: string | null;
  depositedWon: number;
  refundedWon: number;
  entries: { id: string; kind: 'deposit' | 'refund'; amountWon: number; note: string; createdAt: string }[];
}

/** 운영자: 펀딩 검토·결과 기록, 오프라인 입금·환불 기록 */
export function AdminFundings() {
  const list = useLoad(() => api<AdminFunding[]>('/api/admin/fundings'), []);
  const action = useAction();
  const [open, setOpen] = useState<string | null>(null);
  const page = usePage(list.data);
  const decisions: Record<string, [string, string][]> = {
    submitted: [
      ['open', '열기'],
      ['return', '돌려보내기'],
      ['stop', '중단'],
    ],
    recruiting: [
      ['met', '목표 달성 기록'],
      ['not_met', '미달 기록'],
      ['stop', '중단'],
    ],
  };
  const needNote = (d: string) => d !== 'open' && d !== 'met';
  const review = async (f: AdminFunding, decision: string, label: string) => {
    const required = needNote(decision);
    const note = await promptDialog(`「${f.title}」 — ${label}`, { label: required ? '메모(필수)' : '메모', required, maxLength: 500, multiline: true, confirmLabel: label, danger: decision === 'stop' });
    if (note === null) return;
    await action.run(async () => {
      await api(`/api/admin/fundings/${f.id}/review`, { method: 'POST', body: { decision, note } });
      await list.reload();
    });
  };
  const reviewAccount = async (f: AdminFunding, decision: 'approve' | 'reject') => {
    const reject = decision === 'reject';
    const note = await promptDialog(`「${f.title}」 입금 계좌를 ${reject ? '반려' : '승인'}합니다. ${accountText(f.pendingAccount!)}`, {
      label: reject ? '반려 사유(필수)' : '검토 메모',
      required: reject,
      multiline: true,
      confirmLabel: reject ? '계좌 반려' : '계좌 승인',
      danger: reject,
    });
    if (note === null) return;
    await action.run(async () => {
      await api(`/api/admin/funding-accounts/${f.pendingAccount!.id}/review`, { method: 'POST', body: { decision, note } });
      await list.reload();
    });
  };
  const waiting = list.data?.filter((f) => f.status === 'submitted' || f.pendingAccount).length ?? 0;
  return (
    <ListWorkspace
      title="유통참여형 펀딩"
      aside={`${waiting}건 검토 대기 · 결과는 자동으로 판정하지 않습니다. 입금·환불은 계좌에서 확인한 뒤 기록하세요.`}
      {...listState(list)}
      isEmpty={!list.data?.length}
      emptyMessage="펀딩이 없습니다."
      pagination={page.pagination}
    >
      <ErrorNote error={action.error} />
      <DataTable
        caption="유통참여형 펀딩"
        rows={page.rows}
        rowKey={(f) => f.id}
        columns={[
          {
            key: 'title',
            header: '펀딩',
            sort: (f) => f.title,
            cell: (f) => (
              <>
                <strong>{f.title}</strong>
                {f.operatorNote && <div className="small muted">메모: {f.operatorNote}</div>}
                <div className="small">입금 계좌: {f.account ? accountText(f.account) : <span className="text-warn">검토된 계좌 없음 (열 수 없음)</span>}</div>
                {f.pendingAccount && (
                  <div className="small text-warn">
                    계좌 검토 요청{f.account ? ' (변경)' : ''}: {accountText(f.pendingAccount)}
                    {f.pendingAccount.changeReason && ` · 변경 사유: ${f.pendingAccount.changeReason}`}
                  </div>
                )}
              </>
            ),
          },
          { key: 'supplier', header: '공급자', className: 'small', sort: (f) => f.supplierName, cell: (f) => f.supplierName },
          { key: 'target', header: '목표', num: true, sort: (f) => f.targetAmountWon, cell: (f) => formatWon(f.targetAmountWon) },
          { key: 'participants', header: '참여', num: true, sort: (f) => f.totals.participants, cell: (f) => `${f.totals.participants}곳` },
          { key: 'pledged', header: '의사', num: true, sort: (f) => f.totals.pledgedWon, cell: (f) => formatWon(f.totals.pledgedWon) },
          { key: 'deposited', header: '입금 / 환불', num: true, cell: (f) => `${formatWon(f.totals.depositedWon)} / ${formatWon(f.totals.refundedWon)}` },
          { key: 'status', header: '상태', cell: (f) => <FundingBadge s={f.status} /> },
          { key: 'period', header: '기간', sort: (f) => f.startsOn, className: 'muted small', cell: (f) => `${f.startsOn} ~ ${f.endsOn}` },
        ]}
        expand={(f) => (open === f.id ? <FundingEntries id={f.id} onChange={list.reload} /> : null)}
        menu={(f) => {
          const actions: RowAction[] = [
            { label: '계좌 승인', hidden: !f.pendingAccount, onClick: () => reviewAccount(f, 'approve') },
            { label: '계좌 반려', danger: true, hidden: !f.pendingAccount, onClick: () => reviewAccount(f, 'reject') },
            ...(decisions[f.status] ?? []).map(([d, label]): RowAction => ({ label, danger: d === 'stop', onClick: () => review(f, d, label) })),
            { label: open === f.id ? '참여 매장 닫기' : '참여 매장 · 입금 기록', hidden: f.status === 'submitted', onClick: () => setOpen(open === f.id ? null : f.id) },
          ];
          return { name: f.title, actions };
        }}
      />
    </ListWorkspace>
  );
}

function FundingEntries({ id, onChange }: { id: string; onChange: () => Promise<void> }) {
  const detail = useLoad(() => api<{ participants: Participant[] }>(`/api/admin/fundings/${id}`), [id]);
  const action = useAction();
  const [form, setForm] = useState<Record<string, { kind: 'deposit' | 'refund'; amount: string; note: string; requestId: string }>>({});
  const get = (pid: string) => form[pid] ?? { kind: 'deposit' as const, amount: '', note: '', requestId: crypto.randomUUID() };
  const record = (pid: string) =>
    action.run(async () => {
      const f = get(pid);
      await api(`/api/admin/fundings/${id}/entries`, {
        method: 'POST',
        body: { participantId: pid, kind: f.kind, amountWon: Number(f.amount), note: f.note, requestId: f.requestId },
      });
      setForm({ ...form, [pid]: { kind: 'deposit', amount: '', note: '', requestId: crypto.randomUUID() } });
      await Promise.all([detail.reload(), onChange()]);
    });
  return (
    <div className="table-scroll">
      <ErrorNote error={detail.error ?? action.error} loads={[detail]} />
      <table className="table table-cards">
        <thead>
          <tr>
            <th>매장</th>
            <th className="num">의사</th>
            <th className="num">입금 / 환불</th>
            <th>기록</th>
          </tr>
        </thead>
        <tbody>
          {detail.data?.participants.map((p) => {
            const f = get(p.id);
            return (
              <tr key={p.id}>
                <td>
                  {p.storeName} {p.withdrawnAt && <Badge>취소함</Badge>}
                  {p.entries.map((e) => (
                    <div key={e.id} className="small muted">
                      {formatDate(e.createdAt)} {e.kind === 'deposit' ? '입금' : '환불'} {formatWon(e.amountWon)} {e.note}
                    </div>
                  ))}
                </td>
                <td className="num">{formatWon(p.pledgeWon)}</td>
                <td className="num">
                  {formatWon(p.depositedWon)} / {formatWon(p.refundedWon)}
                </td>
                <td>
                  <div className="row-actions">
                    <select aria-label="입금·환불 구분" value={f.kind} onChange={(e) => setForm({ ...form, [p.id]: { ...f, kind: e.target.value as 'deposit' | 'refund' } })}>
                      <option value="deposit">입금</option>
                      <option value="refund">환불</option>
                    </select>
                    <input aria-label="금액" className="input-sm" inputMode="numeric" placeholder="금액" value={f.amount} onChange={(e) => setForm({ ...form, [p.id]: { ...f, amount: e.target.value.replace(/\D/g, '') } })} />
                    <input aria-label="메모" className="input-sm" placeholder="메모" value={f.note} onChange={(e) => setForm({ ...form, [p.id]: { ...f, note: e.target.value } })} />
                    <button className="btn btn-sm" disabled={action.busy || !f.amount} onClick={() => void record(p.id)}>
                      기록
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

interface AdminCampaign {
  id: string;
  title: string;
  supplierName: string;
  status: string;
  hidden: boolean;
  hiddenReason: string | null;
}
interface AdminCreator {
  userId: string;
  displayName: string;
  channels: { kind: string; url: string }[];
  hiddenAt: string | null;
}

/** 운영자: 신고된 캠페인·크리에이터 프로필 숨기기 */
export function AdminCampaigns() {
  const list = useLoad(() => api<{ campaigns: AdminCampaign[]; creators: AdminCreator[] }>('/api/admin/campaigns'), []);
  const action = useAction();
  const campaignPage = usePage(list.data?.campaigns);
  const creatorPage = usePage(list.data?.creators);
  const toggle = async (path: string, name: string, hide: boolean) => {
    let body: { decision: string; reason?: string } = { decision: 'unhide' };
    if (hide) {
      const reason = await promptDialog(`「${name}」을(를) 숨깁니다.`, { label: '숨길 이유', required: true, confirmLabel: '숨기기', danger: true });
      if (reason === null) return;
      body = { decision: 'hide', reason };
    }
    await action.run(async () => {
      await api(path, { method: 'POST', body });
      await list.reload();
    });
  };
  const visibility = (name: string, hidden: boolean, path: string) => ({
    name,
    actions: [],
    inline: { label: hidden ? '다시 보이기' : '숨기기', onClick: () => toggle(path, name, !hidden) },
  });
  return (
    <>
      <ErrorNote error={action.error} />
      <ListWorkspace title="크리에이터 캠페인 관리" {...listState(list)} isEmpty={!list.data?.campaigns.length} emptyMessage="캠페인이 없습니다." pagination={campaignPage.pagination}>
        <DataTable
          caption="캠페인"
          rows={campaignPage.rows}
          rowKey={(c) => c.id}
          columns={[
            { key: 'title', header: '캠페인', sort: (c) => c.title, cell: (c) => <strong>{c.title}</strong> },
            { key: 'supplier', header: '공급자', className: 'small', sort: (c) => c.supplierName, cell: (c) => c.supplierName },
            { key: 'hidden', header: '노출', cell: (c) => (c.hidden ? <Badge tone="bad">숨김 · {c.hiddenReason}</Badge> : <Badge tone="ok">보임</Badge>) },
          ]}
          menu={(c) => visibility(c.title, c.hidden, `/api/admin/campaigns/${c.id}/visibility`)}
        />
      </ListWorkspace>
      <ListWorkspace title="크리에이터 프로필" level={3} {...listState(list)} isEmpty={!list.data?.creators.length} emptyMessage="크리에이터가 없습니다." pagination={creatorPage.pagination}>
        <DataTable
          caption="크리에이터"
          rows={creatorPage.rows}
          rowKey={(c) => c.userId}
          columns={[
            { key: 'name', header: '크리에이터', sort: (c) => c.displayName, cell: (c) => <strong>{c.displayName}</strong> },
            { key: 'channels', header: '채널', className: 'small muted', cell: (c) => c.channels.map((x) => x.url).join(' · ') },
            { key: 'hidden', header: '노출', cell: (c) => (c.hiddenAt ? <Badge tone="bad">숨김</Badge> : <Badge tone="ok">보임</Badge>) },
            { key: 'at', header: '숨긴 날', className: 'muted small', cell: (c) => (c.hiddenAt ? formatDate(c.hiddenAt) : '') },
          ]}
          menu={(c) => visibility(c.displayName, !!c.hiddenAt, `/api/admin/creators/${encodeURIComponent(c.userId)}/visibility`)}
        />
      </ListWorkspace>
    </>
  );
}
