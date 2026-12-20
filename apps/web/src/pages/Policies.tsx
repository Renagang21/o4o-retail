import {
  legalRetention,
  MIN_SIGNUP_AGE,
  policyAudienceLabel,
  policyChangeTypeLabel,
  policyKindLabel,
  policyPhaseLabel,
  policyResponseStateLabel,
  type PolicyAudience,
  type PolicyResponseState,
} from '@o4o-retail/shared';
import { Fragment, useEffect, useState } from 'react';
import { MainHomeLink } from '../brand';
import { serviceName, subscriptionOffered } from '../site';
import { api, can, authClient, downloadFile, policyApi, policyHref, type Me, type MembershipView, type PolicyBrief } from '../api';
import { Badge, DataTable, ErrorNote, ListWorkspace, Section, formatDate, listState, useAction, useLoad, usePage, confirmDialog } from '../ui';

/*
 * 회원 쪽 약관 화면: 개정 안내 띠(막지 않음), 내 약관 동의 내역, 사업 참여 약관 동의, 이용계약 해지.
 */

const stateTone: Record<PolicyResponseState, 'ok' | 'warn' | 'bad' | 'neutral'> = { accepted: 'ok', deemed: 'ok', rejected: 'bad', none: 'neutral' };

const respond = (documentId: string, decision: 'accepted' | 'rejected') =>
  api<{ nextAction?: string }>('/api/me/policy-responses', { method: 'POST', body: { documentId, decision } });

/** 약관 개정 안내 띠. 작업은 그대로 할 수 있고, 동의·거절하면 사라진다 */
export function PolicyChangeBanner({ changes, onDone }: { changes: Me['policyChanges']; onDone: () => Promise<void> }) {
  const action = useAction();
  const [note, setNote] = useState<string | null>(null);
  if (!changes.length && !note) return null;
  return (
    <div className="policy-banner" role="status">
      {changes.map((c) => (
        <div key={c.id} className="policy-banner-item">
          <div>
            <strong>
              {policyKindLabel[c.kind]}
              {c.audience !== 'all' && `(${policyAudienceLabel[c.audience]})`} 개정 안내
            </strong>{' '}
            <Badge tone={c.changeType === 'major' ? 'warn' : 'neutral'}>{policyChangeTypeLabel[c.changeType]}</Badge>
            <div className="small">
              {c.effectiveDate} 시행 · 사유: {c.changeReason}
              {c.phase === 'scheduled' ? ' · 시행일까지 거절하지 않으면 동의한 것으로 봅니다.' : ' · 시행되었습니다.'}
            </div>
          </div>
          <div className="row-actions">
            <a className="btn btn-sm" href={policyHref(c, 'compare=1')} target="_blank" rel="noopener">
              바뀐 내용 보기
            </a>
            <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => void action.run(async () => (await respond(c.id, 'accepted'), await onDone()))}>
              동의
            </button>
            <button
              className="btn btn-sm"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  if (!(await confirmDialog('개정 약관에 동의하지 않습니까? 거절해도 지금 바로 이용이 막히지는 않으며, 이용계약 해지를 신청할 수 있습니다.'))) return;
                  const r = await respond(c.id, 'rejected');
                  setNote(r.nextAction ?? null);
                  await onDone();
                })
              }
            >
              거절
            </button>
          </div>
        </div>
      ))}
      {note && (
        <div className="small">
          {note}{' '}
          <button className="link" onClick={() => setNote(null)}>
            닫기
          </button>
        </div>
      )}
      <ErrorNote error={action.error} />
    </div>
  );
}

type Applied = PolicyBrief & { state: PolicyResponseState; respondedAt: string | null; method: string | null; noticedAt: string | null };

const methodLabel: Record<string, string> = { signup: '가입', notice: '개정 안내', participation: '사업 참여 신청' };

