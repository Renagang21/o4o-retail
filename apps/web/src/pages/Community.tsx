import {
  articleKindLabel,
  articleKinds,
  forumKindLabel,
  postTypeLabel,
  postTypes,
  type ArticleKind,
  type ForumKind,
  type PostType,
} from "@o4o-retail/shared";
import { useState } from "react";
import { api } from "../api";
import {
  Badge,
  DataTable,
  Empty,
  ErrorNote,
  ListWorkspace,
  Pagination,
  Section,
  confirmDialog,
  listState,
  usePage,
  formatDate,
  noticeDialog,
  promptDialog,
  useAction,
  useListQuery,
  useLoad,
} from "../ui";

/*
 * 커뮤니티: 포럼(공개·회원 전용·조합 전용) 글·댓글·좋아요·신고, 운영 글(공지·소식·콘텐츠·자료), 포럼 개설 요청.
 * 글은 평문으로 보인다(HTML 을 쓰면 글자 그대로 보임).
 */

interface ForumView {
  id: string;
  slug: string;
  name: string;
  description: string;
  kind: ForumKind;
  postCount: number;
  lastPostAt: string | null;
  mine: boolean;
}
interface PostRow {
  id: string;
  title: string;
  type: PostType;
  status: string;
  pinned: boolean;
  likeCount: number;
  commentCount: number;
  createdAt: string;
  authorName: string;
}
interface PostPage {
  forum: {
    id: string;
    slug: string;
    name: string;
    description: string;
    kind: ForumKind;
    manage: boolean;
  };
  items: PostRow[];
  total: number;
  page: number;
  size: number;
}
interface CommentView {
  id: string;
  parentId: string | null;
  body: string;
  status: string;
  createdAt: string;
  authorName: string;
  mine: boolean;
}
interface PostDetail extends PostRow {
  body: string;
  /** 공지로 올리기·내리기(포럼 관리자, 또는 개설자 본인 글) */
  noticeable: boolean;
  authorName: string;
  mine: boolean;
  liked: boolean;
  forum: { slug: string; name: string; manage: boolean };
  comments: CommentView[];
}
interface Article {
  id: string;
  kind: ArticleKind;
  title: string;
  summary: string;
  body?: string;
  linkUrl: string | null;
  publishedAt: string;
}

type View =
  | { at: "home" }
  | { at: "forum"; slug: string }
  | { at: "post"; id: string; slug: string }
  | { at: "article"; id: string }
  | { at: "request" };

export function CommunityPage() {
  // My Home ‘커뮤니티 활동’에서 글로 바로 온 경우(?post=&forum=)
  const [view, setView] = useState<View>(() => {
    const q = new URLSearchParams(window.location.search);
    const post = q.get("post");
    const forum = q.get("forum");
    return post && forum
      ? { at: "post", id: post, slug: forum }
      : { at: "home" };
  });
  return (
    <div className="stack">
      <nav className="form-inline" aria-label="커뮤니티">
        <button
          className={`btn btn-sm ${view.at === "home" ? "btn-primary" : ""}`}
          onClick={() => setView({ at: "home" })}
        >
          커뮤니티 홈
        </button>
        <button
          className={`btn btn-sm ${view.at === "request" ? "btn-primary" : ""}`}
          onClick={() => setView({ at: "request" })}
        >
          포럼 개설 요청
        </button>
      </nav>
      {view.at === "home" && <Home go={setView} />}
      {view.at === "forum" && <ForumPosts slug={view.slug} go={setView} />}
      {view.at === "post" && (
        <PostView
          id={view.id}
          back={() => setView({ at: "forum", slug: view.slug })}
        />
      )}
      {view.at === "article" && (
        <ArticleView id={view.id} back={() => setView({ at: "home" })} />
      )}
      {view.at === "request" && <ForumRequest />}
    </div>
  );
}

