import { CAMPAIGN_NOTICE, creatorChannelKinds, creatorNoticeKindLabel, type CreatorNoticeKind } from '@o4o-retail/shared';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';
import { Messages, PartBadge, fulfillmentLabel, typeLabel } from './Cooperation';
import { ParticipationConsent } from './Policies';

interface Profile {
  displayName: string;
  bio: string;
  channels: { kind: (typeof creatorChannelKinds)[number]; url: string }[];
  workLinks: string[];
  selfMetrics: string;
  hiddenAt: string | null;
}
interface OpenCampaign {
  id: string;
  title: string;
  type: string;
  description: string;
  deliverable: string;
  headcount: number;
  deliveryDays: number;
  fulfillment: string;
  rewardText: string;
  conditions: string;
  recruitEndsAt: string | null;
  recruiting: boolean;
  hidden: boolean;
  selectedCount: number;
  supplierName: string;
  product: { name: string } | null;
  mine: { id: string; status: string; dueAt: string | null; deliveryLinks: string[] | null; reviewNote: string | null } | null;
}

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

/** 크리에이터: 사업체 없이 본인 계정으로 프로필을 만들고 캠페인에 지원·납품한다 */
export function CreatorPage() {
  const profile = useLoad(() => api<{ profile: Profile | null }>('/api/creator/profile'), []);
  const campaigns = useLoad(() => api<OpenCampaign[]>('/api/creator/campaigns'), []);
  const action = useAction();
  const [form, setForm] = useState({ displayName: '', bio: '', channels: '', workLinks: '', selfMetrics: '' });
  const [editing, setEditing] = useState(false);
  const [applyMsg, setApplyMsg] = useState<Record<string, string>>({});
  const [deliver, setDeliver] = useState<Record<string, { links: string; note: string }>>({});
  const [talk, setTalk] = useState<string | null>(null);
  const [consent, setConsent] = useState<{ ids: string[]; ok: boolean }>({ ids: [], ok: false });
  const p = profile.data?.profile;

  useEffect(() => {
    if (!profile.data) return;
    if (!p) return setEditing(true);
    setForm({
      displayName: p.displayName,
      bio: p.bio,
      channels: p.channels.map((c) => `${c.kind} ${c.url}`).join('\n'),
      workLinks: p.workLinks.join('\n'),
      selfMetrics: p.selfMetrics,
    });
  }, [profile.data]);

  const saveProfile = () =>
    action.run(async () => {
      const channels = lines(form.channels).map((l) => {
        const [kind, url] = l.includes(' ') ? [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1).trim()] : ['other', l];
        return { kind: (creatorChannelKinds as readonly string[]).includes(kind) ? kind : 'other', url: url || kind };
      });
      await api('/api/creator/profile', { method: 'POST', body: { ...form, channels, workLinks: lines(form.workLinks), ...(p ? {} : { policyDocumentIds: consent.ids }) } });
      setEditing(false);
      await profile.reload();
    });
  const act = (path: string, body: unknown) =>
    action.run(async () => {
      await api(path, { method: 'POST', body });
      await campaigns.reload();
    });

  return (
    <div className="page">
      <header className="page-head">
        <h1>크리에이터</h1>
        {p?.hiddenAt && <Badge tone="bad">운영자가 숨긴 프로필</Badge>}
      </header>
      <div className="stack">
        <div className="note note-info small">{CAMPAIGN_NOTICE}</div>
        <ErrorNote error={profile.error ?? campaigns.error ?? action.error} loads={[profile, campaigns]} />
        <CreatorNotices onChange={() => void campaigns.reload()} />
        <Section
          title="내 프로필"
          aside={
            p &&
            !editing && (
              <button className="btn btn-sm" onClick={() => setEditing(true)}>
                고치기
              </button>
            )
          }
        >
          <p className="lead">공급자에게 보이는 내용입니다. 연락처는 적지 마세요. 선정된 뒤 캠페인 대화에서 필요한 것만 나눕니다.</p>
          {editing ? (
            <>
              <div className="form">
                <label>
                  활동명
                  <input maxLength={40} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
                </label>
                <label>
                  소개
                  <textarea rows={2} maxLength={500} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
                </label>
                <label>
                  채널 <small>한 줄에 하나, “종류 주소” (종류: {creatorChannelKinds.join(', ')}) · https 주소만</small>
                  <textarea rows={3} placeholder="instagram https://instagram.com/내계정" value={form.channels} onChange={(e) => setForm({ ...form, channels: e.target.value })} />
                </label>
                <label>
                  대표 작업물 링크 <small>한 줄에 하나 · https</small>
                  <textarea rows={3} value={form.workLinks} onChange={(e) => setForm({ ...form, workLinks: e.target.value })} />
                </label>
                <label>
                  활동 지표 <small>스스로 적는 값으로, 확인되지 않은 정보로 표시됩니다</small>
                  <input maxLength={300} placeholder="팔로워 약 1만" value={form.selfMetrics} onChange={(e) => setForm({ ...form, selfMetrics: e.target.value })} />
                </label>
              </div>
              {/* 처음 등록할 때 크리에이터 사업 참여 약관 동의 */}
              {!p && <ParticipationConsent audience="creator" onChange={setConsent} />}
              <div className="row-actions">
                <button className="btn btn-primary" disabled={action.busy || !form.displayName.trim() || (!p && !consent.ok)} onClick={() => void saveProfile()}>
                  저장
                </button>
                {p && (
                  <button className="btn" onClick={() => setEditing(false)}>
                    취소
                  </button>
                )}
              </div>
            </>
          ) : (
            p && (
              <div className="small">
                <strong>{p.displayName}</strong> {p.bio && `· ${p.bio}`}
                <div>
                  {p.channels.map((c) => (
                    <span key={c.url} className="chip chip-link">
                      {c.kind}
                    </span>
                  ))}
                </div>
              </div>
            )
          )}
        </Section>

        <Section title="캠페인">
          {campaigns.data && !campaigns.data.length && <Empty>지금 모집 중인 캠페인이 없습니다.</Empty>}
          <div className="stack">
            {campaigns.data?.map((c) => (
              <article key={c.id} className="review">
                <div className="row-actions">
                  <h3>{c.title}</h3>
                  {c.mine ? <PartBadge s={c.mine.status} /> : c.recruiting ? <Badge tone="ok">모집 중</Badge> : <Badge>마감</Badge>}
                </div>
                <div className="small muted">
                  {c.supplierName}
                  {c.product && ` · ${c.product.name}`} · {typeLabel[c.type]} · {fulfillmentLabel[c.fulfillment]} · 선정 {c.selectedCount}/{c.headcount}
                  {c.recruitEndsAt && c.recruiting && ` · ${formatDate(c.recruitEndsAt)} 마감`}
                </div>
                {c.description && <p className="pre small">{c.description}</p>}
                <div className="small">
                  결과물: {c.deliverable} · 제작 기간 선정 후 {c.deliveryDays}일
                </div>
                <div className="small">보상: {c.rewardText}</div>
                {c.conditions && <div className="small pre">조건: {c.conditions}</div>}
                {!c.mine && c.recruiting && p && !p.hiddenAt && (
                  <div className="row">
                    <input aria-label="공급자에게 한마디 (선택)" placeholder="공급자에게 한마디 (선택)" maxLength={500} value={applyMsg[c.id] ?? ''} onChange={(e) => setApplyMsg({ ...applyMsg, [c.id]: e.target.value })} />
                    <button className="btn btn-primary btn-sm" disabled={action.busy} onClick={() => void act(`/api/creator/campaigns/${c.id}/apply`, { message: applyMsg[c.id] ?? '' })}>
                      지원
                    </button>
                  </div>
                )}
                {!p && c.recruiting && <p className="small muted">지원하려면 먼저 프로필을 저장하세요.</p>}
                {c.mine && (
                  <>
                    {c.mine.dueAt && <div className="small">제출 기한 {formatDate(c.mine.dueAt)}</div>}
                    {c.mine.reviewNote && c.mine.status === 'revision_requested' && <div className="small text-warn">수정 요청: {c.mine.reviewNote}</div>}
                    <div className="row-actions">
                      {c.mine.status === 'applied' && (
                        <button className="btn btn-sm" disabled={action.busy} onClick={() => void act(`/api/creator/participations/${c.mine!.id}/withdraw`, {})}>
                          지원 철회
                        </button>
                      )}
                      {['selected', 'delivered', 'revision_requested', 'accepted'].includes(c.mine.status) && (
                        <button className="btn btn-sm" onClick={() => setTalk(talk === c.mine!.id ? null : c.mine!.id)}>
                          대화
                        </button>
                      )}
                    </div>
                    {(c.mine.status === 'selected' || c.mine.status === 'revision_requested') && !c.hidden && (
                      <div className="form">
                        <label>
                          결과물 링크 <small>한 줄에 하나 · https · 광고 표시를 꼭 넣으세요</small>
                          <textarea
                            rows={2}
                            value={deliver[c.mine.id]?.links ?? ''}
                            onChange={(e) => setDeliver({ ...deliver, [c.mine!.id]: { note: '', ...deliver[c.mine!.id], links: e.target.value } })}
                          />
                        </label>
                        <label>
                          메모
                          <input
                            maxLength={500}
                            value={deliver[c.mine.id]?.note ?? ''}
                            onChange={(e) => setDeliver({ ...deliver, [c.mine!.id]: { links: '', ...deliver[c.mine!.id], note: e.target.value } })}
                          />
                        </label>
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={action.busy || !lines(deliver[c.mine.id]?.links ?? '').length}
                          onClick={() =>
                            void act(`/api/creator/participations/${c.mine!.id}/deliver`, {
                              links: lines(deliver[c.mine!.id]?.links ?? ''),
                              note: deliver[c.mine!.id]?.note ?? '',
                            })
                          }
                        >
                          결과물 제출
                        </button>
                      </div>
                    )}
                    {talk === c.mine.id && <Messages base={`/api/creator/participations/${c.mine.id}/messages`} me="creator" />}
                  </>
                )}
              </article>
            ))}
          </div>
        </Section>
      </div>
    </div>
  );
}

