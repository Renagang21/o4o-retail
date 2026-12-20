import { CONTENT_HTML_RULES, contentTemplatesFor, type ContentOrigin, type ContentStatus, type ContentTemplate } from '@o4o-retail/shared';
import { useRef, useState } from 'react';
import { api, type MembershipView, type Product } from '../api';
import { Badge, DataTable, Empty, ErrorNote, ListWorkspace, Section, formatDate, listState, useAction, useLoad, usePage, confirmDialog, useListQuery } from '../ui';
import { toUploadBase64 } from './Ledger';
import { Field } from '../parts/Field';

export interface ContentSummary {
  id: string;
  origin: ContentOrigin;
  status: ContentStatus;
  version: number;
  title: string;
  summary: string | null;
  onHomepage: boolean;
  productIds: string[];
  source: { contentId: string; orgName: string | null; version: number | null } | null;
  channel: string;
  updatedAt: string;
}
interface Rights {
  commercialUse: boolean;
  attributionRequired: boolean;
  attributionText: string | null;
}
interface ContentDetail extends ContentSummary {
  rights: Rights;
  body: string;
  products: { id: string; name: string; barcode: string | null }[];
  publicKey: string | null;
  publicOrigin?: string;
  usage: { qrCodes: { id: string; label: string; active: boolean }[]; screens: { id: string; name: string; enabled: boolean }[] };
  removed?: string[];
}
interface Shared {
  id: string;
  title: string;
  summary: string | null;
  supplierName: string;
  sourceKind: 'supplier' | 'cooperative';
  rights: Rights;
  version: number;
  updatedAt: string;
  copies: number;
  newerThanCopy: boolean;
}
interface Asset {
  id: string;
  name: string;
  size: number;
  path: string;
  rightsTermsVersion: string | null;
  copiedFrom: string | null;
}

export const originLabel: Record<ContentOrigin, string> = { own: '매장 제작', copy: '공급자 자료 사본', original: '공급자 원본' };
export const statusLabel: Record<ContentStatus, [string, 'neutral' | 'ok' | 'warn']> = {
  draft: ['초안(비공개)', 'warn'],
  ready: ['사용 중', 'ok'],
  archived: ['공개 중단', 'neutral'],
};

/**
 * 콘텐츠 자료함. 외부 AI 가 저장한 초안·직접 만든 자료·공급자 자료 사본을 한곳에서 관리한다.
 * 공개(QR·TV·홈페이지)는 '공개 채널' 메뉴에서 채널마다 따로 켠다.
 */
/** view 를 주면 업무 메뉴의 항목 줄이 고른 화면 하나만 낸다(안쪽 탭 줄 없음) */
export function Contents({ m, view: fixed }: { m: MembershipView; view?: 'library' | 'shared' }) {
  const isStore = m.kind === 'store';
  const canWrite = m.role !== 'staff';
  const [picked, setView] = useState<'library' | 'shared'>('library');
  const view = fixed ?? picked;
  const [open, setOpen] = useState<string | 'new' | null>(null);

  if (open) return <ContentEditor m={m} id={open === 'new' ? null : open} canWrite={canWrite} onClose={() => setOpen(null)} onOpen={setOpen} />;
  return (
    <div className="stack">
      {isStore && canWrite && !fixed && (
        <div className="tabs tabs-sm" role="tablist">
          <button role="tab" aria-selected={view === 'library'} className={view === 'library' ? 'is-active' : ''} onClick={() => setView('library')}>
            우리 자료함
          </button>
          <button role="tab" aria-selected={view === 'shared'} className={view === 'shared' ? 'is-active' : ''} onClick={() => setView('shared')}>
            공급자 자료 가져오기
          </button>
        </div>
      )}
      {view === 'library' ? <Library m={m} canWrite={canWrite} onOpen={setOpen} /> : <SharedList m={m} onOpen={setOpen} />}
    </div>
  );
}