function Home({ go }: { go: (v: View) => void }) {
  const forums = useLoad(() => api<ForumView[]>("/api/community/forums"), []);
  const forumPage = usePage(forums.data);
  // 운영 글 종류는 주소(?articles.kind=)에 남는다
  const [filter, setFilter] = useListQuery("articles", { kind: "" });
  const kind = filter.kind as ArticleKind | "";
  const articles = useLoad(
    () =>
      api<Article[]>(`/api/community/articles${kind ? `?kind=${kind}` : ""}`),
    [kind],
  );
  const articlePage = usePage(articles.data, filter);
  return (
    <>
      <ListWorkspace
        title="공지·소식·자료"
        {...listState(articles)}
        isEmpty={!articles.data?.length}
        filterActive={!!kind}
        emptyMessage="아직 올라온 글이 없습니다."
        noResultsMessage="이 종류의 글이 없습니다."
        filters={
          <div className="form-inline">
          <select
            value={kind}
            onChange={(e) => setFilter({ kind: e.target.value })}
            aria-label="운영 글 종류"
          >
            <option value="">전체</option>
            {articleKinds.map((k) => (
              <option key={k} value={k}>
                {articleKindLabel[k]}
              </option>
            ))}
          </select>
          </div>
        }
        pagination={articlePage.pagination}
      >
        <DataTable
          caption="공지·소식·자료"
          rows={articlePage.rows}
          rowKey={(a) => a.id}
          columns={[
            {
              key: "title",
              header: "제목",
              cell: (a) => (
                <>
                  <button
                    className="link"
                    onClick={() => go({ at: "article", id: a.id })}
                  >
                    {a.title}
                  </button>
                  {a.summary && <div className="muted small">{a.summary}</div>}
                </>
              ),
            },
            {
              key: "kind",
              header: "종류",
              cell: (a) => <Badge>{articleKindLabel[a.kind]}</Badge>,
            },
            {
              key: "publishedAt",
              header: "올린 날",
              className: "small muted",
              cell: (a) => formatDate(a.publishedAt),
            },
          ]}
        />
      </ListWorkspace>
      <ListWorkspace
        title="포럼"
        pagination={forumPage.pagination}
        {...listState(forums)}
        isEmpty={!forums.data?.length}
        emptyMessage="들어갈 수 있는 포럼이 없습니다."
      >
        <DataTable
          caption="포럼"
          rows={forumPage.rows}
          itemName={(f) => f.name}
          selectedAction={(f) => <button type="button" className="btn btn-sm" onClick={() => go({ at: "forum", slug: f.slug })}>포럼 열기</button>}
          rowKey={(f) => f.id}
          columns={[
            {
              key: "name",
              header: "포럼",
              sort: (f) => f.name,
              cell: (f) => (
                <>
                  <button
                    className="link"
                    onClick={() => go({ at: "forum", slug: f.slug })}
                  >
                    <strong>{f.name}</strong>
                  </button>
                  {f.description && (
                    <div className="muted small">{f.description}</div>
                  )}
                </>
              ),
            },
            {
              key: "posts",
              header: "글",
              num: true,
              sort: (f) => f.postCount,
              cell: (f) => f.postCount,
            },
            {
              key: "kind",
              header: "종류",
              sort: (f) => f.kind,
              cell: (f) => (
                <>
                  <Badge tone={f.kind === "open" ? "neutral" : "ok"}>
                    {forumKindLabel[f.kind]}
                  </Badge>{" "}
                  {f.mine && <Badge tone="warn">내가 관리</Badge>}
                </>
              ),
            },
            {
              key: "last",
              header: "최근 글",
              sort: (f) => f.lastPostAt ?? "",
              cell: (f) => (f.lastPostAt ? formatDate(f.lastPostAt) : ""),
            },
          ]}
        />
      </ListWorkspace>
    </>
  );
}

