import { SITE_HTML_RULES, SITE_PAGES_MAX, siteBlocks, siteFields } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, type MembershipView } from '../api';
import { Badge, DataTable, Empty, ErrorNote, Section, confirmDialog, formatDate, useAction, useLoad } from '../ui';

/*
 * 홈페이지 디자인: 초안 편집(직접·기본 틀·외부 AI) → 저장(서버가 정제) → 미리보기 → 확인 후 게시 → 직전 게시본 되돌리기.
 * 매장 정보·상품은 자리표시로 넣어, 매장 정보가 바뀌어도 디자인을 고치지 않는다.
 */

interface SitePage {
  path: string;
  title: string;
  description: string;
  inNav: boolean;
  html: string;
}
interface SiteDoc {
  css: string;
  pages: SitePage[];
}
interface Design {
  slug: string;
  enabled: boolean;
  draft: SiteDoc | null;
  draftVersion: number;
  draftUpdatedAt: string | null;
  publishedAt: string | null;
  publishedPages: { path: string; title: string }[];
  previousPublishedAt: string | null;
  hasPrevious: boolean;
  unpublishedChanges: boolean;
}
interface Template {
  id: string;
  name: string;
  description: string;
  doc: SiteDoc;
}
interface SaveResult {
  version: number;
  removed: { path: string; removed: string[] }[];
  cssRemoved: string[];
}

const pageLabel = (p: { path: string; title: string }) => `${p.title}${p.path ? ` (/${p.path})` : ' (첫 페이지)'}`;