function Library({ m, canWrite, onOpen }: { m: MembershipView; canWrite: boolean; onOpen: (id: string) => void }) {
  // 상태 거르기는 주소(?contents.status=)에 남는다
  const [lq, setLq] = useListQuery('contents', { status: '' });
  const status = lq.status as ContentStatus | '';
  const setStatus = (s: ContentStatus | '') => setLq({ status: s });
  const list = useLoad(
    () => api<{ items: ContentSummary[] }>(`/api/org/contents${status ? `?status=${status}` : ''}`, { org: m.orgId }),
    [m.orgId, status],
  );
  const page = usePage(list.data?.items, [m.orgId, status]);
  return (
    <>
      {canWrite && <AiGuide m={m} />}
      <ListWorkspace
        title={m.kind === 'supplier' ? '공급자 콘텐츠 원본' : m.kind === 'cooperative' ? '협업체 자료(회원 매장에 공유)' : '콘텐츠 자료함'}
        actions={
          canWrite && (
            <button className="btn btn-primary btn-sm" onClick={() => onOpen('new')}>
              새 콘텐츠
            </button>
          )
        }
        filters={
          <div className="form-inline">
            <select aria-label="상태" value={status} onChange={(e) => setStatus(e.target.value as ContentStatus | '')}>
              <option value="">전체 상태</option>
              {(Object.keys(statusLabel) as ContentStatus[]).map((s) => (
                <option key={s} value={s}>
                  {statusLabel[s][0]}
                </option>
              ))}
            </select>
          </div>
        }
        {...listState(list)}
        isEmpty={!list.data?.items.length}
        filterActive={!!status}
        emptyMessage="아직 콘텐츠가 없습니다."
        noResultsMessage="이 상태의 콘텐츠가 없습니다."
        pagination={page.pagination}
      >
        <DataTable
          caption="콘텐츠 목록"
          rows={page.rows}
          rowKey={(c) => c.id}
          columns={[
            {
              key: 'title',
              header: '제목',
              sort: (c) => c.title,
              cell: (c) => (
                <>
                  <button className="link" onClick={() => onOpen(c.id)}>
                    <strong>{c.title}</strong>
                  </button>
                  {c.onHomepage && <span className="small muted"> · 홈페이지</span>}
                  {c.channel.startsWith('mcp:') && <span className="small muted"> · 외부 AI 작성</span>}
                </>
              ),
            },
            { key: 'origin', header: '구분', sort: (c) => c.origin, cell: (c) => <span className="small">{originLabel[c.origin]}</span> },
            { key: 'products', header: '상품', num: true, sort: (c) => c.productIds.length, cell: (c) => c.productIds.length || '—' },
            {
              key: 'status',
              header: '상태',
              sort: (c) => c.status,
              cell: (c) => <Badge tone={statusLabel[c.status][1]}>{statusLabel[c.status][0]}</Badge>,
            },
            { key: 'updatedAt', header: '고친 때', sort: (c) => c.updatedAt, cell: (c) => formatDate(c.updatedAt) },
          ]}
          menu={(c) => ({ name: c.title, actions: [], inline: { label: '열기', onClick: () => onOpen(c.id) } })}
        />
      </ListWorkspace>
    </>
  );
}

function AiGuide({ m }: { m: MembershipView }) {
  const [copied, setCopied] = useState(false);
  const prompt = `우리 ${m.kind === 'supplier' ? '공급 상품' : '매장'} 안내 콘텐츠를 HTML 조각으로 만들어 주세요.\n\n${CONTENT_HTML_RULES}`;
  return (
    <Section title="외부 AI 로 만들기">
      <ol className="steps">
        <li>
          AI 연결(MCP)을 했다면 AI 에게 <b>"이 안내문을 내 자료함에 저장해 줘"</b> 라고 하세요. 비공개 초안으로 저장됩니다.
        </li>
        <li>연결하지 않았다면 아래 작성 규칙을 AI 에게 붙여 넣고, 받은 HTML 을 [새 콘텐츠] 본문에 붙여 넣으세요.</li>
        <li>미리보기로 확인한 뒤 [사용하기] 로 바꾸고, 공개 채널 메뉴에서 QR·TV·홈페이지에 내보냅니다.</li>
      </ol>
      <div className="row-actions">
        <button
          className="btn btn-sm"
          onClick={() => void navigator.clipboard.writeText(prompt).then(() => setCopied(true))}
        >
          작성 규칙 복사
        </button>
        {copied && <span className="small muted">복사했습니다.</span>}
      </div>
    </Section>
  );
}

