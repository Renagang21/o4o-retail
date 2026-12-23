import {
  articleInput,
  commentInput,
  forumMemberInput,
  forumPostDraftInput,
  forumRequestDecision,
  forumRequestInput,
  moderateInput,
  postInput,
  postQuery,
  reportInput,
  reportResolveInput,
  articleKinds,
  guideVideoOf,
  type PublicGuideVideo,
  type SiteInfo,
} from '@o4o-retail/shared';
import { and, asc, desc, eq, ilike, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { finishAdminTask } from '../admin-tasks.js';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import { viewerSandbox } from '../db/sandbox.js';
import {
  communityArticles,
  communityComments,
  communityForumMembers,
  communityForumRequests,
  communityForums,
  communityLikes,
  communityPosts,
  communityReports,
  memberships,
  organizations,
  user,
} from '../db/schema/index.js';
import { requireActor, requireAdminWork, type Actor, type RequestContext } from '../http/context.js';
import { badRequest, conflict, forbidden, notFound } from '../http/errors.js';
import { noticeUser } from '../user-notice.js';
import { coopFeatureEnabled, coopFeatureOn, memberCoops } from '../http/coop-access.js';
import { serviceName } from '../service-name.js';

/*
 * 커뮤니티 (약국 forum-core 계승, Retail 회원 구조에 맞춤).
 * 포럼 접근은 서버가 매번 판단한다:
 *  - open: 로그인한 회원 누구나
 *  - private: 개설자와 개설자가 넣은 회원
 *  - coop: 그 조합 사업체 구성원 + 그 조합의 승인된 회원 매장 구성원(조합이 커뮤니티 기능을 켰을 때만)
 * 관리: 조합 경영자·관리자는 자기 조합 포럼, 개설자는 자기 회원 전용 포럼을 관리한다(숨김·고정).
 *   플랫폼 운영자도 여기서는 일반 회원과 같다. 운영 관리(신고 처리·숨김·고정)는 admin. 의 /api/admin/community/* 로만 한다
 *   (관리자 Google 로그인을 거치지 않는 운영자 특권을 두지 않는다).
 * 탈퇴 회원의 글은 남고 작성자 이름은 익명화된 값으로 보인다.
 */

type Forum = typeof communityForums.$inferSelect;
const idParam = (p: unknown) => z.object({ id: z.uuid() }).parse(p).id;
const slugParam = (p: unknown) => z.object({ slug: z.string().max(60) }).parse(p).slug;
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** 이 회원이 쓸 수 있는 조합 포럼의 조합 id(조합 구성원·승인된 회원 매장 구성원) */
async function coopIdsOf(db: DbOrTx, userId: string) {
  const rows = await db.execute<{ id: string }>(sql`
    select m.org_id as id from ${memberships} m join ${organizations} o on o.id = m.org_id
      where m.user_id = ${userId} and m.status = 'active' and o.kind = 'cooperative' and o.status = 'active'
    union
    select x.id from ${memberships} m
      join ${organizations} s on s.id = m.org_id and s.status = 'active'
      cross join lateral (${memberCoops(sql`m.org_id`, 'community')}) x(id)
      where m.user_id = ${userId} and m.status = 'active'`);
  return new Set(rows.rows.map((r) => r.id));
}

/** 자기 조합 포럼을 관리하는 조합 경영자·관리자인가 */
async function managesCoop(db: DbOrTx, userId: string, coopOrgId: string) {
  const [row] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.orgId, coopOrgId), eq(memberships.status, 'active'), inArray(memberships.role, ['owner', 'manager'])));
  return !!row;
}

interface Access {
  read: boolean;
  manage: boolean;
}

async function forumAccess(db: DbOrTx, actor: Actor, forum: Forum): Promise<Access> {
  if (forum.archived) return { read: false, manage: false };
  if (forum.kind === 'open') return { read: true, manage: false };
  if (forum.kind === 'private') {
    if (forum.ownerUserId === actor.userId) return { read: true, manage: true };
    const [m] = await db.select().from(communityForumMembers).where(and(eq(communityForumMembers.forumId, forum.id), eq(communityForumMembers.userId, actor.userId)));
    return { read: !!m, manage: false };
  }
  // coop
  if (!(await coopFeatureEnabled(db, forum.cooperativeOrgId!, 'community'))) return { read: false, manage: false };
  const ids = await coopIdsOf(db, actor.userId);
  if (!ids.has(forum.cooperativeOrgId!)) return { read: false, manage: false };
  return { read: true, manage: await managesCoop(db, actor.userId, forum.cooperativeOrgId!) };
}

/**
 * 포럼 개설자(o4o-management #43): 회원 전용 포럼은 개설자 기록(ownerUserId), 공개 포럼은 운영자가 승인한 개설 신청의 신청자.
 * 운영자가 직접 만든 공개 포럼·조합 포럼은 개설자가 없다(운영자·조합 관리자가 관리한다).
 */
async function forumCreatorId(db: DbOrTx, forum: Forum): Promise<string | null> {
  if (forum.kind === 'private') return forum.ownerUserId;
  if (forum.kind !== 'open') return null;
  const [r] = await db
    .select({ requesterId: communityForumRequests.requesterId })
    .from(communityForumRequests)
    .where(and(eq(communityForumRequests.createdForumId, forum.id), eq(communityForumRequests.status, 'approved')))
    .limit(1);
  return r?.requesterId ?? null;
}

/** 공지(위에 올림)를 바꿀 수 있는가: 포럼 관리자이거나, 개설자가 자기 포럼의 자기 게시 글을 바꿀 때 */
async function canNotice(db: DbOrTx, actor: Actor, post: { authorId: string; status: string }, forum: Forum, access: Access) {
  if (access.manage) return true;
  if (post.status !== 'published') return false;
  return post.authorId === actor.userId && (await forumCreatorId(db, forum)) === actor.userId;
}