/** 내 계정: 적용 약관과 동의·거절 기록 */
export function MyPolicies() {
  const data = useLoad(() => api<{ applied: Applied[] }>('/api/me/policies'), []);
  const action = useAction();
  const page = usePage(data.data?.applied);
  const answer = (d: Applied, decision: 'accepted' | 'rejected') => action.run(async () => (await respond(d.id, decision), await data.reload()));
  const open = (d: Applied) => (d.phase === 'scheduled' || d.phase === 'current') && d.changeType !== 'initial';
  return (
    <ListWorkspace
      title="약관 동의 내역"
      aside="나에게 적용되는 약관과 판별 동의·거절 기록입니다. 이전 판도 원문을 보고 내려받을 수 있습니다."
      {...listState(data)}
      isEmpty={!data.data?.applied.length}
      emptyMessage="게시된 약관이 없습니다."
      pagination={page.pagination}
    >
      <ErrorNote error={action.error} />
      <DataTable
        caption="약관 동의 내역"
        rows={page.rows}
        rowKey={(d) => d.id}
        columns={[
          {
            key: 'doc',
            header: '약관',
            cell: (d) => (
              <>
                {policyKindLabel[d.kind]}
                {d.audience !== 'all' && ` · ${policyAudienceLabel[d.audience]}`} 제{d.version}판 <Badge>{policyPhaseLabel[d.phase]}</Badge>
              </>
            ),
          },
          { key: 'period', header: '적용 기간', className: 'small', sort: (d) => d.effectiveDate, cell: (d) => `${d.effectiveDate} ~ ${d.effectiveTo ?? ''}` },
          { key: 'state', header: '내 응답', cell: (d) => <Badge tone={stateTone[d.state]}>{policyResponseStateLabel[d.state]}</Badge> },
          {
            key: 'at',
            header: '응답일',
            sort: (d) => d.respondedAt ?? '',
            className: 'muted small',
            cell: (d) => (d.respondedAt ? `${formatDate(d.respondedAt)} · ${methodLabel[d.method ?? ''] ?? ''}` : ''),
          },
        ]}
        menu={(d) => ({
          name: `${policyKindLabel[d.kind]} 제${d.version}판`,
          inline: { label: '동의', hidden: !open(d) || d.state === 'accepted', onClick: () => answer(d, 'accepted') },
          actions: [
            { label: '보기', onClick: () => window.open(policyHref(d), '_blank', 'noopener') },
            { label: '내려받기', onClick: () => window.location.assign(policyApi(d, '/download')) },
            { label: '거절', hidden: !open(d) || d.state === 'rejected', onClick: () => answer(d, 'rejected') },
          ],
        })}
      />
    </ListWorkspace>
  );
}

type FullDoc = PolicyBrief & { content: string };

/** 사업 참여 신청·크리에이터 등록 때 보여 주는 참여 약관과 동의 체크. 게시된 약관이 없으면 아무것도 보이지 않는다 */
export function ParticipationConsent({ audience, onChange }: { audience: PolicyAudience; onChange: (v: { ids: string[]; ok: boolean }) => void }) {
  const docs = useLoad(() => api<FullDoc[]>(`/api/public/participation-policies/${audience}`), [audience]);
  const [agree, setAgree] = useState(false);
  const list = docs.data ?? [];
  useEffect(() => {
    setAgree(false);
  }, [audience]);
  useEffect(() => {
    onChange({ ids: list.map((d) => d.id), ok: docs.data !== null && (list.length === 0 || agree) });
  }, [docs.data, docs.loading, agree]);
  if (!list.length) return <ErrorNote error={docs.error} loads={[docs]} />;
  return (
    <div className="notice">
      <strong>{policyAudienceLabel[audience]} 사업 참여 약관</strong>
      {list.map((d) => (
        <details key={d.id}>
          <summary className="small">
            {d.title} 제{d.version}판 · {d.phase === 'scheduled' ? `${d.effectiveDate} 시행 예정` : `${d.effectiveDate} 시행`}
          </summary>
          <div className="pre small policy-scroll">{d.content}</div>
        </details>
      ))}
      <label className="check">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> 위 사업 참여 약관을 확인했고 동의합니다.
      </label>
    </div>
  );
}

