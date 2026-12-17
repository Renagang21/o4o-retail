import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { account, platformAdmins, session } from '../src/db/schema/index.js';
import { ensureVerifiedEmailUser } from '../src/account.js';
import { createTestApp } from './helpers.js';

/*
 * 서비스별 주소 공간(대표자 결정: 약국과 같은 서브도메인 정책)과 관리자 Google 전용 로그인.
 * 대표 주소 retail.test, 공간 store.retail.test 등, 공개 주소 pub.retail.test
 */
const APEX = 'http://retail.test';
const host = (space?: string) => (space ? `${space}.retail.test` : 'retail.test');
const origin = (space?: string) => `http://${host(space)}`;

/** 시험용 Google: ID 토큰 문자열 = Google 계정 번호 */
const googleUsers = new Map<string, { email: string; name: string }>();
const adminGoogle = {
  verifyIdToken: async (token: string) => googleUsers.has(token),
  getUserInfo: async (t: { idToken?: string }) => {
    const u = googleUsers.get(t.idToken ?? '');
    return u ? { user: { id: t.idToken!, email: u.email, name: u.name, emailVerified: true }, data: { sub: t.idToken! } } : null;
  },
};

let t: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => {
  t = await createTestApp({
    env: {
      WEB_ORIGINS: APEX,
      BETTER_AUTH_URL: APEX,
      PUBLIC_ORIGIN: 'http://pub.retail.test',
      RETAILTOK_ORIGIN: 'http://retailtok.test',
      SPACES_ENABLED: 'true',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
    },
    adminGoogle,
  });
});
afterAll(async () => {
  await t?.app.close();
});

const cookiesOf = (res: { headers: Record<string, unknown> }) => {
  const sc = res.headers['set-cookie'];
  return (Array.isArray(sc) ? sc : [sc ?? '']).map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');
};

async function signUpAtApex(label: string) {
  // 이메일 가입은 메일 인증을 마쳐야 끝나므로, 인증을 마친 계정으로 대표 주소에서 로그인한다
  const email = `${label}-${randomUUID().slice(0, 8)}@example.test`;
  await ensureVerifiedEmailUser(t.db, { email, password: 'correct-horse-battery', name: label });
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: { host: host(), origin: APEX },
    payload: { email, password: 'correct-horse-battery' },
  });
  expect(res.statusCode).toBe(200);
  return { email, userId: JSON.parse(res.body).user.id as string, cookies: cookiesOf(res), setCookie: res.headers['set-cookie'] };
}

const get = (space: string | undefined, url: string, cookie = '') =>
  t.app.inject({ method: 'GET', url, headers: { host: host(space), ...(cookie ? { cookie } : {}) } });

