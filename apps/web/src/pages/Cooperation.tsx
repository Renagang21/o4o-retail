import { CAMPAIGN_NOTICE, FUNDING_NOTICE } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, can, type MembershipView } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, formatWon, useAction, useLoad } from '../ui';

/*
 * 협력 업무 화면: 판매 매장 모집 · 유통참여형 펀딩 · 크리에이터 캠페인.
 * 돈이 오가지 않는다. 펀딩 입금·환불은 운영자가 기록하고, 캠페인 보상은 글로만 적는다.
 */

interface Offer {
  product: { id: string; name: string; barcode: string | null };
}
const useOffers = (orgId: string) => useLoad(() => api<Offer[]>('/api/org/offers', { org: orgId }), [orgId]);

const appLabel: Record<string, [string, 'neutral' | 'ok' | 'warn' | 'bad']> = {
  pending: ['검토 대기', 'warn'],
  approved: ['승인', 'ok'],
  rejected: ['반려', 'bad'],
  cancelled: ['신청 취소', 'neutral'],
  terminated: ['거래 종료', 'neutral'],
};
const AppBadge = ({ s }: { s: string }) => <Badge tone={appLabel[s]?.[1]}>{appLabel[s]?.[0] ?? s}</Badge>;

// ── 판매 매장 모집 ───────────────────────────────

interface StoreRecruitment {
  id: string;
  title: string;
  description: string;
  supplyPriceWon: number;
  consumerPriceWon: number | null;
  conditions: string;
  status: 'recruiting' | 'closed';
  supplierName: string;
  product: { id: string; name: string; barcode: string | null };
  myApplication: { id: string; status: string; decisionReason: string | null } | null;
}

export function StoreRecruitments({ m }: { m: MembershipView }) {
  const [filter, setFilter] = useState<{ q: string; only: '' | 'open' | 'applied' }>({ q: '', only: '' });
  const [applied, setApplied] = useState(filter);
  const list = useLoad(() => {
    const qs = new URLSearchParams();
    if (applied.q.trim()) qs.set('q', applied.q.trim());
    if (applied.only) qs.set('only', applied.only);
    return api<StoreRecruitment[]>(`/api/org/recruitments${qs.size ? `?${qs}` : ''}`, { org: m.orgId });
  }, [m.orgId, applied]);
  const action = useAction();
  const [applying, setApplying] = useState<{ id: string; message: string } | null>(null);
  const isOwner = can(m, 'recruitments.apply');
  const apply = () =>
    action.run(async () => {
      if (!applying) return;
      await api(`/api/org/recruitments/${applying.id}/apply`, { method: 'POST', org: m.orgId, body: { message: applying.message } });
      setApplying(null);
      await list.reload();
    });
  const cancel = (id: string) =>
    action.run(async () => {
      await api(`/api/org/recruitment-applications/${id}/cancel`, { method: 'POST', org: m.orgId });
      await list.reload();
    });
  return (
    <Section title="판매 매장 모집">
      <p className="lead">공급자가 상품을 취급할 매장을 모집합니다. 승인되면 그 상품이 취급상품에 들어갑니다. 신청은 경영자만 할 수 있고, 주문·결제는 생기지 않습니다.</p>
      <form
        className="form-inline"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(filter);
        }}
      >
        <input aria-label="모집 검색(제목·상품·공급자)" placeholder="제목·상품·공급자" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
        <select aria-label="모집 거르기" value={filter.only} onChange={(e) => setFilter({ ...filter, only: e.target.value as typeof filter.only })}>
          <option value="">모집 중 + 신청한 것</option>
          <option value="open">모집 중만</option>
          <option value="applied">신청한 것만</option>
        </select>
        <button className="btn btn-sm">찾기</button>
      </form>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {list.data && !list.data.length && <Empty>{applied.q || applied.only ? '조건에 맞는 모집이 없습니다.' : '지금 모집 중인 공급자가 없습니다.'}</Empty>}
      <div className="stack">
        {list.data?.map((r) => (
          <article key={r.id} className="review">
            <div className="row-actions">
              <h3>{r.title}</h3>
              {r.status === 'closed' && <Badge>마감</Badge>}
              {r.myApplication && <AppBadge s={r.myApplication.status} />}
            </div>
            <div className="small muted">
              {r.supplierName} · {r.product.name} {r.product.barcode && `(${r.product.barcode})`}
            </div>
            <div className="small">
              공급가 <strong>{formatWon(r.supplyPriceWon)}</strong> · 권장 소비자가 {formatWon(r.consumerPriceWon)}
            </div>
            {r.description && <p className="pre">{r.description}</p>}
            {r.conditions && <p className="small pre">조건: {r.conditions}</p>}
            {r.myApplication?.decisionReason && <p className="small text-warn">공급자 메모: {r.myApplication.decisionReason}</p>}
            {isOwner && (
              <div className="row-actions">
                {r.status === 'recruiting' && (!r.myApplication || ['rejected', 'cancelled', 'terminated'].includes(r.myApplication.status)) && (
                  <button className="btn btn-primary btn-sm" onClick={() => setApplying({ id: r.id, message: '' })}>
                    신청하기
                  </button>
                )}
                {r.myApplication?.status === 'pending' && (
                  <button className="btn btn-sm" disabled={action.busy} onClick={() => void cancel(r.myApplication!.id)}>
                    신청 취소
                  </button>
                )}
              </div>
            )}
            {applying?.id === r.id && (
              <div className="form">
                <label>
                  공급자에게 남길 말 <small>선택</small>
                  <textarea rows={2} maxLength={500} value={applying.message} onChange={(e) => setApplying({ ...applying, message: e.target.value })} />
                </label>
                <div className="row-actions">
                  <button className="btn btn-primary" disabled={action.busy} onClick={() => void apply()}>
                    신청
                  </button>
                  <button className="btn" onClick={() => setApplying(null)}>
                    취소
                  </button>
                </div>
              </div>
            )}
          </article>
        ))}
      </div>
    </Section>
  );
}

