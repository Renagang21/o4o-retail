import {
  coopFeatureKeys,
  coopFeatureLabel,
  coopIndustries,
  coopIndustryLabel,
  defaultCoopFeatures,
  koreanRegions,
  type CoopFeatures,
  type CoopIndustry,
  type CooperativeMembershipStatus,
  type KoreanRegion,
} from '@o4o-retail/shared';
import { useState } from 'react';
import { api, type MembershipView } from '../api';
import { publicOrigin } from '../site';
import { CoopPicker, type CoopCard } from './CoopSupply';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad, confirmDialog } from '../ui';

const statusView: Record<CooperativeMembershipStatus, [string, 'ok' | 'warn' | 'bad' | 'neutral']> = {
  applied: ['결정 대기', 'warn'],
  approved: ['참여 중', 'ok'],
  rejected: ['거절', 'bad'],
  left: ['탈퇴', 'neutral'],
  removed: ['제명', 'bad'],
};

interface MyCoop {
  cooperativeOrgId: string;
  name: string;
  status: CooperativeMembershipStatus;
  agreedVersion: number | null;
  currentVersion: number | null;
}
interface CoopDetail {
  id: string;
  name: string;
  slug: string;
  intro: string;
  industry: CoopIndustry;
  region: string;
  contact: string;
  eligibility: string;
  policyText: string;
  version: number;
  features: CoopFeatures;
}

/** 매장: 여러 협동조합에 참여할 수 있다. 찾기 → 소개·가입기준 읽기 → 동의하고 신청(경영자만). */
export function StoreCooperatives({ m }: { m: MembershipView }) {
  const mine = useLoad(() => api<MyCoop[]>('/api/org/cooperatives', { org: m.orgId }), [m.orgId]);
  const [picked, setPicked] = useState<Map<string, CoopCard>>(new Map());
  const [detail, setDetail] = useState<CoopDetail | null>(null);
  const [answer, setAnswer] = useState('');
  const [agreed, setAgreed] = useState(false);
  const action = useAction();
  const joined = new Map(mine.data?.filter((c) => c.status === 'applied' || c.status === 'approved').map((c) => [c.cooperativeOrgId, c]));
  const openDetail = (id: string) =>
    action.run(async () => {
      setDetail(await api<CoopDetail>(`/api/coop-directory/${id}`));
      setAgreed(false);
      setAnswer('');
    });
  const apply = () =>
    action.run(async () => {
      await api('/api/org/cooperatives', { method: 'POST', org: m.orgId, body: { cooperativeOrgId: detail!.id, agreedVersion: detail!.version, answer } });
      setDetail(null);
      setPicked(new Map());
      await mine.reload();
    });

  return (
    <div className="stack">
      <Section title="참여 협동조합">
        {mine.data?.length === 0 && <Empty>참여 중인 협동조합이 없습니다.</Empty>}
        <ul className="plain">
          {mine.data?.map((c) => (
            <li key={c.cooperativeOrgId}>
              {c.name} <Badge tone={statusView[c.status][1]}>{statusView[c.status][0]}</Badge>
              {c.status === 'applied' && c.currentVersion != null && c.agreedVersion !== c.currentVersion && (
                <>
                  <Badge tone="warn">가입기준 변경 — 다시 동의 필요</Badge>
                  {m.role === 'owner' && (
                    <button className="link" onClick={() => openDetail(c.cooperativeOrgId)}>
                      새 기준 읽고 동의
                    </button>
                  )}
                </>
              )}
              {m.role === 'owner' && (c.status === 'approved' || c.status === 'applied') && (
                <button
                  className="btn btn-sm"
                  disabled={action.busy}
                  onClick={() =>
                    action.run(async () => {
                      const word = c.status === 'approved' ? '탈퇴' : '신청 철회';
                      if (!(await confirmDialog(`${c.name} 협동조합 ${word}할까요? 매장 자료와 Retail 이용은 그대로입니다. 다시 참여하려면 새로 신청합니다.`))) return;
                      await api(`/api/org/cooperatives/${c.cooperativeOrgId}/leave`, { method: 'POST', org: m.orgId });
                      await mine.reload();
                    })
                  }
                >
                  {c.status === 'approved' ? '탈퇴' : '신청 철회'}
                </button>
              )}
            </li>
          ))}
        </ul>
        <ErrorNote error={mine.error ?? (m.role === 'owner' ? null : action.error)} loads={[mine]} />
      </Section>
      <StoreCoopNotices m={m} />
      {m.role === 'owner' && (
        <Section title="협동조합 찾기·참여 신청">
          <p className="muted">가입 기준과 회비는 각 협동조합이 정하고, 회비는 O4O 밖에서 조합에 냅니다. 매장과 Retail 이용은 하나로 유지됩니다.</p>
          {detail ? (
            <div className="card stack-sm">
              <h3>
                {detail.name} <span className="muted small">{coopIndustryLabel[detail.industry]} · {detail.region}</span>
              </h3>
              {detail.intro && <p className="pre">{detail.intro}</p>}
              {detail.contact && <p className="small muted">연락: {detail.contact}</p>}
              <h4>가입기준 ({detail.version}판)</h4>
              <p className="pre">{detail.eligibility || '별도 기준 없음'}</p>
              <h4>운영 규칙</h4>
              <p className="pre">{detail.policyText || '별도 규칙 없음'}</p>
              <p className="small muted">제공 기능: {coopFeatureKeys.filter((k) => detail.features[k]).map((k) => coopFeatureLabel[k]).join(', ')}</p>
              <textarea rows={3} maxLength={2000} placeholder="조합에 전할 말(가입 사유 등, 선택)" value={answer} onChange={(e) => setAnswer(e.target.value)} aria-label="가입 신청 답변" />
              <label className="check">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> 가입기준과 운영 규칙({detail.version}판)을 읽고 동의합니다
              </label>
              <div className="form-inline">
                <button className="btn" onClick={() => setDetail(null)}>
                  닫기
                </button>
                <button className="btn btn-primary" disabled={action.busy || !agreed} onClick={apply}>
                  {joined.has(detail.id) ? '새 기준에 동의' : '동의하고 신청'}
                </button>
              </div>
            </div>
          ) : (
            <CoopPicker
              m={m}
              endpoint="/api/coop-directory"
              selected={picked}
              onChange={(next) => {
                const added = [...next.keys()].find((k) => !picked.has(k));
                setPicked(new Map());
                if (added) void openDetail(added);
              }}
              disabledReason={(c) => (joined.get(c.id)?.status === 'approved' ? '참여 중' : joined.has(c.id) ? '신청함' : null)}
            />
          )}
          <ErrorNote error={action.error} />
        </Section>
      )}
    </div>
  );
}