describe('주소 공간', () => {
  it('주소 체계를 알려 준다', async () => {
    const res = await get(undefined, '/api/site');
    expect(JSON.parse(res.body)).toEqual({
      service: 'o4o-retail',
      apex: APEX,
      publicOrigin: 'http://pub.retail.test',
      offSpaces: [],
      spaces: {
        admin: origin('admin'),
        store: origin('store'),
        supplier: origin('supplier'),
        coop: origin('coop'),
        community: origin('community'),
        funding: origin('launch'),
        campaign: origin('campaign'),
      },
    });
  });

  it('대표 주소에서 한 번 로그인하면 모든 업무 공간에서 쓴다(쿠키는 대표 도메인 전체)', async () => {
    const u = await signUpAtApex('space');
    expect(String(u.setCookie)).toMatch(/Domain=retail\.test/i);
    for (const s of ['store', 'supplier', 'coop', 'community', 'launch', 'campaign']) {
      const me = await get(s, '/api/me', u.cookies);
      expect(me.statusCode, s).toBe(200);
    }
  });

  it('상품 런칭 공간은 launch. 주소이고, 옛 funding. 주소는 같은 경로로 launch. 에 보낸다', async () => {
    const page = await get('funding', '/?org=x&item=fundings');
    expect(page.statusCode).toBe(301);
    expect(page.headers.location).toBe(`${origin('launch')}/?org=x&item=fundings`);
    const api = await t.app.inject({ method: 'POST', url: '/api/org/fundings', headers: { host: host('funding') }, payload: {} });
    expect(api.statusCode).toBe(308);
    expect((await get('launch', '/api/site')).statusCode).toBe(200);
  });

  it('가입·외부 AI 연결·결제 웹훅은 대표 주소에서만 받는다', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { host: host('store'), origin: origin('store') },
      payload: { email: `x-${randomUUID()}@example.test`, password: 'correct-horse-battery', name: 'x' },
    });
    expect(res.statusCode).toBe(404);
    expect((await get('store', '/.well-known/oauth-authorization-server')).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'POST', url: '/api/billing/toss/webhook', headers: { host: host('coop') }, payload: {} })).statusCode).toBe(404);
  });

  it('알 수 없는 호스트는 상태 확인만 받고, 공개 주소는 공개 페이지만 낸다', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/site', headers: { host: 'o4o-retail-xyz.a.run.app' } })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: '/health', headers: { host: 'o4o-retail-xyz.a.run.app' } })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: '/api/me', headers: { host: 'pub.retail.test' } })).statusCode).toBe(404);
    const moved = await get('store', '/pub/h/some-store');
    expect(moved.statusCode).toBe(301);
    expect(moved.headers.location).toBe('http://pub.retail.test/pub/h/some-store');
  });

  it('상태를 바꾸는 요청은 대표·공간 주소에서 온 것만 받는다', async () => {
    const u = await signUpAtApex('origin');
    const bad = await t.app.inject({
      method: 'POST',
      url: '/api/organizations',
      headers: { host: host('store'), origin: 'http://evil.test', cookie: u.cookies },
      payload: { kind: 'store', name: '악성 요청 매장' },
    });
    expect(bad.statusCode).toBe(403);
    const ok = await t.app.inject({
      method: 'POST',
      url: '/api/organizations',
      headers: { host: host('store'), origin: origin('store'), cookie: u.cookies },
      payload: { kind: 'store', name: '정상 요청 매장' },
    });
    expect(ok.statusCode).toBe(201);
  });
});