interface SupplierRecruitment {
  id: string;
  productId: string;
  title: string;
  description: string;
  supplyPriceWon: number;
  consumerPriceWon: number | null;
  conditions: string;
  status: 'recruiting' | 'closed';
  product: { name: string };
  counts: Record<string, number>;
}
interface Application {
  id: string;
  recruitmentId: string;
  recruitmentTitle: string;
  status: string;
  message: string;
  decisionReason: string | null;
  storeName: string;
  createdAt: string;
}

const emptyRecruitment = { productId: '', title: '', description: '', supplyPriceWon: '', consumerPriceWon: '', conditions: '' };

export function SupplierRecruitments({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<SupplierRecruitment[]>('/api/org/recruitments', { org: m.orgId }), [m.orgId]);
  const canManage = can(m, 'recruitments.manage');
  const apps = useLoad(
    () => (canManage ? api<Application[]>('/api/org/recruitment-applications', { org: m.orgId }) : Promise.resolve([])),
    [m.orgId, canManage],
  );
  const offers = useOffers(m.orgId);
  const action = useAction();
  const [editing, setEditing] = useState<{ id: string | null; form: typeof emptyRecruitment } | null>(null);
  const [reason, setReason] = useState<Record<string, string>>({});

  const save = () =>
    action.run(async () => {
      if (!editing) return;
      const f = editing.form;
      const body = {
        productId: f.productId,
        title: f.title,
        description: f.description,
        conditions: f.conditions,
        supplyPriceWon: Number(f.supplyPriceWon),
        ...(f.consumerPriceWon ? { consumerPriceWon: Number(f.consumerPriceWon) } : {}),
      };
      await api(editing.id ? `/api/org/recruitments/${editing.id}` : '/api/org/recruitments', { method: 'POST', org: m.orgId, body });
      setEditing(null);
      await list.reload();
    });
  const status = (id: string, s: 'recruiting' | 'closed') =>
    action.run(async () => {
      await api(`/api/org/recruitments/${id}/status`, { method: 'POST', org: m.orgId, body: { status: s } });
      await list.reload();
    });
  const decide = (a: Application, decision: 'approve' | 'reject' | 'terminate') =>
    action.run(async () => {
      await api(`/api/org/recruitment-applications/${a.id}/decide`, {
        method: 'POST',
        org: m.orgId,
        body: decision === 'approve' ? { decision } : { decision, reason: reason[a.id] ?? '' },
      });
      await Promise.all([apps.reload(), list.reload()]);
    });
  const set = (k: keyof typeof emptyRecruitment, v: string) => editing && setEditing({ ...editing, form: { ...editing.form, [k]: v } });

  return (
    <div className="stack">
      <Section
        title="판매 매장 모집"
        aside={
          canManage && (
            <button className="btn btn-primary btn-sm" onClick={() => setEditing({ id: null, form: { ...emptyRecruitment } })}>
              새 모집
            </button>
          )
        }
      >
        <p className="lead">공급 상품을 취급할 매장을 모집합니다. 승인한 매장의 취급상품에 그 상품이 들어갑니다(검수 완료 상품일 때).</p>
        <ErrorNote error={list.error ?? action.error} loads={[list]} />
        {editing && (
          <div className="review">
            <h3>{editing.id ? '모집 고치기' : '새 모집'}</h3>
            <div className="form">
              <label>
                공급 상품
                <select value={editing.form.productId} onChange={(e) => set('productId', e.target.value)}>
                  <option value="">고르세요</option>
                  {offers.data?.map((o) => (
                    <option key={o.product.id} value={o.product.id}>
                      {o.product.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                제목
                <input maxLength={120} value={editing.form.title} onChange={(e) => set('title', e.target.value)} />
              </label>
              <label>
                매장 공급가(원)
                <input inputMode="numeric" value={editing.form.supplyPriceWon} onChange={(e) => set('supplyPriceWon', e.target.value.replace(/\D/g, ''))} />
              </label>
              <label>
                권장 소비자가(원) <small>승인 시 매장 판매가로 넣습니다</small>
                <input inputMode="numeric" value={editing.form.consumerPriceWon} onChange={(e) => set('consumerPriceWon', e.target.value.replace(/\D/g, ''))} />
              </label>
              <label>
                설명
                <textarea rows={3} maxLength={2000} value={editing.form.description} onChange={(e) => set('description', e.target.value)} />
              </label>
              <label>
                조건 <small>최소 수량, 지역 등</small>
                <textarea rows={2} maxLength={1000} value={editing.form.conditions} onChange={(e) => set('conditions', e.target.value)} />
              </label>
            </div>
            <div className="row-actions">
              <button className="btn btn-primary" disabled={action.busy || !editing.form.productId || !editing.form.title.trim() || !editing.form.supplyPriceWon} onClick={() => void save()}>
                저장
              </button>
              <button className="btn" onClick={() => setEditing(null)}>
                취소
              </button>
            </div>
          </div>
        )}
        {list.data && !list.data.length && <Empty>아직 모집이 없습니다.</Empty>}
        {!!list.data?.length && (
          <div className="table-scroll">
            <table className="table table-cards">
              <thead>
                <tr>
                  <th>모집 · 상품</th>
                  <th className="num">공급가</th>
                  <th>상태</th>
                  <th>신청</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.data.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.title}</strong>
                      <div className="small muted">{r.product.name}</div>
                    </td>
                    <td className="num">{formatWon(r.supplyPriceWon)}</td>
                    <td>{r.status === 'recruiting' ? <Badge tone="ok">모집 중</Badge> : <Badge>마감</Badge>}</td>
                    <td className="small">
                      대기 {r.counts.pending ?? 0} · 승인 {r.counts.approved ?? 0}
                    </td>
                    <td className="actions">
                      {canManage && (
                        <>
                          <button
                            className="btn btn-sm"
                            onClick={() =>
                              setEditing({
                                id: r.id,
                                form: {
                                  productId: r.productId,
                                  title: r.title,
                                  description: r.description,
                                  supplyPriceWon: String(r.supplyPriceWon),
                                  consumerPriceWon: r.consumerPriceWon == null ? '' : String(r.consumerPriceWon),
                                  conditions: r.conditions,
                                },
                              })
                            }
                          >
                            고치기
                          </button>
                          <button className="btn btn-sm" disabled={action.busy} onClick={() => void status(r.id, r.status === 'recruiting' ? 'closed' : 'recruiting')}>
                            {r.status === 'recruiting' ? '마감' : '다시 열기'}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      {canManage && (
        <Section title="매장 신청">
          <ErrorNote error={apps.error} loads={[apps]} />
          {apps.data && !apps.data.length && <Empty>들어온 신청이 없습니다.</Empty>}
          {!!apps.data?.length && (
            <div className="table-scroll">
              <table className="table table-cards">
                <thead>
                  <tr>
                    <th>매장</th>
                    <th>모집</th>
                    <th>상태</th>
                    <th>처리</th>
                  </tr>
                </thead>
                <tbody>
                  {apps.data.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <strong>{a.storeName}</strong>
                        {a.message && <div className="small muted">“{a.message}”</div>}
                        <div className="small muted">{formatDate(a.createdAt)}</div>
                      </td>
                      <td className="small">{a.recruitmentTitle}</td>
                      <td>
                        <AppBadge s={a.status} />
                        {a.decisionReason && <div className="small muted">{a.decisionReason}</div>}
                      </td>
                      <td>
                        {(a.status === 'pending' || a.status === 'approved') && (
                          <div className="row-actions">
                            <input aria-label={a.status === 'pending' ? '반려 사유' : '종료 사유'}
                              className="input-sm"
                              placeholder={a.status === 'pending' ? '반려 사유' : '종료 사유'}
                              maxLength={300}
                              value={reason[a.id] ?? ''}
                              onChange={(e) => setReason({ ...reason, [a.id]: e.target.value })}
                            />
                            {a.status === 'pending' ? (
                              <>
                                <button className="btn btn-primary btn-sm" disabled={action.busy} onClick={() => void decide(a, 'approve')}>
                                  승인
                                </button>
                                <button className="btn btn-sm" disabled={action.busy || (reason[a.id] ?? '').trim().length < 2} onClick={() => void decide(a, 'reject')}>
                                  반려
                                </button>
                              </>
                            ) : (
                              <button className="btn btn-sm" disabled={action.busy || (reason[a.id] ?? '').trim().length < 2} onClick={() => void decide(a, 'terminate')}>
                                거래 종료
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      )}
    </div>
  );
}

// ── 펀딩 ─────────────────────────────────────────

const fundingLabel: Record<string, [string, 'neutral' | 'ok' | 'warn' | 'bad']> = {
  draft: ['작성 중', 'neutral'],
  submitted: ['운영자 검토 중', 'warn'],
  recruiting: ['모집 중', 'ok'],
  development: ['목표 달성 · 진행', 'ok'],
  closed: ['종료', 'neutral'],
};
export const FundingBadge = ({ s }: { s: string }) => <Badge tone={fundingLabel[s]?.[1]}>{fundingLabel[s]?.[0] ?? s}</Badge>;

interface StoreFunding {
  id: string;
  status: string;
  title: string;
  summary: string;
  description: string;
  targetAmountWon: number;
  minPledgeWon: number;
  maxParticipants: number;
  startsOn: string;
  endsOn: string;
  rewardText: string;
  operatorNote: string | null;
  supplierName: string;
  totals: { participants: number; pledgedWon: number };
  mine: { id: string; pledgeWon: number; withdrawnAt: string | null; depositedWon: number; refundedWon: number }[];
  depositAccount: { bankName: string; accountNumber: string; accountHolder: string; payeeName: string } | null;
  notices: { id: string; kind: string; body: string; createdAt: string; ackedAt: string | null }[];
}

export function StoreFundings({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<StoreFunding[]>('/api/org/fundings', { org: m.orgId }), [m.orgId]);
  const action = useAction();
  const [joining, setJoining] = useState<{ id: string; pledge: string; agreed: boolean } | null>(null);
  const isOwner = can(m, 'fundings.join');
  const join = () =>
    action.run(async () => {
      if (!joining) return;
      await api(`/api/org/fundings/${joining.id}/join`, { method: 'POST', org: m.orgId, body: { pledgeWon: Number(joining.pledge), agreed: joining.agreed } });
      setJoining(null);
      await list.reload();
    });
  const ack = (id: string) =>
    action.run(async () => {
      await api(`/api/org/funding-notices/${id}/ack`, { method: 'POST', org: m.orgId });
      await list.reload();
    });
  const withdraw = (id: string) =>
    action.run(async () => {
      await api(`/api/org/fundings/${id}/withdraw`, { method: 'POST', org: m.orgId });
      await list.reload();
    });
  return (
    <Section title="유통참여형 펀딩">
      <div className="note note-info">{FUNDING_NOTICE}</div>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {list.data && !list.data.length && <Empty>지금 진행 중인 펀딩이 없습니다.</Empty>}
      <div className="stack">
        {list.data?.map((f) => {
          const active = f.mine.find((x) => !x.withdrawnAt);
          return (
            <article key={f.id} className="review">
              <div className="row-actions">
                <h3>{f.title}</h3>
                <FundingBadge s={f.status} />
                {active && <Badge tone="ok">참여 의사 등록함</Badge>}
              </div>
              <div className="small muted">
                {f.supplierName} · 기간 {f.startsOn} ~ {f.endsOn}
              </div>
              {f.summary && <p>{f.summary}</p>}
              {f.description && <p className="pre small">{f.description}</p>}
              <div className="small">
                목표 {formatWon(f.targetAmountWon)} · 최소 참여금 {formatWon(f.minPledgeWon)} · 참여 {f.totals.participants}/{f.maxParticipants}곳 · 의사 합계 {formatWon(f.totals.pledgedWon)}
              </div>
              {f.rewardText && <p className="small pre">참여 혜택: {f.rewardText}</p>}
              {f.operatorNote && <p className="small text-warn">운영자 안내: {f.operatorNote}</p>}
              {active &&
                f.notices
                  .filter((n) => !n.ackedAt)
                  .map((n) => (
                    <div key={n.id} className="note note-error small">
                      <strong>{n.body}</strong>
                      {isOwner && (
                        <button className="btn btn-sm" disabled={action.busy} onClick={() => void ack(n.id)}>
                          확인했습니다
                        </button>
                      )}
                    </div>
                  ))}
              {active && f.depositAccount && (
                <div className="review-target small">
                  <strong>입금 안내 (운영자 검토 계좌)</strong>
                  <span>
                    {f.depositAccount.bankName} {f.depositAccount.accountNumber} · 예금주 {f.depositAccount.accountHolder} · 수취 {f.depositAccount.payeeName}
                  </span>
                  <span className="muted">이 계좌 외의 곳으로 입금하지 마세요. 입금 확인은 운영자가 기록합니다.</span>
                </div>
              )}
              {active && (
                <p className="small">
                  내 참여 의사 {formatWon(active.pledgeWon)} · 입금 확인 {formatWon(active.depositedWon)}
                  {active.refundedWon > 0 && ` · 환불 ${formatWon(active.refundedWon)}`}
                </p>
              )}
              {isOwner && f.status === 'recruiting' && (
                <div className="row-actions">
                  {!active && (
                    <button className="btn btn-primary btn-sm" onClick={() => setJoining({ id: f.id, pledge: String(f.minPledgeWon), agreed: false })}>
                      참여 의사 등록
                    </button>
                  )}
                  {active && active.depositedWon === 0 && (
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => void withdraw(f.id)}>
                      참여 취소
                    </button>
                  )}
                </div>
              )}
              {joining?.id === f.id && (
                <div className="form">
                  <label>
                    참여 의사 금액(원)
                    <input inputMode="numeric" value={joining.pledge} onChange={(e) => setJoining({ ...joining, pledge: e.target.value.replace(/\D/g, '') })} />
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={joining.agreed} onChange={(e) => setJoining({ ...joining, agreed: e.target.checked })} />
                    결제가 아니라 참여 의사 등록임을 확인했습니다
                  </label>
                  <div className="row-actions">
                    <button className="btn btn-primary" disabled={action.busy || !joining.agreed || !joining.pledge} onClick={() => void join()}>
                      등록
                    </button>
                    <button className="btn" onClick={() => setJoining(null)}>
                      취소
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </Section>
  );
}

interface SupplierFunding {
  id: string;
  status: string;
  version: number;
  title: string;
  summary: string;
  description: string;
  productId: string | null;
  targetAmountWon: number;
  minPledgeWon: number;
  maxParticipants: number;
  startsOn: string;
  endsOn: string;
  rewardText: string;
  operatorNote: string | null;
  totals: { participants: number; pledgedWon: number; depositedWon: number; refundedWon: number };
  account: { bankName: string; accountNumber: string; accountHolder: string; payeeName: string } | null;
  accountPending: boolean;
}

const emptyAccount = { bankName: '', accountNumber: '', accountHolder: '', payeeName: '', payeeBizNo: '', payeeRelation: '', changeReason: '' };

function AccountForm({ m, fundingId, hasAccount, onDone }: { m: MembershipView; fundingId: string; hasAccount: boolean; onDone: () => void }) {
  const [form, setForm] = useState({ ...emptyAccount, payeeName: m.name, accountHolder: m.name });
  const action = useAction();
  const set = (k: keyof typeof emptyAccount, v: string) => setForm({ ...form, [k]: v });
  return (
    <div className="review">
      <h3>{hasAccount ? '입금 계좌 변경 요청' : '입금 계좌 지정'}</h3>
      <p className="small muted">운영자가 계좌와 자금 수취 주체를 검토한 뒤 참여 매장에 안내됩니다. 변경하면 기존 참여 매장에 변경 안내가 갑니다.</p>
      <div className="form grid-2">
        <label>
          은행
          <input value={form.bankName} onChange={(e) => set('bankName', e.target.value)} />
        </label>
        <label>
          계좌번호 <small>숫자·하이픈</small>
          <input value={form.accountNumber} inputMode="numeric" onChange={(e) => set('accountNumber', e.target.value)} />
        </label>
        <label>
          예금주
          <input value={form.accountHolder} onChange={(e) => set('accountHolder', e.target.value)} />
        </label>
        <label>
          자금 수취 주체 <small>상호·법인명</small>
          <input value={form.payeeName} onChange={(e) => set('payeeName', e.target.value)} />
        </label>
        <label>
          수취 주체 사업자등록번호 <small>선택</small>
          <input value={form.payeeBizNo} onChange={(e) => set('payeeBizNo', e.target.value)} />
        </label>
        <label>
          공급자와의 관계 <small>수취 주체가 다를 때</small>
          <input value={form.payeeRelation} onChange={(e) => set('payeeRelation', e.target.value)} />
        </label>
        {hasAccount && (
          <label>
            변경 사유
            <input value={form.changeReason} onChange={(e) => set('changeReason', e.target.value)} />
          </label>
        )}
      </div>
      <ErrorNote error={action.error} />
      <div className="row-actions">
        <button
          className="btn btn-primary"
          disabled={action.busy || !form.bankName || !form.accountNumber}
          onClick={() =>
            void action.run(async () => {
              const { payeeBizNo, ...rest } = form;
              await api(`/api/org/fundings/${fundingId}/account`, { method: 'POST', org: m.orgId, body: { ...rest, ...(payeeBizNo ? { payeeBizNo } : {}) } });
              onDone();
            })
          }
        >
          검토 요청
        </button>
        <button className="btn" onClick={onDone}>
          취소
        </button>
      </div>
    </div>
  );
}

const todayStr = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const emptyFunding = () => ({
  title: '',
  summary: '',
  description: '',
  productId: '',
  targetAmountWon: '',
  minPledgeWon: '',
  maxParticipants: '30',
  startsOn: todayStr(),
  endsOn: todayStr(),
  rewardText: '',
});

export function SupplierFundings({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<SupplierFunding[]>('/api/org/fundings', { org: m.orgId }), [m.orgId]);
  const offers = useOffers(m.orgId);
  const action = useAction();
  const [editing, setEditing] = useState<{ id: string | null; version?: number; form: ReturnType<typeof emptyFunding> } | null>(null);
  const [accountFor, setAccountFor] = useState<SupplierFunding | null>(null);
  const set = (k: keyof ReturnType<typeof emptyFunding>, v: string) => editing && setEditing({ ...editing, form: { ...editing.form, [k]: v } });
  const save = () =>
    action.run(async () => {
      if (!editing) return;
      const f = editing.form;
      const body = {
        ...(editing.id ? { expectedVersion: editing.version } : {}),
        title: f.title,
        summary: f.summary,
        description: f.description,
        ...(f.productId ? { productId: f.productId } : {}),
        targetAmountWon: Number(f.targetAmountWon),
        minPledgeWon: Number(f.minPledgeWon),
        maxParticipants: Number(f.maxParticipants),
        startsOn: f.startsOn,
        endsOn: f.endsOn,
        rewardText: f.rewardText,
      };
      await api(editing.id ? `/api/org/fundings/${editing.id}` : '/api/org/fundings', { method: 'POST', org: m.orgId, body });
      setEditing(null);
      await list.reload();
    });
  const submit = (id: string) =>
    action.run(async () => {
      await api(`/api/org/fundings/${id}/submit`, { method: 'POST', org: m.orgId });
      await list.reload();
    });
  const fields: [keyof ReturnType<typeof emptyFunding>, string, 'text' | 'num' | 'date' | 'area'][] = [
    ['title', '제목', 'text'],
    ['summary', '한 줄 소개', 'text'],
    ['description', '설명', 'area'],
    ['targetAmountWon', '목표 금액(원)', 'num'],
    ['minPledgeWon', '최소 참여금(원)', 'num'],
    ['maxParticipants', '최대 참여 매장 수', 'num'],
    ['startsOn', '시작일', 'date'],
    ['endsOn', '종료일', 'date'],
    ['rewardText', '참여 혜택', 'area'],
  ];
  return (
    <Section
      title="유통참여형 펀딩"
      aside={
        <button className="btn btn-primary btn-sm" onClick={() => setEditing({ id: null, form: emptyFunding() })}>
          새 펀딩
        </button>
      }
    >
      <p className="lead">매장의 참여 의사를 모읍니다. 작성 후 검토를 요청하면 운영자가 확인하고 엽니다. 입금·환불과 목표 달성 여부는 운영자가 기록합니다.</p>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {editing && (
        <div className="review">
          <h3>{editing.id ? '펀딩 고치기' : '새 펀딩'}</h3>
          <div className="form">
            <label>
              관련 공급 상품 <small>선택</small>
              <select value={editing.form.productId} onChange={(e) => set('productId', e.target.value)}>
                <option value="">없음</option>
                {offers.data?.map((o) => (
                  <option key={o.product.id} value={o.product.id}>
                    {o.product.name}
                  </option>
                ))}
              </select>
            </label>
            {fields.map(([k, label, type]) => (
              <label key={k}>
                {label}
                {type === 'area' ? (
                  <textarea rows={3} value={editing.form[k]} onChange={(e) => set(k, e.target.value)} />
                ) : (
                  <input
                    type={type === 'date' ? 'date' : 'text'}
                    inputMode={type === 'num' ? 'numeric' : undefined}
                    value={editing.form[k]}
                    onChange={(e) => set(k, type === 'num' ? e.target.value.replace(/\D/g, '') : e.target.value)}
                  />
                )}
              </label>
            ))}
          </div>
          <div className="row-actions">
            <button className="btn btn-primary" disabled={action.busy || !editing.form.title.trim()} onClick={() => void save()}>
              저장
            </button>
            <button className="btn" onClick={() => setEditing(null)}>
              취소
            </button>
          </div>
        </div>
      )}
      {accountFor && (
        <AccountForm
          m={m}
          fundingId={accountFor.id}
          hasAccount={!!accountFor.account}
          onDone={() => {
            setAccountFor(null);
            void list.reload();
          }}
        />
      )}
      {list.data && !list.data.length && <Empty>아직 펀딩이 없습니다.</Empty>}
      {!!list.data?.length && (
        <div className="table-scroll">
          <table className="table table-cards">
            <thead>
              <tr>
                <th>펀딩</th>
                <th>입금 계좌</th>
                <th>상태</th>
                <th className="num">참여 · 의사 합계</th>
                <th className="num">입금 확인</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data.map((f) => (
                <tr key={f.id}>
                  <td>
                    <strong>{f.title}</strong>
                    <div className="small muted">
                      {f.startsOn} ~ {f.endsOn} · 목표 {formatWon(f.targetAmountWon)}
                    </div>
                    {f.operatorNote && <div className="small text-warn">운영자: {f.operatorNote}</div>}
                  </td>
                  <td className="small">
                    {f.account ? `${f.account.bankName} ${f.account.accountNumber}` : <span className="text-warn">미지정</span>}
                    {f.accountPending && (
                      <div>
                        <Badge tone="warn">계좌 검토 중</Badge>
                      </div>
                    )}
                    {!f.accountPending && f.status !== 'closed' && (
                      <div>
                        <button className="link small" onClick={() => setAccountFor(f)}>
                          {f.account ? '계좌 변경' : '계좌 지정'}
                        </button>
                      </div>
                    )}
                  </td>
                  <td>
                    <FundingBadge s={f.status} />
                  </td>
                  <td className="num">
                    {f.totals.participants}곳 · {formatWon(f.totals.pledgedWon)}
                  </td>
                  <td className="num">{formatWon(f.totals.depositedWon - f.totals.refundedWon)}</td>
                  <td className="actions">
                    {f.status === 'draft' && (
                      <>
                        <button
                          className="btn btn-sm"
                          onClick={() =>
                            setEditing({
                              id: f.id,
                              version: f.version,
                              form: {
                                title: f.title,
                                summary: f.summary,
                                description: f.description,
                                productId: f.productId ?? '',
                                targetAmountWon: String(f.targetAmountWon),
                                minPledgeWon: String(f.minPledgeWon),
                                maxParticipants: String(f.maxParticipants),
                                startsOn: f.startsOn,
                                endsOn: f.endsOn,
                                rewardText: f.rewardText,
                              },
                            })
                          }
                        >
                          고치기
                        </button>
                        <button className="btn btn-primary btn-sm" disabled={action.busy} onClick={() => void submit(f.id)}>
                          검토 요청
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

// ── 크리에이터 캠페인 (공급자) ───────────────────

const partLabel: Record<string, [string, 'neutral' | 'ok' | 'warn' | 'bad']> = {
  applied: ['지원', 'warn'],
  selected: ['선정 · 제작 중', 'ok'],
  rejected: ['미선정', 'neutral'],
  withdrawn: ['지원 철회', 'neutral'],
  delivered: ['결과물 제출', 'warn'],
  revision_requested: ['수정 요청', 'warn'],
  accepted: ['채택', 'ok'],
};
export const PartBadge = ({ s }: { s: string }) => <Badge tone={partLabel[s]?.[1]}>{partLabel[s]?.[0] ?? s}</Badge>;
export const typeLabel: Record<string, string> = { post: '게시물 홍보', ugc: '콘텐츠 제작(UGC)' };
export const fulfillmentLabel: Record<string, string> = { shipping: '제품 배송', visit: '매장·현장 방문', none: '제공 없음' };

interface Campaign {
  id: string;
  title: string;
  type: 'post' | 'ugc';
  productId: string | null;
  description: string;
  deliverable: string;
  headcount: number;
  recruitDays: number;
  deliveryDays: number;
  fulfillment: 'shipping' | 'visit' | 'none';
  rewardText: string;
  conditions: string;
  status: 'draft' | 'open' | 'closed';
  version: number;
  recruitEndsAt: string | null;
  extended: boolean;
  hiddenAt: string | null;
  hiddenReason: string | null;
  counts: Record<string, number>;
}
interface Participation {
  id: string;
  status: string;
  message: string;
  dueAt: string | null;
  deliveryLinks: string[] | null;
  deliveryNote: string | null;
  reviewNote: string | null;
  importedContentId: string | null;
  creator: { displayName: string; bio: string; channels: { kind: string; url: string }[]; workLinks: string[]; selfMetrics: string; hidden: boolean };
}

const emptyCampaign = () => ({
  title: '',
  type: 'post' as 'post' | 'ugc',
  productId: '',
  description: '',
  deliverable: '',
  headcount: '3',
  recruitDays: '7',
  deliveryDays: '14',
  fulfillment: 'shipping' as 'shipping' | 'visit' | 'none',
  rewardText: '',
  conditions: '',
});

export function SupplierCampaigns({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<Campaign[]>('/api/org/campaigns', { org: m.orgId }), [m.orgId]);
  const offers = useOffers(m.orgId);
  const action = useAction();
  const [editing, setEditing] = useState<{ id: string | null; version?: number; form: ReturnType<typeof emptyCampaign> } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const set = (k: keyof ReturnType<typeof emptyCampaign>, v: string) => editing && setEditing({ ...editing, form: { ...editing.form, [k]: v } });
  const save = () =>
    action.run(async () => {
      if (!editing) return;
      const f = editing.form;
      await api(editing.id ? `/api/org/campaigns/${editing.id}` : '/api/org/campaigns', {
        method: 'POST',
        org: m.orgId,
        body: {
          ...(editing.id ? { expectedVersion: editing.version } : {}),
          ...f,
          productId: f.productId || undefined,
          headcount: Number(f.headcount),
          recruitDays: Number(f.recruitDays),
          deliveryDays: Number(f.deliveryDays),
        },
      });
      setEditing(null);
      await list.reload();
    });
  const change = (id: string, act: 'open' | 'close' | 'extend') =>
    action.run(async () => {
      await api(`/api/org/campaigns/${id}/${act}`, { method: 'POST', org: m.orgId });
      await list.reload();
    });

  return (
    <Section
      title="크리에이터 캠페인"
      aside={
        <button className="btn btn-primary btn-sm" onClick={() => setEditing({ id: null, form: emptyCampaign() })}>
          새 캠페인
        </button>
      }
    >
      <div className="note note-info small">{CAMPAIGN_NOTICE}</div>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {editing && (
        <div className="review">
          <h3>{editing.id ? '캠페인 고치기' : '새 캠페인'}</h3>
          <div className="form">
            <label>
              제목
              <input maxLength={120} value={editing.form.title} onChange={(e) => set('title', e.target.value)} />
            </label>
            <label>
              종류
              <select value={editing.form.type} onChange={(e) => set('type', e.target.value)}>
                <option value="post">게시물 홍보 (크리에이터 채널에 게시)</option>
                <option value="ugc">콘텐츠 제작(UGC) (결과물을 공급자가 사용)</option>
              </select>
            </label>
            <label>
              상품 <small>선택</small>
              <select value={editing.form.productId} onChange={(e) => set('productId', e.target.value)}>
                <option value="">없음</option>
                {offers.data?.map((o) => (
                  <option key={o.product.id} value={o.product.id}>
                    {o.product.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              설명
              <textarea rows={3} maxLength={3000} value={editing.form.description} onChange={(e) => set('description', e.target.value)} />
            </label>
            <label>
              결과물
              <input maxLength={500} placeholder="예: 인스타그램 게시물 1건" value={editing.form.deliverable} onChange={(e) => set('deliverable', e.target.value)} />
            </label>
            <label>
              선정 인원
              <input inputMode="numeric" value={editing.form.headcount} onChange={(e) => set('headcount', e.target.value.replace(/\D/g, ''))} />
            </label>
            <label>
              모집 기간(일)
              <input inputMode="numeric" value={editing.form.recruitDays} onChange={(e) => set('recruitDays', e.target.value.replace(/\D/g, ''))} />
            </label>
            <label>
              제작 기간(선정 후 일)
              <input inputMode="numeric" value={editing.form.deliveryDays} onChange={(e) => set('deliveryDays', e.target.value.replace(/\D/g, ''))} />
            </label>
            <label>
              제품 제공
              <select value={editing.form.fulfillment} onChange={(e) => set('fulfillment', e.target.value)}>
                {Object.entries(fulfillmentLabel).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              보상 <small>글로 적습니다. O4O Retail 은 대금을 중개하지 않습니다</small>
              <input maxLength={500} value={editing.form.rewardText} onChange={(e) => set('rewardText', e.target.value)} />
            </label>
            <label>
              조건 <small>결과물 이용 범위·기간 등</small>
              <textarea rows={2} maxLength={1000} value={editing.form.conditions} onChange={(e) => set('conditions', e.target.value)} />
            </label>
          </div>
          <div className="row-actions">
            <button
              className="btn btn-primary"
              disabled={action.busy || !editing.form.title.trim() || !editing.form.deliverable.trim() || !editing.form.rewardText.trim()}
              onClick={() => void save()}
            >
              저장
            </button>
            <button className="btn" onClick={() => setEditing(null)}>
              취소
            </button>
          </div>
        </div>
      )}
      {list.data && !list.data.length && <Empty>아직 캠페인이 없습니다.</Empty>}
      <div className="stack">
        {list.data?.map((c) => {
          const selected = (c.counts.selected ?? 0) + (c.counts.delivered ?? 0) + (c.counts.revision_requested ?? 0) + (c.counts.accepted ?? 0);
          return (
            <article key={c.id} className="review">
              <div className="row-actions">
                <h3>{c.title}</h3>
                <Badge tone={c.status === 'open' ? 'ok' : 'neutral'}>{{ draft: '작성 중', open: '모집 중', closed: '마감' }[c.status]}</Badge>
                {c.hiddenAt && <Badge tone="bad">운영자가 숨김</Badge>}
              </div>
              <div className="small muted">
                {typeLabel[c.type]} · {fulfillmentLabel[c.fulfillment]} · 선정 {selected}/{c.headcount} · 지원 {c.counts.applied ?? 0}
                {c.recruitEndsAt && ` · 모집 마감 ${formatDate(c.recruitEndsAt)}`}
              </div>
              {c.hiddenReason && <p className="small text-warn">숨김 사유: {c.hiddenReason}</p>}
              <div className="row-actions">
                {c.status === 'draft' && (
                  <>
                    <button className="btn btn-sm" onClick={() => setEditing({ id: c.id, version: c.version, form: { ...emptyCampaign(), ...c, productId: c.productId ?? '', headcount: String(c.headcount), recruitDays: String(c.recruitDays), deliveryDays: String(c.deliveryDays) } })}>
                      고치기
                    </button>
                    <button className="btn btn-primary btn-sm" disabled={action.busy} onClick={() => void change(c.id, 'open')}>
                      모집 시작
                    </button>
                  </>
                )}
                {c.status === 'open' && (
                  <>
                    {!c.extended && (
                      <button className="btn btn-sm" disabled={action.busy} onClick={() => void change(c.id, 'extend')}>
                        모집 기간 연장(1회)
                      </button>
                    )}
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => void change(c.id, 'close')}>
                      모집 마감
                    </button>
                  </>
                )}
                {c.status !== 'draft' && (
                  <button className="btn btn-sm" onClick={() => setOpen(open === c.id ? null : c.id)}>
                    {open === c.id ? '지원자 닫기' : '지원자 보기'}
                  </button>
                )}
              </div>
              {open === c.id && <Participants m={m} campaignId={c.id} onChange={list.reload} />}
            </article>
          );
        })}
      </div>
    </Section>
  );
}

function Participants({ m, campaignId, onChange }: { m: MembershipView; campaignId: string; onChange: () => Promise<void> }) {
  const list = useLoad(() => api<Participation[]>(`/api/org/campaigns/${campaignId}/participations`, { org: m.orgId }), [campaignId]);
  const action = useAction();
  const [note, setNote] = useState<Record<string, string>>({});
  const [rights, setRights] = useState<Record<string, boolean>>({});
  const [talk, setTalk] = useState<string | null>(null);
  const post = (id: string, path: string, body: unknown) =>
    action.run(async () => {
      await api(`/api/org/campaign-participations/${id}/${path}`, { method: 'POST', org: m.orgId, body });
      await Promise.all([list.reload(), onChange()]);
    });
  return (
    <div className="stack">
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {list.data && !list.data.length && <Empty>아직 지원자가 없습니다.</Empty>}
      {list.data?.map((p) => (
        <div key={p.id} className="review-target">
          <div className="row-actions">
            <strong>{p.creator.displayName}</strong>
            <PartBadge s={p.status} />
            {p.creator.hidden && <Badge tone="bad">숨겨진 프로필</Badge>}
          </div>
          {p.creator.bio && <div className="small">{p.creator.bio}</div>}
          <div className="small">
            {p.creator.channels.map((ch) => (
              <a key={ch.url} href={ch.url} target="_blank" rel="noopener noreferrer nofollow" className="chip">
                {ch.kind}
              </a>
            ))}
            {p.creator.selfMetrics && <span className="muted"> · 스스로 적은 지표: {p.creator.selfMetrics}</span>}
          </div>
          {p.message && <div className="small muted">“{p.message}”</div>}
          {p.dueAt && <div className="small">제출 기한 {formatDate(p.dueAt)}</div>}
          {p.deliveryLinks && (
            <ul className="small">
              {p.deliveryLinks.map((l) => (
                <li key={l}>
                  <a href={l} target="_blank" rel="noopener noreferrer nofollow">
                    {l}
                  </a>
                </li>
              ))}
              {p.deliveryNote && <li className="muted">{p.deliveryNote}</li>}
            </ul>
          )}
          {p.reviewNote && <div className="small text-warn">수정 요청: {p.reviewNote}</div>}
          <div className="row-actions">
            {p.status === 'applied' && (
              <>
                <button className="btn btn-primary btn-sm" disabled={action.busy} onClick={() => void post(p.id, 'decide', { decision: 'select' })}>
                  선정
                </button>
                <button className="btn btn-sm" disabled={action.busy} onClick={() => void post(p.id, 'decide', { decision: 'reject' })}>
                  미선정
                </button>
              </>
            )}
            {p.status === 'delivered' && (
              <>
                <button className="btn btn-primary btn-sm" disabled={action.busy} onClick={() => void post(p.id, 'review', { decision: 'accept' })}>
                  채택
                </button>
                <input aria-label="수정 요청 내용" className="input-sm" placeholder="수정 요청 내용" value={note[p.id] ?? ''} onChange={(e) => setNote({ ...note, [p.id]: e.target.value })} />
                <button className="btn btn-sm" disabled={action.busy || (note[p.id] ?? '').trim().length < 2} onClick={() => void post(p.id, 'review', { decision: 'revision', note: note[p.id] })}>
                  수정 요청
                </button>
              </>
            )}
            {p.status === 'accepted' && !p.importedContentId && (
              <>
                <label className="check small">
                  <input type="checkbox" checked={!!rights[p.id]} onChange={(e) => setRights({ ...rights, [p.id]: e.target.checked })} />
                  캠페인 조건에 따라 이 결과물을 쓸 권리를 확인했습니다
                </label>
                <button
                  className="btn btn-sm"
                  disabled={action.busy || !rights[p.id]}
                  onClick={() => void post(p.id, 'import', { requestId: crypto.randomUUID(), rightsConfirmed: true })}
                >
                  콘텐츠 초안으로 가져오기
                </button>
              </>
            )}
            {p.importedContentId && <Badge tone="ok">콘텐츠로 가져옴</Badge>}
            {['selected', 'delivered', 'revision_requested', 'accepted'].includes(p.status) && (
              <button className="btn btn-sm" onClick={() => setTalk(talk === p.id ? null : p.id)}>
                대화
              </button>
            )}
          </div>
          {talk === p.id && <Messages base={`/api/org/campaign-participations/${p.id}/messages`} org={m.orgId} me="supplier" />}
        </div>
      ))}
    </div>
  );
}

export function Messages({ base, org, me }: { base: string; org?: string; me: 'supplier' | 'creator' }) {
  const list = useLoad(() => api<{ id: string; senderRole: string; body: string; createdAt: string }[]>(base, { org }), [base]);
  const [body, setBody] = useState('');
  const action = useAction();
  const send = () =>
    action.run(async () => {
      await api(base, { method: 'POST', org, body: { body } });
      setBody('');
      await list.reload();
    });
  return (
    <div className="messages">
      <p className="small muted">주소·일정 등 진행에 필요한 내용만 나누세요. 이 대화는 이 캠페인의 공급자와 크리에이터만 봅니다.</p>
      {list.data?.map((x) => (
        <div key={x.id} className={`msg ${x.senderRole === me ? 'msg-me' : ''}`}>
          <span className="small muted">
            {x.senderRole === 'supplier' ? '공급자' : '크리에이터'} · {formatDate(x.createdAt)}
          </span>
          <div className="pre">{x.body}</div>
        </div>
      ))}
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      <div className="row">
        <input aria-label="메시지" value={body} maxLength={1000} placeholder="메시지" onChange={(e) => setBody(e.target.value)} />
        <button className="btn btn-sm" disabled={action.busy || !body.trim()} onClick={() => void send()}>
          보내기
        </button>
      </div>
    </div>
  );
}