async function forumBySlug(db: DbOrTx, actor: Actor, slug: string) {
  const [forum] = await db.select().from(communityForums).where(eq(communityForums.slug, slug));
  if (!forum) throw notFound('포럼');
  const access = await forumAccess(db, actor, forum);
  // 볼 수 없는 포럼은 있다는 사실도 알리지 않는다
  if (!access.read) throw notFound('포럼');
  return { forum, access };
}

async function postWithAccess(db: DbOrTx, actor: Actor, id: string) {
  const [post] = await db.select().from(communityPosts).where(eq(communityPosts.id, id));
  if (!post || post.status === 'deleted') throw notFound('글');
  const [forum] = await db.select().from(communityForums).where(eq(communityForums.id, post.forumId));
  const access = await forumAccess(db, actor, forum!);
  if (!access.read) throw notFound('글');
  if (post.status === 'hidden' && !access.manage && post.authorId !== actor.userId) throw notFound('글');
  // 초안은 작성자만 본다(포럼 관리자도 못 본다)
  if (post.status === 'draft' && post.authorId !== actor.userId) throw notFound('글');
  return { post, forum: forum!, access };
}

/**
 * 시험·심사용 사업체 구성원은 모든 회원이 보는 공개(open) 포럼에 글·댓글을 쓰지 않는다.
 * 시험 자료가 실제 회원에게 보이지 않게 하려는 것(조합·회원 전용 포럼은 같은 쪽끼리만 모인다).
 */
async function assertOpenForumWriter(db: DbOrTx, actor: Actor, forum: Forum) {
  if (forum.kind === 'open' && (await viewerSandbox(db, actor.userId))) {
    throw forbidden('시험·심사용 계정은 공개 포럼에 글을 쓸 수 없습니다.', '조합 포럼이나 회원 전용 포럼을 이용하세요.');
  }
}

/** 커뮤니티 화면의 그 글 주소(주소 공간을 켜면 community. 공간, 아니면 대표 주소 ?go=community) */
export function communityPostUrl(site: SiteInfo, postId: string, forumSlug: string) {
  const q = `post=${encodeURIComponent(postId)}&forum=${encodeURIComponent(forumSlug)}`;
  return site.spaces && site.spaces.community !== site.apex ? `${site.spaces.community}/?${q}` : `${site.apex}/?go=community&${q}`;
}

/**
 * 포럼 글 초안 저장(외부 AI 의 save_content_draft 가 부른다). 작성자만 보는 draft 로 저장하고, 게시는 사용자가 화면에서 한다.
 * - 읽을 수 있는 포럼(공개·가입한 비공개·소속 협업체)에만. 시험 계정은 공개 포럼에 쓰지 않는다.
 * - postId 를 주면 내 초안을 고친다(게시한 글은 화면에서 고친다). expectedVersion 이 다르면 409.
 */
export async function saveForumPostDraft(db: Db, userId: string, input: z.input<typeof forumPostDraftInput>, site: SiteInfo) {
  const v = forumPostDraftInput.parse(input);
  const [u] = await db.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, userId));
  if (!u) throw notFound('회원');
  const actor: Actor = { userId, ...u };
  const { forum } = await forumBySlug(db, actor, v.forumSlug);
  await assertOpenForumWriter(db, actor, forum);
  const fields = { title: v.title, body: v.body, type: v.type };
  let row: { id: string; version: number };
  if (v.postId) {
    const [post] = await db.select().from(communityPosts).where(and(eq(communityPosts.id, v.postId), eq(communityPosts.authorId, userId)));
    if (!post || post.status === 'deleted') throw notFound('초안');
    if (post.status !== 'draft') throw conflict('POST_NOT_DRAFT', '이미 게시한 글입니다.', '게시한 글은 커뮤니티 화면에서 고치세요.');
    if (post.forumId !== forum.id) throw badRequest('FORUM_MISMATCH', '초안의 포럼과 다릅니다.', '포럼을 바꾸려면 새 초안을 만드세요.');
    if (v.expectedVersion !== undefined && v.expectedVersion !== post.version) {
      throw conflict('VERSION_CONFLICT', '그사이 초안이 바뀌었습니다.', '초안을 다시 확인한 뒤 고치세요.');
    }
    const [r] = await db
      .update(communityPosts)
      .set({ ...fields, version: sql`${communityPosts.version} + 1`, updatedAt: new Date() })
      .where(and(eq(communityPosts.id, post.id), eq(communityPosts.version, post.version), eq(communityPosts.status, 'draft')))
      .returning({ id: communityPosts.id, version: communityPosts.version });
    if (!r) throw conflict('VERSION_CONFLICT', '그사이 초안이 바뀌었습니다.', '초안을 다시 확인한 뒤 고치세요.');
    row = r;
  } else {
    const [r] = await db.insert(communityPosts).values({ forumId: forum.id, authorId: userId, ...fields, status: 'draft' }).returning({ id: communityPosts.id, version: communityPosts.version });
    row = r!;
  }
  return { id: row.id, version: row.version, status: 'draft' as const, forum: { slug: forum.slug, name: forum.name }, screenUrl: communityPostUrl(site, row.id, forum.slug) };
}

/** 조합이 커뮤니티 기능을 켜면 조합 전용 포럼을 만든다(한 번만). 조합 소개 저장 때 부른다 */
export async function ensureCoopForum(db: DbOrTx, coopOrgId: string, name: string, slug: string) {
  await db
    .insert(communityForums)
    .values({ slug: `coop-${slug}`.slice(0, 40), name: `${name} 회원 게시판`, description: '조합 운영진과 회원 매장만 보는 게시판입니다.', kind: 'coop', cooperativeOrgId: coopOrgId })
    .onConflictDoNothing();
}