function ForumPosts({ slug, go }: { slug: string; go: (v: View) => void }) {
  const [page, setPage] = useState(1);
  // 글 검색어는 주소(?posts.q=)에 남는다
  const [filter, setFilter] = useListQuery("posts", { q: "" });
  const query = filter.q;
  const [q, setQ] = useState(query);
  const list = useLoad(
    () =>
      api<PostPage>(
        `/api/community/forums/${slug}/posts?page=${page}${query ? `&q=${encodeURIComponent(query)}` : ""}`,
      ),
    [slug, page, query],
  );
  const [writing, setWriting] = useState(false);
  const [form, setForm] = useState({
    title: "",
    body: "",
    type: "discussion" as PostType,
  });
  const action = useAction();
  const f = list.data?.forum;
  return (
    <>
      <ListWorkspace
        title={f ? `${f.name}` : "포럼"}
        {...listState(list)}
        isEmpty={!list.data?.items.length}
        filterActive={!!query}
        emptyMessage="글이 없습니다."
        noResultsMessage="찾는 글이 없습니다."
        filters={
          <form
            className="form-inline"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setFilter({ q: q.trim() });
            }}
          >
            <input
              placeholder="제목·내용 검색"
              value={q}
              maxLength={60}
              onChange={(e) => setQ(e.target.value)}
              aria-label="글 검색"
            />
            <button className="btn">찾기</button>
          </form>
        }
        pagination={
          <Pagination
            page={page}
            total={list.data?.total ?? 0}
            size={list.data?.size ?? 20}
            onChange={setPage}
          />
        }
        actions={
          <button
            className="btn btn-sm btn-primary"
            onClick={() => setWriting(!writing)}
          >
            글쓰기
          </button>
        }
      >
        {f?.description && <p className="muted">{f.description}</p>}
        {writing && (
          <form
            className="stack-sm card"
            onSubmit={async (e) => {
              e.preventDefault();
              let created: { id: string } | null = null;
              await action.run(async () => {
                created = await api<{ id: string }>(
                  `/api/community/forums/${slug}/posts`,
                  { method: "POST", body: form },
                );
              });
              if (created) {
                setWriting(false);
                setForm({ title: "", body: "", type: "discussion" });
                go({ at: "post", id: (created as { id: string }).id, slug });
              }
            }}
          >
            <div className="form-inline">
              <select
                value={form.type}
                onChange={(e) =>
                  setForm({ ...form, type: e.target.value as PostType })
                }
                aria-label="글 종류"
              >
                {postTypes.map((t) => (
                  <option key={t} value={t}>
                    {postTypeLabel[t]}
                  </option>
                ))}
              </select>
              <input
                placeholder="제목"
                value={form.title}
                minLength={2}
                maxLength={200}
                required
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                aria-label="글 제목"
              />
            </div>
            <textarea
              rows={8}
              maxLength={20000}
              required
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              aria-label="글 내용"
            />
            <p className="muted small">
              개인정보(전화번호·주소)나 고객 정보는 올리지 마세요.
            </p>
            <div>
              <button className="btn btn-primary" disabled={action.busy}>
                올리기
              </button>
            </div>
          </form>
        )}
        <ErrorNote error={action.error} />
        <DataTable
          caption="포럼 글"
          itemName={(p) => p.title}
          selectedAction={(p) => <button type="button" className="btn btn-sm" onClick={() => go({ at: "post", id: p.id, slug })}>글 열기</button>}
          rows={list.data?.items ?? []}
          rowKey={(p) => p.id}
          rowClassName={(p) => (p.status === "hidden" ? "is-dim" : undefined)}
          columns={[
            {
              key: "title",
              header: "제목",
              cell: (p) => (
                <>
                  {p.pinned && <Badge tone="warn">공지</Badge>}{" "}
                  <Badge>{postTypeLabel[p.type]}</Badge>{" "}
                  <button
                    className="link"
                    onClick={() => go({ at: "post", id: p.id, slug })}
                  >
                    {p.title}
                  </button>
                </>
              ),
            },
            {
              key: "author",
              header: "글쓴이",
              cell: (p) => <span className="small">{p.authorName}</span>,
            },
            {
              key: "counts",
              header: "댓글 · 좋아요",
              num: true,
              cell: (p) => `${p.commentCount} · ${p.likeCount}`,
            },
            {
              key: "status",
              header: "상태",
              cell: (p) =>
                p.status === "hidden" && <Badge tone="bad">가려짐</Badge>,
            },
            {
              key: "createdAt",
              header: "쓴 날",
              cell: (p) => formatDate(p.createdAt),
            },
          ]}
        />
      </ListWorkspace>
      {f?.kind === "private" && f.manage && <ForumMembers slug={slug} />}
    </>
  );
}

