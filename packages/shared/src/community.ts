import { z } from 'zod';

/*
 * 커뮤니티 (대표자 결정 2026-12-09 C5, 약국 forum-core 설계 계승: 포럼·글·댓글·좋아요·신고·포럼 개설 요청·회원 전용 포럼).
 * 쓰는 사람: 로그인한 회원 누구나(일반 회원·매장 경영자·공급자·조합 참여 회원).
 * - open: 누구나 읽고 쓴다 / private: 개설자가 넣은 회원만 / coop: 그 조합 운영진과 승인된 회원 매장 구성원만
 * - 운영 글(공지·소식·콘텐츠·자료)은 플랫폼 운영자가 쓴다.
 * 글은 평문(줄바꿈 유지)만 받는다. HTML·스크립트는 그대로 글자로 보인다.
 */

export const forumKinds = ['open', 'private', 'coop'] as const;
export type ForumKind = (typeof forumKinds)[number];
export const forumKindLabel: Record<ForumKind, string> = { open: '공개 포럼', private: '회원 전용 포럼', coop: '조합 전용 포럼' };

export const postTypes = ['discussion', 'question', 'share'] as const;
export type PostType = (typeof postTypes)[number];
export const postTypeLabel: Record<PostType, string> = { discussion: '이야기', question: '질문', share: '정보 공유' };

export const articleKinds = ['notice', 'news', 'content', 'resource'] as const;
export type ArticleKind = (typeof articleKinds)[number];
export const articleKindLabel: Record<ArticleKind, string> = { notice: '공지', news: '소식', content: '콘텐츠', resource: '자료' };

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const forumSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, '영문 소문자·숫자·하이픈 3~40자');

export const postInput = z.object({ title: text(2, 200), body: text(1, 20000), type: z.enum(postTypes).default('discussion') });
/** 외부 AI 의 포럼 글 초안 저장(작성자만 보는 초안, 게시는 화면에서). postId·expectedVersion 은 고칠 때 */
export const forumPostDraftInput = z.object({
  forumSlug,
  title: text(2, 200),
  body: text(1, 20000),
  type: z.enum(postTypes).default('discussion'),
  postId: z.uuid().optional(),
  expectedVersion: z.number().int().min(1).optional(),
});
export const commentInput = z.object({ body: text(1, 3000), parentId: z.uuid().optional() });
export const reportInput = z.object({ targetType: z.enum(['post', 'comment']), targetId: z.uuid(), reason: text(2, 500) });
export const forumRequestInput = z.object({ name: text(2, 60), slug: forumSlug, description: text(0, 500).default(''), kind: z.enum(['open', 'private']) });
export const forumRequestDecision = z.object({ comment: text(0, 500).optional() });
export const forumMemberInput = z.object({ email: z.email().max(200) });
export const moderateInput = z.object({ action: z.enum(['hide', 'unhide', 'pin', 'unpin']), reason: text(0, 300).optional() });
export const reportResolveInput = z.object({ action: z.enum(['hide', 'dismiss']), note: text(0, 300).optional() });
export const postQuery = z.object({
  q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  size: z.coerce.number().int().min(5).max(50).default(20),
});
export const articleInput = z.object({
  kind: z.enum(articleKinds),
  title: text(2, 200),
  summary: text(0, 500).default(''),
  body: text(0, 20000).default(''),
  /** 자료·콘텐츠: 바깥 링크(https) */
  linkUrl: z.url({ protocol: /^https$/ }).max(500).nullable().default(null),
  published: z.boolean().default(false),
});
export type ArticleInput = z.infer<typeof articleInput>;