export function SiteDesigner({ m, canManage }: { m: MembershipView; canManage: boolean }) {
  const design = useLoad(() => api<{ design: Design | null }>('/api/org/site/design', { org: m.orgId }), [m.orgId]);
  const templates = useLoad(() => api<{ items: Template[] }>('/api/org/site/templates', { org: m.orgId }), [m.orgId]);
  const [doc, setDoc] = useState<SiteDoc | null>(null);
  const [selected, setSelected] = useState(0);
  const [saved, setSaved] = useState<SaveResult | null>(null);
  const [preview, setPreview] = useState<{ v: 'draft' | 'published'; path: string } | null>(null);
  const [checked, setChecked] = useState(false);
  const [copied, setCopied] = useState(false);
  const action = useAction();
  const d = design.data?.design;
  if (!d) return null;

  const current: SiteDoc | null = doc ?? d.draft;
  const dirty = doc !== null;
  const page = current?.pages[selected] ?? current?.pages[0];

  const edit = (next: SiteDoc) => {
    setDoc(next);
    setChecked(false);
  };
  const editPage = (patch: Partial<SitePage>) => {
    if (!current || !page) return;
    edit({ ...current, pages: current.pages.map((p) => (p === page ? { ...p, ...patch } : p)) });
  };

  const startFrom = async (t: Template) => {
    if (current && !(await confirmDialog(`'${t.name}' 틀로 바꿀까요? 저장하지 않은 고친 내용과 지금 초안 화면 내용이 틀로 바뀝니다(저장해야 반영).`))) return;
    edit(structuredClone(t.doc));
    setSelected(0);
  };
  const addPage = () => {
    if (!current) return;
    let n = current.pages.length;
    while (current.pages.some((p) => p.path === `page${n}`)) n++;
    edit({ ...current, pages: [...current.pages, { path: `page${n}`, title: '새 페이지', description: '', inNav: true, html: '<h1>새 페이지</h1>' }] });
    setSelected(current.pages.length);
  };
  const removePage = async () => {
    if (!current || !page || page.path === '') return;
    if (!(await confirmDialog(`'${page.title}' 페이지를 뺄까요? (저장해야 반영)`, { danger: true }))) return;
    edit({ ...current, pages: current.pages.filter((p) => p !== page) });
    setSelected(0);
  };
  const save = () =>
    action.run(async () => {
      if (!current) return;
      const r = await api<SaveResult>('/api/org/site/draft', { method: 'POST', org: m.orgId, body: { ...current, expectedVersion: d.draftVersion } });
      setSaved(r);
      setDoc(null);
      setChecked(false);
      await design.reload();
      setPreview({ v: 'draft', path: page?.path ?? '' });
    });
  const publish = async () => {
    if (!(await confirmDialog('미리보기로 확인한 초안을 홈페이지에 게시할까요? 지금 게시본은 직전 게시본으로 보관되어 되돌릴 수 있습니다.', { confirmLabel: '게시' }))) return;
    await action.run(async () => {
      await api('/api/org/site/publish', { method: 'POST', org: m.orgId, body: { confirmed: true, expectedVersion: d.draftVersion } });
      setChecked(false);
      await design.reload();
    });
  };
  const restore = async () => {
    if (!(await confirmDialog('직전 게시본으로 되돌릴까요? 지금 게시본은 직전 게시본 자리에 보관되어 한 번 더 누르면 다시 돌아옵니다.', { confirmLabel: '되돌리기' }))) return;
    await action.run(async () => {
      await api('/api/org/site/restore', { method: 'POST', org: m.orgId });
      await design.reload();
    });
  };
  const copyRules = async () => {
    const text = `${SITE_HTML_RULES}\n\n현재 초안(JSON):\n${JSON.stringify(current ?? { css: '', pages: [] }, null, 2)}`;
    await navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  const previewSrc = preview
    ? `/api/org/site/preview?org=${m.orgId}&v=${preview.v}&path=${encodeURIComponent(preview.path)}&t=${preview.v === 'draft' ? d.draftVersion : d.publishedAt ?? ''}`
    : null;
  const previewPages = preview?.v === 'published' ? d.publishedPages : (d.draft?.pages ?? []);

  return (
    <Section
      title="홈페이지 디자인"
      aside={
        d.publishedAt ? <Badge tone="ok">게시 {formatDate(d.publishedAt)}</Badge> : <Badge>게시 전(기본 모양으로 보임)</Badge>
      }
    >
      <p className="lead">
        디자인(HTML·CSS)은 직접 고치거나 기본 틀·외부 AI 로 만들고, 상호·주소·전화·영업시간·상품·가격은 자리표시로 넣습니다. 매장 정보가 바뀌면 디자인을 고치지 않아도
        홈페이지에 바로 반영됩니다. 저장한 초안은 미리보기로 확인한 뒤 게시해야 공개됩니다. 머리 메뉴와 아래 사업자 정보는 O4O 가 붙입니다.
      </p>
      <ErrorNote error={design.error ?? action.error} loads={[design, templates]} />
      {saved && (saved.removed.length > 0 || saved.cssRemoved.length > 0) && (
        <div className="note" role="status">
          저장하면서 지운 것:
          <ul>
            {saved.removed.map((r) => (
              <li key={r.path}>
                {r.path ? `/${r.path}` : '첫 페이지'}: {r.removed.join(', ')}
              </li>
            ))}
            {saved.cssRemoved.length > 0 && <li>CSS: {saved.cssRemoved.join(', ')}</li>}
          </ul>
        </div>
      )}

      {canManage && (
        <div className="row-actions">
          <span className="small muted">기본 틀:</span>
          {templates.data?.items.map((t) => (
            <button key={t.id} className="btn btn-sm" title={t.description} onClick={() => void startFrom(t)}>
              {t.name}
            </button>
          ))}
        </div>
      )}

      {!current ? (
        <Empty>아직 초안이 없습니다. 기본 틀을 고르거나 외부 AI 에게 만들게 하세요.</Empty>
      ) : (
        <div className="form">
          <div className="row-actions">
            <label>
              페이지
              <select value={current.pages.indexOf(page!)} onChange={(e) => setSelected(Number(e.target.value))}>
                {current.pages.map((p, i) => (
                  <option key={i} value={i}>
                    {pageLabel(p)}
                  </option>
                ))}
              </select>
            </label>
            {canManage && current.pages.length < SITE_PAGES_MAX && (
              <button className="btn btn-sm" onClick={addPage}>
                페이지 더하기
              </button>
            )}
            {canManage && page && page.path !== '' && (
              <button className="btn btn-sm btn-danger" onClick={() => void removePage()}>
                이 페이지 빼기
              </button>
            )}
          </div>
          {page && (
            <>
              <div className="grid-2">
                <label>
                  페이지 주소 <small>{page.path === '' ? '첫 페이지(바꿀 수 없음)' : '영문 소문자·숫자·하이픈'}</small>
                  <input value={page.path} disabled={!canManage || page.path === ''} onChange={(e) => editPage({ path: e.target.value.toLowerCase() })} />
                </label>
                <label>
                  메뉴 이름
                  <input value={page.title} maxLength={60} disabled={!canManage} onChange={(e) => editPage({ title: e.target.value })} />
                </label>
              </div>
              <label>
                검색 설명 <small>검색 결과에 보이는 한 줄(비우면 홈페이지 소개)</small>
                <input value={page.description} maxLength={200} disabled={!canManage} onChange={(e) => editPage({ description: e.target.value })} />
              </label>
              <label className="check">
                <input type="checkbox" checked={page.inNav} disabled={!canManage} onChange={(e) => editPage({ inNav: e.target.checked })} />
                메뉴에 보이기
              </label>
              <label>
                페이지 HTML
                <textarea className="code" rows={14} value={page.html} disabled={!canManage} spellCheck={false} onChange={(e) => editPage({ html: e.target.value })} />
              </label>
            </>
          )}
          <label>
            CSS <small>홈페이지 본문 영역에만 적용(body 는 본문 영역을 뜻함)</small>
            <textarea className="code" rows={8} value={current.css} disabled={!canManage} spellCheck={false} onChange={(e) => edit({ ...current, css: e.target.value })} />
          </label>
          <details>
            <summary>자리표시 목록</summary>
            <ul className="small">
              {Object.entries(siteFields).map(([k, v]) => (
                <li key={k}>
                  <code>{`{{${k}}}`}</code> {v}
                </li>
              ))}
              {Object.entries(siteBlocks).map(([k, v]) => (
                <li key={k}>
                  <code>{`{{block:${k}}}`}</code> {v}
                </li>
              ))}
              <li>
                <code>{'{{link:페이지주소}}'}</code> 다른 페이지 링크(첫 페이지는 <code>{'{{link:}}'}</code>)
              </li>
            </ul>
          </details>
          {canManage && (
            <div className="row-actions">
              <button className="btn btn-primary" disabled={action.busy || !dirty} onClick={() => void save()}>
                초안 저장
              </button>
              {dirty && (
                <button className="btn" onClick={() => setDoc(null)}>
                  고친 것 버리기
                </button>
              )}
              <span className="small muted">
                {dirty ? '저장하지 않은 고친 내용이 있습니다.' : d.draftUpdatedAt ? `초안 ${d.draftVersion}판 · ${formatDate(d.draftUpdatedAt)} 저장` : ''}
              </span>
            </div>
          )}
        </div>
      )}

      <h3>미리보기</h3>
      <div className="row-actions">
        <button className="btn btn-sm" disabled={!d.draft} onClick={() => setPreview({ v: 'draft', path: preview?.v === 'draft' ? preview.path : '' })}>
          초안 미리보기
        </button>
        <button className="btn btn-sm" disabled={!d.publishedAt} onClick={() => setPreview({ v: 'published', path: '' })}>
          게시본 보기
        </button>
        {preview && (
          <select aria-label="미리볼 페이지" value={preview.path} onChange={(e) => setPreview({ ...preview, path: e.target.value })}>
            {previewPages.map((p) => (
              <option key={p.path} value={p.path}>
                {pageLabel(p)}
              </option>
            ))}
          </select>
        )}
      </div>
      {previewSrc && <iframe className="preview-frame tall" title="홈페이지 미리보기" sandbox="" src={previewSrc} />}

      {canManage && (
        <>
          <h3>게시</h3>
          {d.draft && d.unpublishedChanges ? (
            <div className="form">
              <label className="check">
                <input type="checkbox" checked={checked} disabled={dirty} onChange={(e) => setChecked(e.target.checked)} />
                초안({d.draftVersion}판)을 미리보기로 확인했고, 효능·효과 단정 같은 잘못된 내용이 없습니다.
              </label>
              <div className="row-actions">
                <button className="btn btn-primary" disabled={action.busy || dirty || !checked} onClick={() => void publish()}>
                  게시
                </button>
                {!d.enabled && <span className="small text-warn">홈페이지 공개가 꺼져 있어 게시해도 손님에게는 보이지 않습니다.</span>}
              </div>
            </div>
          ) : (
            <p className="small muted">{d.draft ? '게시본이 초안과 같습니다.' : '게시할 초안이 없습니다.'}</p>
          )}
          {d.hasPrevious && (
            <p className="row-actions">
              <button className="btn btn-sm" disabled={action.busy} onClick={() => void restore()}>
                직전 게시본으로 되돌리기
              </button>
              <span className="small muted">{d.previousPublishedAt ? `${formatDate(d.previousPublishedAt)} 게시본` : ''}</span>
            </p>
          )}
        </>
      )}

      <details>
        <summary>외부 AI 로 만들기</summary>
        <p className="small">
          외부 AI 를 O4O 에 연결했다면 “우리 매장 홈페이지를 ○○ 느낌으로 만들어 초안으로 저장해 줘”라고 요청하세요. AI 는 <code>get_site_kit</code> 로 규칙·매장 정보를 보고{' '}
          <code>save_site_draft</code> 로 초안만 저장합니다. 게시는 여기서 미리보기로 확인한 뒤 합니다. 연결하지 않았다면 아래 규칙을 복사해 AI 에게 주고, 받은 HTML·CSS 를 위 칸에 붙여 넣으세요.
        </p>
        <button className="btn btn-sm" onClick={() => void copyRules()}>
          작성 규칙과 현재 초안 복사
        </button>
        {copied && <span className="small"> 복사했습니다.</span>}
      </details>
      <p className="small muted">
        독자 도메인(예: www.우리가게.kr) 직접 연결·맞춤 제작은 비표준 작업(유료)입니다. <a href="/support?kind=homepage">홈페이지 작업 문의</a>. 이미 가진 도메인은 도메인 업체의
        ‘포워딩(주소 넘겨주기)’ 기능으로 위 홈페이지 주소로 넘겨 쓸 수 있습니다.
      </p>
    </Section>
  );
}

interface PublicStatsData {
  days: number;
  totals: { site: number; content: number };
  byDay: { day: string; site: number; content: number }[];
  sitePages: { path: string; count: number }[];
  contents: { id: string; title: string; count: number }[];
}

/** 공개 페이지 익명 방문 수(하루 합계). 방문자 정보는 모으지 않는다 */
export function PublicStats({ m }: { m: MembershipView }) {
  const [days, setDays] = useState(30);
  const stats = useLoad(() => api<PublicStatsData>(`/api/org/public-stats?days=${days}`, { org: m.orgId }), [m.orgId, days]);
  const d = stats.data;
  return (
    <Section
      title="방문 통계"
      aside={
        <div className="tabs tabs-sm" role="tablist">
          {[7, 30, 90].map((n) => (
            <button key={n} role="tab" aria-selected={days === n} className={days === n ? 'is-active' : ''} onClick={() => setDays(n)}>
              {n}일
            </button>
          ))}
        </div>
      }
    >
      <p className="small muted">홈페이지·콘텐츠 공개 페이지를 연 횟수(하루 합계)입니다. 방문자 정보는 모으지 않고, 검색 로봇은 세지 않습니다.</p>
      <ErrorNote error={stats.error} loads={[stats]} />
      {d && (
        <>
          <p>
            홈페이지 <strong>{d.totals.site.toLocaleString('ko-KR')}</strong>회 · 콘텐츠 <strong>{d.totals.content.toLocaleString('ko-KR')}</strong>회
          </p>
          {!d.sitePages.length && !d.contents.length ? (
            <Empty>아직 방문 기록이 없습니다.</Empty>
          ) : (
            <div className="grid-2">
              <div>
                <p className="small">홈페이지 페이지별</p>
                <DataTable
                  caption="홈페이지 페이지별 방문"
                  rows={d.sitePages}
                  rowKey={(p) => p.path}
                  columns={[
                    { key: 'path', header: '페이지', cell: (p) => (p.path ? `/${p.path}` : '첫 페이지') },
                    { key: 'count', header: '방문', num: true, cell: (p) => p.count.toLocaleString('ko-KR') },
                  ]}
                />
              </div>
              <div>
                <p className="small">많이 본 콘텐츠</p>
                <DataTable
                  caption="많이 본 콘텐츠"
                  rows={d.contents}
                  rowKey={(c) => c.id}
                  columns={[
                    { key: 'title', header: '콘텐츠', cell: (c) => c.title },
                    { key: 'count', header: '조회', num: true, cell: (c) => c.count.toLocaleString('ko-KR') },
                  ]}
                />
              </div>
            </div>
          )}
        </>
      )}
    </Section>
  );
}