describe('관리자(admin.): Google 전용·12시간', () => {
  it('운영 API 는 admin. 에서만, admin. 에서는 업무 API 가 없다', async () => {
    const u = await signUpAtApex('notadmin');
    await t.db.insert(platformAdmins).values({ userId: u.userId });
    // 일반 회원 세션으로는 운영 API 를 쓸 수 없다(대표 주소: 404, admin.: 로그인 필요)
    expect((await get(undefined, '/api/admin/overview', u.cookies)).statusCode).toBe(404);
    expect((await get('store', '/api/admin/overview', u.cookies)).statusCode).toBe(404);
    expect((await get('admin', '/api/admin/overview', u.cookies)).statusCode).toBe(401);
    expect((await get('admin', '/api/me', u.cookies)).statusCode).toBe(404);
  });

  it('이메일·비밀번호·카카오·비밀번호 재설정·가입 경로가 없다', async () => {
    for (const url of ['/api/admin-auth/sign-in/email', '/api/admin-auth/sign-up/email', '/api/admin-auth/request-password-reset']) {
      const res = await t.app.inject({ method: 'POST', url, headers: { host: host('admin'), origin: origin('admin') }, payload: { email: 'a@example.test', password: 'correct-horse-battery', name: 'a' } });
      expect(res.statusCode, url).toBeGreaterThanOrEqual(400);
      expect(res.headers['set-cookie']).toBeUndefined();
    }
    const kakao = await t.app.inject({ method: 'POST', url: '/api/admin-auth/sign-in/social', headers: { host: host('admin'), origin: origin('admin') }, payload: { provider: 'kakao' } });
    expect(kakao.statusCode).toBeGreaterThanOrEqual(400);
    // 일반 로그인 경로(/api/auth)는 admin. 에 없다
    expect((await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { host: host('admin'), origin: origin('admin') }, payload: {} })).statusCode).toBe(404);
  });

  const googleSignIn = (token: string) =>
    t.app.inject({
      method: 'POST',
      url: '/api/admin-auth/sign-in/social',
      headers: { host: host('admin'), origin: origin('admin') },
      payload: { provider: 'google', idToken: { token } },
    });

  it('로그인 시작 때 처음 연 관리자 화면(목록 조건 포함)을 돌아올 곳으로 받는다', async () => {
    // 다른 사이트 주소는 운영에서 better-auth 가 trustedOrigins(admin.)로 거부한다(시험 환경은 이 검사를 끈다). 화면도 관리자 경로만 보낸다
    const start = (callbackURL: string) =>
      t.app.inject({ method: 'POST', url: '/api/admin-auth/sign-in/social', headers: { host: host('admin'), origin: origin('admin') }, payload: { provider: 'google', callbackURL, errorCallbackURL: '/' } });
    const ok = await start('/operations/support/inquiries?inq.status=answered');
    expect(ok.statusCode, ok.body).toBe(200);
    expect(JSON.parse(ok.body).url).toMatch(/^https:\/\/accounts\.google\.com\//);
  });

  it('Google 을 연결한 플랫폼 운영자만 들어오고, 세션은 12시간이며 admin. 에만 붙는다', async () => {
    const u = await signUpAtApex('admin');
    await t.db.insert(platformAdmins).values({ userId: u.userId });
    const gid = `g-${randomUUID()}`;
    googleUsers.set(gid, { email: u.email, name: '운영자' });
    await t.db.insert(account).values({ id: randomUUID(), accountId: gid, providerId: 'google', userId: u.userId, createdAt: new Date(), updatedAt: new Date() });

    const res = await googleSignIn(gid);
    expect(res.statusCode, res.body).toBe(200);
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/o4o-admin\.session_token=/);
    expect(setCookie).not.toMatch(/Domain=/i);
    const cookie = cookiesOf(res);
    const me = await get('admin', '/api/admin/session', cookie);
    expect(me.statusCode).toBe(200);
    expect(JSON.parse(me.body)).toMatchObject({ user: { id: u.userId }, sessionHours: 12 });
    expect((await get('admin', '/api/admin/overview', cookie)).statusCode).toBe(200);
    // 관리자 세션 쿠키로 업무 공간을 쓸 수 없다
    expect((await get('store', '/api/me', cookie)).statusCode).toBe(401);

    const [row] = await t.db.select().from(session).where(eq(session.userId, u.userId)).orderBy(session.createdAt);
    const sessions = await t.db.select().from(session).where(eq(session.userId, u.userId));
    const adminSession = sessions.find((s) => s.expiresAt.getTime() - s.createdAt.getTime() < 13 * 3600_000)!;
    expect(row).toBeTruthy();
    expect(Math.round((adminSession.expiresAt.getTime() - adminSession.createdAt.getTime()) / 3600_000)).toBe(12);
  });

  it('Google 을 연결하지 않았거나 운영자가 아니면 들어오지 못하고 새 계정도 만들지 않는다', async () => {
    const stranger = `g-${randomUUID()}`;
    googleUsers.set(stranger, { email: `new-${randomUUID().slice(0, 6)}@example.test`, name: '처음 온 사람' });
    const unknown = await googleSignIn(stranger);
    expect(unknown.statusCode).toBeGreaterThanOrEqual(400);
    expect(unknown.headers['set-cookie'] ?? '').not.toMatch(/session_token=[^;]/);

    const member = await signUpAtApex('member');
    const gid = `g-${randomUUID()}`;
    googleUsers.set(gid, { email: member.email, name: '회원' });
    await t.db.insert(account).values({ id: randomUUID(), accountId: gid, providerId: 'google', userId: member.userId, createdAt: new Date(), updatedAt: new Date() });
    const denied = await googleSignIn(gid);
    expect(denied.statusCode).toBe(403);
  });
});