/** 회원이 읽을(쓸) 수 있는 포럼: 공개·내가 만든·가입한 비공개·소속 협업체 포럼(보관 제외). 웹 목록과 외부 AI(공통 MCP workspace)가 같이 쓴다 */
export async function listForums(db: Db, userId: string) {
  const actor = { userId };
  const coopIds = [...(await coopIdsOf(db, actor.userId))];
  const rows = await db
    .select({
      id: communityForums.id,
      slug: communityForums.slug,
      name: communityForums.name,
      description: communityForums.description,
      kind: communityForums.kind,
      cooperativeOrgId: communityForums.cooperativeOrgId,
      ownerUserId: communityForums.ownerUserId,
      postCount: sql<number>`(select count(*)::int from ${communityPosts} p where p.forum_id = ${communityForums.id} and p.status = 'published')`,
      lastPostAt: sql<string | null>`(select max(p.created_at) from ${communityPosts} p where p.forum_id = ${communityForums.id} and p.status = 'published')`,
    })
    .from(communityForums)
    .where(
      and(
        eq(communityForums.archived, false),
        or(
          eq(communityForums.kind, 'open'),
          eq(communityForums.ownerUserId, actor.userId),
          sql`exists (select 1 from ${communityForumMembers} fm where fm.forum_id = ${communityForums.id} and fm.user_id = ${actor.userId})`,
          coopIds.length
            ? and(inArray(communityForums.cooperativeOrgId, coopIds), coopFeatureOn(communityForums.cooperativeOrgId, 'community'))
            : sql`false`,
        ),
      ),
    )
    .orderBy(sql`case ${communityForums.kind} when 'open' then 0 when 'coop' then 1 else 2 end`, communityForums.name);
  return rows.map(({ ownerUserId, ...r }) => ({ ...r, mine: ownerUserId === actor.userId }));
}

