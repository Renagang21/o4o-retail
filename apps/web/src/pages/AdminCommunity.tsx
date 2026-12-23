import { adminArticleKindLabel as articleKindLabel, adminArticleKinds as articleKinds, guideVideoOf, type AdminArticleKind as ArticleKind } from '@o4o-retail/shared';
import { useState } from 'react';
import { api } from '../api';
import { useCan } from './adminNav';
import { Badge, DataTable, ErrorNote, ListWorkspace, formatDate, listState, useAction, useLoad, usePage, promptDialog } from '../ui';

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
interface AdminForum {
  id: string;
  slug: string;
  name: string;
  kind: 'open' | 'private';
  archived: boolean;
  postCount: number;
  lastPostAt: string | null;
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

/** 플랫폼 운영자: 커뮤니티 신고·포럼 개설 요청·포럼 보관·운영 글 */
export function AdminCommunity() {
  const reports = useLoad(() => api<Report[]>('/api/admin/community/reports'), []);
  const requests = useLoad(() => api<ForumRequest[]>('/api/admin/community/forum-requests'), []);
  const forums = useLoad(() => api<AdminForum[]>('/api/admin/community/forums'), []);
  const can = useCan();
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
  const [formOpen, setFormOpen] = useState(false);
  const reportPage = usePage(reports.data);
  const requestPage = usePage(requests.data);
  const forumPage = usePage(forums.data);
  const archiveForum = (f: AdminForum, archived: boolean) => run(() => api(`/api/admin/community/forums/${f.id}/archive`, { method: 'POST', body: { archived } }), forums);
  const articlePage = usePage(articles.data);
  const postPage = usePage(posts.data);
  const commentPage = usePage(hiddenComments.data);
  const closeForm = () => {
    setEditing(null);
    setForm(blank);
    setFormOpen(false);
  };
  const reqStatus = (st: string) =>
    st === 'pending' ? <Badge tone="warn">대기</Badge> : st === 'approved' ? <Badge tone="ok">개설됨</Badge> : <Badge tone="bad">반려</Badge>;
  return (
    <>
      <ErrorNote error={action.error} />
      <ListWorkspace
        title="커뮤니티 신고"
        aside={`${reports.data?.length ?? 0}건`}
        {...listState(reports)}
        isEmpty={!reports.data?.length}
        emptyMessage="처리할 신고가 없습니다."
        pagination={reportPage.pagination}
      >
        <DataTable
          caption="커뮤니티 신고"
          rows={reportPage.rows}
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'target',
              header: '신고 대상',
              cell: (r) => (
                <>
                  <Badge>{r.targetType === 'post' ? '글' : '댓글'}</Badge> {r.excerpt}
                </>
              ),
            },
            { key: 'reason', header: '사유', className: 'small', cell: (r) => r.reason },
            { key: 'reporter', header: '신고자', className: 'small', cell: (r) => r.reporterName },
            { key: 'count', header: '신고 수', num: true, sort: (r) => r.reportCount, cell: (r) => `${r.reportCount}건` },
            { key: 'at', header: '신고일', sort: (r) => r.createdAt, className: 'muted small', cell: (r) => formatDate(r.createdAt) },
          ]}
          menu={(r) => ({
            name: r.excerpt ?? '신고',
            inline: { label: '가리기', onClick: () => run(() => api(`/api/admin/community/reports/${r.id}/resolve`, { method: 'POST', body: { action: 'hide' } }), reports) },
            actions: [{ label: '문제없음', onClick: () => run(() => api(`/api/admin/community/reports/${r.id}/resolve`, { method: 'POST', body: { action: 'dismiss' } }), reports) }],
          })}
        />
      </ListWorkspace>
      <ListWorkspace
        title="포럼 개설 요청"
        {...listState(requests)}
        isEmpty={!requests.data?.length}
        emptyMessage="요청이 없습니다."
        pagination={requestPage.pagination}
      >
        <DataTable
          caption="포럼 개설 요청"
          rows={requestPage.rows}
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'name',
              header: '포럼',
              cell: (r) => (
                <>
                  {r.name} <span className="muted small">/{r.slug}</span>
                  <div className="muted small">{r.description}</div>
                </>
              ),
            },
            { key: 'kind', header: '종류', cell: (r) => (r.kind === 'private' ? '회원 전용' : '공개') },
            { key: 'requester', header: '요청자', className: 'small', cell: (r) => `${r.requesterName} (${r.requesterEmail})` },
            { key: 'status', header: '상태', cell: (r) => reqStatus(r.status) },
            { key: 'at', header: '요청일', sort: (r) => r.createdAt, className: 'muted small', cell: (r) => formatDate(r.createdAt) },
          ]}
          menu={(r) => ({
            name: r.name,
            inline: {
              label: '개설',
              hidden: r.status !== 'pending',
              onClick: () => run(() => api(`/api/admin/community/forum-requests/${r.id}/approve`, { method: 'POST', body: {} }), requests),
            },
            actions: [
              {
                label: '반려',
                danger: true,
                hidden: r.status !== 'pending',
                onClick: async () => {
                  const comment = await promptDialog('게시판 개설 요청을 반려합니다.', { label: '반려 사유(요청자에게 보임)', multiline: true, confirmLabel: '반려', danger: true });
                  if (comment === null) return;
                  await run(() => api(`/api/admin/community/forum-requests/${r.id}/reject`, { method: 'POST', body: comment ? { comment } : {} }), requests);
                },
              },
            ],
          })}
        />
      </ListWorkspace>
      <ListWorkspace
        title="포럼"
        aside={`${forums.data?.filter((f) => !f.archived).length ?? 0}개 운영 중`}
        {...listState(forums)}
        isEmpty={!forums.data?.length}
        emptyMessage="포럼이 없습니다."
        pagination={forumPage.pagination}
      >
        <DataTable
          caption="포럼"
          rows={forumPage.rows}
          rowKey={(f) => f.id}
          columns={[
            {
              key: 'name',
              header: '포럼',
              cell: (f) => (
                <>
                  {f.name} <span className="muted small">/{f.slug}</span>
                </>
              ),
            },
            { key: 'kind', header: '종류', cell: (f) => (f.kind === 'private' ? '회원 전용' : '공개') },
            { key: 'state', header: '상태', cell: (f) => (f.archived ? <Badge>보관</Badge> : <Badge tone="ok">운영 중</Badge>) },
            { key: 'posts', header: '글', num: true, sort: (f) => f.postCount, cell: (f) => `${f.postCount}개` },
            { key: 'last', header: '마지막 글', sort: (f) => f.lastPostAt ?? '', className: 'muted small', cell: (f) => (f.lastPostAt ? formatDate(f.lastPostAt) : '—') },
          ]}
          menu={(f) => ({
            name: f.name,
            actions: [
              {
                label: '보관',
                hidden: f.archived || !can('admin.community.forums'),
                confirm: `‘${f.name}’ 포럼을 보관합니다. 회원 화면에서 사라지고 글은 그대로 남습니다. 언제든 되살릴 수 있습니다.`,
                onClick: () => archiveForum(f, true),
              },
              { label: '되살리기', hidden: !f.archived || !can('admin.community.forums'), onClick: () => archiveForum(f, false) },
            ],
          })}
        />
      </ListWorkspace>
      {formOpen && (
        <section className="card">
          <header className="card-head">
            <h2>{editing ? '운영 글 고치기' : '새 운영 글'}</h2>
          </header>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              const body = { ...form, linkUrl: form.linkUrl.trim() || null };
              if (await action.run(() => api(editing ? `/api/admin/community/articles/${editing}` : '/api/admin/community/articles', { method: 'POST', body }))) {
                closeForm();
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
            {form.kind === 'guide' ? (
              <>
                <input
                  type="url"
                  placeholder="유튜브 영상 주소 또는 https 로 된 .mp4 영상 파일 주소"
                  value={form.linkUrl}
                  onChange={(e) => setForm({ ...form, linkUrl: e.target.value })}
                  aria-label="영상 주소"
                  aria-invalid={form.linkUrl.trim() !== '' && !guideVideoOf(form.linkUrl)}
                />
                <p className="small muted">
                  유튜브는 개별 영상 주소만(채널·재생목록 제외), MP4 는 로그인 없이 열리는 공개 파일 주소만 받습니다. 파일은 O4O 에 올리지 않습니다. 게시하면 로그인하지 않은 방문자도 이 서비스의 ‘영상 가이드’에서 봅니다. 주소를 비우고 저장하면 영상만 빠지고 글은 남습니다(영상이 없으면 목록에 보이지 않음). 게시를 끄면 목록에서 빠집니다.
                </p>
              </>
            ) : (
              <input type="url" placeholder="자료 링크(https, 선택)" value={form.linkUrl} onChange={(e) => setForm({ ...form, linkUrl: e.target.value })} aria-label="자료 링크" />
            )}
            <label className="check">
              <input type="checkbox" checked={form.published} onChange={(e) => setForm({ ...form, published: e.target.checked })} /> {form.kind === 'guide' ? '게시(영상 가이드 목록에 보임)' : '게시(회원에게 보임)'}
            </label>
            <div className="form-inline">
              <button className="btn btn-primary" disabled={action.busy}>
                {editing ? '고쳐 저장' : '새 글 저장'}
              </button>
              <button type="button" className="btn" onClick={closeForm}>
                취소
              </button>
            </div>
          </form>
        </section>
      )}
      <ListWorkspace
        title="커뮤니티 운영 글(공지·소식·콘텐츠·자료·영상 가이드)"
        actions={
          !formOpen ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setEditing(null);
                setForm(blank);
                setFormOpen(true);
              }}
            >
              새 글 쓰기
            </button>
          ) : undefined
        }
        {...listState(articles)}
        isEmpty={!articles.data?.length}
        emptyMessage="운영 글이 없습니다."
        pagination={articlePage.pagination}
      >
        <DataTable
          caption="커뮤니티 운영 글"
          rows={articlePage.rows}
          rowKey={(a) => a.id}
          columns={[
            { key: 'title', header: '제목', sort: (a) => a.title, cell: (a) => a.title },
            { key: 'kind', header: '종류', cell: (a) => articleKindLabel[a.kind] },
            { key: 'status', header: '상태', cell: (a) => (a.publishedAt ? <Badge tone="ok">게시</Badge> : <Badge>초안</Badge>) },
            { key: 'updated', header: '고친 날', sort: (a) => a.updatedAt, className: 'muted small', cell: (a) => formatDate(a.updatedAt) },
          ]}
          menu={(a) => ({
            name: a.title,
            actions: [
              {
                label: '고치기',
                onClick: () => {
                  setEditing(a.id);
                  setForm({ kind: a.kind, title: a.title, summary: a.summary, body: a.body, linkUrl: a.linkUrl ?? '', published: !!a.publishedAt });
                  setFormOpen(true);
                },
              },
            ],
          })}
        />
      </ListWorkspace>
      <ListWorkspace
        title="커뮤니티 글 관리"
        aside="최근 100건 · 고정·숨김은 여기서만"
        {...listState(posts)}
        isEmpty={!posts.data?.length}
        emptyMessage="글이 없습니다."
        pagination={postPage.pagination}
      >
        <DataTable
          caption="커뮤니티 글"
          rows={postPage.rows}
          rowKey={(p) => p.id}
          columns={[
            {
              key: 'title',
              header: '제목',
              cell: (p) => (
                <>
                  {p.title} {p.pinned && <Badge tone="ok">고정</Badge>}
                </>
              ),
            },
            { key: 'forum', header: '포럼', className: 'small', cell: (p) => p.forumName },
            { key: 'author', header: '작성자', className: 'small', cell: (p) => p.authorName },
            { key: 'status', header: '상태', cell: (p) => (p.status === 'hidden' ? <Badge tone="warn">숨김</Badge> : <Badge tone="ok">보임</Badge>) },
            { key: 'at', header: '작성일', sort: (p) => p.createdAt, className: 'muted small', cell: (p) => formatDate(p.createdAt) },
          ]}
          menu={(p) => ({
            name: p.title,
            actions: [
              {
                label: p.pinned ? '고정 해제' : '고정',
                onClick: () => run(() => api(`/api/admin/community/posts/${p.id}/moderate`, { method: 'POST', body: { action: p.pinned ? 'unpin' : 'pin' } }), posts),
              },
              {
                label: p.status === 'hidden' ? '다시 보이기' : '숨기기',
                onClick: () => run(() => api(`/api/admin/community/posts/${p.id}/moderate`, { method: 'POST', body: { action: p.status === 'hidden' ? 'unhide' : 'hide' } }), posts),
              },
            ],
          })}
        />
      </ListWorkspace>
      {!!hiddenComments.data?.length && (
        <ListWorkspace title="가린 댓글" {...listState(hiddenComments)} isEmpty={false} pagination={commentPage.pagination}>
          <DataTable
            caption="가린 댓글"
            rows={commentPage.rows}
            rowKey={(c) => c.id}
            columns={[
              { key: 'body', header: '댓글', cell: (c) => c.body },
              { key: 'post', header: '글', className: 'small', cell: (c) => c.postTitle },
              { key: 'author', header: '작성자', className: 'small', cell: (c) => c.authorName },
              { key: 'status', header: '상태', cell: () => <Badge tone="warn">가림</Badge> },
              { key: 'at', header: '작성일', sort: (c) => c.createdAt, className: 'muted small', cell: (c) => formatDate(c.createdAt) },
            ]}
            menu={(c) => ({
              name: c.body.slice(0, 20),
              inline: { label: '다시 보이기', onClick: () => run(() => api(`/api/admin/community/comments/${c.id}/moderate`, { method: 'POST', body: { action: 'unhide' } }), hiddenComments) },
              actions: [],
            })}
          />
        </ListWorkspace>
      )}
    </>
  );
}
