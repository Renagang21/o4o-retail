import { useCan } from './adminNav';
import {
  groupCurrentPolicies,
  policyEnactedOn,
  policyAudienceLabel,
  participationAudiences,
  policyAudiences,
  policyChangeTypeLabel,
  policyChangeTypes,
  policyKindLabel,
  policyKinds,
  policyNoticeDays,
  policyPhaseLabel,
  policyResponseStateLabel,
  type OrgKind,
  type PgReadinessKey,
  type PolicyAudience,
  type PolicyChangeType,
  type PolicyKind,
  type PolicyPhase,
  type PolicyResponseState,
} from '@o4o-retail/shared';
import { useEffect, useRef, useState } from 'react';
import { api, type PolicyBrief } from '../api';
import { serviceKey, subscriptionOffered } from '../site';
import { Badge, DataTable, ErrorNote, ListWorkspace, Section, formatDate, listState, useAction, useListQuery, useLoad, usePage, confirmDialog } from '../ui';

interface PolicyRow extends PolicyBrief {
  status: 'draft' | 'published' | 'archived' | 'withdrawn';
  contentHash: string;
  updatedAt: string;
  responses: { accepted: number; rejected: number; noticed: number };
}
type PolicyDetail = PolicyRow & {
  content: string;
  comparison: string;
  diff: { from: PolicyBrief | null; lines: { op: 'same' | 'add' | 'del'; text: string }[]; comparison: string };
};
interface DraftForm {
  id?: string;
  kind: PolicyKind;
  audience: PolicyAudience;
  title: string;
  content: string;
  effectiveDate: string;
  changeType: PolicyChangeType;
  changeReason: string;
  comparison: string;
}

const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.now() + 9 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);
const stateTone: Record<PolicyResponseState, 'ok' | 'warn' | 'bad' | 'neutral'> = { accepted: 'ok', deemed: 'ok', rejected: 'bad', none: 'neutral' };
const phaseTone: Record<PolicyPhase, 'ok' | 'warn' | 'bad' | 'neutral'> = { draft: 'neutral', scheduled: 'warn', current: 'ok', ended: 'neutral', withdrawn: 'bad' };

/** 전체 관리자: 약관 판 작성·게시·게시 취소, 응답 집계, 회원별 조회, 결제 연동 점검, 하단 사업자 정보(계약 해지 현황은 사업체 화면) */
export function AdminLegal() {
  const [ver, setVer] = useState(0);
  return (
    <>
      {/* 결제대행(PG) 가맹 점검은 구독을 운영하는 서비스에만 */}
      {subscriptionOffered() && <PgReadiness version={ver} />}
      <PolicyAdmin onChanged={() => setVer((n) => n + 1)} />
      <MemberPolicyLookup />
      <LegalProfileForm onSaved={() => setVer((n) => n + 1)} />
    </>
  );
}