interface CreatorNotice {
  id: string;
  kind: CreatorNoticeKind;
  message: string;
  readAt: string | null;
  createdAt: string;
}

/** 캠페인 진행 소식(선정·수정 요청·메시지·마감). 1분마다 새로 본다 */
function CreatorNotices({ onChange }: { onChange: () => void }) {
  const notices = useLoad(() => api<{ items: CreatorNotice[]; unread: number }>('/api/creator/notices'), []);
  const action = useAction();
  useEffect(() => {
    const t = window.setInterval(() => void notices.reload(), 60_000);
    return () => window.clearInterval(t);
  }, [notices.reload]);
  const items = notices.data?.items ?? [];
  if (notices.error) return <ErrorNote error={notices.error} loads={[notices]} />;
  if (items.length === 0) return null;
  return (
    <Section
      title={`캠페인 소식${notices.data?.unread ? ` (새 소식 ${notices.data.unread})` : ''}`}
      aside={
        notices.data?.unread ? (
          <button
            className="btn btn-sm"
            disabled={action.busy}
            onClick={() =>
              action.run(async () => {
                await api('/api/creator/notices/read', { method: 'POST' });
                await notices.reload();
                onChange();
              })
            }
          >
            모두 읽음
          </button>
        ) : undefined
      }
    >
      <ul className="plain">
        {items.slice(0, 10).map((n) => (
          <li key={n.id} className={n.readAt ? 'muted' : undefined}>
            <Badge tone={n.kind === 'campaign.rejected' ? 'bad' : n.kind === 'campaign.revision' || n.kind === 'campaign.due_soon' ? 'warn' : 'ok'}>
              {creatorNoticeKindLabel[n.kind] ?? n.kind}
            </Badge>{' '}
            {n.message} <span className="muted small">· {formatDate(n.createdAt)}</span>
          </li>
        ))}
      </ul>
      <ErrorNote error={action.error} />
    </Section>
  );
}
