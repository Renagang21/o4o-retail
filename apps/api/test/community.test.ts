import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditLogs } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 커뮤니티 수용시험: 공개 포럼 글·댓글·답글·좋아요·검색·나눔, 작성자만 고침, 신고 → 운영자 숨김,
 * 회원 전용 포럼 개설 요청 → 승인 → 회원 넣기·빼기, 조합 전용 포럼(조합 구성원·승인된 회원 매장만), 운영 글.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'cm-admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

const features = { notices: true, materials: true, community: true, supply: true };

describe('커뮤니티', () => {
  it('공개 포럼: 글·댓글·답글·좋아요·검색, 작성자만 고침, 신고 → 운영자 숨김', async () => {
    const f = await admin.request('POST', '/api/admin/community/forums', { body: { slug: 'free-talk', name: '자유게시판', kind: 'open', description: '' } });
    expect(f.status).toBe(201);
    const a = await signUp(t, 'cm-a');
    const b = await signUp(t, 'cm-b');
    expect((await a.request('GET', '/api/community/forums')).body.some((x: { slug: string }) => x.slug === 'free-talk')).toBe(true);
    const post = await a.request('POST', '/api/community/forums/free-talk/posts', { body: { title: '진열 질문', body: '<script>alert(1)</script> 계산대 앞 진열 어떻게 하세요?', type: 'question' } });
    expect(post.status).toBe(201);
    for (let i = 0; i < 6; i++) await b.request('POST', '/api/community/forums/free-talk/posts', { body: { title: `잡담 ${i}`, body: '내용' } });
    const page1 = await b.request('GET', '/api/community/forums/free-talk/posts?size=5');
    expect(page1.body.total).toBe(7);
    expect(page1.body.items).toHaveLength(5);
    expect((await b.request('GET', `/api/community/forums/free-talk/posts?q=${encodeURIComponent('진열')}`)).body.total).toBe(1);

    // 남의 글은 못 고친다
    expect((await b.request('POST', `/api/community/posts/${post.body.id}`, { body: { title: '바꿈', body: 'x' } })).status).toBe(403);
    const c1 = await b.request('POST', `/api/community/posts/${post.body.id}/comments`, { body: { body: '저는 눈높이에 둡니다.' } });
    const reply = await a.request('POST', `/api/community/posts/${post.body.id}/comments`, { body: { body: '감사합니다', parentId: c1.body.id } });
    expect(reply.status).toBe(201);
    expect((await a.request('POST', `/api/community/posts/${post.body.id}/comments`, { body: { body: '답글의 답글', parentId: reply.body.id } })).status).toBe(400);
    expect((await b.request('POST', `/api/community/posts/${post.body.id}/like`)).body).toEqual({ liked: true, likeCount: 1 });
    expect((await b.request('POST', `/api/community/posts/${post.body.id}/like`)).body).toEqual({ liked: false, likeCount: 0 });
    const view = await a.request('GET', `/api/community/posts/${post.body.id}`);
    expect(view.body).toMatchObject({ commentCount: 2, mine: true, authorName: expect.any(String) });
    expect(view.body.body).toContain('<script>'); // 평문으로 저장, 화면은 글자로 보인다
    // 일반 회원은 관리 못 함
    expect((await b.request('POST', `/api/community/posts/${post.body.id}/moderate`, { body: { action: 'hide' } })).status).toBe(403);

    // 신고: 한 사람 한 번, 운영자가 숨기면 작성자 외엔 안 보인다
    expect((await b.request('POST', '/api/community/reports', { body: { targetType: 'post', targetId: post.body.id, reason: '광고성 글' } })).status).toBe(201);
    expect((await b.request('POST', '/api/community/reports', { body: { targetType: 'post', targetId: post.body.id, reason: '다시' } })).body.error.code).toBe('ALREADY_REPORTED');
    const reports = await admin.request('GET', '/api/admin/community/reports');
    const rep = reports.body.find((r: { targetId: string }) => r.targetId === post.body.id);
    expect(rep).toMatchObject({ reportCount: 1, excerpt: '진열 질문' });
    expect((await b.request('GET', '/api/admin/community/reports')).status).toBe(403);
    expect((await admin.request('POST', `/api/admin/community/reports/${rep.id}/resolve`, { body: { action: 'hide' } })).status).toBe(200);
    expect((await b.request('GET', `/api/community/posts/${post.body.id}`)).status).toBe(404);
    expect((await a.request('GET', `/api/community/posts/${post.body.id}`)).body.status).toBe('hidden');
    // 댓글 지우기: 자리만 남는다
    // 운영자도 일반 회원 경로로는 관리하지 못한다. 되돌리기·고정은 운영 관리(/api/admin) 로만
    expect((await admin.request('POST', `/api/community/posts/${post.body.id}/moderate`, { body: { action: 'unhide' } })).status).toBe(404); // 숨긴 글은 일반 회원 경로에서 보이지도 않는다
    expect((await admin.request('GET', '/api/admin/community/posts?status=hidden')).body.some((r: { id: string }) => r.id === post.body.id)).toBe(true);
    expect((await b.request('POST', `/api/admin/community/posts/${post.body.id}/moderate`, { body: { action: 'unhide' } })).status).toBe(403);
    expect((await admin.request('POST', `/api/admin/community/posts/${post.body.id}/moderate`, { body: { action: 'unhide' } })).status).toBe(200);
    expect((await admin.request('POST', `/api/admin/community/posts/${post.body.id}/moderate`, { body: { action: 'pin' } })).body.pinned).toBe(true);
    expect((await b.request('POST', `/api/community/comments/${c1.body.id}/delete`)).status).toBe(200);
    const after = await b.request('GET', `/api/community/posts/${post.body.id}`);
    expect(after.body.comments.find((c: { id: string }) => c.id === c1.body.id).body).toBe('(지운 댓글입니다)');
    expect(after.body.commentCount).toBe(1);
  });

  it('회원 전용 포럼: 개설 요청 → 운영자 승인 → 개설자가 회원 관리, 회원 아니면 존재도 모른다', async () => {
    const owner = await signUp(t, 'cm-own');
    const friend = await signUp(t, 'cm-friend');
    const stranger = await signUp(t, 'cm-str');
    expect((await owner.request('POST', '/api/community/forum-requests', { body: { name: '강남 상인 모임', slug: 'coop-fake', kind: 'private' } })).body.error.code).toBe('FORUM_SLUG_RESERVED');
    const req = await owner.request('POST', '/api/community/forum-requests', { body: { name: '강남 상인 모임', slug: 'gangnam-shops', kind: 'private', description: '모임 공지' } });
    expect(req.status).toBe(201);
    expect((await admin.request('POST', `/api/admin/community/forum-requests/${req.body.id}/approve`, { body: {} })).body.status).toBe('approved');
    expect((await admin.request('POST', `/api/admin/community/forum-requests/${req.body.id}/approve`, { body: {} })).status).toBe(409);
    // 신청자에게 결과 알림
    const notices = (await owner.request('GET', '/api/me/notices')).body;
    expect(notices.items[0]).toMatchObject({ kind: 'community.forum_request', readAt: null });
    expect(notices.items[0].message).toContain('강남 상인 모임');
    expect(notices.items[0].message).toContain('승인');
    // 반려: 사유가 신청자 알림에 그대로
    const req2 = await friend.request('POST', '/api/community/forum-requests', { body: { name: '중복 모임', slug: 'dup-shops', kind: 'open', description: '같은 주제' } });
    expect(req2.status, JSON.stringify(req2.body)).toBe(201);
    expect((await admin.request('POST', `/api/admin/community/forum-requests/${req2.body.id}/reject`, { body: { comment: '비슷한 포럼이 이미 있습니다' } })).body.status).toBe('rejected');
    const n2 = (await friend.request('GET', '/api/me/notices')).body.items[0];
    expect(n2.kind).toBe('community.forum_request');
    expect(n2.message).toContain('반려');
    expect(n2.message).toContain('비슷한 포럼이 이미 있습니다');
    expect(n2.message).toContain('다시 신청');
    // 반려된 주소로 고쳐 다시 신청할 수 있다(보완 요청 단계를 따로 두지 않음)
    expect((await friend.request('POST', '/api/community/forum-requests', { body: { name: '중복 모임 2', slug: 'dup-shops', kind: 'open', description: '주제를 바꿈' } })).status).toBe(201);
    expect((await owner.request('GET', '/api/community/forums')).body.find((f: { slug: string }) => f.slug === 'gangnam-shops')).toMatchObject({ kind: 'private', mine: true });
    expect((await stranger.request('GET', '/api/community/forums/gangnam-shops/posts')).status).toBe(404);
    expect((await stranger.request('GET', '/api/community/forums')).body.some((f: { slug: string }) => f.slug === 'gangnam-shops')).toBe(false);
    expect((await owner.request('POST', '/api/community/forums/gangnam-shops/members', { body: { email: friend.email } })).status).toBe(201);
    expect((await friend.request('POST', '/api/community/forums/gangnam-shops/members', { body: { email: stranger.email } })).status).toBe(403);
    const p = await friend.request('POST', '/api/community/forums/gangnam-shops/posts', { body: { title: '반갑습니다', body: '잘 부탁드립니다' } });
    expect(p.status).toBe(201);
    const members = await owner.request('GET', '/api/community/forums/gangnam-shops/members');
    expect(members.body).toHaveLength(1);
    expect((await owner.request('POST', `/api/community/forums/gangnam-shops/members/${members.body[0].userId}/remove`)).status).toBe(200);
    expect((await friend.request('GET', `/api/community/posts/${p.body.id}`)).status).toBe(404);
    // 플랫폼 운영자도 일반 회원 로그인으로는 회원 전용 포럼을 보지 못한다(운영 관리는 admin. 에서만)
    expect((await admin.request('GET', '/api/community/forums')).body.some((f: { slug: string }) => f.slug === 'gangnam-shops')).toBe(false);
    expect((await admin.request('GET', `/api/community/posts/${p.body.id}`)).status).toBe(404);
    expect((await admin.request('GET', '/api/admin/community/posts')).body.some((r: { id: string }) => r.id === p.body.id)).toBe(true);
    // 운영 화면 포럼 목록 → 보관(회원도 못 봄) → 되살리기
    const listed = (await admin.request('GET', '/api/admin/community/forums')).body.find((f: { slug: string }) => f.slug === 'gangnam-shops');
    expect(listed).toMatchObject({ kind: 'private', archived: false });
    expect((await owner.request('GET', '/api/admin/community/forums')).status).toBe(403);
    expect((await owner.request('POST', `/api/admin/community/forums/${listed.id}/archive`, { body: { archived: true } })).status).toBe(403);
    expect((await admin.request('POST', `/api/admin/community/forums/${listed.id}/archive`, { body: { archived: true } })).body.archived).toBe(true);
    expect((await owner.request('GET', '/api/community/forums')).body.some((f: { slug: string }) => f.slug === 'gangnam-shops')).toBe(false);
    expect((await owner.request('GET', '/api/community/forums/gangnam-shops/posts')).status).toBe(404);
    expect((await admin.request('GET', '/api/admin/community/forums')).body.find((f: { id: string }) => f.id === listed.id).archived).toBe(true);
    expect((await admin.request('POST', `/api/admin/community/forums/${listed.id}/archive`, { body: { archived: false } })).body.archived).toBe(false);
    expect((await owner.request('GET', '/api/community/forums')).body.some((f: { slug: string }) => f.slug === 'gangnam-shops')).toBe(true);
  });

  it('조합 전용 포럼: 조합 구성원과 승인된 회원 매장 구성원만, 기능을 끄면 닫힌다', async () => {
    const co = await signUp(t, 'cm-coop');
    const coop = await activeOrg(admin, co, 'cooperative', 'cm 협동조합');
    const base = { slug: 'cm-coop', intro: '', industry: 'food', region: '서울', eligibility: '', policyText: '', features, published: true };
    expect((await co.request('POST', '/api/org/coop-profile', { org: coop, body: base })).status).toBe(200);
    const so = await signUp(t, 'cm-store');
    const store = await activeOrg(admin, so, 'store', 'cm 매장');
    const outsider = await signUp(t, 'cm-out');
    expect((await co.request('GET', '/api/community/forums')).body.some((f: { slug: string }) => f.slug === 'coop-cm-coop')).toBe(true);
    // 조합 포럼은 운영 화면 보관 대상이 아니다(조합 기능 설정이 정한다)
    expect((await admin.request('GET', '/api/admin/community/forums')).body.some((f: { slug: string }) => f.slug === 'coop-cm-coop')).toBe(false);
    const coopForum = (await co.request('GET', '/api/community/forums')).body.find((f: { slug: string }) => f.slug === 'coop-cm-coop');
    expect((await admin.request('POST', `/api/admin/community/forums/${coopForum.id}/archive`, { body: { archived: true } })).status).toBe(404);
    expect((await so.request('GET', '/api/community/forums/coop-cm-coop/posts')).status).toBe(404);
    await so.request('POST', '/api/org/cooperatives', { org: store, body: { cooperativeOrgId: coop, agreedVersion: 1 } });
    // 신청만으로는 못 본다
    expect((await so.request('GET', '/api/community/forums/coop-cm-coop/posts')).status).toBe(404);
    await co.request('POST', `/api/org/cooperative-members/${store}/approve`, { org: coop });
    const p = await so.request('POST', '/api/community/forums/coop-cm-coop/posts', { body: { title: '공동구매 문의', body: '다음 달 일정?' } });
    expect(p.status).toBe(201);
    expect((await outsider.request('GET', `/api/community/posts/${p.body.id}`)).status).toBe(404);
    // 조합 경영자는 자기 조합 포럼을 관리한다
    expect((await co.request('POST', `/api/community/posts/${p.body.id}/moderate`, { body: { action: 'pin' } })).body.pinned).toBe(true);
    // 커뮤니티 기능을 끄면 회원도 못 본다
    await co.request('POST', '/api/org/coop-profile', { org: coop, body: { ...base, features: { ...features, community: false } } });
    expect((await so.request('GET', `/api/community/posts/${p.body.id}`)).status).toBe(404);
  });

  it('운영 글: 운영자만 쓰고, 게시한 글만 회원에게 보인다', async () => {
    const u = await signUp(t, 'cm-reader');
    expect((await u.request('POST', '/api/admin/community/articles', { body: { kind: 'notice', title: '점검 안내' } })).status).toBe(403);
    const draft = await admin.request('POST', '/api/admin/community/articles', { body: { kind: 'notice', title: '서비스 점검 안내', body: '12월 점검' } });
    expect(draft.status).toBe(201);
    expect((await u.request('GET', `/api/community/articles/${draft.body.id}`)).status).toBe(404);
    expect((await admin.request('POST', `/api/admin/community/articles/${draft.body.id}`, { body: { kind: 'notice', title: '서비스 점검 안내', body: '12월 점검', published: true } })).body.publishedAt).toBeTruthy();
    expect((await u.request('GET', '/api/community/articles?kind=notice')).body.some((a: { id: string }) => a.id === draft.body.id)).toBe(true);
    expect((await admin.request('POST', '/api/admin/community/articles', { body: { kind: 'resource', title: '자료', linkUrl: 'http://insecure.example' } })).status).toBe(400);
  });

  it('공개 포럼 개설자: 자기 글만 공지로 올리고 내린다. 글·댓글은 그대로, 남·다른 포럼·일반 회원은 서버에서 막힌다(#43)', async () => {
    const creator = await signUp(t, 'cm-creator');
    const member = await signUp(t, 'cm-mem');
    const req = await creator.request('POST', '/api/community/forum-requests', { body: { name: '동네 가게 이야기', slug: 'town-shops', kind: 'open', description: '' } });
    expect((await admin.request('POST', `/api/admin/community/forum-requests/${req.body.id}/approve`, { body: {} })).body.status).toBe('approved');
    // 운영자가 직접 만든 공개 포럼(개설자 없음)
    expect((await admin.request('POST', '/api/admin/community/forums', { body: { slug: 'ops-open', name: '운영 공개 포럼', kind: 'open', description: '' } })).status).toBe(201);

    const mine = await creator.request('POST', '/api/community/forums/town-shops/posts', { body: { title: '이번 주 모임 안내', body: '금요일 저녁' } });
    const other = await member.request('POST', '/api/community/forums/town-shops/posts', { body: { title: '회원 글', body: '내용' } });
    const elsewhere = await creator.request('POST', '/api/community/forums/ops-open/posts', { body: { title: '다른 포럼의 내 글', body: '내용' } });
    for (let i = 0; i < 2; i++) await member.request('POST', '/api/community/forums/town-shops/posts', { body: { title: `나중 글 ${i}`, body: '내용' } });
    const c = await member.request('POST', `/api/community/posts/${mine.body.id}/comments`, { body: { body: '참석합니다' } });
    expect(c.status).toBe(201);

    // 화면 표시 근거: 개설자 본인 글만 공지 가능
    expect((await creator.request('GET', `/api/community/posts/${mine.body.id}`)).body.noticeable).toBe(true);
    expect((await creator.request('GET', `/api/community/posts/${other.body.id}`)).body.noticeable).toBe(false);
    expect((await creator.request('GET', `/api/community/posts/${elsewhere.body.id}`)).body.noticeable).toBe(false);
    expect((await member.request('GET', `/api/community/posts/${other.body.id}`)).body.noticeable).toBe(false);
    expect((await member.request('GET', `/api/community/posts/${mine.body.id}`)).body).toMatchObject({ noticeable: false, forum: { manage: false } });

    // 서버 차단: 일반 회원(본인 글·남의 글), 개설자의 남의 글·다른 포럼 내 글, 개설자의 가리기
    const pin = (who: Client, id: string, action = 'pin') => who.request('POST', `/api/community/posts/${id}/moderate`, { body: { action } });
    expect((await pin(member, other.body.id)).status).toBe(403);
    expect((await pin(member, mine.body.id)).status).toBe(403);
    expect((await pin(creator, other.body.id)).status).toBe(403);
    expect((await pin(creator, elsewhere.body.id)).status).toBe(403);
    expect((await pin(creator, mine.body.id, 'hide')).status).toBe(403);

    // 공지로 올리기 → 목록 맨 위
    expect((await pin(creator, mine.body.id)).body.pinned).toBe(true);
    let list = await member.request('GET', '/api/community/forums/town-shops/posts');
    expect(list.body.items[0]).toMatchObject({ id: mine.body.id, pinned: true });
    expect(list.body.total).toBe(4);
    // 공지에서 내리기 → 글·댓글은 그대로 일반 목록에 남는다
    expect((await pin(creator, mine.body.id, 'unpin')).body.pinned).toBe(false);
    list = await member.request('GET', '/api/community/forums/town-shops/posts');
    expect(list.body.total).toBe(4);
    expect(list.body.items[0].id).not.toBe(mine.body.id);
    const row = list.body.items.find((p: { id: string }) => p.id === mine.body.id);
    expect(row).toMatchObject({ pinned: false, commentCount: 1, title: '이번 주 모임 안내' });
    const view = await member.request('GET', `/api/community/posts/${mine.body.id}`);
    expect(view.body).toMatchObject({ status: 'published', body: '금요일 저녁', commentCount: 1 });
    expect(view.body.comments.map((x: { body: string }) => x.body)).toEqual(['참석합니다']);
    // 기록: 개설자 본인 글 공지는 따로 표시한다
    const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.targetId, mine.body.id));
    expect(logs.map((l) => [l.action, (l.detail as { by?: string }).by])).toEqual(
      expect.arrayContaining([['community.post_pin', 'forum_creator'], ['community.post_unpin', 'forum_creator']]),
    );
  });
});
