import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * My Home 서버 기능: 즐겨찾기·최근 이동(서버 저장, 본인 것만), 커뮤니티 내 활동(내 글·댓글).
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'mh-admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('My Home', () => {
  it('즐겨찾기·최근 이동은 서버에 저장되고 본인 것만 보인다', async () => {
    const a = await signUp(t, 'mh-a');
    const b = await signUp(t, 'mh-b');
    expect((await a.request('GET', '/api/me/preferences')).body).toEqual({ pinned: [], recent: [] });
    const org = 'org:00000000-0000-4000-8000-000000000001';
    expect((await a.request('POST', '/api/me/preferences', { body: { pinned: ['space:community', org, 'space:community'] } })).body).toEqual({
      pinned: ['space:community', org],
      recent: [],
    });
    await a.request('POST', '/api/me/preferences', { body: { visit: 'space:funding' } });
    await a.request('POST', '/api/me/preferences', { body: { visit: org } });
    const r = await a.request('POST', '/api/me/preferences', { body: { visit: 'space:funding' } });
    expect(r.body.recent).toEqual(['space:funding', org]);
    expect(r.body.pinned).toEqual(['space:community', org]);
    // 최근은 8개까지
    for (const k of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']) await a.request('POST', '/api/me/preferences', { body: { visit: `space:${k}${k}` } });
    expect((await a.request('GET', '/api/me/preferences')).body.recent).toHaveLength(8);
    // 다른 회원은 따로
    expect((await b.request('GET', '/api/me/preferences')).body).toEqual({ pinned: [], recent: [] });
    // 잘못된 키·빈 요청은 거절
    expect((await a.request('POST', '/api/me/preferences', { body: { pinned: ['https://evil.example'] } })).status).toBe(400);
    expect((await a.request('POST', '/api/me/preferences', { body: {} })).status).toBe(400);
    expect((await t.app.inject({ method: 'GET', url: '/api/me/preferences' })).statusCode).toBe(401);
  });

  it('커뮤니티 내 활동: 내가 쓴 글·댓글만, 지운 것은 빼고 운영 숨김은 상태로', async () => {
    await admin.request('POST', '/api/admin/community/forums', { body: { slug: 'mh-talk', name: '내 활동 시험', kind: 'open', description: '' } });
    const a = await signUp(t, 'mh-c');
    const b = await signUp(t, 'mh-d');
    const p1 = await a.request('POST', '/api/community/forums/mh-talk/posts', { body: { title: '첫 글', body: '내용' } });
    const p2 = await a.request('POST', '/api/community/forums/mh-talk/posts', { body: { title: '지울 글', body: '내용' } });
    const other = await b.request('POST', '/api/community/forums/mh-talk/posts', { body: { title: '남의 글', body: '내용' } });
    await a.request('POST', `/api/community/posts/${other.body.id}/comments`, { body: { body: '좋은 글이네요' } });
    await b.request('POST', `/api/community/posts/${p1.body.id}/comments`, { body: { body: '남의 댓글' } });
    await a.request('POST', `/api/community/posts/${p2.body.id}/delete`);
    await admin.request('POST', `/api/admin/community/posts/${p1.body.id}/moderate`, { body: { action: 'hide' } });

    const mine = await a.request('GET', '/api/community/me');
    expect(mine.status).toBe(200);
    expect(mine.body.posts.map((p: { title: string; status: string }) => [p.title, p.status])).toEqual([['첫 글', 'hidden']]);
    expect(mine.body.posts[0]).toMatchObject({ forumSlug: 'mh-talk', forumName: '내 활동 시험' });
    expect(mine.body.comments).toHaveLength(1);
    expect(mine.body.comments[0]).toMatchObject({ body: '좋은 글이네요', postTitle: '남의 글', postId: other.body.id });
    expect((await b.request('GET', '/api/community/me')).body.posts.map((p: { title: string }) => p.title)).toEqual(['남의 글']);
  });
});
