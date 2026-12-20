import { consultTopicLabel, screenVideoEmbed, type ConsultStatus, type ConsultTopic, type QrTargetType } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, type MembershipView, type Product } from '../api';
import { Badge, DataTable, Empty, ErrorNote, ListWorkspace, Section, formatDate, listState, useAction, useLoad, usePage, confirmDialog, useListQuery } from '../ui';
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
export type ChannelSection = 'qr' | 'screen' | 'calls' | 'site';

/** section 을 주면 업무 메뉴의 항목 줄이 고른 화면 하나만 낸다(안쪽 탭 줄 없음) */
export function Channels({ m, section }: { m: MembershipView; section?: ChannelSection }) {
  const canManage = m.role !== 'staff';
  const [picked, setTab] = useState<ChannelSection>('qr');
  const tab = section ?? picked;
  const contents = useLoad(() => api<{ items: ContentSummary[] }>('/api/org/contents', { org: m.orgId }), [m.orgId]);
  // QR·화면은 보관한 콘텐츠도 이름으로 알아볼 수 있게 받고, 고르는 목록에서만 뺀다
  const own = (contents.data?.items ?? []).filter((c) => c.origin !== 'original');
  const usable = own.filter((c) => c.status !== 'archived');
  return (
    <div className="stack">
      {!section && <div className="tabs tabs-sm" role="tablist">
        {(
          [
            ['qr', 'QR'],
            ['screen', 'TV·태블릿 화면'],
            ['calls', '직원 호출'],
            ['site', '홈페이지'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>}
      {tab !== 'site' && <ErrorNote error={contents.error} loads={[contents]} />}
      {tab === 'qr' && <QrCodes m={m} canManage={canManage} contents={own} />}
      {tab === 'screen' && <Screens m={m} canManage={canManage} contents={own} />}
      {tab === 'calls' && <ConsultRequests m={m} />}
      {tab === 'site' && <Homepage contentsState={listState(contents)} m={m} canManage={canManage} contents={usable} reloadContents={contents.reload} />}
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
    return `콘텐츠 · ${c?.title ?? '(지운 콘텐츠)'}`;
  };
  // 켜 두어도 손님에게 열리지 않는 경우(서버 공개 조건과 같다): 연결한 콘텐츠가 완성(ready)이 아니거나 지워짐
  const closedReason = (q: Qr) => {
    if (q.targetType !== 'content') return null;
    const c = q.contentId ? byId.get(q.contentId) : undefined;
    if (!c) return '연결한 콘텐츠가 지워져 열리지 않음';
    return c.status === 'ready' ? null : `콘텐츠가 ${statusLabel[c.status][0]} 상태라 열리지 않음`;
  };

  const page = usePage(list.data?.items, m.orgId);
  return (
    <ListWorkspace
      title="QR"
      {...listState(list)}
      isEmpty={!list.data?.items.length}
      emptyMessage="아직 만든 QR 이 없습니다."
      pagination={page.pagination}
      actions={
        canManage && (
          <button className="btn btn-primary btn-sm" onClick={() => setEditing({ id: null, form: { ...emptyQr } })}>
            새 QR
          </button>
        )
      }
    >
      <p className="lead">QR 주소는 한 번 만들면 바뀌지 않습니다. 인쇄한 뒤에도 연결 대상을 바꾸거나 끌 수 있습니다. 스캔 수는 세지 않습니다.</p>
      <ErrorNote error={action.error} />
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
                  {contents.filter((c) => c.status !== 'archived' || c.id === editing.form.contentId).map((c) => (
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
                <small className="muted">판매가와 함께, 이 상품을 연결한 콘텐츠 중 사용 중(완성)인 것이 최근 것부터 5개까지 보입니다.</small>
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
      <DataTable
        caption="QR 목록"
        rows={page.rows}
        rowKey={(q) => q.id}
        columns={[
          {
            key: 'label',
            header: '이름 · 주소',
            sort: (q) => q.label,
            cell: (q) => (
              <>
                <strong>{q.label}</strong>
                <div>
                  <PublicLink path={q.path} origin={list.data?.publicOrigin} />
                </div>
              </>
            ),
          },
          { key: 'target', header: '연결', cell: (q) => <span className="small">{target(q)}</span> },
          {
            key: 'status',
            header: '상태',
            cell: (q) =>
              q.blocked ? (
                <>
                  <Badge tone="bad">운영자가 막음</Badge>
                  <div className="small muted">{q.blocked.reason}</div>
                </>
              ) : q.active && closedReason(q) ? (
                <>
                  <Badge tone="warn">켜짐 · 안 열림</Badge>
                  <div className="small muted">{closedReason(q)}</div>
                </>
              ) : q.active ? (
                <Badge tone="ok">켜짐</Badge>
              ) : (
                <Badge>꺼짐</Badge>
              ),
          },
        ]}
        menu={(q) => ({
          name: q.label,
          inline: { label: 'QR 이미지', onClick: () => void window.open(`/api/org/qr-codes/${q.id}/svg?org=${m.orgId}`, '_blank', 'noopener') },
          actions: [
            {
              label: '고치기',
              hidden: !canManage,
              onClick: () =>
                setEditing({
                  id: q.id,
                  form: { label: q.label, targetType: q.targetType, contentId: q.contentId ?? '', productId: q.productId ?? '', url: q.url ?? '', active: q.active },
                }),
            },
          ],
        })}
      />
    </ListWorkspace>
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

  const page = usePage(list.data?.items, m.orgId);
  return (
    <ListWorkspace
      title="TV·태블릿 화면"
      {...listState(list)}
      isEmpty={!list.data?.items.length}
      emptyMessage="아직 만든 화면이 없습니다."
      pagination={page.pagination}
      actions={
        canManage && (
          <button className="btn btn-primary btn-sm" onClick={() => setEditing({ id: null, name: '', enabled: true, consultEnabled: false, items: [] })}>
            새 화면
          </button>
        )
      }
    >
      <p className="lead">화면 주소를 매장 TV·태블릿 브라우저에서 열어 두면 콘텐츠를 차례로 보여 줍니다. 바꾼 내용은 다음 넘김 때 반영됩니다.</p>
      <ErrorNote error={action.error} />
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
                          {c?.title ?? '(지운 콘텐츠, 나가지 않음)'} {notReady(c) && <span className="small text-warn">· {statusLabel[c!.status][0]}, 나가지 않음</span>}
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
              {contents.filter((c) => c.status !== 'archived').map((c) => (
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
      <DataTable
        caption="TV·태블릿 화면 목록"
        rows={page.rows}
        rowKey={(sc) => sc.id}
        columns={[
          {
            key: 'name',
            header: '화면',
            sort: (sc) => sc.name,
            cell: (sc) => {
              const stale = !!sc.lastSeenAt && sc.enabled && Date.now() - new Date(sc.lastSeenAt).getTime() > 10 * 60_000;
              return (
                <>
                  <strong>{sc.name}</strong> <span className="small muted">{sc.items.length}칸</span>
                  <div className="small">
                    {sc.lastSeenAt ? (
                      <span className={stale ? 'text-warn' : 'muted'}>
                        화면 기기 마지막 접속 {formatDate(sc.lastSeenAt)}
                        {stale ? ' · 10분 넘게 연결이 없습니다. TV·태블릿을 확인하세요' : ''}
                      </span>
                    ) : (
                      <span className="muted">아직 화면 기기에서 연 적이 없습니다</span>
                    )}
                  </div>
                  <div>
                    <PublicLink path={sc.path} origin={list.data?.publicOrigin} />
                  </div>
                </>
              );
            },
          },
          {
            key: 'status',
            header: '상태',
            cell: (sc) => (
              <>
                {sc.enabled ? <Badge tone="ok">켜짐</Badge> : <Badge>꺼짐</Badge>} {sc.consultEnabled && <Badge tone="warn">직원 호출</Badge>}
              </>
            ),
          },
        ]}
        menu={(sc) => ({
          name: sc.name,
          actions: canManage
            ? [
                { label: '고치기', onClick: () => setEditing({ id: sc.id, name: sc.name, enabled: sc.enabled, consultEnabled: sc.consultEnabled, items: sc.items }) },
                { label: '지우기', danger: true, onClick: () => void remove(sc) },
              ]
            : [],
        })}
      />
    </ListWorkspace>
  );
}

// ── 홈페이지 ─────────────────────────────────────

function Homepage({
  contentsState,
  m,
  canManage,
  contents,
  reloadContents,
}: {
  m: MembershipView;
  canManage: boolean;
  contents: ContentSummary[];
  contentsState: ReturnType<typeof listState>;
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
  const page = usePage(contents, m.orgId);
  // 공개 홈페이지에 실제로 보이는가: 올림 + 완성(ready) + 홈페이지 켜짐(서버 공개 조건과 같다)
  const shown = (c: ContentSummary) => c.onHomepage && c.status === 'ready' && !!current?.enabled;
  const publish = (c: ContentSummary) => canManage && (
    <button className="btn btn-sm" type="button" disabled={action.busy} onClick={() => void toggle(c)}>
      {c.onHomepage ? '홈페이지에서 내리기' : '홈페이지에 올리기'}
    </button>
  );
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
              소개 <small>{f.intro.length}/500자</small>
              <textarea
                rows={6}
                value={f.intro}
                maxLength={500}
                disabled={!canManage}
                placeholder={'예: 유기농 채소·제철 과일 전문\n보리차·곡물차 여러 종류\n동네 배달 상담'}
                onChange={(e) => setForm({ ...f, intro: e.target.value })}
              />
              <small className="muted">고객이 매장을 쉽게 찾을 수 있도록 주요 취급 상품, 전문 분야, 제공 서비스 등을 자유롭게 작성해 주세요. 작성한 내용은 매장 검색에도 사용됩니다.</small>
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
      <ListWorkspace {...contentsState} title="홈페이지에 올린 콘텐츠" isEmpty={!contents.length} pagination={page.pagination}
        aside={`게시 중 ${contents.filter(shown).length}건`} emptyMessage="콘텐츠 자료함에 올릴 콘텐츠가 없습니다.">
        <DataTable caption="홈페이지 콘텐츠" rows={page.rows} rowKey={(c) => c.id} itemName={(c) => c.title}
          selectedAction={publish} columns={[
            { key: 'title', header: '제목', cell: (c) => c.title },
            { key: 'status', header: '상태', cell: (c) => <Badge tone={statusLabel[c.status][1]}>{statusLabel[c.status][0]}</Badge> },
            { key: 'site', header: '홈페이지', cell: (c) => (shown(c) ? '게시 중' : c.onHomepage ? (c.status !== 'ready' ? '올림(완성 전이라 안 보임)' : '올림(홈페이지 꺼짐)') : '미게시') },
            ...(canManage ? [{ key: 'publish', header: '게시 설정', cell: publish }] : []),
          ]} />
      </ListWorkspace>
    </>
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
  // 처리 대기·처리함 탭은 주소(?consult.status=)에 남는다
  const [lq, setLq] = useListQuery('consult', { status: 'open' });
  const status = lq.status as ConsultStatus;
  const setStatus = (s: ConsultStatus) => setLq({ status: s });
  const list = useLoad(() => api<Consult[]>(`/api/org/consult-requests?status=${status}`, { org: m.orgId }), [m.orgId, status]);
  const action = useAction();
  const page = usePage(list.data, [m.orgId, status]);
  return (
    <ListWorkspace
      title="직원 호출"
      {...listState(list)}
      isEmpty={!list.data?.length}
      emptyMessage={status === 'open' ? '기다리는 호출이 없습니다.' : '처리한 호출이 없습니다.'}
      filters={
        <div className="tabs tabs-sm" role="tablist">
          {(['open', 'done'] as const).map((s) => (
            <button key={s} role="tab" aria-selected={status === s} className={status === s ? 'is-active' : ''} onClick={() => setStatus(s)}>
              {s === 'open' ? '처리 대기' : '처리함'}
            </button>
          ))}
        </div>
      }
      actions={
        <button className="btn btn-sm" onClick={() => void list.reload()}>
          새로 보기
        </button>
      }
      pagination={page.pagination}
    >
      <p className="muted small">‘TV·태블릿 화면’에서 직원 호출 버튼을 켠 화면에서 손님이 누르면 알림과 함께 여기에 쌓입니다.</p>
      <ErrorNote error={action.error} />
      <DataTable
        caption="직원 호출"
        rows={page.rows}
        rowKey={(c) => c.id}
        columns={[
          { key: 'screen', header: '화면', sort: (c) => c.screenName ?? '', cell: (c) => c.screenName ?? '지워진 화면' },
          { key: 'topic', header: '호출', sort: (c) => c.topic, cell: (c) => <Badge tone={c.status === 'open' ? 'warn' : 'ok'}>{consultTopicLabel[c.topic]}</Badge> },
          { key: 'createdAt', header: '누른 때', sort: (c) => c.createdAt, cell: (c) => formatDate(c.createdAt) },
        ]}
        menu={(c) => ({
          name: c.screenName ?? '호출',
          actions: [],
          inline: {
            label: '처리함',
            hidden: c.status !== 'open',
            onClick: () =>
              action.run(async () => {
                await api(`/api/org/consult-requests/${c.id}/done`, { method: 'POST', org: m.orgId });
                await list.reload();
              }),
          },
        })}
      />
    </ListWorkspace>
  );
}