function PostView({ id, back }: { id: string; back: () => void }) {
  const post = useLoad(
    () => api<PostDetail>(`/api/community/posts/${id}`),
    [id],
  );
  const [comment, setComment] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const action = useAction();
  const p = post.data;
  const report = (targetType: "post" | "comment", targetId: string) => {
    void (async () => {
      const reason = await promptDialog("이 글을 운영자에게 신고합니다.", {
        label: "신고 사유",
        required: true,
        multiline: true,
        confirmLabel: "신고",
      });
      if (reason === null) return;
      await action.run(async () => {
        await api("/api/community/reports", {
          method: "POST",
          body: { targetType, targetId, reason },
        });
        await noticeDialog("신고를 접수했습니다. 운영자가 확인합니다.");
      });
    })();
  };
  const run = (fn: () => Promise<unknown>) =>
    action.run(async () => {
      await fn();
      await post.reload();
    });
  const top = p?.comments.filter((c) => !c.parentId) ?? [];
  return (
    <Section
      title={p?.forum.name ?? "글"}
      aside={
        <button className="btn btn-sm" onClick={back}>
          목록
        </button>
      }
    >
      <ErrorNote error={action.error ?? post.error} loads={[post]} />
      {p && (
        <article className="stack-sm">
          <h3>
            {p.pinned && <Badge tone="warn">공지</Badge>} {p.title}{" "}
            {p.status === "hidden" && <Badge tone="bad">가려짐</Badge>}{" "}
            {p.status === "draft" && <Badge tone="warn">초안</Badge>}
          </h3>
          {p.status === "draft" && (
            <div className="note note-info">
              <span>
                AI 대화에서 저장한 초안입니다. 나만 볼 수 있고, 내용을 확인한 뒤
                ‘게시하기’를 누르면 포럼에 올라갑니다.
              </span>
              <div>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={action.busy}
                  onClick={async () => {
                    if (
                      await confirmDialog(
                        `‘${p.forum.name}’에 이 글을 게시할까요?`,
                        { confirmLabel: "게시하기" },
                      )
                    )
                      await run(() =>
                        api(`/api/community/posts/${p.id}/publish`, {
                          method: "POST",
                        }),
                      );
                  }}
                >
                  게시하기
                </button>
              </div>
            </div>
          )}
          <p className="muted small">
            {postTypeLabel[p.type]} · {p.authorName} · {formatDate(p.createdAt)}
          </p>
          <p className="pre">{p.body}</p>
          <div className="form-inline">
            {p.status !== "draft" && (
              <button
                className={`btn btn-sm ${p.liked ? "btn-primary" : ""}`}
                disabled={action.busy}
                onClick={() =>
                  run(() =>
                    api(`/api/community/posts/${p.id}/like`, {
                      method: "POST",
                    }),
                  )
                }
              >
                좋아요 {p.likeCount}
              </button>
            )}
            {!p.mine && (
              <button
                className="btn btn-sm"
                onClick={() => report("post", p.id)}
              >
                신고
              </button>
            )}
            {(p.mine || p.forum.manage) && (
              <button
                className="btn btn-sm"
                onClick={async () => {
                  if (
                    await confirmDialog("이 글을 지울까요?", {
                      danger: true,
                      confirmLabel: "지우기",
                    })
                  )
                    await action.run(async () => {
                      await api(`/api/community/posts/${p.id}/delete`, {
                        method: "POST",
                      });
                      back();
                    });
                }}
              >
                지우기
              </button>
            )}
            {p.noticeable && (
              <button
                className="btn btn-sm"
                disabled={action.busy}
                onClick={() =>
                  run(() =>
                    api(`/api/community/posts/${p.id}/moderate`, {
                      method: "POST",
                      body: { action: p.pinned ? "unpin" : "pin" },
                    }),
                  )
                }
              >
                {p.pinned ? "공지에서 내리기" : "공지로 올리기"}
              </button>
            )}
            {p.forum.manage && (
              <>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    run(() =>
                      api(`/api/community/posts/${p.id}/moderate`, {
                        method: "POST",
                        body: {
                          action: p.status === "hidden" ? "unhide" : "hide",
                        },
                      }),
                    )
                  }
                >
                  {p.status === "hidden" ? "다시 보이기" : "가리기"}
                </button>
              </>
            )}
          </div>
          {p.status !== "draft" && <h4>댓글 {p.commentCount}</h4>}
          <ul className="plain comment-list">
            {top.map((c) => (
              <li key={c.id}>
                <Comment
                  c={c}
                  manage={p.forum.manage}
                  onReply={() => setReplyTo(c.id)}
                  onReport={() => report("comment", c.id)}
                  run={run}
                />
                <ul className="plain comment-replies">
                  {p.comments
                    .filter((r) => r.parentId === c.id)
                    .map((r) => (
                      <li key={r.id}>
                        <Comment
                          c={r}
                          manage={p.forum.manage}
                          onReport={() => report("comment", r.id)}
                          run={run}
                        />
                      </li>
                    ))}
                </ul>
              </li>
            ))}
          </ul>
          {p.status === "published" && (
            <form
              className="stack-sm"
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  await action.run(() =>
                    api(`/api/community/posts/${p.id}/comments`, {
                      method: "POST",
                      body: {
                        body: comment,
                        ...(replyTo ? { parentId: replyTo } : {}),
                      },
                    }),
                  )
                ) {
                  setComment("");
                  setReplyTo(null);
                  await post.reload();
                }
              }}
            >
              {replyTo && (
                <p className="small">
                  답글 쓰는 중{" "}
                  <button
                    type="button"
                    className="link"
                    onClick={() => setReplyTo(null)}
                  >
                    취소
                  </button>
                </p>
              )}
              <textarea
                rows={3}
                maxLength={3000}
                required
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                aria-label="댓글"
              />
              <div>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={action.busy}
                >
                  댓글 달기
                </button>
              </div>
            </form>
          )}
        </article>
      )}
    </Section>
  );
}