export function communityRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  // ── 포럼 ──
  app.get('/api/community/forums', async (request) => {
    const actor = await requireActor(ctx, request);
    return listForums(db, actor.userId);
  });

  /** 내 커뮤니티 활동(My Home): 내가 쓴 글·댓글(작성자 삭제 제외, 최근 30개씩). 운영 숨김은 상태로 보인다 */
  app.get('/api/community/me', async (request) => {
    const actor = await requireActor(ctx, request);
    const posts = await db
      .select({
        id: communityPosts.id,
        title: communityPosts.title,
        status: communityPosts.status,
        commentCount: communityPosts.commentCount,
        likeCount: communityPosts.likeCount,
        createdAt: communityPosts.createdAt,
        forumSlug: communityForums.slug,
        forumName: communityForums.name,
      })
      .from(communityPosts)
      .innerJoin(communityForums, eq(communityForums.id, communityPosts.forumId))
      .where(and(eq(communityPosts.authorId, actor.userId), inArray(communityPosts.status, ['draft', 'published', 'hidden'])))
      .orderBy(desc(communityPosts.createdAt))
      .limit(30);
    const comments = await db
      .select({
        id: communityComments.id,
        body: sql<string>`left(${communityComments.body}, 120)`,
        status: communityComments.status,
        createdAt: communityComments.createdAt,
        postId: communityPosts.id,
        postTitle: communityPosts.title,
        forumSlug: communityForums.slug,
        forumName: communityForums.name,
      })
      .from(communityComments)
      .innerJoin(communityPosts, eq(communityPosts.id, communityComments.postId))
      .innerJoin(communityForums, eq(communityForums.id, communityPosts.forumId))
      .where(and(eq(communityComments.authorId, actor.userId), inArray(communityComments.status, ['published', 'hidden']), inArray(communityPosts.status, ['published', 'hidden'])))
      .orderBy(desc(communityComments.createdAt))
      .limit(30);
    return { posts, comments };
  });

  app.get('/api/community/forums/:slug/posts', async (request) => {
    const actor = await requireActor(ctx, request);
    const { forum, access } = await forumBySlug(db, actor, slugParam(request.params));
    const q = postQuery.parse(request.query);
    const where = and(
      eq(communityPosts.forumId, forum.id),
      access.manage ? inArray(communityPosts.status, ['published', 'hidden']) : or(eq(communityPosts.status, 'published'), and(eq(communityPosts.status, 'hidden'), eq(communityPosts.authorId, actor.userId))),
      q.q ? or(ilike(communityPosts.title, `%${escapeLike(q.q)}%`), ilike(communityPosts.body, `%${escapeLike(q.q)}%`)) : undefined,
    );
    const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(communityPosts).where(where)) as [{ n: number }];
    const items = await db
      .select({
        id: communityPosts.id,
        title: communityPosts.title,
        type: communityPosts.type,
        status: communityPosts.status,
        pinned: communityPosts.pinned,
        likeCount: communityPosts.likeCount,
        commentCount: communityPosts.commentCount,
        createdAt: communityPosts.createdAt,
        lastCommentAt: communityPosts.lastCommentAt,
        authorName: user.name,
      })
      .from(communityPosts)
      .innerJoin(user, eq(user.id, communityPosts.authorId))
      .where(where)
      .orderBy(desc(communityPosts.pinned), desc(communityPosts.createdAt))
      .limit(q.size)
      .offset((q.page - 1) * q.size);
    return { forum: { id: forum.id, slug: forum.slug, name: forum.name, description: forum.description, kind: forum.kind, manage: access.manage }, items, total: n, page: q.page, size: q.size };
  });

  app.post('/api/community/forums/:slug/posts', async (request, reply) => {
    const actor = await requireActor(ctx, request);
    const { forum } = await forumBySlug(db, actor, slugParam(request.params));
    await assertOpenForumWriter(db, actor, forum);
    const input = postInput.parse(request.body);
    const [row] = await db.insert(communityPosts).values({ forumId: forum.id, authorId: actor.userId, ...input }).returning();
    return reply.status(201).send(row);
  });

  // ── 글 ──
  app.get('/api/community/posts/:id', async (request) => {
    const actor = await requireActor(ctx, request);
    const { post, forum, access } = await postWithAccess(db, actor, idParam(request.params));
    const [author] = await db.select({ name: user.name }).from(user).where(eq(user.id, post.authorId));
    const comments = await db
      .select({ id: communityComments.id, parentId: communityComments.parentId, body: communityComments.body, status: communityComments.status, createdAt: communityComments.createdAt, authorId: communityComments.authorId, authorName: user.name })
      .from(communityComments)
      .innerJoin(user, eq(user.id, communityComments.authorId))
      .where(eq(communityComments.postId, post.id))
      .orderBy(communityComments.createdAt);
    const [liked] = await db.select().from(communityLikes).where(and(eq(communityLikes.postId, post.id), eq(communityLikes.userId, actor.userId)));
    return {
      ...post,
      authorName: author?.name ?? '',
      mine: post.authorId === actor.userId,
      liked: !!liked,
      forum: { slug: forum.slug, name: forum.name, manage: access.manage },
      /** 공지로 올리기·내리기를 할 수 있는가(포럼 관리자, 또는 개설자 본인 글) */
      noticeable: await canNotice(db, actor, post, forum, access),
      // 지운·숨긴 댓글은 자리만 남긴다(답글 흐름 유지)
      comments: comments.map(({ authorId, ...c }) => ({
        ...c,
        mine: authorId === actor.userId,
        body: c.status === 'published' || (c.status === 'hidden' && access.manage) ? c.body : c.status === 'deleted' ? '(지운 댓글입니다)' : '(운영 정책으로 가린 댓글입니다)',
      })),
    };
  });

  app.post('/api/community/posts/:id', async (request) => {
    const actor = await requireActor(ctx, request);
    const { post } = await postWithAccess(db, actor, idParam(request.params));
    if (post.authorId !== actor.userId) throw forbidden('작성자만 고칠 수 있습니다.');
    const input = postInput.parse(request.body);
    const [row] = await db
      .update(communityPosts)
      .set({ ...input, version: sql`${communityPosts.version} + 1`, updatedAt: new Date() })
      .where(eq(communityPosts.id, post.id))
      .returning();
    return row;
  });

  /** 초안 게시(작성자만). 게시한 때를 글 시각으로 한다 */
  app.post('/api/community/posts/:id/publish', async (request) => {
    const actor = await requireActor(ctx, request);
    const { post, forum } = await postWithAccess(db, actor, idParam(request.params));
    if (post.authorId !== actor.userId) throw forbidden('작성자만 게시할 수 있습니다.');
    if (post.status !== 'draft') throw conflict('POST_NOT_DRAFT', '이미 게시한 글입니다.');
    await assertOpenForumWriter(db, actor, forum);
    const now = new Date();
    const [row] = await db
      .update(communityPosts)
      .set({ status: 'published', createdAt: now, updatedAt: now, version: sql`${communityPosts.version} + 1` })
      .where(and(eq(communityPosts.id, post.id), eq(communityPosts.status, 'draft')))
      .returning();
    if (!row) throw conflict('POST_NOT_DRAFT', '이미 게시한 글입니다.');
    return row;
  });

  app.post('/api/community/posts/:id/delete', async (request) => {
    const actor = await requireActor(ctx, request);
    const { post, access } = await postWithAccess(db, actor, idParam(request.params));
    if (post.authorId !== actor.userId && !access.manage) throw forbidden('작성자나 포럼 관리자만 지울 수 있습니다.');
    await db.update(communityPosts).set({ status: 'deleted', updatedAt: new Date() }).where(eq(communityPosts.id, post.id));
    if (post.authorId !== actor.userId) await audit(db, { actorUserId: actor.userId, action: 'community.post_delete', targetType: 'community_post', targetId: post.id });
    return { deleted: true };
  });

  app.post('/api/community/posts/:id/like', async (request) => {
    const actor = await requireActor(ctx, request);
    const { post } = await postWithAccess(db, actor, idParam(request.params));
    if (post.status === 'draft') throw conflict('POST_DRAFT', '게시하지 않은 초안입니다.');
    return db.transaction(async (tx) => {
      const removed = await tx.delete(communityLikes).where(and(eq(communityLikes.postId, post.id), eq(communityLikes.userId, actor.userId))).returning();
      if (!removed.length) await tx.insert(communityLikes).values({ postId: post.id, userId: actor.userId }).onConflictDoNothing();
      const [row] = await tx
        .update(communityPosts)
        .set({ likeCount: sql`(select count(*)::int from ${communityLikes} where ${communityLikes.postId} = ${post.id})` })
        .where(eq(communityPosts.id, post.id))
        .returning({ likeCount: communityPosts.likeCount });
      return { liked: !removed.length, likeCount: row!.likeCount };
    });
  });

  app.post('/api/community/posts/:id/comments', async (request, reply) => {
    const actor = await requireActor(ctx, request);
    const { post, forum } = await postWithAccess(db, actor, idParam(request.params));
    await assertOpenForumWriter(db, actor, forum);
    if (post.status !== 'published') throw conflict('POST_CLOSED', '가린 글에는 댓글을 달 수 없습니다.');
    const input = commentInput.parse(request.body);
    if (input.parentId) {
      const [parent] = await db.select({ postId: communityComments.postId, parentId: communityComments.parentId }).from(communityComments).where(eq(communityComments.id, input.parentId));
      if (!parent || parent.postId !== post.id) throw badRequest('PARENT', '답할 댓글을 찾을 수 없습니다.');
      if (parent.parentId) throw badRequest('PARENT', '답글에는 다시 답글을 달 수 없습니다.', '원 댓글에 답글을 다세요.');
    }
    const row = await db.transaction(async (tx) => {
      const [c] = await tx.insert(communityComments).values({ postId: post.id, authorId: actor.userId, body: input.body, parentId: input.parentId ?? null }).returning();
      await tx
        .update(communityPosts)
        .set({ commentCount: sql`${communityPosts.commentCount} + 1`, lastCommentAt: new Date() })
        .where(eq(communityPosts.id, post.id));
      return c;
    });
    return reply.status(201).send(row);
  });

  app.post('/api/community/comments/:id/delete', async (request) => {
    const actor = await requireActor(ctx, request);
    const [c] = await db.select().from(communityComments).where(eq(communityComments.id, idParam(request.params)));
    if (!c || c.status === 'deleted') throw notFound('댓글');
    const { access } = await postWithAccess(db, actor, c.postId);
    if (c.authorId !== actor.userId && !access.manage) throw forbidden('작성자나 포럼 관리자만 지울 수 있습니다.');
    await db.transaction(async (tx) => {
      await tx.update(communityComments).set({ status: 'deleted' }).where(eq(communityComments.id, c.id));
      if (c.status === 'published') await tx.update(communityPosts).set({ commentCount: sql`greatest(${communityPosts.commentCount} - 1, 0)` }).where(eq(communityPosts.id, c.postId));
    });
    return { deleted: true };
  });

  // ── 관리(숨김·고정=공지): 플랫폼 운영자·조합 관리자·회원 전용 포럼 개설자. 공개 포럼 개설자는 자기 글 공지만 ──
  app.post('/api/community/posts/:id/moderate', async (request) => {
    const actor = await requireActor(ctx, request);
    const { post, forum, access } = await postWithAccess(db, actor, idParam(request.params));
    const { action, reason } = moderateInput.parse(request.body);
    // 포럼 개설자는 자기 글을 공지로 올리고 내리기만 한다(가리기·남의 글은 포럼 관리자만)
    const own = !access.manage && (action === 'pin' || action === 'unpin') && (await canNotice(db, actor, post, forum, access));
    if (!access.manage && !own) throw forbidden('포럼 관리자만 할 수 있습니다.');
    const patch = action === 'hide' ? { status: 'hidden' } : action === 'unhide' ? { status: 'published' } : { pinned: action === 'pin' };
    const [row] = await db.update(communityPosts).set(patch).where(eq(communityPosts.id, post.id)).returning();
    await audit(db, { actorUserId: actor.userId, action: `community.post_${action}`, targetType: 'community_post', targetId: post.id, detail: own ? { reason, by: 'forum_creator' } : { reason } });
    return row;
  });
  app.post('/api/community/comments/:id/moderate', async (request) => {
    const actor = await requireActor(ctx, request);
    const [c] = await db.select().from(communityComments).where(eq(communityComments.id, idParam(request.params)));
    if (!c || c.status === 'deleted') throw notFound('댓글');
    const { access } = await postWithAccess(db, actor, c.postId);
    if (!access.manage) throw forbidden('포럼 관리자만 할 수 있습니다.');
    const { action, reason } = moderateInput.parse(request.body);
    if (action !== 'hide' && action !== 'unhide') throw badRequest('ACTION', '댓글은 가리기·되돌리기만 할 수 있습니다.');
    await hideComment(db, c.id, action === 'hide');
    await audit(db, { actorUserId: actor.userId, action: `community.comment_${action}`, targetType: 'community_comment', targetId: c.id, detail: { reason } });
    return { ok: true };
  });

  // ── 신고 ──
  app.post('/api/community/reports', async (request, reply) => {
    const actor = await requireActor(ctx, request);
    const input = reportInput.parse(request.body);
    const postId = input.targetType === 'post' ? input.targetId : (await db.select({ postId: communityComments.postId }).from(communityComments).where(eq(communityComments.id, input.targetId)))[0]?.postId;
    if (!postId) throw notFound('신고할 글');
    await postWithAccess(db, actor, postId);
    const [row] = await db.insert(communityReports).values({ ...input, reporterId: actor.userId }).onConflictDoNothing().returning();
    if (!row) throw conflict('ALREADY_REPORTED', '이미 신고한 글입니다.');
    return reply.status(201).send({ id: row.id });
  });

  // ── 포럼 개설 요청 ──
  app.post('/api/community/forum-requests', async (request, reply) => {
    const actor = await requireActor(ctx, request);
    const input = forumRequestInput.parse(request.body);
    if (input.slug.startsWith('coop-')) throw badRequest('FORUM_SLUG_RESERVED', 'coop- 로 시작하는 주소는 조합 게시판용입니다.', '다른 주소를 정하세요.');
    const taken = await db.select({ id: communityForums.id }).from(communityForums).where(eq(communityForums.slug, input.slug));
    if (taken.length) throw conflict('FORUM_SLUG_TAKEN', '이미 쓰는 포럼 주소입니다.', '다른 주소를 정하세요.');
    const open = await db.select({ id: communityForumRequests.id }).from(communityForumRequests).where(and(eq(communityForumRequests.requesterId, actor.userId), eq(communityForumRequests.status, 'pending')));
    if (open.length >= 3) throw conflict('TOO_MANY_REQUESTS', '검토 중인 개설 요청이 3건 있습니다.', '검토가 끝난 뒤 다시 요청하세요.');
    const [row] = await db.insert(communityForumRequests).values({ ...input, requesterId: actor.userId }).returning();
    return reply.status(201).send(row);
  });
  app.get('/api/community/forum-requests', async (request) => {
    const actor = await requireActor(ctx, request);
    return db.select().from(communityForumRequests).where(eq(communityForumRequests.requesterId, actor.userId)).orderBy(desc(communityForumRequests.createdAt));
  });

  // ── 회원 전용 포럼 회원 ──
  app.get('/api/community/forums/:slug/members', async (request) => {
    const actor = await requireActor(ctx, request);
    const { forum, access } = await forumBySlug(db, actor, slugParam(request.params));
    if (forum.kind !== 'private' || !access.manage) throw forbidden('회원 전용 포럼 관리자만 볼 수 있습니다.');
    return db
      .select({ userId: communityForumMembers.userId, name: user.name, email: user.email, createdAt: communityForumMembers.createdAt })
      .from(communityForumMembers)
      .innerJoin(user, eq(user.id, communityForumMembers.userId))
      .where(eq(communityForumMembers.forumId, forum.id))
      .orderBy(user.name);
  });
  app.post('/api/community/forums/:slug/members', async (request, reply) => {
    const actor = await requireActor(ctx, request);
    const { forum, access } = await forumBySlug(db, actor, slugParam(request.params));
    if (forum.kind !== 'private' || !access.manage) throw forbidden('회원 전용 포럼 관리자만 회원을 넣을 수 있습니다.');
    const { email } = forumMemberInput.parse(request.body);
    const [u] = await db.select({ id: user.id }).from(user).where(and(eq(user.email, email.toLowerCase()), sql`${user.withdrawnAt} is null`));
    // 가입 여부를 캐내지 못하게, 없는 주소도 같은 안내를 준다
    if (!u) throw badRequest('MEMBER_NOT_FOUND', '그 이메일로 가입한 회원을 찾지 못했습니다.', `${serviceName()} 에 가입한 이메일인지 확인하세요.`);
    // 시험·심사용 쪽과 실제 회원 쪽은 서로 넣지 못한다(같은 안내로 답해 어느 쪽인지 드러내지 않는다)
    if ((await viewerSandbox(db, u.id)) !== (await viewerSandbox(db, actor.userId))) {
      throw badRequest('MEMBER_NOT_FOUND', '그 이메일로 가입한 회원을 찾지 못했습니다.', `${serviceName()} 에 가입한 이메일인지 확인하세요.`);
    }
    await db.insert(communityForumMembers).values({ forumId: forum.id, userId: u.id, addedBy: actor.userId }).onConflictDoNothing();
    return reply.status(201).send({ ok: true });
  });
  app.post('/api/community/forums/:slug/members/:userId/remove', async (request) => {
    const actor = await requireActor(ctx, request);
    const { slug, userId } = z.object({ slug: z.string().max(60), userId: z.string().max(100) }).parse(request.params);
    const { forum, access } = await forumBySlug(db, actor, slug);
    if (forum.kind !== 'private' || !access.manage) throw forbidden('회원 전용 포럼 관리자만 회원을 뺄 수 있습니다.');
    await db.delete(communityForumMembers).where(and(eq(communityForumMembers.forumId, forum.id), eq(communityForumMembers.userId, userId)));
    return { removed: true };
  });

  // ── 운영 글(공지·소식·콘텐츠·자료): 로그인한 회원이 읽는다 ──
  app.get('/api/community/articles', async (request) => {
    await requireActor(ctx, request);
    const { kind, page } = z.object({ kind: z.enum(articleKinds).optional(), page: z.coerce.number().int().min(1).max(1000).default(1) }).parse(request.query);
    return db
      .select({ id: communityArticles.id, kind: communityArticles.kind, title: communityArticles.title, summary: communityArticles.summary, linkUrl: communityArticles.linkUrl, publishedAt: communityArticles.publishedAt })
      .from(communityArticles)
      .where(and(isNotNull(communityArticles.publishedAt), ne(communityArticles.kind, 'guide'), kind ? eq(communityArticles.kind, kind) : undefined))
      .orderBy(desc(communityArticles.publishedAt))
      .limit(20)
      .offset((page - 1) * 20);
  });
  app.get('/api/community/articles/:id', async (request) => {
    await requireActor(ctx, request);
    // 영상 가이드는 회원 커뮤니티 운영 글이 아니다(공개 영상 가이드 목록에서만)
    const [row] = await db
      .select()
      .from(communityArticles)
      .where(and(eq(communityArticles.id, idParam(request.params)), isNotNull(communityArticles.publishedAt), ne(communityArticles.kind, 'guide')));
    if (!row) throw notFound('글');
    return row;
  });

  // ── 영상 가이드(o4o-management #46): 로그인 없이 이 서비스의 게시된 가이드만. 유튜브 개별 시청 주소·외부 HTTPS MP4 로 확인되는 것만 낸다(영상을 뺀 가이드는 빠진다) ──
  app.get('/api/public/guide-videos', async (): Promise<PublicGuideVideo[]> => {
    const rows = await db
      .select({ id: communityArticles.id, title: communityArticles.title, summary: communityArticles.summary, linkUrl: communityArticles.linkUrl })
      .from(communityArticles)
      .where(and(eq(communityArticles.kind, 'guide'), isNotNull(communityArticles.publishedAt)))
      .orderBy(asc(communityArticles.publishedAt), asc(communityArticles.id))
      .limit(50);
    return rows.flatMap((r) => {
      const v = r.linkUrl ? guideVideoOf(r.linkUrl) : null;
      return v ? [{ id: r.id, title: r.title, summary: r.summary, url: v.watchUrl }] : [];
    });
  });

  // ── 플랫폼 운영자 ──
  app.get('/api/admin/community/reports', async (request) => {
    await requireAdminWork(ctx, request, 'content.community');
    const { status } = z.object({ status: z.enum(['open', 'resolved']).default('open') }).parse(request.query);
    return db.execute(sql`
      select r.id, r.target_type as "targetType", r.target_id as "targetId", r.reason, r.status, r.resolution, r.created_at as "createdAt",
        u.name as "reporterName",
        coalesce(p.title, left(c.body, 80)) as "excerpt",
        coalesce(p.id, c.post_id) as "postId",
        (select count(*)::int from ${communityReports} r2 where r2.target_type = r.target_type and r2.target_id = r.target_id) as "reportCount"
      from ${communityReports} r
      join ${user} u on u.id = r.reporter_id
      left join ${communityPosts} p on r.target_type = 'post' and p.id = r.target_id
      left join ${communityComments} c on r.target_type = 'comment' and c.id = r.target_id
      where r.status = ${status}
      order by r.created_at desc limit 200`).then((r) => r.rows);
  });
  app.post('/api/admin/community/reports/:id/resolve', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'content.community');
    const id = idParam(request.params);
    const { action, note } = reportResolveInput.parse(request.body);
    const [r] = await db.select().from(communityReports).where(eq(communityReports.id, id));
    if (!r) throw notFound('신고');
    if (action === 'hide') {
      if (r.targetType === 'post') await db.update(communityPosts).set({ status: 'hidden' }).where(and(eq(communityPosts.id, r.targetId), eq(communityPosts.status, 'published')));
      else await hideComment(db, r.targetId, true);
    }
    // 같은 대상의 신고는 함께 처리한다
    const done = await db
      .update(communityReports)
      .set({ status: 'resolved', resolution: action, resolvedBy: actor.userId, resolvedAt: new Date() })
      .where(and(eq(communityReports.targetType, r.targetType), eq(communityReports.targetId, r.targetId), eq(communityReports.status, 'open')))
      .returning({ id: communityReports.id });
    for (const d of done) await finishAdminTask(db, 'community_report', d.id);
    await audit(db, { actorUserId: actor.userId, action: `community.report_${action}`, targetType: `community_${r.targetType}`, targetId: r.targetId, detail: { note, reportId: id } });
    return { ok: true };
  });

  /** 운영자: 최근 글(숨긴 글 포함) — 고정·숨김을 admin. 에서 처리한다 */
  app.get('/api/admin/community/posts', async (request) => {
    await requireAdminWork(ctx, request, 'content.community');
    const { status } = z.object({ status: z.enum(['all', 'hidden']).default('all') }).parse(request.query);
    return db
      .select({
        id: communityPosts.id,
        title: communityPosts.title,
        status: communityPosts.status,
        pinned: communityPosts.pinned,
        createdAt: communityPosts.createdAt,
        forumName: communityForums.name,
        forumKind: communityForums.kind,
        authorName: user.name,
      })
      .from(communityPosts)
      .innerJoin(communityForums, eq(communityForums.id, communityPosts.forumId))
      .innerJoin(user, eq(user.id, communityPosts.authorId))
      .where(status === 'hidden' ? eq(communityPosts.status, 'hidden') : inArray(communityPosts.status, ['published', 'hidden']))
      .orderBy(desc(communityPosts.createdAt))
      .limit(100);
  });
  /** 운영자: 가린 댓글 */
  app.get('/api/admin/community/comments', async (request) => {
    await requireAdminWork(ctx, request, 'content.community');
    return db
      .select({ id: communityComments.id, body: sql<string>`left(${communityComments.body}, 120)`, postId: communityComments.postId, postTitle: communityPosts.title, authorName: user.name, createdAt: communityComments.createdAt })
      .from(communityComments)
      .innerJoin(communityPosts, eq(communityPosts.id, communityComments.postId))
      .innerJoin(user, eq(user.id, communityComments.authorId))
      .where(eq(communityComments.status, 'hidden'))
      .orderBy(desc(communityComments.createdAt))
      .limit(100);
  });
  app.post('/api/admin/community/posts/:id/moderate', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'content.community');
    const id = idParam(request.params);
    const { action, reason } = moderateInput.parse(request.body);
    const [post] = await db.select().from(communityPosts).where(eq(communityPosts.id, id));
    if (!post || post.status === 'deleted') throw notFound('글');
    const patch = action === 'hide' ? { status: 'hidden' } : action === 'unhide' ? { status: 'published' } : { pinned: action === 'pin' };
    const [row] = await db.update(communityPosts).set(patch).where(eq(communityPosts.id, id)).returning();
    await audit(db, { actorUserId: actor.userId, action: `community.post_${action}`, targetType: 'community_post', targetId: id, detail: { reason, by: 'platform_admin' } });
    return row;
  });
  app.post('/api/admin/community/comments/:id/moderate', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'content.community');
    const id = idParam(request.params);
    const { action, reason } = moderateInput.parse(request.body);
    if (action !== 'hide' && action !== 'unhide') throw badRequest('ACTION', '댓글은 가리기·되돌리기만 할 수 있습니다.');
    const [c] = await db.select().from(communityComments).where(eq(communityComments.id, id));
    if (!c || c.status === 'deleted') throw notFound('댓글');
    await hideComment(db, id, action === 'hide');
    await audit(db, { actorUserId: actor.userId, action: `community.comment_${action}`, targetType: 'community_comment', targetId: id, detail: { reason, by: 'platform_admin' } });
    return { ok: true };
  });

  app.get('/api/admin/community/forum-requests', async (request) => {
    await requireAdminWork(ctx, request, 'content.community');
    return db
      .select({ request: communityForumRequests, requesterName: user.name, requesterEmail: user.email })
      .from(communityForumRequests)
      .innerJoin(user, eq(user.id, communityForumRequests.requesterId))
      .orderBy(sql`${communityForumRequests.status} = 'pending' desc`, desc(communityForumRequests.createdAt))
      .limit(200)
      .then((rows) => rows.map((r) => ({ ...r.request, requesterName: r.requesterName, requesterEmail: r.requesterEmail })));
  });
  app.post('/api/admin/community/forum-requests/:id/:decision', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'content.community');
    const { id, decision } = z.object({ id: z.uuid(), decision: z.enum(['approve', 'reject']) }).parse(request.params);
    const { comment } = forumRequestDecision.parse(request.body ?? {});
    return db.transaction(async (tx) => {
      const [r] = await tx.select().from(communityForumRequests).where(eq(communityForumRequests.id, id)).for('update');
      if (!r) throw notFound('개설 요청');
      if (r.status !== 'pending') throw conflict('REQUEST_STATE', '이미 처리한 요청입니다.');
      let forumId: string | null = null;
      if (decision === 'approve') {
        const [f] = await tx
          .insert(communityForums)
          .values({ slug: r.slug, name: r.name, description: r.description, kind: r.kind, ownerUserId: r.kind === 'private' ? r.requesterId : null })
          .returning({ id: communityForums.id });
        forumId = f!.id;
      }
      const [row] = await tx
        .update(communityForumRequests)
        .set({ status: decision === 'approve' ? 'approved' : 'rejected', reviewComment: comment ?? null, reviewedBy: actor.userId, reviewedAt: new Date(), createdForumId: forumId })
        .where(eq(communityForumRequests.id, id))
        .returning();
      await audit(tx, { actorUserId: actor.userId, action: `community.forum_request_${decision}`, targetType: 'community_forum_request', targetId: id });
      await finishAdminTask(tx, 'community_forum_request', id);
      // 신청자에게 결과를 알린다(내 알림 + 메일). 거절 사유는 운영자가 적은 그대로.
      await noticeUser(tx, {
        userId: r.requesterId,
        kind: 'community.forum_request',
        message:
          decision === 'approve'
            ? `‘${r.name}’ 포럼 개설 신청이 승인되었습니다.${r.kind === 'private' ? ' 포럼에서 회원을 초대할 수 있습니다.' : ''}`
            : `‘${r.name}’ 포럼 개설 신청이 반려되었습니다.${comment ? ` 사유: ${comment}` : ''} 내용을 고쳐 커뮤니티 ‘포럼 개설 요청’에서 다시 신청할 수 있습니다.`,
        orgName: '커뮤니티',
        path: '/?go=community',
      });
      return row;
    });
  });

  /** 운영자가 공개 포럼을 직접 만들거나 닫는다 */
  app.post('/api/admin/community/forums', async (request, reply) => {
    const actor = await requireAdminWork(ctx, request, 'admin.community.forums');
    const input = forumRequestInput.parse(request.body);
    const [row] = await db.insert(communityForums).values({ slug: input.slug, name: input.name, description: input.description, kind: input.kind, ownerUserId: input.kind === 'private' ? actor.userId : null }).returning();
    await audit(db, { actorUserId: actor.userId, action: 'community.forum_create', targetType: 'community_forum', targetId: row!.id });
    return reply.status(201).send(row);
  });
  /** 운영 화면 포럼 목록: 보관한 포럼까지(조합 포럼 제외 — 조합 기능 설정이 정한다) */
  app.get('/api/admin/community/forums', async (request) => {
    await requireAdminWork(ctx, request, 'content.community');
    return db
      .select({
        id: communityForums.id,
        slug: communityForums.slug,
        name: communityForums.name,
        kind: communityForums.kind,
        archived: communityForums.archived,
        createdAt: communityForums.createdAt,
        postCount: sql<number>`(select count(*)::int from ${communityPosts} p where p.forum_id = ${communityForums.id} and p.status = 'published')`,
        lastPostAt: sql<string | null>`(select max(p.created_at) from ${communityPosts} p where p.forum_id = ${communityForums.id} and p.status = 'published')`,
      })
      .from(communityForums)
      .where(sql`${communityForums.kind} <> 'coop'`)
      .orderBy(communityForums.archived, desc(communityForums.createdAt))
      .limit(500);
  });
  app.post('/api/admin/community/forums/:id/archive', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.community.forums');
    const id = idParam(request.params);
    const { archived } = z.object({ archived: z.boolean() }).parse(request.body);
    const [row] = await db.update(communityForums).set({ archived }).where(and(eq(communityForums.id, id), sql`${communityForums.kind} <> 'coop'`)).returning();
    if (!row) throw notFound('포럼');
    await audit(db, { actorUserId: actor.userId, action: archived ? 'community.forum_archive' : 'community.forum_restore', targetType: 'community_forum', targetId: id });
    return row;
  });

  app.get('/api/admin/community/articles', async (request) => {
    await requireAdminWork(ctx, request, 'content.community');
    return db.select().from(communityArticles).orderBy(desc(communityArticles.updatedAt)).limit(200);
  });
  app.post('/api/admin/community/articles', async (request, reply) => {
    const actor = await requireAdminWork(ctx, request, 'content.community');
    const { published, ...input } = articleInput.parse(request.body);
    const [row] = await db.insert(communityArticles).values({ ...input, publishedAt: published ? new Date() : null, createdBy: actor.userId }).returning();
    await audit(db, { actorUserId: actor.userId, action: 'community.article_create', targetType: 'community_article', targetId: row!.id, detail: { kind: input.kind, published } });
    return reply.status(201).send(row);
  });
  app.post('/api/admin/community/articles/:id', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'content.community');
    const id = idParam(request.params);
    const { published, ...input } = articleInput.parse(request.body);
    const [cur] = await db.select().from(communityArticles).where(eq(communityArticles.id, id));
    if (!cur) throw notFound('글');
    const [row] = await db
      .update(communityArticles)
      .set({ ...input, publishedAt: published ? (cur.publishedAt ?? new Date()) : null, updatedAt: new Date() })
      .where(eq(communityArticles.id, id))
      .returning();
    await audit(db, { actorUserId: actor.userId, action: 'community.article_update', targetType: 'community_article', targetId: id, detail: { published } });
    return row;
  });
}

async function hideComment(db: Db | DbOrTx, id: string, hide: boolean) {
  const [c] = await db.select().from(communityComments).where(eq(communityComments.id, id));
  if (!c || c.status === 'deleted' || (c.status === 'hidden') === hide) return;
  await db.update(communityComments).set({ status: hide ? 'hidden' : 'published' }).where(eq(communityComments.id, id));
  await db
    .update(communityPosts)
    .set({ commentCount: hide ? sql`greatest(${communityPosts.commentCount} - 1, 0)` : sql`${communityPosts.commentCount} + 1` })
    .where(eq(communityPosts.id, c.postId));
}
