import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { userPreferences } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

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
    await a.request('POST', '/api/me/preferences', { body: { pin: 'space:community' } });
    await a.request('POST', '/api/me/preferences', { body: { pin: 'space:community' } }); // 두 번 눌러도 하나
    expect((await a.request('POST', '/api/me/preferences', { body: { pin: 'space:campaign' } })).body.pinned).toEqual(['space:community', 'space:campaign']);
    expect((await a.request('POST', '/api/me/preferences', { body: { unpin: 'space:community' } })).body.pinned).toEqual(['space:campaign']);
    await a.request('POST', '/api/me/preferences', { body: { visit: 'space:funding' } });
    await a.request('POST', '/api/me/preferences', { body: { visit: 'space:community' } });
    const r = await a.request('POST', '/api/me/preferences', { body: { visit: 'space:funding' } });
    expect(r.body).toEqual({ pinned: ['space:campaign'], recent: ['space:funding', 'space:community'] });
    // 최근은 8개까지
    for (const k of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']) await a.request('POST', '/api/me/preferences', { body: { visit: `space:${k}${k}` } });
    expect((await a.request('GET', '/api/me/preferences')).body.recent).toHaveLength(8);
    // 다른 회원은 따로
    expect((await b.request('GET', '/api/me/preferences')).body).toEqual({ pinned: [], recent: [] });
    // 잘못된 키·빈 요청은 거절
    expect((await a.request('POST', '/api/me/preferences', { body: { pin: 'https://evil.example' } })).status).toBe(400);
    expect((await a.request('POST', '/api/me/preferences', { body: {} })).status).toBe(400);
    expect((await t.app.inject({ method: 'GET', url: '/api/me/preferences' })).statusCode).toBe(401);
  });

  it('여러 기기에서 동시에 즐겨찾기·이동해도 서로 덮어쓰지 않는다', async () => {
    const a = await signUp(t, 'mh-e');
    const pins = ['community', 'campaign', 'funding', 'aa', 'bb', 'cc'].map((k) => `space:${k}`);
    const visits = ['dd', 'ee', 'ff', 'gg'].map((k) => `space:${k}`);
    await Promise.all([
      ...pins.map((k) => a.request('POST', '/api/me/preferences', { body: { pin: k } })),
      ...visits.map((k) => a.request('POST', '/api/me/preferences', { body: { visit: k } })),
    ]);
    const now = (await a.request('GET', '/api/me/preferences')).body;
    expect([...now.pinned].sort()).toEqual([...pins].sort());
    expect([...now.recent].sort()).toEqual([...visits].sort());
    // 한 기기에서 끄고 다른 기기에서 켜도 각자 반영
    await Promise.all([a.request('POST', '/api/me/preferences', { body: { unpin: 'space:aa' } }), a.request('POST', '/api/me/preferences', { body: { pin: 'space:zz' } })]);
    const after = (await a.request('GET', '/api/me/preferences')).body.pinned;
    expect(after).toContain('space:zz');
    expect(after).not.toContain('space:aa');
  });

  it('소속이 끊긴 사업체는 즐겨찾기·최근 이동에서 지워진다', async () => {
    const owner = await signUp(t, 'mh-own');
    const staff = await signUp(t, 'mh-staff');
    const org = await activeOrg(admin, owner, 'store', '내 홈 시험 매장');
    const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: staff.email, role: 'staff' } });
    const acc = await staff.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org });
    await staff.request('POST', '/api/me/preferences', { body: { pin: `org:${org}` } });
    await staff.request('POST', '/api/me/preferences', { body: { pin: 'space:community' } });
    await staff.request('POST', '/api/me/preferences', { body: { visit: `org:${org}` } });
    expect((await staff.request('GET', '/api/me/preferences')).body).toEqual({ pinned: [`org:${org}`, 'space:community'], recent: [`org:${org}`] });
    // 소속이 아닌 사업체 키는 처음부터 남지 않는다
    const other = await activeOrg(admin, owner, 'supplier', '남의 공급자');
    expect((await staff.request('POST', '/api/me/preferences', { body: { pin: `org:${other}` } })).body.pinned).not.toContain(`org:${other}`);
    // 구성원 해제 → 다음 조회에서 지워지고 서버에도 남지 않는다
    expect((await owner.request('POST', `/api/org/members/${acc.body.membershipId}/revoke`, { org })).status).toBe(200);
    expect((await staff.request('GET', '/api/me/preferences')).body).toEqual({ pinned: ['space:community'], recent: [] });
    const [row] = await t.db.select().from(userPreferences).where(eq(userPreferences.userId, staff.userId));
    expect(row!.homePinned).toEqual(['space:community']);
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
