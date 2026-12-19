import {
  coopFeatureKeys,
  coopFeatureLabel,
  coopIndustries,
  coopIndustryLabel,
  defaultCoopFeatures,
  koreanRegions,
  collabTypeLabel,
  collabTypes,
  type CollabType,
  type CoopFeatures,
  type CoopIndustry,
  type CooperativeMembershipStatus,
  type KoreanRegion,
} from '@o4o-retail/shared';
import { useState } from 'react';
import { api, can, type MembershipView } from '../api';
import { publicOrigin, serviceName } from '../site';
import { CoopPicker } from './CoopSupply';
import { Badge, DataTable, Empty, ErrorNote, ListWorkspace, Section, formatDate, listState, useAction, useLoad, usePage, confirmDialog, promptDialog } from '../ui';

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
      await mine.reload();
    });

  return (
    <div className="stack">
      <ListWorkspace
        title="참여 협업체"
        {...listState(mine)}
        isEmpty={!mine.data?.length}
        emptyMessage="참여 중인 협업체가 없습니다."
      >
        <DataTable
          caption="참여 협업체"
          rows={mine.data ?? []}
          rowKey={(c) => c.cooperativeOrgId}
          columns={[
            {
              key: 'name',
              header: '협업체',
              cell: (c) => (
                <>
                  {c.name}
                  {c.status === 'applied' && c.currentVersion != null && c.agreedVersion !== c.currentVersion && (
                    <div>
                      <Badge tone="warn">가입기준 변경 — 다시 동의 필요</Badge>
                    </div>
                  )}
                </>
              ),
            },
            { key: 'status', header: '상태', cell: (c) => <Badge tone={statusView[c.status][1]}>{statusView[c.status][0]}</Badge> },
          ]}
          menu={(c) => {
            const mayApply = can(m, 'cooperatives.apply');
            const word = c.status === 'approved' ? '탈퇴' : '신청 철회';
            return {
              name: c.name,
              inline: {
                label: '새 기준 읽고 동의',
                hidden: !mayApply || !(c.status === 'applied' && c.currentVersion != null && c.agreedVersion !== c.currentVersion),
                onClick: () => openDetail(c.cooperativeOrgId),
              },
              actions: [
                {
                  label: word,
                  danger: true,
                  hidden: !mayApply || !(c.status === 'approved' || c.status === 'applied'),
                  confirm: `${c.name} 협업체에서 ${word}할까요? 이 협업체 회원만 그만둡니다. 매장 계정·자료·Retail 이용과 다른 협업체 참여는 그대로이고, 이 협업체 전용 공급 조건·공유 자료는 더 쓸 수 없습니다. 다시 참여하려면 새로 신청합니다.`,
                  onClick: () =>
                    action.run(async () => {
                      await api(`/api/org/cooperatives/${c.cooperativeOrgId}/leave`, { method: 'POST', org: m.orgId });
                      await mine.reload();
                    }),
                },
              ],
            };
          }}
        />
      </ListWorkspace>
      <StoreCoopNotices m={m} />
      {can(m, 'cooperatives.apply') && (
        <Section title="협업체 찾기·참여 신청">
          <p className="muted">가입 기준과 회비는 각 협업체가 정하고, 회비는 {serviceName()} 밖에서 협업체에 냅니다. 매장과 Retail 이용은 하나로 유지됩니다.</p>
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
              selected={new Map()}
              onChange={() => undefined}
              onOpen={(c) => void openDetail(c.id)}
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
  collabType: 'cooperative' as CollabType,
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
            // 끈 제공 기능(공지·자료)의 메뉴를 바로 숨긴다
            window.dispatchEvent(new Event('o4o:me'));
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
          <select value={v.collabType} onChange={(e) => set({ collabType: e.target.value as CollabType })} aria-label="협업체 유형">
            {collabTypes.map((c) => (
              <option key={c} value={c}>
                {collabTypeLabel[c]}
              </option>
            ))}
          </select>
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
          <p className="small muted">끄면 참여 매장 화면과 이 협업체 메뉴에서 숨깁니다. 이미 올린 공지·자료는 지우지 않습니다. 공급 조건을 끄면 새 제안만 받지 않고, 이미 승인한 조건은 끝날 때까지 유지됩니다.</p>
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
  const remove = async (id: string, name: string) => {
    const reason = await promptDialog(`${name} 매장을 제명합니다. 사유는 매장에 안내됩니다.`, { label: '제명 사유', required: true, multiline: true, confirmLabel: '제명', danger: true });
    if (reason !== null) await decide(id, 'remove', reason);
  };

  const page = usePage(list.data);
  return (
    <ListWorkspace
      title="참여 매장"
      {...listState(list)}
      isEmpty={!list.data?.length}
      emptyMessage="참여 신청한 매장이 없습니다."
      pagination={page.pagination}
    >
      <ErrorNote error={action.error} />
      <DataTable
        caption="참여 매장"
        rows={page.rows}
        rowKey={(s) => s.storeOrgId}
        columns={[
          {
            key: 'name',
            header: '매장',
            sort: (s) => s.name,
            cell: (s) => (
              <>
                {s.name}
                {s.answer && <div className="muted small pre">{s.answer}</div>}
              </>
            ),
          },
          {
            key: 'agreed',
            header: '참여 기준',
            className: 'small',
            cell: (s) => (
              <>
                {s.agreedVersion != null ? `${s.agreedVersion}판 동의` : <span className="muted">—</span>}
                {s.status === 'applied' && s.currentVersion != null && s.agreedVersion !== s.currentVersion && (
                  <div>
                    <Badge tone="warn">새 기준 동의 대기</Badge>
                  </div>
                )}
              </>
            ),
          },
          { key: 'status', header: '상태', cell: (s) => <Badge tone={statusView[s.status][1]}>{statusView[s.status][0]}</Badge> },
          { key: 'appliedAt', header: '신청일', sort: (s) => s.appliedAt, className: 'muted', cell: (s) => formatDate(s.appliedAt) },
        ]}
        menu={(s) => ({
          name: s.name,
          inline: { label: '승인', hidden: s.status !== 'applied', onClick: () => decide(s.storeOrgId, 'approve') },
          actions: [
            { label: '거절', hidden: s.status !== 'applied', onClick: () => decide(s.storeOrgId, 'reject') },
            { label: '제명', danger: true, hidden: s.status !== 'approved', onClick: () => remove(s.storeOrgId, s.name) },
          ],
        })}
      />
    </ListWorkspace>
  );
}

interface StoreNotice {
  id: string;
  cooperativeName: string;
  title: string;
  body: string;
  createdAt: string;
}

/** 매장: 참여 중인 협동조합의 공지(전달만, 확인 여부는 추적하지 않는다) */
function StoreCoopNotices({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<StoreNotice[]>('/api/org/cooperative-notices', { org: m.orgId }), [m.orgId]);
  const page = usePage(list.data, m.orgId);
  if (!list.data?.length && !list.error) return null;
  return (
    <ListWorkspace title="협업체 공지" level={2} {...listState(list)} isEmpty={!list.data?.length} emptyMessage="받은 공지가 없습니다." pagination={page.pagination}>
      <DataTable
        caption="협업체 공지"
        rows={page.rows}
        rowKey={(n) => n.id}
        columns={[
          { key: 'title', header: '제목', cell: (n) => <strong>{n.title}</strong> },
          { key: 'coop', header: '협업체', className: 'small', cell: (n) => n.cooperativeName },
          { key: 'createdAt', header: '보낸 날', className: 'small muted', sort: (n) => n.createdAt, cell: (n) => formatDate(n.createdAt) },
        ]}
        expand={(n) => <p className="pre">{n.body}</p>}
      />
    </ListWorkspace>
  );
}

interface CoopNotice {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  archivedAt: string | null;
}

/** 협동조합 운영진: 참여 매장에 공지를 보내고 내린다 */
export function CoopNotices({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<{ members: number; notices: CoopNotice[] }>('/api/org/coop-notices', { org: m.orgId }), [m.orgId]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const action = useAction();

  const sent = usePage(list.data?.notices, m.orgId);
  const archive = (n: CoopNotice) => !n.archivedAt && (
    <button type="button" className="btn btn-sm" disabled={action.busy}
      onClick={() => void action.run(async () => {
        await api(`/api/org/coop-notices/${n.id}/archive`, { method: 'POST', org: m.orgId });
        await list.reload();
      })}>내리기</button>
  );
  return (
    <div className="stack">
      <Section title="공지 보내기" aside={<span className="muted">참여 매장 {list.data?.members ?? 0}곳</span>}>
        <form
          className="stack-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await action.run(() => api('/api/org/coop-notices', { method: 'POST', org: m.orgId, body: { title, body } }))) {
              setTitle('');
              setBody('');
              await list.reload();
            }
          }}
        >
          <input placeholder="제목" value={title} onChange={(e) => setTitle(e.target.value)} minLength={2} maxLength={120} required aria-label="공지 제목" />
          <textarea placeholder="내용" rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} required aria-label="공지 내용" />
          <div>
            <button className="btn btn-primary" disabled={action.busy}>
              참여 매장에 보내기
            </button>
          </div>
        </form>
      </Section>
      <ListWorkspace title="보낸 공지" {...listState(list)} isEmpty={!sent.rows.length}
        emptyMessage="보낸 공지가 없습니다." pagination={sent.pagination}>
        <ErrorNote error={action.error} />
        <DataTable caption="보낸 공지" rows={sent.rows} rowKey={(n) => n.id} itemName={(n) => n.title}
          selectedAction={archive} rowClassName={(n) => n.archivedAt ? 'is-dim' : undefined}
          columns={[
            { key: 'title', header: '제목', cell: (n) => <strong>{n.title}</strong> },
            { key: 'date', header: '보낸 날', cell: (n) => formatDate(n.createdAt) },
            { key: 'state', header: '상태', cell: (n) => n.archivedAt ? <Badge>내림</Badge> : archive(n) },
          ]} expand={(n) => <p className="pre">{n.body}</p>} />
      </ListWorkspace>
    </div>
  );
}