describe('관리자 로그인 유지(유휴 12시간·절대 24시간)', () => {
  async function adminLogin(label: string) {
    const u = await signUpAtApex(label);
    await t.db.insert(platformAdmins).values({ userId: u.userId });
    const gid = `g-${randomUUID()}`;
    googleUsers.set(gid, { email: u.email, name: '운영자' });
    await t.db.insert(account).values({ id: randomUUID(), accountId: gid, providerId: 'google', userId: u.userId, createdAt: new Date(), updatedAt: new Date() });
    const res = await t.app.inject({ method: 'POST', url: '/api/admin-auth/sign-in/social', headers: { host: host('admin'), origin: origin('admin') }, payload: { provider: 'google', idToken: { token: gid } } });
    expect(res.statusCode).toBe(200);
    return cookiesOf(res);
  }
  const newCookieOf = (res: { headers: Record<string, unknown> }) =>
    [res.headers['set-cookie'] ?? []].flat().map(String).find((c) => /o4o-admin\.session_token=[^;]/.test(c));

  it('쓰는 동안에는 브라우저 쿠키도 함께 뒤로 밀려, 로그인 13시간 뒤에도 그대로 쓴다', async () => {
    let cookie = await adminLogin('stay');
    const base = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      let refreshed = 0;
      // 13시간 동안 30분마다 쓴다
      for (let min = 30; min <= 13 * 60; min += 30) {
        vi.setSystemTime(base + min * 60_000);
        const res = await get('admin', '/api/admin/session', cookie);
        expect(res.statusCode, `${min}분`).toBe(200);
        const fresh = newCookieOf(res);
        if (fresh) {
          refreshed++;
          expect(fresh).toMatch(/Max-Age=43200/);
          cookie = fresh.split(';')[0]!;
        }
      }
      expect(refreshed).toBeGreaterThan(20);
    } finally {
      vi.useRealTimers();
    }
  });

  it('12시간 넘게 쓰지 않으면 끝나고, 계속 써도 로그인 24시간 뒤에는 다시 로그인한다', async () => {
    const idle = await adminLogin('idle');
    let cookie = await adminLogin('absolute');
    const base = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(base + 12 * 3600_000 + 60_000);
      expect((await get('admin', '/api/admin/session', idle)).statusCode).toBe(401);
      for (let h = 1; h <= 23; h++) {
        vi.setSystemTime(base + h * 3600_000);
        const res = await get('admin', '/api/admin/session', cookie);
        expect(res.statusCode, `${h}시간`).toBe(200);
        cookie = newCookieOf(res)?.split(';')[0] ?? cookie;
      }
      vi.setSystemTime(base + 24 * 3600_000 + 60_000);
      const late = await get('admin', '/api/admin/session', cookie);
      expect(late.statusCode).toBe(401);
      expect(JSON.parse(late.body).error.code).toBe('ADMIN_SESSION_EXPIRED');
      expect((await get('admin', '/api/admin/session', cookie)).statusCode).toBe(401);
    } finally {
      vi.useRealTimers();
    }
  });

  it('로그인 상태 확인은 유휴·절대 만료 시간을 알려 준다', async () => {
    const cookie = await adminLogin('hours');
    const me = await get('admin', '/api/admin/session', cookie);
    expect(JSON.parse(me.body)).toMatchObject({ sessionHours: 12, absoluteHours: 24 });
  });
});

