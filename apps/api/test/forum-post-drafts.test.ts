import type { SiteInfo } from '@o4o-retail/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { communityPostUrl, saveForumPostDraft } from '../src/modules/community.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * R9 포럼 글 초안(외부 AI save_content_draft 가 부르는 함수): 작성자만 보는 초안 → 화면에서 게시.
 * 읽을 수 있는 포럼에만, 고칠 때 버전 확인, 게시한 글은 초안 함수로 못 고친다.
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
const single: SiteInfo = { service: 'retailtok', apex: 'https://rt.test', publicOrigin: 'https://rt.test', spaces: null, offSpaces: [] };

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'fd-admin');
  await makeAdmin(t, admin);
  expect((await admin.request('POST', '/api/admin/community/forums', { body: { slug: 'fd-open', name: '초안 시험 게시판', kind: 'open', description: '' } })).status).toBe(201);
});
afterAll(async () => {
  await t?.app.close();
});

describe('포럼 글 초안', () => {
  it('초안은 작성자만 보고, 목록에 없고, 화면에서 게시하면 올라간다', async () => {
    const a = await signUp(t, 'fd-a');
    const b = await signUp(t, 'fd-b');
    const d = await saveForumPostDraft(t.db, a.userId, { forumSlug: 'fd-open', title: '진열 이야기', body: '계산대 앞 진열 경험을 나눠요.' }, single);
    expect(d).toMatchObject({ version: 1, status: 'draft', forum: { slug: 'fd-open', name: '초안 시험 게시판' } });
    expect(d.screenUrl).toBe(`https://rt.test/?go=community&post=${d.id}&forum=fd-open`);

    expect((await b.request('GET', `/api/community/posts/${d.id}`)).status).toBe(404);
    expect((await admin.request('GET', `/api/community/posts/${d.id}`)).status).toBe(404);
    expect((await b.request('GET', '/api/community/forums/fd-open/posts')).body.items.some((x: { id: string }) => x.id === d.id)).toBe(false);
    expect((await a.request('GET', `/api/community/posts/${d.id}`)).body).toMatchObject({ status: 'draft', mine: true });
    expect((await a.request('GET', '/api/community/me')).body.posts[0]).toMatchObject({ id: d.id, status: 'draft' });
    expect((await a.request('POST', `/api/community/posts/${d.id}/like`)).status).toBe(409);
    expect((await a.request('POST', `/api/community/posts/${d.id}/comments`, { body: { body: '먼저' } })).status).toBe(409);

    // 고치기: 버전이 맞아야 한다
    const d2 = await saveForumPostDraft(t.db, a.userId, { forumSlug: 'fd-open', postId: d.id, expectedVersion: 1, title: '진열 이야기(고침)', body: '고친 본문' }, single);
    expect(d2).toMatchObject({ id: d.id, version: 2 });
    await expect(saveForumPostDraft(t.db, a.userId, { forumSlug: 'fd-open', postId: d.id, expectedVersion: 1, title: '늦은 고침', body: 'x' }, single)).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    // 남의 초안은 고칠 수 없다
    await expect(saveForumPostDraft(t.db, b.userId, { forumSlug: 'fd-open', postId: d.id, title: '가로채기', body: 'x' }, single)).rejects.toMatchObject({ statusCode: 404 });

    // 게시: 작성자만, 한 번
    expect((await b.request('POST', `/api/community/posts/${d.id}/publish`)).status).toBe(404);
    const pub = await a.request('POST', `/api/community/posts/${d.id}/publish`);
    expect(pub.body).toMatchObject({ status: 'published', title: '진열 이야기(고침)', version: 3 });
    expect((await a.request('POST', `/api/community/posts/${d.id}/publish`)).status).toBe(409);
    expect((await b.request('GET', '/api/community/forums/fd-open/posts')).body.items.some((x: { id: string }) => x.id === d.id)).toBe(true);
    // 게시한 글은 초안 함수로 못 고친다
    await expect(saveForumPostDraft(t.db, a.userId, { forumSlug: 'fd-open', postId: d.id, title: '다시', body: 'x' }, single)).rejects.toMatchObject({ code: 'POST_NOT_DRAFT' });
  });

  it('읽을 수 없는 포럼·없는 포럼에는 초안을 만들 수 없다', async () => {
    const owner = await signUp(t, 'fd-owner');
    const req = await owner.request('POST', '/api/community/forum-requests', { body: { name: '비공개 모임', slug: 'fd-private', kind: 'private', description: '' } });
    expect(req.status).toBe(201);
    expect((await admin.request('POST', `/api/admin/community/forum-requests/${req.body.id}/approve`, { body: {} })).status).toBe(200);
    const outsider = await signUp(t, 'fd-out');
    await expect(saveForumPostDraft(t.db, outsider.userId, { forumSlug: 'fd-private', title: '끼어들기', body: 'x' }, single)).rejects.toMatchObject({ statusCode: 404 });
    await expect(saveForumPostDraft(t.db, outsider.userId, { forumSlug: 'no-such-forum', title: '없음', body: 'x' }, single)).rejects.toMatchObject({ statusCode: 404 });
    expect((await saveForumPostDraft(t.db, owner.userId, { forumSlug: 'fd-private', title: '모임 공지 초안', body: '다음 주 모임' }, single)).status).toBe('draft');
  });

  it('화면 주소: 공간을 나누면 community. 공간, 관리자만 나누면 대표 주소', () => {
    const spaces = { store: 'https://store.x.test', supplier: 'https://supplier.x.test', coop: 'https://coop.x.test', community: 'https://community.x.test', funding: 'https://funding.x.test', campaign: 'https://campaign.x.test', admin: 'https://admin.x.test', pub: 'https://pub.x.test' } as unknown as NonNullable<SiteInfo['spaces']>;
    expect(communityPostUrl({ ...single, apex: 'https://x.test', spaces }, 'p1', 'f')).toBe('https://community.x.test/?post=p1&forum=f');
    const adminOnly = Object.fromEntries(Object.keys(spaces).map((k) => [k, k === 'admin' ? 'https://admin.x.test' : 'https://x.test'])) as typeof spaces;
    expect(communityPostUrl({ ...single, apex: 'https://x.test', spaces: adminOnly }, 'p1', 'f')).toBe('https://x.test/?go=community&post=p1&forum=f');
  });
});