function PolicyAdmin({ onChanged }: { onChanged: () => void }) {
  const list = useLoad(() => api<PolicyRow[]>('/api/admin/policies'), []);
  const action = useAction();
  const [form, setForm] = useState<DraftForm | null>(null);
  const [detail, setDetail] = useState<PolicyDetail | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const rows = list.data ?? [];
  // 서비스 시작 전 최종본 보기(o4o-management #47): O4O Retail 은 기본 목록에 지금 적용 중인 약관만, 같은 원문은 한 행으로.
  // 판별 관리(초안·예약·종료·대상별)는 '모든 판'에서 그대로 한다. retailtok 화면은 바꾸지 않는다.
  const launchView = serviceKey() === 'o4o-retail';
  const [query, setQuery] = useListQuery('legal', { view: '' });
  const allView = !launchView || query.view === 'all';
  const groups = groupCurrentPolicies(rows);
  const others = rows.filter((r) => r.phase !== 'current').length;
  const enacted = (r: PolicyRow) => policyEnactedOn(r, serviceKey());
  const live = (k: PolicyKind, a: PolicyAudience) => rows.some((r) => r.kind === k && r.audience === a && (r.phase === 'current' || r.phase === 'scheduled'));

  const startNew = (kind: PolicyKind = 'terms', picked: PolicyAudience = 'all') => {
    // 사업 참여 약관은 '전체 회원'으로 두지 않는다
    const audience = kind === 'participation' && !participationAudiences.includes(picked) ? 'store' : picked;
    const revision = live(kind, audience);
    setDetail(null);
    setForm({
      kind,
      audience,
      title: policyKindLabel[kind],
      content: '',
      effectiveDate: revision ? plusDays(7) : today(),
      changeType: revision ? 'minor' : 'initial',
      changeReason: '',
      comparison: '',
    });
  };
  const edit = (id: string) =>
    action.run(async () => {
      const d = await api<PolicyDetail>(`/api/admin/policies/${id}`);
      setDetail(null);
      setForm({ id, kind: d.kind, audience: d.audience, title: d.title, content: d.content, effectiveDate: d.effectiveDate, changeType: d.changeType, changeReason: d.changeReason, comparison: d.comparison });
    });
  const show = (id: string) =>
    action.run(async () => {
      setForm(null);
      setDetail(await api<PolicyDetail>(`/api/admin/policies/${id}`));
    });
  // 원문은 목록 위에 열리므로 그 자리로 옮긴다
  const detailRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (detail) detailRef.current?.scrollIntoView({ block: 'start' });
  }, [detail?.id]);
  const save = () =>
    action.run(async () => {
      if (!form) return;
      const { id, kind, audience, ...fields } = form;
      if (id) await api(`/api/admin/policies/${id}`, { method: 'PATCH', body: fields });
      else await api('/api/admin/policies', { method: 'POST', body: { kind, audience, ...fields } });
      setForm(null);
      setMsg('초안을 저장했습니다. 내용을 확인한 뒤 게시하세요.');
      await list.reload();
    });
  const run = (fn: () => Promise<string>) =>
    action.run(async () => {
      setMsg(await fn());
      await list.reload();
      onChanged();
    });
  const publish = (r: PolicyRow) =>
    run(async () => {
      const notice = r.changeType === 'initial' ? '' : ' 적용 대상 회원 모두에게 개정 안내(알림·메일)를 보냅니다.';
      if (!(await confirmDialog(`${policyKindLabel[r.kind]}(${policyAudienceLabel[r.audience]}) 제${r.version}판을 게시할까요? 게시한 원문은 고칠 수 없습니다.${notice}`))) return '';
      const res = await api<{ noticed: number; mailed: number }>(`/api/admin/policies/${r.id}/publish`, { method: 'POST' });
      return r.changeType === 'initial' ? '게시했습니다.' : `게시했습니다. 회원 ${res.noticed}명에게 통지했습니다(메일 ${res.mailed}통).`;
    });
  const withdraw = (r: PolicyRow) =>
    run(async () => {
      if (!(await confirmDialog(`시행 전인 제${r.version}판의 게시를 취소할까요? 앞 판이 계속 적용됩니다. 이미 보낸 안내는 되돌릴 수 없으니 회원에게 따로 알려 주세요.`))) return '';
      await api(`/api/admin/policies/${r.id}/withdraw`, { method: 'POST' });
      return '게시를 취소했습니다.';
    });
  const remove = (r: PolicyRow) =>
    run(async () => {
      if (!(await confirmDialog('이 초안을 지울까요?'))) return '';
      await api(`/api/admin/policies/${r.id}`, { method: 'DELETE' });
      return '초안을 지웠습니다.';
    });

  const minDate = form ? (form.changeType === 'initial' ? today() : plusDays(policyNoticeDays[form.changeType])) : today();
  const page = usePage(list.data);
  return (
    <>
      <ErrorNote error={action.error} />
      {msg && <p className="note note-info small">{msg}</p>}
      {form && (
        <section className="card review">
          <h3>{form.id ? '초안 고치기' : '새 초안'}</h3>
          <p className="lead">
            약관 본문은 여기서 등록합니다. 초안은 고치거나 지울 수 있고, 게시하면 원문이 잠깁니다. 개정은 시행일 7일 전(일반), 30일 전(중대·이용자에게 불리)까지 게시해야 하며, 게시하면
            적용 대상 회원에게 개별 통지합니다. 약관 변경으로 회원의 이용을 막지 않습니다(처음 가입할 때만 동의를 받음).
          </p>
          <div className="form grid-2">
            <label>
              종류
              <select disabled={!!form.id} value={form.kind} onChange={(e) => startNew(e.target.value as PolicyKind, form.audience)}>
                {policyKinds.filter((k) => k !== 'refund' || subscriptionOffered()).map((k) => (
                  <option key={k} value={k}>
                    {policyKindLabel[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              적용 대상
              <select disabled={!!form.id} value={form.audience} onChange={(e) => startNew(form.kind, e.target.value as PolicyAudience)}>
                {(form.kind === 'participation' ? participationAudiences : policyAudiences).map((a) => (
                  <option key={a} value={a}>
                    {policyAudienceLabel[a]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              개정 종류
              <select value={form.changeType} onChange={(e) => setForm({ ...form, changeType: e.target.value as PolicyChangeType })}>
                {policyChangeTypes.map((c) => (
                  <option key={c} value={c}>
                    {policyChangeTypeLabel[c]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              시행일 <small>{form.changeType === 'initial' ? '오늘 이후' : `${minDate} 이후(공지 ${policyNoticeDays[form.changeType]}일)`}</small>
              <input type="date" min={minDate} value={form.effectiveDate} onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })} />
            </label>
          </div>
          <div className="form">
            <label>
              제목
              <input value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </label>
            {form.changeType !== 'initial' && (
              <>
                <label>
                  개정 사유 <small>회원 안내·메일에 그대로 보입니다</small>
                  <input value={form.changeReason} maxLength={2000} onChange={(e) => setForm({ ...form, changeReason: e.target.value })} />
                </label>
                <label>
                  신구 대조 설명 <small>조항별로 무엇이 바뀌는지. 본문 줄 단위 비교는 자동으로 만들어 함께 보입니다</small>
                  <textarea rows={4} value={form.comparison} onChange={(e) => setForm({ ...form, comparison: e.target.value })} />
                </label>
              </>
            )}
            <label>
              본문
              <textarea rows={14} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
            </label>
          </div>
          <div className="row-actions">
            <button className="btn btn-primary" disabled={action.busy || form.content.trim().length < 10 || !form.title.trim()} onClick={() => void save()}>
              초안 저장
            </button>
            <button className="btn" onClick={() => setForm(null)}>
              닫기
            </button>
          </div>
        </section>
      )}
      {detail && (
        <section className="card review" ref={detailRef} aria-label="약관 원문">
          <h3>
            {policyKindLabel[detail.kind]} · {policyAudienceLabel[detail.audience]} 제{detail.version}판 <Badge tone={phaseTone[detail.phase]}>{policyPhaseLabel[detail.phase]}</Badge>
          </h3>
          <p className="small">
            {launchView && enacted(detail) && `제정일 ${enacted(detail)} · `}
            시행 {detail.effectiveDate} ~ {detail.effectiveTo ?? ''} · 게시 {detail.publishedAt ? formatDate(detail.publishedAt) : '전'} · {policyChangeTypeLabel[detail.changeType]}
            {detail.changeReason && ` · 사유: ${detail.changeReason}`} · 통지 {detail.responses.noticed}명 · 동의 {detail.responses.accepted} · 거절 {detail.responses.rejected}
          </p>
          {detail.comparison && <div className="pre small">{detail.comparison}</div>}
          <h4>{detail.title}</h4>
          <div className="pre">{detail.content}</div>
          {detail.diff.from && (
            <>
              <p className="small muted">제{detail.diff.from.version}판과 비교(바뀐 줄 표시)</p>
              <div className="diff">
                {detail.diff.lines.map((l, i) => (
                  <div key={i} className={`d-${l.op}`}>
                    {l.text || ' '}
                  </div>
                ))}
              </div>
            </>
          )}
          {launchView && <PolicyHistory rows={rows.filter((r) => r.kind === detail.kind)} current={detail} enacted={enacted} onOpen={show} />}
          <div className="row-actions">
            <button className="btn" onClick={() => setDetail(null)}>
              닫기
            </button>
          </div>
        </section>
      )}
      {launchView && (
        <div className="tabs" role="tablist" aria-label="약관 목록 보기">
          <button role="tab" aria-selected={!allView} className={!allView ? 'is-active' : ''} onClick={() => setQuery({ view: '' })}>
            현행 약관
          </button>
          <button role="tab" aria-selected={allView} className={allView ? 'is-active' : ''} onClick={() => setQuery({ view: 'all' })}>
            모든 판(초안·예약·이력)
          </button>
        </div>
      )}
      {!allView && (
        <ListWorkspace
          title="약관 관리"
          aside={`지금 적용 중인 약관 ${groups.length}건${others ? ` · 초안·예약·지난 판 ${others}건은 ‘모든 판’에서` : ''}`}
          actions={
            <button className="btn btn-sm btn-primary" onClick={() => startNew()}>
              새 초안
            </button>
          }
          {...listState(list)}
          isEmpty={!groups.length}
          emptyMessage="지금 적용 중인 약관이 없습니다."
        >
          <DataTable
            caption="현행 약관"
            rows={groups}
            rowKey={(g) => g.key}
            columns={[
              {
                key: 'doc',
                header: '약관',
                cell: (g) => (
                  <>
                    <button type="button" className="btn-link" onClick={() => show(g.docs[0]!.id)}>
                      {policyKindLabel[g.kind]}
                    </button>
                    {(g.docs.length > 1 || g.docs[0]!.audience !== 'all') && (
                      <div className="small muted">
                        적용 대상 {g.docs.map((d) => policyAudienceLabel[d.audience]).join('·')}
                        {g.docs.length > 1 && ` (같은 원문 ${g.docs.length}개 판, 대상별 동의·관리는 상세에서)`}
                      </div>
                    )}
                  </>
                ),
              },
              { key: 'enacted', header: '제정일', className: 'small', cell: (g) => sameOr(g.docs.map(enacted)) },
              { key: 'effective', header: '시행일', className: 'small', cell: (g) => sameOr(g.docs.map((d) => d.effectiveDate)) },
              { key: 'published', header: '게시일', className: 'muted small', cell: (g) => sameOr(g.docs.map((d) => (d.publishedAt ? formatDate(d.publishedAt) : ''))) },
              {
                key: 'responses',
                header: '통지·동의·거절',
                num: true,
                className: 'small',
                cell: (g) => {
                  const t = g.docs.reduce((a, d) => ({ n: a.n + d.responses.noticed, y: a.y + d.responses.accepted, x: a.x + d.responses.rejected }), { n: 0, y: 0, x: 0 });
                  return `${t.n} · ${t.y} · ${t.x}`;
                },
              },
            ]}
            menu={(g) => ({
              name: policyKindLabel[g.kind],
              actions: [{ label: '원문·이력 보기', onClick: () => show(g.docs[0]!.id) }],
            })}
          />
        </ListWorkspace>
      )}
      {allView && <ListWorkspace
        title={launchView ? '모든 판' : '약관 관리'}
        aside="게시하면 원문이 잠기고 적용 대상 회원에게 개별 통지합니다."
        actions={
          <button className="btn btn-sm btn-primary" onClick={() => startNew()}>
            새 초안
          </button>
        }
        {...listState(list)}
        isEmpty={!rows.length}
        emptyMessage="등록된 약관이 없습니다."
        pagination={page.pagination}
      >
        <DataTable
          caption="약관 판"
          rows={page.rows}
          rowKey={(d) => d.id}
          columns={[
            {
              key: 'doc',
              header: '약관',
              cell: (d) => (
                <>
                  <button type="button" className="btn-link" onClick={() => show(d.id)}>
                    {policyKindLabel[d.kind]} · {policyAudienceLabel[d.audience]} 제{d.version}판
                  </button>
                  <div className="small muted">
                    {policyChangeTypeLabel[d.changeType]}
                    {d.changeReason && ` · ${d.changeReason}`}
                  </div>
                </>
              ),
            },
            { key: 'responses', header: '통지·동의·거절', num: true, className: 'small', cell: (d) => `${d.responses.noticed} · ${d.responses.accepted} · ${d.responses.rejected}` },
            { key: 'phase', header: '단계', cell: (d) => <Badge tone={phaseTone[d.phase]}>{policyPhaseLabel[d.phase]}</Badge> },
            { key: 'period', header: '적용 기간', className: 'small', sort: (d) => d.effectiveDate, cell: (d) => `${d.effectiveDate} ~ ${d.effectiveTo ?? ''}` },
            { key: 'published', header: '게시일', className: 'muted small', sort: (d) => d.publishedAt ?? '', cell: (d) => (d.publishedAt ? formatDate(d.publishedAt) : '') },
          ]}
          menu={(d) => ({
            name: `${policyKindLabel[d.kind]} 제${d.version}판`,
            inline: { label: '게시', hidden: d.phase !== 'draft', onClick: () => publish(d) },
            actions: [
              { label: '원문 보기', onClick: () => show(d.id) },
              { label: '고치기', hidden: d.phase !== 'draft', onClick: () => edit(d.id) },
              { label: '게시 취소', hidden: !(d.phase === 'scheduled' && !d.effectiveTo), onClick: () => withdraw(d) },
              { label: '삭제', danger: true, hidden: d.phase !== 'draft', onClick: () => remove(d) },
            ],
          })}
        />
      </ListWorkspace>}
    </>
  );
}

/** 값이 모두 같으면 그 값, 다르면 상세에서 보라는 안내 */
const sameOr = (values: (string | null)[]) => (new Set(values).size === 1 ? (values[0] ?? '') : '대상별로 다름(상세)');

/** 원문 아래: 같은 종류의 모든 판(대상·판·단계·실제 시행·게시일·응답). 같은 원문은 표시한다 */
function PolicyHistory({ rows, current, enacted, onOpen }: { rows: PolicyRow[]; current: PolicyRow; enacted: (r: PolicyRow) => string | null; onOpen: (id: string) => void }) {
  return (
    <>
      <h4>판 이력</h4>
      <DataTable
        caption={`${policyKindLabel[current.kind]} 판 이력`}
        rows={rows}
        rowKey={(r) => r.id}
        columns={[
          {
            key: 'doc',
            header: '대상·판',
            cell: (r) => (
              <>
                {r.id === current.id ? (
                  <strong>
                    {policyAudienceLabel[r.audience]} 제{r.version}판
                  </strong>
                ) : (
                  <button type="button" className="btn-link" onClick={() => onOpen(r.id)}>
                    {policyAudienceLabel[r.audience]} 제{r.version}판
                  </button>
                )}
                {r.id !== current.id && r.contentHash === current.contentHash && <div className="small muted">같은 원문</div>}
              </>
            ),
          },
          { key: 'phase', header: '단계', cell: (r) => <Badge tone={phaseTone[r.phase]}>{policyPhaseLabel[r.phase]}</Badge> },
          { key: 'enacted', header: '제정일', className: 'small', cell: (r) => enacted(r) ?? '' },
          { key: 'period', header: '시행 기간', className: 'small', cell: (r) => `${r.effectiveDate} ~ ${r.effectiveTo ?? ''}` },
          { key: 'published', header: '게시일', className: 'muted small', cell: (r) => (r.publishedAt ? formatDate(r.publishedAt) : '') },
          { key: 'responses', header: '통지·동의·거절', num: true, className: 'small', cell: (r) => `${r.responses.noticed} · ${r.responses.accepted} · ${r.responses.rejected}` },
        ]}
      />
    </>
  );
}

type MemberApplied = PolicyBrief & { state: PolicyResponseState; respondedAt: string | null; method: string | null; noticedAt: string | null };

/** 회원별 적용 약관·응답 조회 */
function MemberPolicyLookup() {
  const [email, setEmail] = useState('');
  const [result, setResult] = useState<{ user: { name: string; email: string }; audiences: PolicyAudience[]; applied: MemberApplied[] } | null>(null);
  const action = useAction();
  const page = usePage(result?.applied, result?.user.email);
  return (
    <ListWorkspace
      title="회원별 약관 적용·동의 조회"
      aside={result ? `${result.user.name} · 적용 대상: ${result.audiences.map((a) => policyAudienceLabel[a]).join(', ')}` : undefined}
      filters={
        <form
          className="actions-left"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => setResult(await api(`/api/admin/policy-members?email=${encodeURIComponent(email.trim())}`)));
          }}
        >
          <input aria-label="회원 이메일" type="email" placeholder="회원 이메일" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="btn btn-sm" disabled={action.busy || !email.includes('@')}>
            조회
          </button>
        </form>
      }
      loading={action.busy}
      error={action.error ? { error: action.error } : undefined}
      isEmpty={!!result && !result.applied.length}
      emptyMessage="적용되는 약관이 없습니다."
      pagination={page.pagination}
    >
      {result && (
        <DataTable
          caption="회원에게 적용되는 약관"
          rows={page.rows}
          rowKey={(d) => d.id}
          columns={[
            { key: 'doc', header: '약관', cell: (d) => `${policyKindLabel[d.kind]} · ${policyAudienceLabel[d.audience]} 제${d.version}판` },
            { key: 'phase', header: '단계', cell: (d) => <Badge tone={phaseTone[d.phase]}>{policyPhaseLabel[d.phase]}</Badge> },
            { key: 'state', header: '응답', cell: (d) => <Badge tone={stateTone[d.state]}>{policyResponseStateLabel[d.state]}</Badge> },
            { key: 'responded', header: '응답일', className: 'muted small', sort: (d) => d.respondedAt ?? '', cell: (d) => (d.respondedAt ? formatDate(d.respondedAt) : '') },
            { key: 'noticed', header: '통지일', className: 'muted small', sort: (d) => d.noticedAt ?? '', cell: (d) => (d.noticedAt ? formatDate(d.noticedAt) : '') },
          ]}
        />
      )}
    </ListWorkspace>
  );
}

interface ContractRow {
  id: string;
  name: string;
  kind: OrgKind;
  status: string;
  requestedAt: string | null;
  reason: string | null;
  endsOn: string;
  purgeOn: string | null;
  filesPurgedAt: string | null;
  byOperator: boolean;
}

/** 이용계약 해지 현황과 운영자 지정 해지 */
export function ContractsAdmin() {
  const can = useCan();
  const list = useLoad(() => api<ContractRow[]>('/api/admin/contracts'), []);
  const action = useAction();
  const [form, setForm] = useState({ orgId: '', endsOn: plusDays(30), reason: '' });
  const [formOpen, setFormOpen] = useState(false);
  const page = usePage(list.data);
  const canTerminate = can('admin.orgs.termination');
  return (
    <>
      <ErrorNote error={action.error} />
      {formOpen && canTerminate && (
        <section className="card">
          <header className="card-head">
            <h2>해지 지정(약관 위반 등, 전체 관리자)</h2>
          </header>
          <div className="form grid-2">
            <label>
              사업체 ID
              <input value={form.orgId} onChange={(e) => setForm({ ...form, orgId: e.target.value.trim() })} />
            </label>
            <label>
              계약 종료일
              <input type="date" min={today()} value={form.endsOn} onChange={(e) => setForm({ ...form, endsOn: e.target.value })} />
            </label>
            <label>
              사유 <small>경영자에게 알림으로 보입니다</small>
              <input value={form.reason} maxLength={1000} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </label>
          </div>
          <div className="row-actions">
            <button
              className="btn btn-sm btn-danger"
              disabled={action.busy || !form.orgId || !form.reason.trim()}
              onClick={() =>
                void action.run(async () => {
                  await api(`/api/admin/organizations/${form.orgId}/termination`, { method: 'POST', body: { endsOn: form.endsOn, reason: form.reason } });
                  setFormOpen(false);
                  setForm({ orgId: '', endsOn: plusDays(30), reason: '' });
                  await list.reload();
                })
              }
            >
              해지 지정
            </button>
            <button className="btn btn-sm" onClick={() => setFormOpen(false)}>
              닫기
            </button>
          </div>
        </section>
      )}
      <ListWorkspace
        title="이용계약 해지 현황"
        aside="경영자 신청·운영자 지정 해지. 종료일 다음 날 사업체 종료, 파기 예정일에 사진·첨부 파일 삭제(매일 정기 작업)"
        actions={
          canTerminate && !formOpen ? (
            <button className="btn btn-sm" onClick={() => setFormOpen(true)}>
              해지 지정
            </button>
          ) : undefined
        }
        {...listState(list)}
        isEmpty={!list.data?.length}
        emptyMessage="해지 신청·지정이 없습니다."
        pagination={page.pagination}
      >
        <DataTable
          caption="이용계약 해지"
          rows={page.rows}
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'name',
              header: '사업체',
              sort: (r) => r.name,
              cell: (r) => (
                <>
                  {r.name}
                  {r.reason && <div className="small muted">{r.reason}</div>}
                </>
              ),
            },
            { key: 'by', header: '구분', className: 'small', cell: (r) => (r.byOperator ? '운영자 지정' : '경영자 신청') },
            { key: 'status', header: '상태', cell: (r) => (r.status === 'closed' ? <Badge>종료됨</Badge> : <Badge tone="warn">진행 중</Badge>) },
            { key: 'ends', header: '종료일', className: 'small', sort: (r) => r.endsOn, cell: (r) => r.endsOn },
            { key: 'purge', header: '파기 예정', className: 'small', sort: (r) => r.purgeOn ?? '', cell: (r) => `${r.purgeOn ?? '—'}${r.filesPurgedAt ? ' (완료)' : ''}` },
          ]}
          menu={(r) => ({
            name: r.name,
            actions: [],
            inline: {
              label: '철회',
              hidden: !canTerminate || r.status === 'closed',
              onClick: () => action.run(async () => (await api(`/api/admin/organizations/${r.id}/termination/cancel`, { method: 'POST' }), await list.reload())),
            },
          })}
        />
      </ListWorkspace>
    </>
  );
}

const fields: [string, string][] = [
  ['companyName', '상호'],
  ['representative', '대표자'],
  ['bizNo', '사업자등록번호'],
  ['mailOrderNo', '통신판매업 신고번호'],
  ['address', '주소'],
  ['phone', '고객센터 전화'],
  ['fax', '팩스(선택)'],
  ['email', '고객센터 이메일'],
  ['privacyOfficer', '개인정보 보호책임자'],
  ['hosting', '호스팅 제공자'],
  ['supportHours', '고객센터 운영시간'],
];
/** 공개 체험 계정(하단에는 보이지 않음). 보호가 켜져 있고 Demo 로 지정된 계정의 맞는 비밀번호일 때만 로그인 화면 버튼에 쓰인다 */
const demoFields: [string, string][] = [
  ['demoLoginEmail', '공개 체험 계정 이메일'],
  ['demoLoginPassword', '공개 체험 계정 비밀번호'],
];

const readinessLabel: Record<PgReadinessKey, string> = {
  'profile.companyName': '상호',
  'profile.representative': '대표자',
  'profile.bizNo': '사업자등록번호',
  'profile.mailOrderNo': '통신판매업 신고번호',
  'profile.address': '사업장 주소',
  'profile.phone': '고객센터 전화',
  'profile.email': '고객센터 이메일',
  'profile.privacyOfficer': '개인정보 보호책임자',
  'profile.supportHours': '고객센터 운영시간',
  'policy.terms': '이용약관 시행 중(전체 회원)',
  'policy.privacy': '개인정보처리방침 시행 중(전체 회원)',
  'policy.refund': '해지·환불 정책 시행 중(전체 회원)',
  price: '월 이용료 설정(구독 관리)',
  toss: '토스 결제 키 설정(배포 환경)',
};

/** PG(토스페이먼츠) 가맹 심사 전에 공개 화면에 있어야 할 것 */
function PgReadiness({ version }: { version: number }) {
  const data = useLoad(() => api<{ items: { key: PgReadinessKey; ok: boolean }[]; ready: boolean }>('/api/admin/pg-readiness'), [version]);
  const v = data.data;
  return (
    <Section title="PG 신청 전 점검" aside={v && <Badge tone={v.ready ? 'ok' : 'warn'}>{v.ready ? '준비됨' : '빠진 항목 있음'}</Badge>}>
      <p className="lead">
        결제대행사 심사는 공개 화면(하단 사업자 정보·이용요금·해지·환불 정책·고객센터)을 봅니다. 빠진 항목을 채운 뒤 신청하세요.{' '}
        <a href="/pricing" target="_blank" rel="noopener">
          이용요금 화면
        </a>
      </p>
      <ErrorNote error={data.error} loads={[data]} />
      {v && (
        <ul className="readiness">
          {v.items.map((i) => (
            <li key={i.key}>
              <Badge tone={i.ok ? 'ok' : 'bad'}>{i.ok ? '됨' : '없음'}</Badge> {readinessLabel[i.key]}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function LegalProfileForm({ onSaved }: { onSaved: () => void }) {
  const data = useLoad(() => api<Record<string, string>>('/api/admin/legal-profile'), []);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const action = useAction();
  useEffect(() => {
    if (data.data) setForm(data.data);
  }, [data.data]);
  return (
    <Section title="하단 사업자 정보">
      <p className="lead">공개 화면 하단에 보입니다. 비운 항목은 표시하지 않습니다.</p>
      <div className="form grid-2">
        {fields.map(([k, label]) => (
          <label key={k}>
            {label}
            <input value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <p className="small muted">
        공개 체험 계정: 대표자가 공개를 승인한 공용 체험(Demo) 계정만 적습니다. 적은 값은 누구나 보는 로그인 화면의 ‘공용 체험 계정으로 둘러보기’ 단추에 쓰입니다. 보호가 켜져 있고 그 계정이 Demo 로 지정되어 있으며 비밀번호가 맞을 때만 단추가 보이고, 하단 사업자 정보에는 나오지 않습니다.
      </p>
      <div className="form grid-2">
        {demoFields.map(([k, label]) => (
          <label key={k}>
            {label}
            <input value={form[k] ?? ''} autoComplete="off" onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <ErrorNote error={data.error ?? action.error} loads={[data]} />
      <div className="row-actions">
        <button
          className="btn btn-primary"
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              await api('/api/admin/legal-profile', { method: 'POST', body: form });
              setSaved(true);
              onSaved();
            })
          }
        >
          저장
        </button>
        {saved && <span className="small muted">저장했습니다.</span>}
      </div>
    </Section>
  );
}