const blankProfile = {
  slug: '',
  intro: '',
  industry: 'food' as CoopIndustry,
  region: '서울' as KoreanRegion,
  contact: '',
  eligibility: '',
  policyText: '',
  features: defaultCoopFeatures,
  published: false,
};

/** 협동조합 운영진: 소개·업종·지역·가입기준·운영 규칙·제공 기능·공개 */
export function CoopProfile({ m }: { m: MembershipView }) {
  const loaded = useLoad(
    () => api<{ name: string; profile: (typeof blankProfile & { version: number; slug: string }) | null }>('/api/org/coop-profile', { org: m.orgId }),
    [m.orgId],
  );
  const [form, setForm] = useState<typeof blankProfile | null>(null);
  const action = useAction();
  const current = loaded.data?.profile ?? null;
  const v = form ?? (current ? { ...blankProfile, ...current } : blankProfile);
  const set = (patch: Partial<typeof blankProfile>) => setForm({ ...v, ...patch });
  const rulesChanged = current && (v.eligibility !== current.eligibility || v.policyText !== current.policyText);
  return (
    <Section title="조합 소개" aside={current && <span className="muted">가입기준 {current.version}판</span>}>
      <ErrorNote error={action.error ?? loaded.error} loads={[loaded]} />
      <form
        className="stack-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          if (rulesChanged && !(await confirmDialog('가입기준·운영 규칙을 바꾸면 새 판이 됩니다. 결정 전 신청 매장은 새 기준에 다시 동의해야 승인됩니다. 저장할까요?'))) return;
          if (
            await action.run(async () => {
              const { slug, ...rest } = v;
              await api('/api/org/coop-profile', { method: 'POST', org: m.orgId, body: current ? rest : { slug, ...rest } });
            })
          ) {
            setForm(null);
            await loaded.reload();
          }
        }}
      >
        <label>
          공개 주소{' '}
          {current ? (
            <code>
              {publicOrigin()}/pub/coop/{current.slug}
            </code>
          ) : (
            <input value={v.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase() })} pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]" placeholder="예: seoul-food-coop" required aria-label="공개 주소" />
          )}
        </label>
        {!current && <p className="muted small">영문 소문자·숫자·하이픈 3~40자. 한 번 정하면 바꿀 수 없습니다.</p>}
        <div className="form-inline">
          <select value={v.industry} onChange={(e) => set({ industry: e.target.value as CoopIndustry })} aria-label="업종">
            {coopIndustries.map((i) => (
              <option key={i} value={i}>
                {coopIndustryLabel[i]}
              </option>
            ))}
          </select>
          <select value={v.region} onChange={(e) => set({ region: e.target.value as KoreanRegion })} aria-label="지역">
            {koreanRegions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <input placeholder="연락처(공개)" value={v.contact} maxLength={200} onChange={(e) => set({ contact: e.target.value })} aria-label="조합 연락처" />
        </div>
        <textarea rows={3} maxLength={2000} placeholder="조합 소개" value={v.intro} onChange={(e) => set({ intro: e.target.value })} aria-label="조합 소개" />
        <textarea rows={3} maxLength={4000} placeholder="가입기준" value={v.eligibility} onChange={(e) => set({ eligibility: e.target.value })} aria-label="가입기준" />
        <textarea rows={4} maxLength={8000} placeholder="운영 규칙(회비 안내 등)" value={v.policyText} onChange={(e) => set({ policyText: e.target.value })} aria-label="운영 규칙" />
        {rulesChanged && <p className="note note-warn small">가입기준·운영 규칙이 바뀌어 저장하면 {current!.version + 1}판이 됩니다.</p>}
        <fieldset className="choice-list">
          <legend>제공 기능</legend>
          {coopFeatureKeys.map((k) => (
            <label key={k} className="check">
              <input type="checkbox" checked={v.features[k]} onChange={(e) => set({ features: { ...v.features, [k]: e.target.checked } })} /> {coopFeatureLabel[k]}
            </label>
          ))}
        </fieldset>
        <label className="check">
          <input type="checkbox" checked={v.published} onChange={(e) => set({ published: e.target.checked })} /> 공개(매장 찾기·공급자 검색·공개 소개 페이지에 보임)
        </label>
        <div>
          <button className="btn btn-primary" disabled={action.busy}>
            저장
          </button>
        </div>
      </form>
    </Section>
  );
}