describe('대표 주소 전용 옛 로그인 쿠키(BUG-O4O-RETAIL-STORE-ENTRY-AFTER-APPROVAL-V1)', () => {
  const me = (space: string | undefined, cookie: string) => t.app.inject({ method: 'GET', url: '/api/me', headers: { host: host(space), cookie } });

  it('같은 이름의 로그인 쿠키가 둘이면 대표 주소·store. 모두 공용(마지막) 쿠키의 계정을 읽고, 호스트 전용 쿠키는 지운다', async () => {
    const old = await signUpAtApex('old-hostonly');
    const cur = await signUpAtApex('cur-shared');
    // 브라우저는 먼저 만든 호스트 전용 쿠키를 앞에 보낸다
    const both = `${old.cookies}; ${cur.cookies}`;
    const apex = await me(undefined, both);
    expect(apex.statusCode).toBe(200);
    expect(JSON.parse(apex.body).user.email).toBe(cur.email);
    const store = await me('store', cur.cookies);
    expect(JSON.parse(store.body).user.email).toBe(cur.email);
    const sc = ([] as string[]).concat(apex.headers['set-cookie'] as string | string[]);
    const name = cur.cookies.split('=')[0]!;
    const clear = sc.find((c) => c.startsWith(`${name}=;`));
    expect(clear).toBeDefined();
    expect(clear).toContain('Max-Age=0');
    expect(clear).not.toMatch(/Domain=/i);
  });

  it('공용 쿠키 하나만 오면 계정은 그대로이고, 지우기는 호스트 전용 쿠키에만 해당한다(공용 쿠키는 남는다)', async () => {
    const u = await signUpAtApex('single-shared');
    const apex = await me(undefined, u.cookies);
    expect(JSON.parse(apex.body).user.email).toBe(u.email);
    const sc = ([] as string[]).concat(apex.headers['set-cookie'] as string | string[]);
    expect(sc.every((c) => !/Domain=/i.test(c) || !/Max-Age=0/.test(c))).toBe(true);
    // 로그인 때 받은 공용 쿠키는 Domain 이 붙어 있다
    expect(([] as string[]).concat(u.setCookie as string | string[]).some((c) => /Domain=retail\.test/i.test(c))).toBe(true);
  });

  it('관리자 로그인 쿠키(o4o-admin.*)는 건드리지 않는다', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/site', headers: { host: host('admin'), cookie: 'o4o-admin.session_token=a; o4o-admin.session_token=b' } });
    const sc = res.headers['set-cookie'];
    expect(sc === undefined || ([] as string[]).concat(sc as string | string[]).every((c) => !c.startsWith('o4o-admin'))).toBe(true);
  });
});

describe('모두의 AI용 매장 서비스 주소(retailtok)', () => {
  const rt = { host: 'retailtok.test' };
  const rpc = (h: Record<string, string>, url = '/mcp') =>
    t.app.inject({ method: 'POST', url, headers: { ...h, accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } });

  it('retailtok 의 /mcp 는 PlayMCP 도구를 낸다(목록은 인증 없이). 대표 주소 /mcp 는 그대로 OAuth 연결이다', async () => {
    const r = await rpc(rt);
    expect(r.statusCode).toBe(200);
    const names = (b: string) => JSON.parse(b).result.tools.map((x: { name: string }) => x.name).sort();
    expect(names(r.body)).toEqual(expect.arrayContaining(['find_stores', 'get_store_homepage', 'search_public_products', 'workspace']));
    expect(names(r.body)).toEqual(names((await rpc({ host: host() }, '/mcp/play')).body));
    expect((await rpc({ ...rt, origin: 'http://retailtok.test' })).statusCode).toBe(200);
    expect((await rpc({ ...rt, origin: 'http://evil.test' })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: '/mcp', headers: rt })).statusCode).toBe(405);
    // 대표 주소: /mcp 는 토큰 요구, /mcp/play 는 계속 동작
    expect((await rpc({ host: host() })).statusCode).toBe(401);
    const apexPlay = await rpc({ host: host() }, '/mcp/play');
    expect(apexPlay.statusCode).toBe(200);
    // 같은 핸들러: 도구 목록이 바이트 단위로 같다
    expect(r.body).toBe(apexPlay.body);
  });

  it('retailtok 에서는 소개·안내·상태 확인 말고는 열지 않는다', async () => {
    const home = await t.app.inject({ method: 'GET', url: '/', headers: rt });
    expect(home.statusCode).toBe(200);
    expect(home.body).toContain('http://retailtok.test/mcp');
    expect(home.headers['content-security-policy']).toContain("default-src 'none'");
    const privacy = await t.app.inject({ method: 'GET', url: '/privacy', headers: rt });
    expect([privacy.statusCode, privacy.headers.location]).toEqual([301, `${APEX}/privacy`]);
    expect((await t.app.inject({ method: 'GET', url: '/health', headers: rt })).statusCode).toBe(200);
    for (const url of ['/api/site', '/api/auth/get-session', '/.well-known/oauth-authorization-server', '/mcp/play', '/login', '/pub/m/x']) {
      expect((await t.app.inject({ method: 'GET', url, headers: rt })).statusCode, url).toBe(404);
    }
    expect((await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: rt, payload: {} })).statusCode).toBe(404);
  });
});