function SharedList({ m, onOpen }: { m: MembershipView; onOpen: (id: string) => void }) {
  const list = useLoad(() => api<{ items: Shared[] }>('/api/org/shared-contents', { org: m.orgId }), [m.orgId]);
  const [preview, setPreview] = useState<string | null>(null);
  const action = useAction();
  const importIt = (id: string) =>
    action.run(async () => {
      const copy = await api<ContentDetail>('/api/org/shared-contents/import', {
        method: 'POST',
        org: m.orgId,
        body: { requestId: crypto.randomUUID(), sourceId: id },
      });
      onOpen(copy.id);
    });
  const page = usePage(list.data?.items, m.orgId);
  return (
    <ListWorkspace
      title="공급자가 공유한 콘텐츠"
      {...listState(list)}
      isEmpty={!list.data?.items.length}
      emptyMessage="공유된 공급자 콘텐츠가 없습니다."
      pagination={page.pagination}
    >
      <p className="lead">
        가져오면 우리 매장 사본(초안)이 생깁니다. 사본은 마음대로 고칠 수 있고, 공급자가 원본을 고쳐도 사본은 바뀌지 않습니다.
      </p>
      <ErrorNote error={action.error} />
      <DataTable
        caption="공급자가 공유한 콘텐츠"
        rows={page.rows}
        rowKey={(s) => s.id}
        columns={[
          {
            key: 'title',
            header: '제목',
            sort: (s) => s.title,
            cell: (s) => (
              <>
                <strong>{s.title}</strong>
                {s.summary && <div className="small muted">{s.summary}</div>}
              </>
            ),
          },
          {
            key: 'supplier',
            header: '공급자',
            sort: (s) => s.supplierName,
            cell: (s) => (
              <span className="small">
                {s.supplierName}
                {s.sourceKind === 'cooperative' && <div className="muted">협업체 자료</div>}
                {!s.rights.commercialUse && <div className="text-warn">상업 이용 불가(참고만)</div>}
                {s.rights.attributionRequired && <div className="muted">출처 표시: {s.rights.attributionText}</div>}
              </span>
            ),
          },
          {
            key: 'copies',
            header: '가져간 사본',
            cell: (s) => (
              <span className="small">
                {s.copies ? `${s.copies}개` : '—'}
                {s.newerThanCopy && <div className="text-warn">원본이 바뀌었습니다</div>}
              </span>
            ),
          },
        ]}
        expand={(s) =>
          preview === s.id ? (
            <iframe className="preview-frame" title={`${s.title} 미리보기`} sandbox="" src={`/api/org/shared-contents/${s.id}/preview?org=${m.orgId}`} />
          ) : null
        }
        menu={(s) => ({
          name: s.title,
          inline: { label: '가져오기', hidden: !s.rights.commercialUse, onClick: () => void importIt(s.id) },
          actions: [{ label: preview === s.id ? '미리보기 닫기' : '미리보기', onClick: () => setPreview(preview === s.id ? null : s.id) }],
        })}
      />
    </ListWorkspace>
  );
}