/** 협동조합 운영자: 자기 협동조합의 참여 신청만 결정한다. */
export function CoopApplications({ m }: { m: MembershipView }) {
  const list = useLoad(
    () =>
      api<{ storeOrgId: string; name: string; status: CooperativeMembershipStatus; appliedAt: string; answer: string | null; agreedVersion: number | null; currentVersion: number | null }[]>(
        '/api/org/cooperative-members',
        { org: m.orgId },
      ),
    [m.orgId],
  );
  const action = useAction();
  const decide = (id: string, d: 'approve' | 'reject' | 'remove', reason?: string) =>
    action.run(async () => {
      await api(`/api/org/cooperative-members/${id}/${d}`, { method: 'POST', org: m.orgId, body: reason ? { reason } : {} });
      await list.reload();
    });
  const remove = (id: string, name: string) => {
    const reason = window.prompt(`${name} 매장을 제명합니다. 매장에 안내할 사유를 적어 주세요(2자 이상).`);
    if (reason && reason.trim().length >= 2) void decide(id, 'remove', reason.trim());
  };

  return (
    <Section title="참여 매장">
      <ErrorNote error={action.error ?? list.error} loads={[list]} />
      {list.data?.length === 0 && <Empty>참여 신청한 매장이 없습니다.</Empty>}
      <table className="table">
        <tbody>
          {list.data?.map((s) => (
            <tr key={s.storeOrgId}>
              <td>
                {s.name}
                {s.answer && <div className="muted small pre">{s.answer}</div>}
              </td>
              <td className="muted">
                {formatDate(s.appliedAt)}
                {s.agreedVersion != null && <div className="small">{s.agreedVersion}판 동의</div>}
                {s.status === 'applied' && s.currentVersion != null && s.agreedVersion !== s.currentVersion && <Badge tone="warn">새 기준 동의 대기</Badge>}
              </td>
              <td>
                <Badge tone={statusView[s.status][1]}>{statusView[s.status][0]}</Badge>
              </td>
              <td className="actions">
                {s.status === 'applied' && (
                  <>
                    <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => decide(s.storeOrgId, 'approve')}>
                      승인
                    </button>
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => decide(s.storeOrgId, 'reject')}>
                      거절
                    </button>
                  </>
                )}
                {s.status === 'approved' && (
                  <button className="btn btn-sm" disabled={action.busy} onClick={() => remove(s.storeOrgId, s.name)}>
                    제명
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

interface StoreNotice {
  id: string;
  cooperativeName: string;
  title: string;
  body: string;
  requiresAck: boolean;
  createdAt: string;
  ackAt: string | null;
}

/** 매장: 참여 중인 협동조합의 공지. 확인이 필요한 공지는 경영자·관리자가 확인 표시 */
function StoreCoopNotices({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<StoreNotice[]>('/api/org/cooperative-notices', { org: m.orgId }), [m.orgId]);
  const action = useAction();
  const canAck = m.role !== 'staff';
  if (!list.data?.length && !list.error) return null;
  return (
    <Section title="협동조합 공지" aside={<span className="muted">{list.data?.filter((n) => n.requiresAck && !n.ackAt).length ?? 0}건 확인 필요</span>}>
      <ErrorNote error={action.error ?? list.error} loads={[list]} />
      <ul className="plain notice-list">
        {list.data?.map((n) => (
          <li key={n.id}>
            <div className="notice-head">
              <strong>{n.title}</strong>
              <span className="muted small">
                {n.cooperativeName} · {formatDate(n.createdAt)}
              </span>
              {n.requiresAck && (n.ackAt ? <Badge tone="ok">확인함</Badge> : <Badge tone="warn">확인 필요</Badge>)}
            </div>
            <p className="pre">{n.body}</p>
            {n.requiresAck && !n.ackAt && canAck && (
              <button
                className="btn btn-sm btn-primary"
                disabled={action.busy}
                onClick={() =>
                  action.run(async () => {
                    await api(`/api/org/cooperative-notices/${n.id}/ack`, { method: 'POST', org: m.orgId });
                    await list.reload();
                  })
                }
              >
                확인했습니다
              </button>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

interface CoopNotice {
  id: string;
  title: string;
  body: string;
  requiresAck: boolean;
  createdAt: string;
  archivedAt: string | null;
  acks: number;
}

/** 협동조합 운영진: 참여 매장에 공지를 보내고 확인 현황을 본다 */
export function CoopNotices({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<{ members: number; notices: CoopNotice[] }>('/api/org/coop-notices', { org: m.orgId }), [m.orgId]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [requiresAck, setRequiresAck] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [acks, setAcks] = useState<{ storeOrgId: string; name: string; ackAt: string | null }[]>([]);
  const action = useAction();

  const showAcks = (id: string) =>
    action.run(async () => {
      setAcks(await api(`/api/org/coop-notices/${id}/acks`, { org: m.orgId }));
      setOpen(id);
    });

  return (
    <div className="stack">
      <Section title="공지 보내기" aside={<span className="muted">참여 매장 {list.data?.members ?? 0}곳</span>}>
        <form
          className="stack-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await action.run(() => api('/api/org/coop-notices', { method: 'POST', org: m.orgId, body: { title, body, requiresAck } }))) {
              setTitle('');
              setBody('');
              setRequiresAck(false);
              await list.reload();
            }
          }}
        >
          <input placeholder="제목" value={title} onChange={(e) => setTitle(e.target.value)} minLength={2} maxLength={120} required aria-label="공지 제목" />
          <textarea placeholder="내용" rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} required aria-label="공지 내용" />
          <label className="check">
            <input type="checkbox" checked={requiresAck} onChange={(e) => setRequiresAck(e.target.checked)} /> 참여 매장의 확인 표시 받기
          </label>
          <div>
            <button className="btn btn-primary" disabled={action.busy}>
              참여 매장에 보내기
            </button>
          </div>
        </form>
      </Section>
      <Section title="보낸 공지">
        <ErrorNote error={action.error ?? list.error} loads={[list]} />
        {list.data?.notices.length === 0 && <Empty>보낸 공지가 없습니다.</Empty>}
        <ul className="plain notice-list">
          {list.data?.notices.map((n) => (
            <li key={n.id} className={n.archivedAt ? 'is-dim' : ''}>
              <div className="notice-head">
                <strong>{n.title}</strong>
                <span className="muted small">{formatDate(n.createdAt)}</span>
                {n.archivedAt && <Badge>내림</Badge>}
                {n.requiresAck && (
                  <button className="link" onClick={() => showAcks(n.id)}>
                    확인 {n.acks}/{list.data?.members ?? 0}
                  </button>
                )}
                {!n.archivedAt && (
                  <button
                    className="link"
                    disabled={action.busy}
                    onClick={() =>
                      action.run(async () => {
                        await api(`/api/org/coop-notices/${n.id}/archive`, { method: 'POST', org: m.orgId });
                        await list.reload();
                      })
                    }
                  >
                    내리기
                  </button>
                )}
              </div>
              <p className="pre">{n.body}</p>
              {open === n.id && (
                <ul className="plain small">
                  {acks.map((a) => (
                    <li key={a.storeOrgId}>
                      {a.name} — {a.ackAt ? <Badge tone="ok">{formatDate(a.ackAt)} 확인</Badge> : <Badge tone="warn">미확인</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