function Comment({
  c,
  manage,
  onReply,
  onReport,
  run,
}: {
  c: CommentView;
  manage: boolean;
  onReply?: () => void;
  onReport: () => void;
  run: (fn: () => Promise<unknown>) => Promise<unknown>;
}) {
  const live = c.status === "published" || (manage && c.status === "hidden");
  return (
    <div className={c.status !== "published" ? "is-dim" : ""}>
      <span className="small">
        <strong>{c.authorName}</strong>{" "}
        <span className="muted">{formatDate(c.createdAt)}</span>
      </span>
      <p className="pre">{c.body}</p>
      {live && (
        <span className="form-inline small">
          {onReply && c.status === "published" && (
            <button className="link" onClick={onReply}>
              답글
            </button>
          )}
          {!c.mine && c.status === "published" && (
            <button className="link" onClick={onReport}>
              신고
            </button>
          )}
          {(c.mine || manage) && c.status !== "deleted" && (
            <button
              className="link"
              onClick={() =>
                run(() =>
                  api(`/api/community/comments/${c.id}/delete`, {
                    method: "POST",
                  }),
                )
              }
            >
              지우기
            </button>
          )}
          {manage && (
            <button
              className="link"
              onClick={() =>
                run(() =>
                  api(`/api/community/comments/${c.id}/moderate`, {
                    method: "POST",
                    body: { action: c.status === "hidden" ? "unhide" : "hide" },
                  }),
                )
              }
            >
              {c.status === "hidden" ? "다시 보이기" : "가리기"}
            </button>
          )}
        </span>
      )}
    </div>
  );
}

function ArticleView({ id, back }: { id: string; back: () => void }) {
  const a = useLoad(() => api<Article>(`/api/community/articles/${id}`), [id]);
  return (
    <Section
      title={a.data ? articleKindLabel[a.data.kind] : "글"}
      aside={
        <button className="btn btn-sm" onClick={back}>
          목록
        </button>
      }
    >
      <ErrorNote error={a.error} loads={[a]} />
      {a.data && (
        <article className="stack-sm">
          <h3>{a.data.title}</h3>
          <p className="muted small">{formatDate(a.data.publishedAt)}</p>
          {a.data.summary && <p>{a.data.summary}</p>}
          {a.data.body && <p className="pre">{a.data.body}</p>}
          {a.data.linkUrl && (
            <a href={a.data.linkUrl} target="_blank" rel="noopener noreferrer">
              자료 열기
            </a>
          )}
        </article>
      )}
    </Section>
  );
}

function ForumMembers({ slug }: { slug: string }) {
  const list = useLoad(
    () =>
      api<{ userId: string; name: string; email: string }[]>(
        `/api/community/forums/${slug}/members`,
      ),
    [slug],
  );
  const [email, setEmail] = useState("");
  const action = useAction();
  const page = usePage(list.data, slug);
  return (
    <ListWorkspace
      title="포럼 회원"
      {...listState(list)}
      isEmpty={!list.data?.length}
      emptyMessage="아직 넣은 회원이 없습니다."
      filters={
        <form
          className="form-inline"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await action.run(() =>
                api(`/api/community/forums/${slug}/members`, {
                  method: "POST",
                  body: { email },
                }),
              )
            ) {
              setEmail("");
              await list.reload();
            }
          }}
        >
          <input
            type="email"
            placeholder="넣을 회원의 가입 이메일"
            value={email}
            required
            onChange={(e) => setEmail(e.target.value)}
            aria-label="회원 이메일"
          />
          <button className="btn">넣기</button>
        </form>
      }
      pagination={page.pagination}
    >
      <ErrorNote error={action.error} />
      <DataTable
        caption="포럼 회원"
        rows={page.rows}
        rowKey={(m) => m.userId}
        columns={[
          {
            key: "name",
            header: "회원",
            sort: (m) => m.name,
            cell: (m) => m.name,
          },
          {
            key: "email",
            header: "이메일",
            sort: (m) => m.email,
            cell: (m) => <span className="muted small">{m.email}</span>,
          },
        ]}
        menu={(m) => ({
          name: m.name,
          actions: [
            {
              label: "빼기",
              danger: true,
              confirm: `${m.name} 회원을 이 포럼에서 뺄까요?`,
              onClick: () =>
                action.run(async () => {
                  await api(
                    `/api/community/forums/${slug}/members/${m.userId}/remove`,
                    { method: "POST" },
                  );
                  await list.reload();
                }),
            },
          ],
        })}
      />
    </ListWorkspace>
  );
}

