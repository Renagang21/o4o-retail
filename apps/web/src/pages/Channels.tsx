import { consultTopicLabel, screenVideoEmbed, type ConsultStatus, type ConsultTopic, type QrTargetType } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, type MembershipView, type Product } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad, confirmDialog } from '../ui';
import { statusLabel, type ContentSummary } from './Content';
import { PublicStats, SiteDesigner } from './SiteDesigner';

interface Qr {
  id: string;
  code: string;
  path: string;
  label: string;
  targetType: QrTargetType;
  contentId: string | null;
  productId: string | null;
  url: string | null;
  active: boolean;
  blocked: { at: string; reason: string | null } | null;
  scans: { total: number; last30Days: number };
}
interface ScreenItem {
  contentId?: string;
  videoUrl?: string;
  title?: string;
  seconds: number;
  days?: number[];
  from?: string;
  to?: string;
}
interface Screen {
  id: string;
  name: string;
  items: ScreenItem[];
  enabled: boolean;
  consultEnabled: boolean;
  lastSeenAt: string | null;
  path: string;
}
const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];

/** 화면 칸 일정 요약 */
function scheduleText(it: ScreenItem) {
  const days = it.days?.length && it.days.length < 7 ? [...it.days].sort().map((d) => DAY_NAMES[d]).join('·') : '';
  const time = it.from && it.to ? `${it.from}~${it.to}` : '';
  return [days, time].filter(Boolean).join(' ') || '늘';
}

/** 화면 칸 일정 고치기: 요일·시간대(한국 시간) */
function ScheduleEditor({ item, index, onChange }: { item: ScreenItem; index: number; onChange: (next: ScreenItem) => void }) {
  const days = item.days ?? [];
  const toggle = (d: number) => {
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d];
    onChange({ ...item, days: next.length ? next : undefined });
  };
  return (
    <details>
      <summary className="small">일정: {scheduleText(item)}</summary>
      <div className="form-inline">
        {DAY_NAMES.map((n, d) => (
          <label key={d} className="check">
            <input type="checkbox" checked={days.includes(d)} aria-label={`${index + 1}번 ${n}요일`} onChange={() => toggle(d)} />
            {n}
          </label>
        ))}
      </div>
      <div className="form-inline">
        <input type="time" aria-label={`${index + 1}번 시작 시각`} value={item.from ?? ''} onChange={(e) => onChange({ ...item, from: e.target.value || undefined })} />
        ~
        <input type="time" aria-label={`${index + 1}번 끝 시각`} value={item.to ?? ''} onChange={(e) => onChange({ ...item, to: e.target.value || undefined })} />
        <span className="small muted">요일을 비우면 매일, 시각을 비우면 하루 종일. 22:00~02:00 처럼 밤을 넘길 수 있습니다.</span>
      </div>
    </details>
  );
}
interface Site {
  slug: string;
  title: string;
  intro: string;
  enabled: boolean;
  path: string;
}
interface Listing {
  id: string;
  priceWon: number | null;
  product: Product;
}

/**
 * 공개 채널: QR · TV/태블릿 화면 · 홈페이지. 채널마다 따로 켜고 끈다.
 * 사용 중(ready)인 매장 콘텐츠만 나가고, 끄면 공개 주소가 '제공하지 않음(410)'이 된다.
 */