interface ContractView {
  status: string;
  termination: { requestedAt: string | null; reason: string | null; byOperator: boolean; endsOn: string; purgeOn: string | null } | null;
  subscription: { status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  earliestEndOn: string;
  returnDays: number;
  purgeDays: number;
  exports: { label: string; path: string }[];
  retention: typeof legalRetention;
}

/** 작업공간 ‘계약·해지’: 구독 해지와 계약 해지의 차이, 자료 반환·파기 안내, 해지 신청·철회 */
export function Contract({ m }: { m: MembershipView }) {
  const data = useLoad(() => api<ContractView>('/api/org/contract', { org: m.orgId }), [m.orgId]);
  const action = useAction();
  const [reason, setReason] = useState('');
  const [ack, setAck] = useState(false);
  const v = data.data;
  const isOwner = can(m, 'contract.manage');
  // 구독 상품이 없는 서비스(retailtok)와 공급자·협업체에는 자동결제 안내를 보이지 않는다
  const paid = subscriptionOffered() && m.kind === 'store';
  if (!v) return <ErrorNote error={data.error} loads={[data]} />;
  const t = v.termination;
  return (
    <div className="stack">
      <ErrorNote error={action.error} />
      <Section title="이용계약" aside={t ? <Badge tone="warn">해지 예정 · {t.endsOn} 종료</Badge> : <Badge tone="ok">이용 중</Badge>}>
        <div className={paid ? 'grid-2 contract-compare' : 'contract-compare'}>
          {paid && (
            <div className="notice">
              <strong>구독 해지 (‘구독·결제’)</strong>
              <span className="small">다음 자동결제만 멈춥니다. 사업체·자료·구성원은 그대로이고, 카드를 다시 등록하면 이어서 씁니다.</span>
            </div>
          )}
          <div className="notice">
            <strong>이용계약 해지 (이 화면)</strong>
            <span className="small">
              {serviceName()} 이용을 끝냅니다. 신청일부터 최소 {v.returnDays}일{paid ? '(이미 결제한 이용기간이 더 길면 그 마지막 날)' : ''}까지 그대로 쓰며 자료를 내려받을 수 있고, 다음 날 사업체가 종료됩니다.
              종료일 {v.purgeDays}일 뒤 사진·첨부 파일을 파기합니다.
            </span>
          </div>
        </div>
        {t && (
          <dl className="facts">
            <dt>계약 종료일</dt>
            <dd>{t.endsOn} (이날까지 이용·자료 내려받기)</dd>
            <dt>파일 파기 예정일</dt>
            <dd>{t.purgeOn}</dd>
            <dt>신청</dt>
            <dd>
              {t.requestedAt ? formatDate(t.requestedAt) : ''} {t.byOperator ? '· 운영자 지정' : ''} {t.reason ? `· ${t.reason}` : ''}
            </dd>
          </dl>
        )}
      </Section>
      <Section title="자료 내려받기 (자료 반환)">
        <p>
          <a className="btn btn-primary btn-sm" href={`/api/org/data-bundle?org=${encodeURIComponent(m.orgId)}`} download={`o4o-자료-${new Date().toISOString().slice(0, 10)}.zip`}>
            자료 모두 한 번에 받기(ZIP)
          </a>{' '}
          <span className="small muted">아래 CSV 전부와 사진·이미지 원본을 묶습니다. 자료가 많으면 시간이 걸립니다.</span>
        </p>
        {v.exports.length ? (
          <div className="actions-left">
            {v.exports.map((e) => (
              <button key={e.path} className="btn btn-sm" disabled={action.busy} onClick={() => void action.run(() => downloadFile(e.path, m.orgId, e.path.split('/').slice(-2, -1)[0] + '.csv'))}>
                {e.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">내려받을 자료 목록은 고객센터로 요청해 주세요. 계약 종료일 전까지 전달합니다.</p>
        )}
        <p className="small muted">ZIP 을 받지 못하면(자료가 아주 많을 때 등) 계약 종료일 전에 고객센터로 요청해 주세요.</p>
      </Section>
      <Section title="종료 뒤 보관·파기">
        <p className="small">사진·첨부 파일은 파기 예정일에 지웁니다. 다음 기록은 법령에 따라 정해진 기간 보관한 뒤 파기합니다.</p>
        <dl className="kv small">
          {v.retention.map((r) => (
            <Fragment key={r.item}>
              <dt>{r.item}</dt>
              <dd>
                {r.period} <span className="muted">· {r.basis}</span>
              </dd>
            </Fragment>
          ))}
        </dl>
      </Section>
      {isOwner ? (
        t ? (
          !t.byOperator && (
            <div className="actions-left">
              <button className="btn" disabled={action.busy} onClick={() => void action.run(async () => (await api('/api/org/contract/termination/cancel', { method: 'POST', org: m.orgId }), await data.reload()))}>
                해지 신청 철회
              </button>
              {paid && <span className="small muted">철회해도 멈춘 자동결제는 ‘구독·결제’에서 다시 켜야 합니다.</span>}
            </div>
          )
        ) : (
          <Section title="이용계약 해지 신청">
            <p className="small">
              지금 신청하면 계약 종료일은 <strong>{v.earliestEndOn}</strong> 입니다.{paid ? ' 매장은 자동결제도 함께 멈춥니다.' : ''} 종료일 전까지 철회할 수 있습니다.
            </p>
            <p className="small muted">
              이용계약 해지는 사업체 전체의 이용을 끝내는 일입니다. 내 계정만 없애려면 ‘내 계정 → 회원 탈퇴’를, 한 협업체 회원만 그만두려면 ‘협업체’ 화면의 탈퇴를 쓰세요.
            </p>
            <label>
              해지 사유(선택)
              <input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />
            </label>
            <label className="check">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> 종료일까지 자료를 내려받아야 하고, 종료 뒤 파일이 파기된다는 안내를 확인했습니다.
            </label>
            <div className="actions-left">
              <button
                className="btn btn-danger"
                disabled={action.busy || !ack}
                onClick={() =>
                  void action.run(async () => {
                    if (!(await confirmDialog(`${v.earliestEndOn}에 이용계약이 끝납니다. 해지를 신청할까요?`))) return;
                    await api('/api/org/contract/termination', { method: 'POST', org: m.orgId, body: { reason, acknowledged: true } });
                    await data.reload();
                  })
                }
              >
                해지 신청
              </button>
            </div>
          </Section>
        )
      ) : (
        <p className="muted">이용계약 해지는 경영자만 신청할 수 있습니다.</p>
      )}
    </div>
  );
}

/** 작업공간 전에 막을지: 처음 받는 약관 동의가 남았거나 만 14세 이상 확인을 하지 않았다 */
export const needsPolicyGate = (me: Pick<Me, 'pendingPolicies' | 'ageConfirmRequired'> | null | undefined) =>
  !!me && (me.pendingPolicies.length > 0 || !!me.ageConfirmRequired);

/**
 * 처음 이용하는 회원(동의 기록이 없는 회원)만 작업공간 전에 동의를 받는다. 약관 개정은 막지 않고 안내 띠로 알린다.
 * 소셜 가입처럼 가입 화면을 거치지 않았거나 이 확인 전 가입한 회원은 만 14세 이상 확인도 여기서 받는다.
 */
export function PolicyGate({ pending, ageRequired, onDone }: { pending: Me['pendingPolicies']; ageRequired?: boolean; onDone: () => Promise<void> }) {
  const [agreed, setAgreed] = useState(false);
  const [ageOk, setAgeOk] = useState(!ageRequired);
  const [error, setError] = useState<unknown>(null);
  return (
    <div className="auth">
      <div className="auth-panel">
        <MainHomeLink />
        <h1>{pending.length ? '약관 동의' : '나이 확인'}</h1>
        <p className="auth-sub">{serviceName()} 을 이용하려면 아래 내용을 확인해 주세요.</p>
        {pending.length > 0 && (
          <ul>
            {pending.map((p) => (
              <li key={p.id}>
                <a href={policyHref(p)} target="_blank" rel="noopener">
                  {policyKindLabel[p.kind]} 제{p.version}판
                </a>{' '}
                <small className="muted">{p.phase === 'scheduled' ? `${p.effectiveDate} 시행 예정` : `시행 ${p.effectiveDate}`}</small>
              </li>
            ))}
          </ul>
        )}
        {ageRequired && (
          <label className="check">
            <input type="checkbox" checked={ageOk} onChange={(e) => setAgeOk(e.target.checked)} />
            [필수] 만 {MIN_SIGNUP_AGE}세 이상입니다. (만 {MIN_SIGNUP_AGE}세 미만은 이용할 수 없습니다)
          </label>
        )}
        {pending.length > 0 && (
          <label className="check">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            [필수] 위 약관을 확인했고 동의합니다
          </label>
        )}
        <p className="small muted">
          개인정보 처리에 관한 내용은{' '}
          <a href="/privacy" target="_blank" rel="noopener">
            개인정보처리방침
          </a>
          에서 확인할 수 있습니다.
        </p>
        <ErrorNote error={error} />
        <button
          className="btn btn-primary"
          disabled={!ageOk || (pending.length > 0 && !agreed)}
          onClick={async () => {
            try {
              await api('/api/me/policy-acceptances', {
                method: 'POST',
                body: { documentIds: pending.map((p) => p.id), ...(ageRequired ? { ageConfirmed: true } : {}) },
              });
              await onDone();
            } catch (e) {
              setError(e);
            }
          }}
        >
          동의하고 계속
        </button>
        <button className="link" onClick={() => void authClient.signOut().then(() => (window.location.href = '/'))}>
          동의하지 않고 로그아웃
        </button>
      </div>
    </div>
  );
}
