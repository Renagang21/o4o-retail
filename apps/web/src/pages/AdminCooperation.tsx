import { useState } from 'react';
import { api } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, formatWon, useAction, useLoad } from '../ui';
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
  const [note, setNote] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const review = (id: string, decision: string) =>
    action.run(async () => {
      await api(`/api/admin/fundings/${id}/review`, { method: 'POST', body: { decision, note: note[id] ?? '' } });
      await list.reload();
    });
  const reviewAccount = (id: string, decision: 'approve' | 'reject', key: string) =>
    action.run(async () => {
      await api(`/api/admin/funding-accounts/${id}/review`, { method: 'POST', body: { decision, note: note[key] ?? '' } });
      await list.reload();
    });
  const needNote = (d: string) => d !== 'open' && d !== 'met';
  const buttons: Record<string, [string, string][]> = {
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
  return (
    <Section title="유통참여형 펀딩" aside={<span className="muted">{list.data?.filter((f) => f.status === 'submitted' || f.pendingAccount).length ?? 0}건 검토 대기</span>}>
      <p className="lead">결과는 자동으로 판정하지 않습니다. 입금·환불은 계좌에서 확인한 뒤 기록하세요.</p>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {list.data && !list.data.length && <Empty>펀딩이 없습니다.</Empty>}
      <div className="stack">
        {list.data?.map((f) => (
          <div key={f.id} className="review">
            <div className="row-actions">
              <h3>{f.title}</h3>
              <FundingBadge s={f.status} />
            </div>
            <div className="small muted">
              {f.supplierName} · {f.startsOn} ~ {f.endsOn} · 목표 {formatWon(f.targetAmountWon)} · 참여 {f.totals.participants}곳 · 의사 {formatWon(f.totals.pledgedWon)} · 입금 {formatWon(f.totals.depositedWon)} · 환불{' '}
              {formatWon(f.totals.refundedWon)}
            </div>
            {f.operatorNote && <div className="small">메모: {f.operatorNote}</div>}
            <div className="small">입금 계좌: {f.account ? accountText(f.account) : <span className="text-warn">검토된 계좌 없음 (열 수 없음)</span>}</div>
            {f.pendingAccount && (
              <div className="review-target small">
                <strong>계좌 검토 요청{f.account ? ' (변경)' : ''}</strong>
                <span>{accountText(f.pendingAccount)}</span>
                {f.pendingAccount.changeReason && <span>변경 사유: {f.pendingAccount.changeReason}</span>}
                <div className="row-actions">
                  <input aria-label="검토 메모 (반려는 필수)" placeholder="검토 메모 (반려는 필수)" value={note[`acc:${f.id}`] ?? ''} onChange={(e) => setNote({ ...note, [`acc:${f.id}`]: e.target.value })} />
                  <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => void reviewAccount(f.pendingAccount!.id, 'approve', `acc:${f.id}`)}>
                    계좌 승인
                  </button>
                  <button className="btn btn-sm" disabled={action.busy || (note[`acc:${f.id}`] ?? '').trim().length < 2} onClick={() => void reviewAccount(f.pendingAccount!.id, 'reject', `acc:${f.id}`)}>
                    반려
                  </button>
                </div>
              </div>
            )}
            {buttons[f.status] && (
              <div className="row-actions">
                <input aria-label="메모 (돌려보내기·미달·중단은 필수)" placeholder="메모 (돌려보내기·미달·중단은 필수)" maxLength={500} value={note[f.id] ?? ''} onChange={(e) => setNote({ ...note, [f.id]: e.target.value })} />
                {buttons[f.status]!.map(([d, label]) => (
                  <button key={d} className="btn btn-sm" disabled={action.busy || (needNote(d) && (note[f.id] ?? '').trim().length < 2)} onClick={() => void review(f.id, d)}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {f.status !== 'submitted' && (
              <button className="btn btn-sm" onClick={() => setOpen(open === f.id ? null : f.id)}>
                {open === f.id ? '참여 매장 닫기' : '참여 매장 · 입금 기록'}
              </button>
            )}
            {open === f.id && <FundingEntries id={f.id} onChange={list.reload} />}
          </div>
        ))}
      </div>
    </Section>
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
  const [reason, setReason] = useState<Record<string, string>>({});
  const toggle = (path: string, key: string, hide: boolean) =>
    action.run(async () => {
      await api(path, { method: 'POST', body: hide ? { decision: 'hide', reason: reason[key] ?? '' } : { decision: 'unhide' } });
      await list.reload();
    });
  const row = (key: string, hidden: boolean, path: string) => (
    <div className="row-actions">
      {hidden ? (
        <button className="btn btn-sm" disabled={action.busy} onClick={() => void toggle(path, key, false)}>
          다시 보이기
        </button>
      ) : (
        <>
          <input aria-label="숨길 이유" className="input-sm" placeholder="숨길 이유" value={reason[key] ?? ''} onChange={(e) => setReason({ ...reason, [key]: e.target.value })} />
          <button className="btn btn-sm" disabled={action.busy || (reason[key] ?? '').trim().length < 2} onClick={() => void toggle(path, key, true)}>
            숨기기
          </button>
        </>
      )}
    </div>
  );
  return (
    <Section title="크리에이터 캠페인 관리">
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {list.data && !list.data.campaigns.length && !list.data.creators.length && <Empty>캠페인·크리에이터가 없습니다.</Empty>}
      {!!list.data?.campaigns.length && (
        <table className="table table-stack">
          <tbody>
            {list.data.campaigns.map((c) => (
              <tr key={c.id}>
                <td>
                  <strong>{c.title}</strong> <span className="small muted">{c.supplierName}</span> {c.hidden && <Badge tone="bad">숨김 · {c.hiddenReason}</Badge>}
                </td>
                <td className="actions">{row(c.id, c.hidden, `/api/admin/campaigns/${c.id}/visibility`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!!list.data?.creators.length && (
        <table className="table table-stack">
          <tbody>
            {list.data.creators.map((c) => (
              <tr key={c.userId}>
                <td>
                  <strong>{c.displayName}</strong> <span className="small muted">{c.channels.map((x) => x.url).join(' · ')}</span> {c.hiddenAt && <Badge tone="bad">숨김</Badge>}
                </td>
                <td className="actions">{row(c.userId, !!c.hiddenAt, `/api/admin/creators/${encodeURIComponent(c.userId)}/visibility`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}
