import { articleKindLabel, articleKinds, type ArticleKind } from '@o4o-retail/shared';
import { useState } from 'react';
import { api } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad, promptDialog } from '../ui';

interface Report {
  id: string;
  targetType: 'post' | 'comment';
  targetId: string;
  postId: string | null;
  reason: string;
  excerpt: string | null;
  reporterName: string;
  reportCount: number;
  createdAt: string;
}
interface ForumRequest {
  id: string;
  name: string;
  slug: string;
  kind: string;
  description: string;
  status: string;
  requesterName: string;
  requesterEmail: string;
  createdAt: string;
}
interface Article {
  id: string;
  kind: ArticleKind;
  title: string;
  summary: string;
  body: string;
  linkUrl: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

interface AdminPost {
  id: string;
  title: string;
  status: 'published' | 'hidden';
  pinned: boolean;
  createdAt: string;
  forumName: string;
  authorName: string;
}
interface HiddenComment {
  id: string;
  body: string;
  postTitle: string;
  authorName: string;
  createdAt: string;
}

const blank = { kind: 'notice' as ArticleKind, title: '', summary: '', body: '', linkUrl: '', published: false };

/** 플랫폼 운영자: 커뮤니티 신고·포럼 개설 요청·운영 글 */
export function AdminCommunity() {
  const reports = useLoad(() => api<Report[]>('/api/admin/community/reports'), []);
  const requests = useLoad(() => api<ForumRequest[]>('/api/admin/community/forum-requests'), []);
  const articles = useLoad(() => api<Article[]>('/api/admin/community/articles'), []);
  const posts = useLoad(() => api<AdminPost[]>('/api/admin/community/posts'), []);
  const hiddenComments = useLoad(() => api<HiddenComment[]>('/api/admin/community/comments'), []);
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const action = useAction();
  const run = (fn: () => Promise<unknown>, reload: { reload: () => Promise<void> }) =>
    action.run(async () => {
      await fn();
      await reload.reload();
    });
  return (
    <>
      <Section title="커뮤니티 신고" aside={<span className="muted">{reports.data?.length ?? 0}건</span>}>
        <ErrorNote error={action.error ?? reports.error} loads={[reports]} />
        {reports.data?.length === 0 && <Empty>처리할 신고가 없습니다.</Empty>}
        <table className="table table-stack">
          <tbody>
            {reports.data?.map((r) => (
              <tr key={r.id}>
                <td>
                  <Badge>{r.targetType === 'post' ? '글' : '댓글'}</Badge> {r.excerpt}
                  <div className="muted small">
                    사유: {r.reason} · {r.reporterName} · 신고 {r.reportCount}건
                  </div>
                </td>
                <td className="muted small">{formatDate(r.createdAt)}</td>
                <td className="actions">
                  <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => run(() => api(`/api/admin/community/reports/${r.id}/resolve`, { method: 'POST', body: { action: 'hide' } }), reports)}>
                    가리기
                  </button>
                  <button className="btn btn-sm" disabled={action.busy} onClick={() => run(() => api(`/api/admin/community/reports/${r.id}/resolve`, { method: 'POST', body: { action: 'dismiss' } }), reports)}>
                    문제없음
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="포럼 개설 요청">
        <ErrorNote error={requests.error} loads={[requests]} />
        {requests.data?.length === 0 && <Empty>요청이 없습니다.</Empty>}
        <table className="table table-stack">
          <tbody>
            {requests.data?.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.name} <span className="muted small">/{r.slug}</span> <Badge>{r.kind === 'private' ? '회원 전용' : '공개'}</Badge>
                  <div className="muted small">
                    {r.requesterName} ({r.requesterEmail}) · {r.description}
                  </div>
                </td>
                <td className="muted small">{formatDate(r.createdAt)}</td>
                <td className="actions">
                  {r.status === 'pending' ? (
                    <>
                      <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => run(() => api(`/api/admin/community/forum-requests/${r.id}/approve`, { method: 'POST', body: {} }), requests)}>
                        개설
                      </button>
                      <button
                        className="btn btn-sm"
                        disabled={action.busy}
                        onClick={async () => {
                          const comment = await promptDialog('게시판 개설 요청을 반려합니다.', { label: '반려 사유(요청자에게 보임)', multiline: true, confirmLabel: '반려', danger: true });
                          if (comment === null) return;
                          void run(() => api(`/api/admin/community/forum-requests/${r.id}/reject`, { method: 'POST', body: comment ? { comment } : {} }), requests);
                        }}
                      >
                        반려
                      </button>
                    </>
                  ) : (
                    <Badge tone={r.status === 'approved' ? 'ok' : 'bad'}>{r.status === 'approved' ? '개설됨' : '반려'}</Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="커뮤니티 운영 글(공지·소식·콘텐츠·자료)">
        <form
          className="stack-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            const body = { ...form, linkUrl: form.linkUrl.trim() || null };
            if (await action.run(() => api(editing ? `/api/admin/community/articles/${editing}` : '/api/admin/community/articles', { method: 'POST', body }))) {
              setForm(blank);
              setEditing(null);
              await articles.reload();
            }
          }}
        >
          <div className="form-inline">
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as ArticleKind })} aria-label="운영 글 종류">
              {articleKinds.map((k) => (
                <option key={k} value={k}>
                  {articleKindLabel[k]}
                </option>
              ))}
            </select>
            <input placeholder="제목" value={form.title} minLength={2} maxLength={200} required onChange={(e) => setForm({ ...form, title: e.target.value })} aria-label="운영 글 제목" />
          </div>
          <input placeholder="요약(선택)" value={form.summary} maxLength={500} onChange={(e) => setForm({ ...form, summary: e.target.value })} aria-label="운영 글 요약" />
          <textarea rows={5} maxLength={20000} placeholder="내용" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} aria-label="운영 글 내용" />
          <input type="url" placeholder="자료 링크(https, 선택)" value={form.linkUrl} onChange={(e) => setForm({ ...form, linkUrl: e.target.value })} aria-label="자료 링크" />
          <label className="check">
            <input type="checkbox" checked={form.published} onChange={(e) => setForm({ ...form, published: e.target.checked })} /> 게시(회원에게 보임)
          </label>
          <div className="form-inline">
            <button className="btn btn-primary" disabled={action.busy}>
              {editing ? '고쳐 저장' : '새 글 저장'}
            </button>
            {editing && (
              <button type="button" className="btn" onClick={() => (setEditing(null), setForm(blank))}>
                취소
              </button>
            )}
          </div>
        </form>
        <ErrorNote error={articles.error} loads={[articles]} />
        <ul className="plain">
          {articles.data?.map((a) => (
            <li key={a.id}>
              <Badge>{articleKindLabel[a.kind]}</Badge> {a.title} {a.publishedAt ? <Badge tone="ok">게시</Badge> : <Badge>초안</Badge>}{' '}
              <button
                className="link"
                onClick={() => {
                  setEditing(a.id);
                  setForm({ kind: a.kind, title: a.title, summary: a.summary, body: a.body, linkUrl: a.linkUrl ?? '', published: !!a.publishedAt });
                }}
              >
                고치기
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="커뮤니티 글 관리" aside={<span className="muted">최근 100건 · 고정·숨김은 여기서만</span>}>
        <ErrorNote error={posts.error} loads={[posts]} />
        {posts.data?.length === 0 && <Empty>글이 없습니다.</Empty>}
        {!!posts.data?.length && (
          <table className="table table-stack">
            <tbody>
              {posts.data.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.title} {p.pinned && <Badge tone="ok">고정</Badge>} {p.status === 'hidden' && <Badge tone="warn">숨김</Badge>}
                    <div className="muted small">
                      {p.forumName} · {p.authorName} · {formatDate(p.createdAt)}
                    </div>
                  </td>
                  <td className="actions">
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => run(() => api(`/api/admin/community/posts/${p.id}/moderate`, { method: 'POST', body: { action: p.pinned ? 'unpin' : 'pin' } }), posts)}>
                      {p.pinned ? '고정 해제' : '고정'}
                    </button>
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => run(() => api(`/api/admin/community/posts/${p.id}/moderate`, { method: 'POST', body: { action: p.status === 'hidden' ? 'unhide' : 'hide' } }), posts)}>
                      {p.status === 'hidden' ? '다시 보이기' : '숨기기'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!!hiddenComments.data?.length && (
          <>
            <h3>가린 댓글</h3>
            <table className="table table-stack">
              <tbody>
                {hiddenComments.data.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.body}
                      <div className="muted small">
                        {c.postTitle} · {c.authorName} · {formatDate(c.createdAt)}
                      </div>
                    </td>
                    <td className="actions">
                      <button className="btn btn-sm" disabled={action.busy} onClick={() => run(() => api(`/api/admin/community/comments/${c.id}/moderate`, { method: 'POST', body: { action: 'unhide' } }), hiddenComments)}>
                        다시 보이기
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Section>
    </>
  );
}
