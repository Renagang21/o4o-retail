import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { platformAdmins } from '../src/db/schema/index.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/*
 * 영상 가이드(o4o-management #46): 기존 운영 글(종류 guide)·기존 편집 권한(content.community)으로 등록·교체·게시 해제.
 * - 비로그인 공개 목록은 그 서비스 DB 의 게시된 guide 만, 유튜브 개별 시청 주소로만.
 * - 회원 커뮤니티 운영 글 목록·직접 상세에서는 guide 가 빠지고, 일반 운영 글은 그대로.
 * - O4O Retail·retailtok 은 DB 가 따로다: retailtok 앱을 별도 시험 DB(마이그레이션 적용)로 띄워 섞이지 않는지 본다.
 * 모두 합성 자료(가상 영상 ID)다.
 */
const BASE = process.env.TEST_DATABASE_URL ?? 'postgres://retail:retail@localhost:5432/retail_test';
const RT_DB = 'retail_test_guide_rt';
const rtUrl = (() => {
  const u = new URL(BASE);
  u.pathname = `/${RT_DB}`;
  return u.toString();
})();

async function adminQuery(q: string) {
  const c = new pg.Client({ connectionString: BASE });
  await c.connect();
  try {
    await c.query(q);
  } finally {
    await c.end();
  }
}

let retail: Awaited<ReturnType<typeof createTestApp>>;
let rt: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let rtAdmin: Client;

beforeAll(async () => {
  await adminQuery(`drop database if exists ${RT_DB} with (force)`);
  await adminQuery(`create database ${RT_DB}`);
  await runMigrations(rtUrl);
  retail = await createTestApp();
  rt = await createTestApp({ env: { APP_SERVICE: 'retailtok', DATABASE_URL: rtUrl } });
  admin = await signUp(retail, 'guide-admin');
  await makeAdmin(retail, admin);
  rtAdmin = await signUp(rt, 'guide-rt-admin');
  await makeAdmin(rt, rtAdmin);
}, 120_000);

afterAll(async () => {
  await retail?.app.close();
  await rt?.app.close();
  await adminQuery(`drop database if exists ${RT_DB} with (force)`);
});

const pub = async (t: typeof retail) => {
  const res = await t.app.inject({ method: 'GET', url: '/api/public/guide-videos' });
  return { status: res.statusCode, body: res.json() as { id: string; title: string; summary: string; url: string }[] };
};
const guide = (title: string, url: string, published = true) => ({ kind: 'guide', title, summary: '[시험] 짧은 설명', body: '', linkUrl: url, published });

describe('영상 가이드(운영 글 guide)', () => {
  it('등록→교체→게시 해제, 비로그인 공개 목록은 게시된 guide·시청 주소만', async () => {
    expect((await pub(retail)).body.filter((v) => v.title.startsWith('[시험] Retail'))).toEqual([]);
    const created = await admin.request('POST', '/api/admin/community/articles', { body: guide('[시험] Retail 시작하기', 'https://youtu.be/RetailAAA01?si=share') });
    expect(created.status).toBe(201);
    // 저장은 다시 만든 시청 주소로
    expect(created.body.linkUrl).toBe('https://www.youtube.com/watch?v=RetailAAA01');
    const draft = await admin.request('POST', '/api/admin/community/articles', { body: guide('[시험] Retail 초안', 'https://www.youtube.com/watch?v=RetailDRF04', false) });
    expect(draft.status).toBe(201);

    let list = (await pub(retail)).body;
    expect(list.map((v) => v.title)).toContain('[시험] Retail 시작하기');
    expect(list.map((v) => v.title)).not.toContain('[시험] Retail 초안');
    expect(list.find((v) => v.id === created.body.id)).toEqual({ id: created.body.id, title: '[시험] Retail 시작하기', summary: '[시험] 짧은 설명', url: 'https://www.youtube.com/watch?v=RetailAAA01' });

    // 교체: 같은 글의 제목·주소를 고친다
    const replaced = await admin.request('POST', `/api/admin/community/articles/${created.body.id}`, { body: guide('[시험] Retail 시작하기(새 판)', 'https://m.youtube.com/watch?v=RetailNEW09&t=5s') });
    expect(replaced.status).toBe(200);
    list = (await pub(retail)).body;
    expect(list.find((v) => v.id === created.body.id)).toMatchObject({ title: '[시험] Retail 시작하기(새 판)', url: 'https://www.youtube.com/watch?v=RetailNEW09' });

    // 게시 해제: 목록에서 빠진다(글은 남아 다시 게시할 수 있다)
    expect((await admin.request('POST', `/api/admin/community/articles/${created.body.id}`, { body: guide('[시험] Retail 시작하기(새 판)', 'https://youtu.be/RetailNEW09', false) })).body.publishedAt).toBeNull();
    expect((await pub(retail)).body.some((v) => v.id === created.body.id)).toBe(false);
    expect((await admin.request('GET', '/api/admin/community/articles')).body.some((a: { id: string }) => a.id === created.body.id)).toBe(true);
  });

  it('유튜브 개별 시청 주소·외부 HTTPS MP4 가 아니면 저장하지 않는다(채널·재생목록 전용·쇼츠·http·다른 형식·내부 주소)', async () => {
    for (const linkUrl of ['https://www.youtube.com/@o4o-sample', 'https://www.youtube.com/playlist?list=PL1234567890', 'https://www.youtube.com/shorts/RetailAAA01', 'https://vimeo.com/123456', 'http://media.example.com/g.mp4', 'https://media.example.com/g.webm', 'https://localhost/g.mp4']) {
      const res = await admin.request('POST', '/api/admin/community/articles', { body: { ...guide('[시험] 잘못된 주소', 'x'), linkUrl } });
      expect(res.status, String(linkUrl)).toBe(400);
    }
    // 일반 운영 글(자료)은 지금처럼 https 아무 링크나
    expect((await admin.request('POST', '/api/admin/community/articles', { body: { kind: 'resource', title: '[시험] 일반 자료', linkUrl: 'https://www.youtube.com/@o4o-sample', published: false } })).status).toBe(201);
  });

  it('회원 커뮤니티 운영 글 목록·직접 상세에서 guide 는 빠지고 일반 운영 글은 그대로', async () => {
    const g = await admin.request('POST', '/api/admin/community/articles', { body: guide('[시험] Retail 발주 보내기', 'https://youtu.be/RetailBBB02') });
    const n = await admin.request('POST', '/api/admin/community/articles', { body: { kind: 'notice', title: '[시험] 일반 공지', body: '본문', published: true } });
    const member = await signUp(retail, 'guide-member');
    const all = (await member.request('GET', '/api/community/articles')).body as { id: string; kind: string }[];
    expect(all.some((a) => a.id === g.body.id)).toBe(false);
    expect(all.some((a) => a.kind === 'guide')).toBe(false);
    expect(all.some((a) => a.id === n.body.id)).toBe(true);
    expect((await member.request('GET', `/api/community/articles/${g.body.id}`)).status).toBe(404);
    expect((await member.request('GET', `/api/community/articles/${n.body.id}`)).status).toBe(200);
    // 종류로 거르기에도 guide 는 없다(받지 않는 값)
    expect((await member.request('GET', '/api/community/articles?kind=guide')).status).toBe(400);
    expect((await member.request('GET', '/api/community/articles?kind=notice')).body.some((a: { id: string }) => a.id === n.body.id)).toBe(true);
    // 일반 공지는 공개 영상 가이드에 나오지 않는다
    expect((await pub(retail)).body.some((v) => v.id === n.body.id)).toBe(false);
  });

  it('편집 권한(content.community)이 없으면 저장·조회가 막힌다', async () => {
    const member = await signUp(retail, 'guide-nobody');
    const opNoContent = await signUp(retail, 'guide-op-products');
    await retail.db.insert(platformAdmins).values({ userId: opNoContent.userId, role: 'operator', duties: ['products'] });
    const g = await admin.request('POST', '/api/admin/community/articles', { body: guide('[시험] 권한 시험', 'https://youtu.be/RetailPRM05') });
    for (const c of [member, opNoContent]) {
      expect((await c.request('POST', '/api/admin/community/articles', { body: guide('[시험] 막혀야 함', 'https://youtu.be/RetailNOP06') })).status).toBe(403);
      expect((await c.request('POST', `/api/admin/community/articles/${g.body.id}`, { body: guide('[시험] 바꿔치기', 'https://youtu.be/RetailNOP06') })).status).toBe(403);
      expect((await c.request('GET', '/api/admin/community/articles')).status).toBe(403);
    }
    // 비로그인 공개 목록은 읽기만: 쓰는 길이 없다
    expect((await retail.app.inject({ method: 'POST', url: '/api/public/guide-videos', payload: {} })).statusCode).toBe(404);
    expect((await pub(retail)).body.find((v) => v.id === g.body.id)?.title).toBe('[시험] 권한 시험');
  });

  it('O4O Retail·retailtok 은 DB 가 따로라 서로의 가이드가 보이지 않는다', async () => {
    const r = await admin.request('POST', '/api/admin/community/articles', { body: guide('[시험] Retail 전용 가이드', 'https://youtu.be/RetailONLY7') });
    const t = await rtAdmin.request('POST', '/api/admin/community/articles', { body: guide('[시험] retailtok 전용 가이드', 'https://youtu.be/TokONLY0008') });
    expect(t.status).toBe(201);
    const retailList = (await pub(retail)).body;
    const rtList = (await pub(rt)).body;
    expect(retailList.some((v) => v.id === r.body.id)).toBe(true);
    expect(retailList.some((v) => v.id === t.body.id || v.title.includes('retailtok'))).toBe(false);
    expect(rtList.map((v) => v.title)).toEqual(['[시험] retailtok 전용 가이드']);
    expect(rtList.some((v) => v.title.includes('Retail '))).toBe(false);
    // Retail 운영자는 retailtok 의 글을 고칠 수 없다(그 DB 에 없는 글)
    expect((await admin.request('POST', `/api/admin/community/articles/${t.body.id}`, { body: guide('[시험] 넘보기', 'https://youtu.be/RetailNOP06') })).status).toBe(404);
  });
  it('외부 HTTPS MP4: 등록 → 같은 가이드에서 교체(MP4↔YouTube) → 영상만 제거해도 본문은 남고 목록에서만 빠진다', async () => {
    const body = '[시험] 매장 첫 설정 순서\n1. 상품 엑셀 올리기\n2. 가격 확인';
    const save = (id: string | null, linkUrl: string | null, published = true) =>
      admin.request('POST', id ? `/api/admin/community/articles/${id}` : '/api/admin/community/articles', {
        body: { kind: 'guide', title: '[시험] Retail MP4 가이드', summary: '[시험] 요약', body, linkUrl, published },
      });
    const created = await save(null, 'https://media.example.com/guide/start.mp4#t=3');
    expect(created.status).toBe(201);
    expect(created.body.linkUrl).toBe('https://media.example.com/guide/start.mp4');
    expect((await pub(retail)).body.find((v) => v.id === created.body.id)).toEqual({ id: created.body.id, title: '[시험] Retail MP4 가이드', summary: '[시험] 요약', url: 'https://media.example.com/guide/start.mp4' });
    // 교체: 다른 MP4 → 유튜브 → 다시 MP4
    expect((await save(created.body.id, 'https://cdn.example.org/v2/start.mp4')).status).toBe(200);
    expect((await pub(retail)).body.find((v) => v.id === created.body.id)?.url).toBe('https://cdn.example.org/v2/start.mp4');
    expect((await save(created.body.id, 'https://youtu.be/RetailMIX10')).body.linkUrl).toBe('https://www.youtube.com/watch?v=RetailMIX10');
    expect((await pub(retail)).body.find((v) => v.id === created.body.id)?.url).toBe('https://www.youtube.com/watch?v=RetailMIX10');
    expect((await save(created.body.id, 'https://cdn.example.org/v3/start.mp4')).status).toBe(200);
    // 영상만 제거: 글(제목·요약·본문·게시 상태)은 그대로, 공개 목록에서는 빠진다
    const removed = await save(created.body.id, null);
    expect(removed.status).toBe(200);
    expect(removed.body).toMatchObject({ title: '[시험] Retail MP4 가이드', summary: '[시험] 요약', body, linkUrl: null });
    expect((await pub(retail)).body.some((v) => v.id === created.body.id)).toBe(false);
    const kept = ((await admin.request('GET', '/api/admin/community/articles')).body as { id: string; body: string; linkUrl: string | null }[]).find((a) => a.id === created.body.id);
    expect(kept).toMatchObject({ body, linkUrl: null });
    // 다시 영상을 넣으면 같은 글이 목록에 돌아온다
    await save(created.body.id, 'https://media.example.com/guide/start.mp4');
    expect((await pub(retail)).body.some((v) => v.id === created.body.id)).toBe(true);
    await save(created.body.id, 'https://media.example.com/guide/start.mp4', false);
  });

  it('MP4 가이드도 서비스별로 나뉘고, 권한 없는 사람은 저장하지 못한다', async () => {
    const t = await rtAdmin.request('POST', '/api/admin/community/articles', { body: guide('[시험] retailtok MP4', 'https://media.example.com/tok/free.mp4') });
    expect(t.status).toBe(201);
    expect((await pub(rt)).body.map((v) => v.url)).toContain('https://media.example.com/tok/free.mp4');
    expect((await pub(retail)).body.some((v) => v.url.includes('/tok/'))).toBe(false);
    expect((await admin.request('POST', `/api/admin/community/articles/${t.body.id}`, { body: guide('[시험] 넘보기', 'https://media.example.com/x.mp4') })).status).toBe(404);
    const member = await signUp(retail, 'guide-mp4-member');
    expect((await member.request('POST', '/api/admin/community/articles', { body: guide('[시험] 막혀야 함', 'https://media.example.com/x.mp4') })).status).toBe(403);
    await rtAdmin.request('POST', `/api/admin/community/articles/${t.body.id}`, { body: guide('[시험] retailtok MP4', 'https://media.example.com/tok/free.mp4', false) });
  });
});