function ForumRequest() {
  const mine = useLoad(
    () =>
      api<
        {
          id: string;
          name: string;
          slug: string;
          kind: string;
          status: string;
          reviewComment: string | null;
          createdAt: string;
        }[]
      >("/api/community/forum-requests"),
    [],
  );
  const [form, setForm] = useState({
    name: "",
    slug: "",
    description: "",
    kind: "open" as "open" | "private",
  });
  const action = useAction();
  const statusLabel: Record<string, string> = {
    pending: "검토 중",
    approved: "개설됨",
    rejected: "반려",
  };
  return (
    <>
      <Section title="포럼 개설 요청">
        <p className="muted">
          공개 포럼은 누구나, 회원 전용 포럼은 요청한 분이 넣은 회원만 봅니다.
          운영자가 검토한 뒤 엽니다. 개설한 분은 자기 글을 포럼 공지로 올리고
          내릴 수 있습니다.
        </p>
        <form
          className="stack-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await action.run(() =>
                api("/api/community/forum-requests", {
                  method: "POST",
                  body: form,
                }),
              )
            ) {
              setForm({ name: "", slug: "", description: "", kind: "open" });
              await mine.reload();
            }
          }}
        >
          <div className="form-inline">
            <input
              placeholder="포럼 이름"
              value={form.name}
              minLength={2}
              maxLength={60}
              required
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              aria-label="포럼 이름"
            />
            <input
              placeholder="주소(영문 소문자·숫자·하이픈)"
              value={form.slug}
              pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]"
              required
              onChange={(e) =>
                setForm({ ...form, slug: e.target.value.toLowerCase() })
              }
              aria-label="포럼 주소"
            />
            <select
              value={form.kind}
              onChange={(e) =>
                setForm({ ...form, kind: e.target.value as "open" | "private" })
              }
              aria-label="포럼 종류"
            >
              <option value="open">공개 포럼</option>
              <option value="private">회원 전용 포럼</option>
            </select>
          </div>
          <textarea
            rows={2}
            maxLength={500}
            placeholder="소개"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            aria-label="포럼 소개"
          />
          <div>
            <button className="btn btn-primary" disabled={action.busy}>
              요청
            </button>
          </div>
        </form>
        <ErrorNote error={action.error} />
      </Section>
      <ListWorkspace
        title="내 개설 요청"
        {...listState(mine)}
        isEmpty={!mine.data?.length}
        emptyMessage="보낸 개설 요청이 없습니다."
      >
        <DataTable
          caption="내 포럼 개설 요청"
          rows={mine.data ?? []}
          rowKey={(r) => r.id}
          columns={[
            {
              key: "name",
              header: "포럼",
              sort: (r) => r.name,
              cell: (r) => (
                <>
                  {r.name} <span className="muted small">/{r.slug}</span>
                  {r.reviewComment && (
                    <div className="muted small">{r.reviewComment}</div>
                  )}
                </>
              ),
            },
            {
              key: "status",
              header: "상태",
              sort: (r) => r.status,
              cell: (r) => (
                <Badge
                  tone={
                    r.status === "approved"
                      ? "ok"
                      : r.status === "rejected"
                        ? "bad"
                        : "warn"
                  }
                >
                  {statusLabel[r.status]}
                </Badge>
              ),
            },
            {
              key: "createdAt",
              header: "요청일",
              sort: (r) => r.createdAt,
              cell: (r) => formatDate(r.createdAt),
            },
          ]}
        />
      </ListWorkspace>
    </>
  );
}