export function Channels({ m }: { m: MembershipView }) {
  const canManage = m.role !== 'staff';
  const [tab, setTab] = useState<'qr' | 'stats' | 'screen' | 'calls' | 'site'>('qr');
  const contents = useLoad(() => api<{ items: ContentSummary[] }>('/api/org/contents', { org: m.orgId }), [m.orgId]);
  const usable = (contents.data?.items ?? []).filter((c) => c.origin !== 'original' && c.status !== 'archived');
  return (
    <div className="stack">
      <div className="tabs tabs-sm" role="tablist">
        {(
          [
            ['qr', 'QR'],
            ['stats', 'QR 통계'],
            ['screen', 'TV·태블릿 화면'],
            ['calls', '직원 호출'],
            ['site', '홈페이지'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <ErrorNote error={contents.error} loads={[contents]} />
      {tab === 'qr' && <QrCodes m={m} canManage={canManage} contents={usable} />}
      {tab === 'stats' && <QrStats m={m} />}
      {tab === 'screen' && <Screens m={m} canManage={canManage} contents={usable} />}
      {tab === 'calls' && <ConsultRequests m={m} />}
      {tab === 'site' && <Homepage m={m} canManage={canManage} contents={usable} reloadContents={contents.reload} />}
    </div>
  );
}

// 공개 페이지는 공개 전용 출처(pub.)에서 열린다 (ADR-0003). 출처는 API 가 알려준다.
const absolute = (path: string, origin: string | undefined) => `${origin ?? window.location.origin}${path}`;

function PublicLink({ path, origin }: { path: string; origin: string | undefined }) {
  return (
    <a className="mono small" href={absolute(path, origin)} target="_blank" rel="noopener noreferrer">
      {absolute(path, origin)}
    </a>
  );
}

const notReady = (c: ContentSummary | undefined) => c && c.status !== 'ready';

// ── QR ───────────────────────────────────────────

const emptyQr = { label: '', targetType: 'content' as QrTargetType, contentId: '', productId: '', url: '', active: true };

function QrCodes({ m, canManage, contents }: { m: MembershipView; canManage: boolean; contents: ContentSummary[] }) {
  const list = useLoad(() => api<{ items: Qr[]; max: number; publicOrigin: string }>('/api/org/qr-codes', { org: m.orgId }), [m.orgId]);
  const listings = useLoad(() => api<Listing[]>('/api/org/listings', { org: m.orgId }), [m.orgId]);
  const [editing, setEditing] = useState<{ id: string | null; form: typeof emptyQr } | null>(null);
  const action = useAction();
  const byId = new Map(contents.map((c) => [c.id, c]));

  const save = () =>
    action.run(async () => {
      if (!editing) return;
      const f = editing.form;
      const body = {
        label: f.label,
        targetType: f.targetType,
        active: f.active,
        ...(f.targetType === 'content' ? { contentId: f.contentId } : f.targetType === 'product' ? { productId: f.productId } : { url: f.url }),
      };
      await api(editing.id ? `/api/org/qr-codes/${editing.id}` : '/api/org/qr-codes', { method: 'POST', org: m.orgId, body });
      setEditing(null);
      await list.reload();
    });

  const target = (q: Qr) => {
    if (q.targetType === 'link') return `링크 · ${q.url}`;
    if (q.targetType === 'product') return `상품 · ${listings.data?.find((l) => l.product.id === q.productId)?.product.name ?? '취급상품'}`;
    const c = q.contentId ? byId.get(q.contentId) : undefined;
    return `콘텐츠 · ${c?.title ?? '(지워졌거나 보관됨)'}`;
  };

  return (
    <Section
      title="QR"
      aside={
        canManage && (
          <button className="btn btn-primary btn-sm" onClick={() => setEditing({ id: null, form: { ...emptyQr } })}>
            새 QR
          </button>
        )
      }
    >
      <p className="lead">QR 주소는 한 번 만들면 바뀌지 않습니다. 인쇄한 뒤에도 연결 대상을 바꾸거나 끌 수 있습니다. 스캔 수는 익명 합계만 셉니다.</p>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {editing && (
        <div className="review">
          <h3>{editing.id ? 'QR 고치기' : '새 QR'}</h3>
          <div className="form">
            <label>
              이름 <small>붙일 자리 (예: 계산대, 2번 진열대)</small>
              <input value={editing.form.label} maxLength={60} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, label: e.target.value } })} />
            </label>
            <label>
              연결 대상
              <select
                value={editing.form.targetType}
                onChange={(e) => setEditing({ ...editing, form: { ...editing.form, targetType: e.target.value as QrTargetType } })}
              >
                <option value="content">콘텐츠</option>
                <option value="product">취급상품 (판매가·연결 콘텐츠)</option>
                <option value="link">외부 링크</option>
              </select>
            </label>
            {editing.form.targetType === 'content' && (
              <label>
                콘텐츠
                <select value={editing.form.contentId} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, contentId: e.target.value } })}>
                  <option value="">고르세요</option>
                  {contents.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                      {c.status !== 'ready' ? ` (${statusLabel[c.status][0]})` : ''}
                    </option>
                  ))}
                </select>
                {notReady(byId.get(editing.form.contentId)) && <small className="text-warn">사용 중이 아닌 콘텐츠는 스캔해도 보이지 않습니다.</small>}
              </label>
            )}
            {editing.form.targetType === 'product' && (
              <label>
                취급상품
                <select value={editing.form.productId} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, productId: e.target.value } })}>
                  <option value="">고르세요</option>
                  {listings.data?.map((l) => (
                    <option key={l.product.id} value={l.product.id}>
                      {l.product.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {editing.form.targetType === 'link' && (
              <label>
                주소 <small>https 주소만 쓸 수 있습니다</small>
                <input type="url" placeholder="https://" value={editing.form.url} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, url: e.target.value } })} />
              </label>
            )}
            <label className="check">
              <input type="checkbox" checked={editing.form.active} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, active: e.target.checked } })} />
              켜기
            </label>
          </div>
          <div className="row-actions">
            <button className="btn btn-primary" disabled={action.busy || !editing.form.label.trim()} onClick={() => void save()}>
              저장
            </button>
            <button className="btn" onClick={() => setEditing(null)}>
              취소
            </button>
          </div>
        </div>
      )}
      {list.data && !list.data.items.length && <Empty>아직 만든 QR 이 없습니다.</Empty>}
      {!!list.data?.items.length && (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>이름 · 주소</th>
                <th>연결</th>
                <th>상태</th>
                <th className="num">스캔(30일/전체)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((q) => (
                <tr key={q.id}>
                  <td>
                    <strong>{q.label}</strong>
                    <div>
                      <PublicLink path={q.path} origin={list.data?.publicOrigin} />
                    </div>
                  </td>
                  <td className="small">{target(q)}</td>
                  <td>
                    {q.blocked ? (
                      <>
                        <Badge tone="bad">운영자가 막음</Badge>
                        <div className="small muted">{q.blocked.reason}</div>
                      </>
                    ) : q.active ? (
                      <Badge tone="ok">켜짐</Badge>
                    ) : (
                      <Badge>꺼짐</Badge>
                    )}
                  </td>
                  <td className="num">
                    {q.scans.last30Days} / {q.scans.total}
                  </td>
                  <td className="actions">
                    <a className="btn btn-sm" href={`/api/org/qr-codes/${q.id}/svg?org=${m.orgId}`} target="_blank" rel="noopener">
                      QR 이미지
                    </a>
                    {canManage && (
                      <button
                        className="btn btn-sm"
                        onClick={() =>
                          setEditing({
                            id: q.id,
                            form: { label: q.label, targetType: q.targetType, contentId: q.contentId ?? '', productId: q.productId ?? '', url: q.url ?? '', active: q.active },
                          })
                        }
                      >
                        고치기
                      </button>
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

// ── 화면 ─────────────────────────────────────────

function Screens({ m, canManage, contents }: { m: MembershipView; canManage: boolean; contents: ContentSummary[] }) {
  const list = useLoad(() => api<{ items: Screen[]; publicOrigin: string }>('/api/org/screens', { org: m.orgId }), [m.orgId]);
  const [editing, setEditing] = useState<{ id: string | null; name: string; enabled: boolean; consultEnabled: boolean; items: Screen['items'] } | null>(null);
  const [add, setAdd] = useState('');
  const [video, setVideo] = useState({ url: '', title: '' });
  const action = useAction();
  const byId = new Map(contents.map((c) => [c.id, c]));
  const videoOk = Boolean(screenVideoEmbed(video.url.trim()));

  const save = () =>
    action.run(async () => {
      if (!editing) return;
      const { id, ...body } = editing;
      await api(id ? `/api/org/screens/${id}` : '/api/org/screens', { method: 'POST', org: m.orgId, body });
      setEditing(null);
      await list.reload();
    });
  const remove = (s: Screen) =>
    action.run(async () => {
      if (!(await confirmDialog(`'${s.name}' 화면을 지울까요? 이 화면 주소는 더 이상 열리지 않습니다.`))) return;
      await api(`/api/org/screens/${s.id}/delete`, { method: 'POST', org: m.orgId });
      await list.reload();
    });
  const move = (i: number, d: -1 | 1) => {
    if (!editing) return;
    const items = [...editing.items];
    const [x] = items.splice(i, 1);
    items.splice(i + d, 0, x!);
    setEditing({ ...editing, items });
  };

  return (
    <Section
      title="TV·태블릿 화면"
      aside={
        canManage && (
          <button className="btn btn-primary btn-sm" onClick={() => setEditing({ id: null, name: '', enabled: true, consultEnabled: false, items: [] })}>
            새 화면
          </button>
        )
      }
    >
      <p className="lead">화면 주소를 매장 TV·태블릿 브라우저에서 열어 두면 콘텐츠를 차례로 보여 줍니다. 바꾼 내용은 다음 넘김 때 반영됩니다.</p>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {editing && (
        <div className="review">
          <h3>{editing.id ? '화면 고치기' : '새 화면'}</h3>
          <div className="form">
            <label>
              이름
              <input value={editing.name} maxLength={60} placeholder="입구 TV" onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </label>
            <label className="check">
              <input type="checkbox" checked={editing.enabled} onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })} />
              켜기
            </label>
            <label className="check">
              <input type="checkbox" checked={editing.consultEnabled} onChange={(e) => setEditing({ ...editing, consultEnabled: e.target.checked })} />
              직원 호출 버튼 보이기 (매장 태블릿용 · 손님 정보는 받지 않음)
            </label>
          </div>
          <ol className="plain">
            {editing.items.map((it, i) => {
              const c = it.contentId ? byId.get(it.contentId) : undefined;
              const setItem = (next: ScreenItem) => setEditing({ ...editing, items: editing.items.map((x, j) => (j === i ? next : x)) });
              return (
                <li key={`${it.contentId ?? it.videoUrl}-${i}`}>
                  <div className="row-actions">
                    <span className="grow">
                      {i + 1}.{' '}
                      {it.videoUrl ? (
                        <>
                          <Badge>영상</Badge> {it.title || it.videoUrl}
                        </>
                      ) : (
                        <>
                          {c?.title ?? '(지워진 콘텐츠)'} {notReady(c) && <span className="small text-warn">· {statusLabel[c!.status][0]}, 나가지 않음</span>}
                        </>
                      )}
                    </span>
                    <label className="check">
                      <input
                        className="input-sm"
                        type="number"
                        min={5}
                        max={it.videoUrl ? 3600 : 300}
                        value={it.seconds}
                        aria-label={`${i + 1}번 표시 시간(초)`}
                        onChange={(e) => setItem({ ...it, seconds: Number(e.target.value) })}
                      />
                      초
                    </label>
                    <button className="btn btn-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="위로">
                      ↑
                    </button>
                    <button className="btn btn-sm" disabled={i === editing.items.length - 1} onClick={() => move(i, 1)} aria-label="아래로">
                      ↓
                    </button>
                    <button className="btn btn-sm" onClick={() => setEditing({ ...editing, items: editing.items.filter((_, j) => j !== i) })}>
                      빼기
                    </button>
                  </div>
                  <ScheduleEditor item={it} index={i} onChange={setItem} />
                </li>
              );
            })}
          </ol>
          <div className="form-inline">
            <select aria-label="넣을 콘텐츠" value={add} onChange={(e) => setAdd(e.target.value)}>
              <option value="">넣을 콘텐츠 고르기</option>
              {contents.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <button
              className="btn btn-sm"
              disabled={!add}
              onClick={() => {
                setEditing({ ...editing, items: [...editing.items, { contentId: add, seconds: 15 }] });
                setAdd('');
              }}
            >
              넣기
            </button>
          </div>
          <div className="form-inline">
            <input aria-label="영상 주소" placeholder="유튜브·비메오 영상 주소(https)" value={video.url} onChange={(e) => setVideo({ ...video, url: e.target.value })} />
            <input aria-label="영상 제목" placeholder="제목(선택)" maxLength={60} value={video.title} onChange={(e) => setVideo({ ...video, title: e.target.value })} />
            <button
              className="btn btn-sm"
              disabled={!videoOk}
              onClick={() => {
                setEditing({ ...editing, items: [...editing.items, { videoUrl: video.url.trim(), ...(video.title.trim() ? { title: video.title.trim() } : {}), seconds: 60 }] });
                setVideo({ url: '', title: '' });
              }}
            >
              영상 넣기
            </button>
            {video.url && !videoOk && <span className="small text-warn">유튜브·비메오 https 영상 주소만 넣을 수 있습니다.</span>}
          </div>
          <p className="small muted">영상은 소리 없이 자동 재생되고, 정한 시간이 지나면 다음 칸으로 넘어갑니다.</p>
          <div className="row-actions">
            <button className="btn btn-primary" disabled={action.busy || !editing.name.trim()} onClick={() => void save()}>
              저장
            </button>
            <button className="btn" onClick={() => setEditing(null)}>
              취소
            </button>
          </div>
        </div>
      )}
      {list.data && !list.data.items.length && <Empty>아직 만든 화면이 없습니다.</Empty>}
      {!!list.data?.items.length && (
        <table className="table">
          <tbody>
            {list.data.items.map((s) => (
              <tr key={s.id}>
                <td>
                  <strong>{s.name}</strong> <span className="small muted">{s.items.length}칸</span>
                  <div className="small">
                    {s.lastSeenAt ? (
                      <span className={s.enabled && Date.now() - new Date(s.lastSeenAt).getTime() > 10 * 60_000 ? 'text-warn' : 'muted'}>
                        화면 기기 마지막 접속 {formatDate(s.lastSeenAt)}
                        {s.enabled && Date.now() - new Date(s.lastSeenAt).getTime() > 10 * 60_000 ? ' · 10분 넘게 연결이 없습니다. TV·태블릿을 확인하세요' : ''}
                      </span>
                    ) : (
                      <span className="muted">아직 화면 기기에서 연 적이 없습니다</span>
                    )}
                  </div>
                  <div>
                    <PublicLink path={s.path} origin={list.data?.publicOrigin} />
                  </div>
                </td>
                <td>
                  {s.enabled ? <Badge tone="ok">켜짐</Badge> : <Badge>꺼짐</Badge>} {s.consultEnabled && <Badge tone="warn">직원 호출</Badge>}
                </td>
                <td className="actions">
                  {canManage && (
                    <>
                      <button className="btn btn-sm" onClick={() => setEditing({ id: s.id, name: s.name, enabled: s.enabled, consultEnabled: s.consultEnabled, items: s.items })}>
                        고치기
                      </button>
                      <button className="btn btn-sm" onClick={() => void remove(s)}>
                        지우기
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

// ── 홈페이지 ─────────────────────────────────────

function Homepage({
  m,
  canManage,
  contents,
  reloadContents,
}: {
  m: MembershipView;
  canManage: boolean;
  contents: ContentSummary[];
  reloadContents: () => Promise<void>;
}) {
  const site = useLoad(() => api<{ site: Site | null; publicOrigin: string }>('/api/org/site', { org: m.orgId }), [m.orgId]);
  const [form, setForm] = useState<{ slug: string; title: string; intro: string; enabled: boolean } | null>(null);
  const action = useAction();
  const current = site.data?.site;
  const f = form ?? (site.data ? { slug: current?.slug ?? '', title: current?.title ?? m.name, intro: current?.intro ?? '', enabled: current?.enabled ?? false } : null);
  const save = () =>
    action.run(async () => {
      await api('/api/org/site', { method: 'POST', org: m.orgId, body: f });
      setForm(null);
      await site.reload();
    });
  const toggle = (c: ContentSummary) =>
    action.run(async () => {
      await api(`/api/org/contents/${c.id}/homepage`, { method: 'POST', org: m.orgId, body: { onHomepage: !c.onHomepage } });
      await reloadContents();
    });
  const on = contents.filter((c) => c.onHomepage);
  return (
    <>
      <Section title="매장 홈페이지">
        <p className="lead">주소·제목·공개 여부를 정합니다. 홈페이지에 올린 사용 중 콘텐츠가 소식 목록({'{{block:news}}'})으로 보입니다. 홈페이지를 끄면 그 경로로만 공개된 콘텐츠도 함께 닫힙니다.</p>
        <ErrorNote error={site.error ?? action.error} loads={[site]} />
        {current && (
          <p>
            {current.enabled ? <Badge tone="ok">공개 중</Badge> : <Badge>꺼짐</Badge>} <PublicLink path={current.path} origin={site.data?.publicOrigin} />
          </p>
        )}
        {f && (
          <div className="form">
            <label>
              주소 <small>영문 소문자·숫자·하이픈 3~40자 → {absolute(`/pub/h/${f.slug || '…'}`, site.data?.publicOrigin)}</small>
              <input value={f.slug} disabled={!canManage} onChange={(e) => setForm({ ...f, slug: e.target.value.toLowerCase() })} />
            </label>
            <label>
              제목
              <input value={f.title} maxLength={80} disabled={!canManage} onChange={(e) => setForm({ ...f, title: e.target.value })} />
            </label>
            <label>
              소개
              <input value={f.intro} maxLength={500} disabled={!canManage} onChange={(e) => setForm({ ...f, intro: e.target.value })} />
            </label>
            <label className="check">
              <input type="checkbox" checked={f.enabled} disabled={!canManage} onChange={(e) => setForm({ ...f, enabled: e.target.checked })} />
              홈페이지 공개
            </label>
            {canManage && (
              <div className="row-actions">
                <button className="btn btn-primary" disabled={action.busy || !form} onClick={() => void save()}>
                  저장
                </button>
              </div>
            )}
          </div>
        )}
      </Section>
      {current && <SiteDesigner m={m} canManage={canManage} />}
      <PublicStats m={m} />
      <Section title="홈페이지에 올린 콘텐츠">
        {!on.length && <Empty>콘텐츠 자료함에서 '홈페이지에 올리기'를 켜거나 아래 목록에서 고르세요.</Empty>}
        <ul className="plain">
          {contents.map((c) => (
            <li key={c.id} className="row-actions">
              <label className="check grow">
                <input type="checkbox" checked={c.onHomepage} disabled={!canManage || action.busy} onChange={() => void toggle(c)} />
                {c.title}
              </label>
              <Badge tone={statusLabel[c.status][1]}>{statusLabel[c.status][0]}</Badge>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

// ── QR 통계 ─────────────────────────────────────

interface QrStatsData {
  days: number;
  total: number;
  daily: { day: string; count: number }[];
  top: { qrId: string; label: string; code: string; active: boolean; count: number }[];
}

/** 익명 하루 합계만 있다(방문자 정보 없음) */
function QrStats({ m }: { m: MembershipView }) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const stats = useLoad(() => api<QrStatsData>(`/api/org/qr-stats?days=${days}`, { org: m.orgId }), [m.orgId, days]);
  const active = stats.data?.daily.filter((d) => d.count > 0).reverse() ?? [];
  return (
    <Section
      title="QR 스캔 통계"
      aside={
        <div className="tabs tabs-sm" role="tablist">
          {([7, 30, 90] as const).map((d) => (
            <button key={d} role="tab" aria-selected={days === d} className={days === d ? 'is-active' : ''} onClick={() => setDays(d)}>
              {d}일
            </button>
          ))}
        </div>
      }
    >
      <ErrorNote error={stats.error} loads={[stats]} />
      {stats.data && (
        <>
          <p className="summary-row">
            최근 {stats.data.days}일 스캔 {stats.data.total.toLocaleString('ko-KR')}회 · 하루 평균 {(stats.data.total / stats.data.days).toFixed(1)}회
          </p>
          {stats.data.total === 0 ? (
            <Empty>이 기간에 찍힌 QR 이 없습니다. 방문자 정보는 남기지 않고 하루 합계만 셉니다.</Empty>
          ) : (
            <div className="grid-2">
              <table className="table">
                <thead>
                  <tr>
                    <th>많이 찍힌 QR</th>
                    <th className="num">스캔</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.data.top.map((q) => (
                    <tr key={q.qrId} className={q.active ? '' : 'is-dim'}>
                      <td>
                        {q.label} {!q.active && <Badge>꺼짐</Badge>}
                      </td>
                      <td className="num">{q.count.toLocaleString('ko-KR')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <table className="table">
                <thead>
                  <tr>
                    <th>날짜</th>
                    <th className="num">스캔</th>
                  </tr>
                </thead>
                <tbody>
                  {active.slice(0, 31).map((d) => (
                    <tr key={d.day}>
                      <td>{d.day}</td>
                      <td className="num">{d.count.toLocaleString('ko-KR')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

// ── 직원 호출 ─────────────────────────────────────

interface Consult {
  id: string;
  topic: ConsultTopic;
  status: ConsultStatus;
  createdAt: string;
  doneAt: string | null;
  screenName: string | null;
}

/** 태블릿 화면에서 손님이 누른 직원 호출. 매장 누구나 처리할 수 있다 */
function ConsultRequests({ m }: { m: MembershipView }) {
  const [status, setStatus] = useState<ConsultStatus>('open');
  const list = useLoad(() => api<Consult[]>(`/api/org/consult-requests?status=${status}`, { org: m.orgId }), [m.orgId, status]);
  const action = useAction();
  return (
    <Section
      title="직원 호출"
      aside={
        <div className="tabs tabs-sm" role="tablist">
          {(['open', 'done'] as const).map((s) => (
            <button key={s} role="tab" aria-selected={status === s} className={status === s ? 'is-active' : ''} onClick={() => setStatus(s)}>
              {s === 'open' ? '처리 대기' : '처리함'}
            </button>
          ))}
          <button className="btn btn-sm" onClick={() => void list.reload()}>
            새로 보기
          </button>
        </div>
      }
    >
      <p className="muted small">‘TV·태블릿 화면’에서 직원 호출 버튼을 켠 화면에서 손님이 누르면 알림과 함께 여기에 쌓입니다.</p>
      <ErrorNote error={action.error ?? list.error} loads={[list]} />
      {list.data?.length === 0 && <Empty>{status === 'open' ? '기다리는 호출이 없습니다.' : '처리한 호출이 없습니다.'}</Empty>}
      <ul className="plain list-click">
        {list.data?.map((c) => (
          <li key={c.id} className="row-actions">
            <span className="grow">
              <Badge tone={c.status === 'open' ? 'warn' : 'ok'}>{consultTopicLabel[c.topic]}</Badge> {c.screenName ?? '지워진 화면'}{' '}
              <span className="muted small">{formatDate(c.createdAt)}</span>
            </span>
            {c.status === 'open' && (
              <button
                className="btn btn-sm btn-primary"
                disabled={action.busy}
                onClick={() =>
                  action.run(async () => {
                    await api(`/api/org/consult-requests/${c.id}/done`, { method: 'POST', org: m.orgId });
                    await list.reload();
                  })
                }
              >
                처리함
              </button>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