function ContentEditor({
  m,
  id,
  canWrite,
  onClose,
  onOpen,
}: {
  m: MembershipView;
  id: string | null;
  canWrite: boolean;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const isStore = m.kind === 'store';
  const detail = useLoad(() => (id ? api<ContentDetail>(`/api/org/contents/${id}`, { org: m.orgId }) : Promise.resolve(null)), [id, m.orgId]);
  const d = detail.data;
  const [form, setForm] = useState<{ title: string; summary: string; body: string; products: { id: string; name: string }[]; rights: Rights } | null>(null);
  /** 원본을 만드는 공급자·협업체만 이용 권리를 정한다 */
  const ownsRights = m.kind === 'supplier' || m.kind === 'cooperative';
  const [removed, setRemoved] = useState<string[]>([]);
  const action = useAction();
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  // 불러온 내용으로 편집칸을 채운다 (저장 뒤에도 서버가 정제한 본문으로 다시 채운다)
  const loadedKey = d ? `${d.id}:${d.version}` : 'new';
  const [formKey, setFormKey] = useState<string | null>(null);
  if (formKey !== loadedKey && (d || !id)) {
    setFormKey(loadedKey);
    setForm({ title: d?.title ?? '', summary: d?.summary ?? '', body: d?.body ?? '', products: d?.products ?? [], rights: d?.rights ?? { commercialUse: true, attributionRequired: false, attributionText: null } });
  }
  const dirty =
    !!form && (!d || form.title !== d.title || form.summary !== (d.summary ?? '') || form.body !== d.body || form.products.map((p) => p.id).join() !== d.productIds.join() || (ownsRights && JSON.stringify(form.rights) !== JSON.stringify(d.rights)));

  const save = () =>
    action.run(async () => {
      if (!form) return;
      const saved = await api<ContentDetail>('/api/org/contents', {
        method: 'POST',
        org: m.orgId,
        body: {
          requestId: crypto.randomUUID(),
          ...(d ? { contentId: d.id, expectedVersion: d.version } : {}),
          title: form.title,
          summary: form.summary,
          body: form.body,
          productIds: form.products.map((p) => p.id),
          ...(ownsRights ? { rights: form.rights } : {}),
        },
      });
      setRemoved(saved.removed ?? []);
      if (!d) onOpen(saved.id);
      else await detail.reload();
    });
  const setStatus = (status: ContentStatus) =>
    action.run(async () => {
      await api(`/api/org/contents/${d!.id}/status`, { method: 'POST', org: m.orgId, body: { expectedVersion: d!.version, status } });
      await detail.reload();
    });
  const setHomepage = (onHomepage: boolean) =>
    action.run(async () => {
      await api(`/api/org/contents/${d!.id}/homepage`, { method: 'POST', org: m.orgId, body: { onHomepage } });
      await detail.reload();
    });
  const remove = () =>
    action.run(async () => {
      if (
        !(await confirmDialog(
          `이 콘텐츠를 완전히 지울까요? 되돌릴 수 없습니다. 공개만 멈추려면 '공개 중단'을 쓰세요.${m.kind === 'store' ? '' : ' 이미 매장이 가져간 사본은 그 매장의 자료라 지워지지 않습니다.'}`,
          { confirmLabel: '완전히 지우기', danger: true },
        ))
      )
        return;
      await api(`/api/org/contents/${d!.id}/delete`, { method: 'POST', org: m.orgId, body: { expectedVersion: d!.version } });
      onClose();
    });
  const applyTemplate = async (t: ContentTemplate) => {
    if (!form) return;
    if ((form.title || form.summary || form.body) && !(await confirmDialog(`‘${t.label}’ 틀로 바꿀까요? 지금 적은 제목·요약·본문은 지워집니다.`, { confirmLabel: '틀로 바꾸기' }))) return;
    setForm({ ...form, title: t.title, summary: t.summary, body: t.body });
  };
  const insert = (html: string) => {
    if (!form) return;
    const el = bodyRef.current;
    // 본문 칸에 커서가 있으면 그 자리에, 아니면 끝에 넣는다
    const at = el && document.activeElement === el ? el.selectionEnd : form.body.length;
    setForm({ ...form, body: form.body.slice(0, at) + html + form.body.slice(at) });
  };

  return (
    <div className="stack">
      <div className="row-actions">
        <button className="btn btn-sm" onClick={onClose}>
          ← 자료함
        </button>
        {d && (
          <>
            <Badge tone={statusLabel[d.status][1]}>{statusLabel[d.status][0]}</Badge>
            <span className="small muted">
              {originLabel[d.origin]} · 판 {d.version}
              {d.source && ` · ${d.source.orgName ?? '공급자'} 원본 ${d.source.version}판에서 가져옴`}
            </span>
          </>
        )}
      </div>
      <ErrorNote error={detail.error ?? action.error} loads={[detail]} />
      {removed.length > 0 && (
        <div className="note note-info" role="status">
          <strong>저장하면서 안전하지 않은 내용을 지웠습니다.</strong>
          <span>{removed.join(', ')}</span>
        </div>
      )}
      {form && (
        <div className="content-layout">
          <Section title={d ? '내용' : '새 콘텐츠'}>
            <div className="form">
              {!d && canWrite && (
                <Field label="틀에서 시작" hint="고르면 제목·요약·본문이 채워집니다. [ ] 자리를 고쳐 쓰세요.">
                  <select
                    value=""
                    onChange={(e) => {
                      const t = contentTemplatesFor(m.kind).find((x) => x.id === e.target.value);
                      if (t) void applyTemplate(t);
                    }}
                  >
                    <option value="">틀 고르기…</option>
                    {contentTemplatesFor(m.kind).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <label>
                제목
                <input value={form.title} maxLength={120} disabled={!canWrite} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </label>
              <label>
                요약 <small>목록·홈페이지 카드에 보입니다</small>
                <input value={form.summary} maxLength={300} disabled={!canWrite} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
              </label>
              {ownsRights && (
                <fieldset className="plain stack-sm">
                  <legend>이용 권리(매장이 가져가 쓸 때)</legend>
                  <label className="check">
                    <input type="checkbox" checked={form.rights.commercialUse} disabled={!canWrite} onChange={(e) => setForm({ ...form, rights: { ...form.rights, commercialUse: e.target.checked } })} />{' '}
                    매장 홍보(상업적 이용) 허용 — 끄면 매장은 미리보기로 참고만 하고 가져갈 수 없습니다
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={form.rights.attributionRequired} disabled={!canWrite} onChange={(e) => setForm({ ...form, rights: { ...form.rights, attributionRequired: e.target.checked } })} /> 출처 표시 필요
                  </label>
                  {form.rights.attributionRequired && (
                    <input
                      value={form.rights.attributionText ?? ''}
                      maxLength={120}
                      placeholder="공개 화면에 보일 출처 문구(예: 자료 제공 ○○협동조합)"
                      disabled={!canWrite}
                      onChange={(e) => setForm({ ...form, rights: { ...form.rights, attributionText: e.target.value } })}
                      aria-label="출처 표시 문구"
                    />
                  )}
                </fieldset>
              )}
              {!ownsRights && d?.rights.attributionRequired && <p className="small muted">출처 표시: {d.rights.attributionText} (공개 화면에 함께 보입니다)</p>}
              <label>
                본문 (HTML)
                <textarea
                  ref={bodyRef}
                  rows={14}
                  value={form.body}
                  disabled={!canWrite}
                  onChange={(e) => setForm({ ...form, body: e.target.value })}
                  placeholder="<h2>제목</h2><p>안내 내용</p>"
                />
                <small>스크립트·외부 이미지·이벤트 속성은 저장할 때 지워집니다.</small>
              </label>
              <ProductPicker m={m} value={form.products} disabled={!canWrite} onChange={(products) => setForm({ ...form, products })} />
            </div>
            {canWrite && (
              <div className="row-actions">
                <button className="btn btn-primary" disabled={action.busy || !dirty || !form.title.trim()} onClick={() => void save()}>
                  {d ? '고친 내용 저장' : '초안으로 저장'}
                </button>
                {d && !dirty && d.status !== 'ready' && (
                  <button className="btn" disabled={action.busy} onClick={() => void setStatus('ready')}>
                    {m.kind === 'supplier' ? '매장에 공유하기' : m.kind === 'cooperative' ? '회원 매장에 공유하기' : '사용하기'}
                  </button>
                )}
                {d && d.status === 'ready' && (
                  <button className="btn" disabled={action.busy} onClick={() => void setStatus('draft')}>
                    초안으로 되돌리기
                  </button>
                )}
                {d && d.status !== 'archived' && (
                  <button
                    className="btn"
                    disabled={action.busy}
                    title="공개 화면·홈페이지·공유 목록에서 내리고 자료는 남깁니다. 다시 사용하기로 되돌릴 수 있습니다."
                    onClick={() => void setStatus('archived')}
                  >
                    공개 중단
                  </button>
                )}
                {d && d.status !== 'ready' && (
                  <button className="btn" disabled={action.busy} onClick={() => void remove()}>
                    지우기
                  </button>
                )}
              </div>
            )}
            {dirty && d && <p className="small text-warn">저장하지 않은 변경이 있습니다. 미리보기는 저장한 내용입니다.</p>}
          </Section>
          <div className="stack">
            {d && (
              <Section title="미리보기">
                <iframe
                  key={loadedKey}
                  className="preview-frame tall"
                  title="콘텐츠 미리보기"
                  sandbox=""
                  src={`/api/org/contents/${d.id}/preview?org=${m.orgId}`}
                />
              </Section>
            )}
            {canWrite && <Assets m={m} onInsert={(a) => insert(`<img src="${a.path}" alt="${a.name.replace(/"/g, '')}">`)} />}
            {d && isStore && (
              <Section title="공개와 활용">
                <label className="check">
                  <input type="checkbox" checked={d.onHomepage} disabled={!canWrite || action.busy} onChange={(e) => void setHomepage(e.target.checked)} />
                  홈페이지에 올리기
                </label>
                <ul className="plain small">
                  <li>QR: {d.usage.qrCodes.length ? d.usage.qrCodes.map((q) => `${q.label}${q.active ? '' : '(꺼짐)'}`).join(', ') : '없음'}</li>
                  <li>화면: {d.usage.screens.length ? d.usage.screens.map((s) => `${s.name}${s.enabled ? '' : '(꺼짐)'}`).join(', ') : '없음'}</li>
                </ul>
                {d.status !== 'ready' && <p className="small text-warn">사용 중(ready)이 아니면 어느 채널에도 나가지 않습니다.</p>}
                {d.status === 'ready' && d.publicKey && (
                  <p className="small">
                    공개 주소{' '}
                    <a className="mono" href={`${d.publicOrigin ?? window.location.origin}/pub/c/${d.publicKey}`} target="_blank" rel="noopener noreferrer">
                      {`${d.publicOrigin ?? window.location.origin}/pub/c/${d.publicKey}`}
                    </a>
                    <br />
                    <span className="muted">홈페이지·QR·TV 화면 중 한 곳에 지금 나가 있을 때만 열립니다.</span>
                  </p>
                )}
                <Pop m={m} d={d} />
              </Section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ProductPicker({
  m,
  value,
  disabled,
  onChange,
}: {
  m: MembershipView;
  value: { id: string; name: string }[];
  disabled: boolean;
  onChange: (v: { id: string; name: string }[]) => void;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Product[] | null>(null);
  const [lastPageFull, setLastPageFull] = useState(false);
  const action = useAction();
  const PAGE = 50;
  const search = (more = false) =>
    action.run(async () => {
      const t = q.trim();
      const param = /^[0-9]{8,14}$/.test(t) ? `barcode=${t}` : `q=${encodeURIComponent(t)}`;
      const offset = more ? (results?.length ?? 0) : 0;
      const page = await api<Product[]>(`/api/products?${param}&offset=${offset}`, { org: m.orgId });
      setResults(more ? [...(results ?? []), ...page] : page);
      setLastPageFull(page.length === PAGE);
    });
  return (
    <div className="field">
      연결 상품 <small className="muted">상품 QR·POP 에 함께 쓰입니다. 상품 정보는 바뀌지 않습니다.</small>
      <div className="chips">
        {value.map((p) => (
          <span key={p.id} className="chip">
            {p.name}
            {!disabled && (
              <button type="button" aria-label={`${p.name} 빼기`} onClick={() => onChange(value.filter((x) => x.id !== p.id))}>
                ×
              </button>
            )}
          </span>
        ))}
        {!value.length && <span className="small muted">없음</span>}
      </div>
      {!disabled && (
        <form
          className="form-inline"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <input aria-label="상품 검색" placeholder="상품명 또는 바코드" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn btn-sm" disabled={!q.trim() || action.busy}>
            검색
          </button>
        </form>
      )}
      <ErrorNote error={action.error} />
      {results && (
        <ul className="pick">
          {!results.length && <li className="small muted">찾은 상품이 없습니다.</li>}
          {results.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="link"
                disabled={value.some((v) => v.id === p.id)}
                onClick={() => {
                  onChange([...value, { id: p.id, name: p.name }]);
                  setResults(null);
                  setQ('');
                }}
              >
                + {p.name} {p.barcode && <span className="mono">{p.barcode}</span>}
              </button>
            </li>
          ))}
          {lastPageFull && (
            <li>
              <button type="button" className="btn btn-sm" disabled={action.busy} onClick={() => void search(true)}>
                더 보기
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function Assets({ m, onInsert }: { m: MembershipView; onInsert: (a: Asset) => void }) {
  const list = useLoad(
    () => api<{ items: Asset[]; usedBytes: number; quotaBytes: number; rightsTerms: { version: string; text: string } }>('/api/org/content-assets', { org: m.orgId }),
    [m.orgId],
  );
  const action = useAction();
  // 공급자는 이미지마다 사용 권리 확인·동의가 필요하다(동의한 문안 판을 기록)
  const needRights = m.kind === 'supplier' || m.kind === 'cooperative';
  const [rights, setRights] = useState(false);
  const terms = list.data?.rightsTerms;
  const upload = (file: File) =>
    action.run(async () => {
      await api('/api/org/content-assets', {
        method: 'POST',
        org: m.orgId,
        body: {
          name: file.name.slice(0, 120),
          dataBase64: await toUploadBase64(file),
          ...(rights && terms ? { rightsConfirmed: true, rightsTermsVersion: terms.version } : {}),
        },
      });
      await list.reload();
    });
  const remove = (a: Asset) =>
    action.run(async () => {
      if (!(await confirmDialog(`이미지 「${a.name}」을 지울까요? 본문에 넣은 이미지도 보이지 않게 됩니다.`, { confirmLabel: '지우기', danger: true }))) return;
      await api(`/api/org/content-assets/${a.id}/delete`, { method: 'POST', org: m.orgId });
      await list.reload();
    });
  const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)}MB`;
  return (
    <Section title="이미지" aside={list.data && <span className="small muted">{mb(list.data.usedBytes)} / {mb(list.data.quotaBytes)}</span>}>
      {needRights && terms && (
        <label className="check">
          <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
          <span>
            <strong>사용 권리 확인·동의</strong> ({terms.version} 판) <span className="small">{terms.text}</span>
          </span>
        </label>
      )}
      <label className="field">
        이미지 올리기 <small className="muted">JPEG·PNG·WebP. 2MB 넘는 사진은 줄여서 올립니다.</small>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={action.busy || (needRights && !rights)}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void upload(f);
          }}
        />
      </label>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {!!list.data?.items.length && (
        <div className="photo-list">
          {list.data.items.map((a) => (
            <figure key={a.id}>
              <img src={a.path} alt={a.name} />
              {a.rightsTermsVersion && (
                <div className="small muted">{a.copiedFrom ? '공급자 권리 확인' : '권리 확인'} {a.rightsTermsVersion} 판</div>
              )}
              <figcaption className="small row-actions">
                <button className="link" onClick={() => onInsert(a)}>
                  본문에 넣기
                </button>
                <button className="link" disabled={action.busy} onClick={() => void remove(a)}>
                  지우기
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </Section>
  );
}

interface QrLite {
  id: string;
  label: string;
}

function Pop({ m, d }: { m: MembershipView; d: ContentDetail }) {
  const qrs = useLoad(() => api<{ items: QrLite[] }>('/api/org/qr-codes', { org: m.orgId }), [m.orgId]);
  // 가격은 취급상품 판매가라 취급상품인 상품만 고를 수 있다(아니면 서버가 거절해 새 창에 오류가 뜬다)
  const listings = useLoad(() => api<{ product: { id: string } }[]>('/api/org/listings', { org: m.orgId }), [m.orgId]);
  const listed = new Set((listings.data ?? []).map((l) => l.product.id));
  const choices = d.products.filter((p) => listed.has(p.id));
  const [layout, setLayout] = useState<'a4' | 'a5' | 'card'>('a4');
  // 처음에는 첫 취급상품, 사람이 고르면 그 값('상품·가격 없이' 포함)
  const [picked, setProductId] = useState<string | null>(null);
  const productId = picked === '' || (picked && choices.some((p) => p.id === picked)) ? picked : (choices[0]?.id ?? '');
  const [qrId, setQrId] = useState('');
  const url = `/api/org/contents/${d.id}/pop?org=${m.orgId}&layout=${layout}${productId ? `&productId=${productId}` : ''}${qrId ? `&qrId=${qrId}` : ''}`;
  return (
    <div className="pop-box">
      <h3>POP 인쇄</h3>
      <div className="form-inline">
        <select aria-label="POP 크기" value={layout} onChange={(e) => setLayout(e.target.value as typeof layout)}>
          <option value="a4">A4</option>
          <option value="a5">A5</option>
          <option value="card">가격표 카드</option>
        </select>
        <select aria-label="POP 상품" value={productId} onChange={(e) => setProductId(e.target.value)}>
          <option value="">상품·가격 없이</option>
          {choices.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select aria-label="POP QR" value={qrId} onChange={(e) => setQrId(e.target.value)}>
          <option value="">QR 없이</option>
          {qrs.data?.items.map((q) => (
            <option key={q.id} value={q.id}>
              QR: {q.label}
            </option>
          ))}
        </select>
      </div>
      <a className="btn btn-sm" href={url} target="_blank" rel="noopener">
        인쇄용으로 열기
      </a>
      <span className="small muted">
        새 창에서 브라우저 인쇄(Ctrl+P)를 쓰세요. 가격은 취급상품의 판매가입니다.
        {d.products.length > choices.length && listings.data && ' 취급상품이 아닌 연결 상품은 고를 수 없습니다(먼저 취급상품에 추가하세요).'}
      </span>
    </div>
  );
}
