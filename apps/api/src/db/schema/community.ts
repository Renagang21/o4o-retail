import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations } from './business.js';

/** 커뮤니티 포럼. coop 포럼은 조합마다 하나(조합이 커뮤니티 기능을 켜면 생긴다) */
export const communityForums = pgTable(
  'community_forums',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    kind: text('kind').notNull(),
    cooperativeOrgId: uuid('cooperative_org_id').references(() => organizations.id, { onDelete: 'cascade' }),
    /** 회원 전용 포럼 개설자(포럼 관리) */
    ownerUserId: text('owner_user_id').references(() => user.id),
    archived: boolean('archived').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('community_forums_slug_uq').on(t.slug),
    uniqueIndex('community_forums_coop_uq').on(t.cooperativeOrgId),
    check('community_forums_kind_ck', sql`${t.kind} in ('open','private','coop')`),
  ],
);

export const communityForumMembers = pgTable(
  'community_forum_members',
  {
    forumId: uuid('forum_id')
      .notNull()
      .references(() => communityForums.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    addedBy: text('added_by').references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.forumId, t.userId] }), index('community_forum_members_user_idx').on(t.userId)],
);

export const communityForumRequests = pgTable(
  'community_forum_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requesterId: text('requester_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').notNull().default(''),
    kind: text('kind').notNull(),
    status: text('status').notNull().default('pending'),
    reviewComment: text('review_comment'),
    reviewedBy: text('reviewed_by').references(() => user.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdForumId: uuid('created_forum_id').references(() => communityForums.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('community_forum_requests_status_idx').on(t.status, t.createdAt),
    check('community_forum_requests_status_ck', sql`${t.status} in ('pending','approved','rejected')`),
    check('community_forum_requests_kind_ck', sql`${t.kind} in ('open','private')`),
  ],
);

export const communityPosts = pgTable(
  'community_posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    forumId: uuid('forum_id')
      .notNull()
      .references(() => communityForums.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id),
    title: text('title').notNull(),
    body: text('body').notNull(),
    type: text('type').notNull().default('discussion'),
    /** draft(작성자만 보는 초안, AI 가 저장) · published · hidden(운영 숨김) · deleted(작성자 삭제) */
    status: text('status').notNull().default('published'),
    /** 고칠 때마다 1씩 오른다(초안을 AI·화면이 함께 고칠 때 덮어쓰기 방지) */
    version: integer('version').notNull().default(1),
    pinned: boolean('pinned').notNull().default(false),
    likeCount: integer('like_count').notNull().default(0),
    commentCount: integer('comment_count').notNull().default(0),
    lastCommentAt: timestamp('last_comment_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('community_posts_forum_idx').on(t.forumId, t.status, t.pinned, t.createdAt),
    index('community_posts_author_idx').on(t.authorId),
    check('community_posts_status_ck', sql`${t.status} in ('draft','published','hidden','deleted')`),
  ],
);

export const communityComments = pgTable(
  'community_comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    postId: uuid('post_id')
      .notNull()
      .references(() => communityPosts.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id'),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id),
    body: text('body').notNull(),
    status: text('status').notNull().default('published'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('community_comments_post_idx').on(t.postId, t.createdAt), check('community_comments_status_ck', sql`${t.status} in ('published','hidden','deleted')`)],
);

export const communityLikes = pgTable(
  'community_likes',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => communityPosts.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] })],
);

export const communityReports = pgTable(
  'community_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    targetType: text('target_type').notNull(),
    targetId: uuid('target_id').notNull(),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('open'),
    resolution: text('resolution'),
    resolvedBy: text('resolved_by').references(() => user.id),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('community_reports_once_uq').on(t.targetType, t.targetId, t.reporterId),
    index('community_reports_status_idx').on(t.status, t.createdAt),
    check('community_reports_target_ck', sql`${t.targetType} in ('post','comment')`),
  ],
);

/** 운영 글: 공지·소식·콘텐츠·자료·영상 가이드(플랫폼 운영자). 영상 가이드(guide)는 비로그인 공개 목록에만(o4o-management #46) */
export const communityArticles = pgTable(
  'community_articles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    body: text('body').notNull().default(''),
    linkUrl: text('link_url'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdBy: text('created_by').references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('community_articles_kind_idx').on(t.kind, t.publishedAt), check('community_articles_kind_ck', sql`${t.kind} in ('notice','news','content','resource','guide')`)],
);
