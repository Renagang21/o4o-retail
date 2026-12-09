import { and, eq } from 'drizzle-orm';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { account, auditLogs, session, user, verification } from '../src/db/schema/index.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 소셜로그인(카카오·Google) 수용시험 — WO-O4O-RETAIL-SOCIAL-AUTH-V1.
 * 제공자 서버(토큰·사용자 정보)는 가짜 fetch 로 대신하고, 그 밖의 흐름(상태 쿠키·콜백·계정 연결·세션)은 실제 경로로 확인한다.
 */

const WEB = 'http://localhost:5173';
let t: Awaited<ReturnType<typeof createTestApp>>;

/** 다음 콜백에서 제공자가 돌려줄 사용자 */
type KakaoUser = { id: number; email?: string; verified?: boolean; nickname?: string };
type GoogleUser = { sub: string; email: string; verified?: boolean; name?: string };
let nextKakao: KakaoUser | null = null;
let nextGoogle: GoogleUser | null = null;

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fakeIdToken = (claims: Record<string, unknown>) => `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(claims)}.${randomBytes(16).toString('base64url')}`;

const realFetch = globalThis.fetch;
function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}
const providerFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith('https://kauth.kakao.com/oauth/token')) {
    return json({ access_token: 'kakao-access', refresh_token: 'kakao-refresh', token_type: 'bearer', expires_in: 3600 });
  }
  if (url.startsWith('https://kapi.kakao.com/v2/user/me')) {
    const k = nextKakao!;
    return json({
      id: k.id,
      kakao_account: {
        ...(k.email ? { email: k.email, is_email_valid: true, is_email_verified: k.verified ?? true } : {}),
        profile: { nickname: k.nickname ?? '카카오회원', profile_image_url: 'https://k.kakaocdn.example/p.jpg' },
      },
    });
  }
  if (url.startsWith('https://oauth2.googleapis.com/token')) {
    const g = nextGoogle!;
    return json({
      access_token: 'google-access',
      token_type: 'Bearer',
      expires_in: 3600,
      id_token: fakeIdToken({ sub: g.sub, email: g.email, email_verified: g.verified ?? true, name: g.name ?? '구글회원', picture: 'https://lh3.example/p.jpg' }),
    });
  }
  if (url.startsWith('https://kapi.kakao.com/v1/user/unlink')) {
    kakaoUnlinkCalls.push({ authorization: new Headers(init?.headers).get('authorization'), body: String(init?.body ?? '') });
    return kakaoUnlinkFails ? new Response('{"code":-1}', { status: 500 }) : json({ id: Number(new URLSearchParams(String(init?.body)).get('target_id')) });
  }
  return realFetch(input, init);
});
/** 서비스 쪽 카카오 연결 끊기 API 호출 기록 */
const kakaoUnlinkCalls: { authorization: string | null; body: string }[] = [];
let kakaoUnlinkFails = false;

function cookieHeader(setCookie: string | string[] | undefined, prev = '') {
  const jar = new Map(prev ? prev.split('; ').map((c) => [c.split('=')[0]!, c] as const) : []);
  for (const c of Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : []) {
    const pair = c.split(';')[0]!;
    jar.set(pair.split('=')[0]!, pair);
  }
  return [...jar.values()].join('; ');
}

/** 로그인 버튼 → 제공자 → 콜백까지. 끝난 뒤 이동한 주소와 쿠키를 돌려준다 */
async function socialFlow(
  provider: 'kakao' | 'google',
  opts: { cookies?: string; link?: boolean; extra?: Record<string, unknown> } = {},
) {
  const start = await t.app.inject({
    method: 'POST',
    url: opts.link ? '/api/auth/link-social' : '/api/auth/sign-in/social',
    headers: { origin: WEB, ...(opts.cookies ? { cookie: opts.cookies } : {}) },
    payload: { provider, callbackURL: `${WEB}/`, errorCallbackURL: `${WEB}/${opts.link ? 'account' : 'login'}`, ...opts.extra },
  });
  if (start.statusCode !== 200) return { status: start.statusCode, body: JSON.parse(start.body), location: '', cookies: opts.cookies ?? '' };
  const authorizeUrl = new URL(JSON.parse(start.body).url);
  const state = authorizeUrl.searchParams.get('state')!;
  let cookies = cookieHeader(start.headers['set-cookie'], opts.cookies);
  const cb = await t.app.inject({
    method: 'GET',
    url: `/api/auth/callback/${provider}?code=${randomUUID()}&state=${encodeURIComponent(state)}`,
    // 브라우저가 제공자에게서 돌아오는 이동(페이지 이동)
    headers: { cookie: cookies, accept: 'text/html', 'sec-fetch-mode': 'navigate' },
  });
  cookies = cookieHeader(cb.headers['set-cookie'], cookies);
  return { status: cb.statusCode, body: null, location: String(cb.headers.location ?? ''), cookies, authorizeUrl };
}

const errorOf = (location: string) => new URL(location).searchParams.get('error');

async function me(cookies: string) {
  const r = await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie: cookies } });
  return r.body && r.body !== 'null' ? (JSON.parse(r.body) as { user: { id: string; email: string; image: string | null; emailVerified: boolean } }) : null;
}

async function listAccounts(cookies: string) {
  const r = await t.app.inject({ method: 'GET', url: '/api/auth/list-accounts', headers: { cookie: cookies } });
  return JSON.parse(r.body) as { providerId: string; accountId: string }[];
}

async function unlink(cookies: string, providerId: string) {
  const accs = (await listAccounts(cookies)) as unknown as { id: string; providerId: string }[];
  const target = Array.isArray(accs) ? accs.find((a) => a.providerId === providerId) : undefined;
  const r = await t.app.inject({
    method: 'POST',
    url: '/api/auth/unlink-account',
    headers: { cookie: cookies, origin: WEB },
    payload: { accountId: target?.id ?? 'none' },
  });
  return { status: r.statusCode, body: JSON.parse(r.body) };
}

beforeAll(async () => {
  vi.stubGlobal('fetch', providerFetch);
  t = await createTestApp({
    env: {
      KAKAO_CLIENT_ID: 'fake-kakao-rest-key',
      KAKAO_CLIENT_SECRET: 'fake-kakao-client-secret',
      KAKAO_ADMIN_KEY: 'fake-kakao-admin-key-for-tests',
      KAKAO_APP_ID: '123456',
      GOOGLE_CLIENT_ID: 'fake-google-client.apps.example',
      GOOGLE_CLIENT_SECRET: 'fake-google-client-secret',
    },
  });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await t?.app.close();
});

describe('설정·화면용 정보', () => {
  it('켜진 소셜로그인만 알린다', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/api/public/features' });
    expect(JSON.parse(r.body).social).toEqual(['kakao', 'google']);
  });

  it('카카오에는 이메일·닉네임만 요청하고, Google 은 계정 선택을 띄운다', async () => {
    nextKakao = { id: 1 };
    const k = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/social',
      headers: { origin: WEB },
      payload: { provider: 'kakao', callbackURL: `${WEB}/` },
    });
    const kUrl = new URL(JSON.parse(k.body).url);
    expect(kUrl.origin).toBe('https://kauth.kakao.com');
    expect(kUrl.searchParams.get('scope')!.split(/[ ,]/).sort()).toEqual(['account_email', 'profile_nickname']);
    expect(kUrl.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/auth/callback/kakao');

    const g = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/social',
      headers: { origin: WEB },
      payload: { provider: 'google', callbackURL: `${WEB}/` },
    });
    const gUrl = new URL(JSON.parse(g.body).url);
    expect(gUrl.searchParams.get('prompt')).toBe('select_account');
    expect(gUrl.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/auth/callback/google');
  });

  it('ID·비밀키 중 하나만 있으면 설정 오류', async () => {
    await expect(createTestApp({ env: { KAKAO_CLIENT_ID: 'only-the-id-here' } })).rejects.toThrow(/KAKAO_CLIENT_ID/);
  });
});

describe('처음 로그인 = 새 회원', () => {
  it('카카오로 새 회원이 되고, 사진·제공자 토큰은 저장하지 않는다', async () => {
    const email = `kakao-${randomUUID().slice(0, 8)}@example.test`;
    nextKakao = { id: Math.floor(Math.random() * 1e9), email, nickname: '동네매장' };
    const r = await socialFlow('kakao');
    expect(r.status).toBe(302);
    expect(r.location).toBe(`${WEB}/`);
    const s = await me(r.cookies);
    expect(s?.user.email).toBe(email);
    expect(s?.user.emailVerified).toBe(true);
    expect(s?.user.image ?? null).toBeNull();

    const [acc] = await t.db.select().from(account).where(eq(account.userId, s!.user.id));
    expect(acc!.providerId).toBe('kakao');
    expect(acc!.accessToken).toBeNull();
    expect(acc!.refreshToken).toBeNull();
    expect(acc!.idToken).toBeNull();

    const logs = await t.db.select().from(auditLogs).where(and(eq(auditLogs.actorUserId, s!.user.id), eq(auditLogs.action, 'auth.social_linked')));
    expect(logs).toHaveLength(1);
    expect(logs[0]!.detail).toEqual({ provider: 'kakao' });

    // 사업 참여는 자동 승인되지 않는다: 소속 사업체가 없다
    const orgs = await t.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: r.cookies } });
    expect(orgs.statusCode).toBe(200);
    expect(JSON.parse(orgs.body).memberships ?? []).toEqual([]);
  });

  it('다시 로그인하면 같은 회원이고, 토큰은 여전히 저장하지 않는다', async () => {
    const email = `kakao-${randomUUID().slice(0, 8)}@example.test`;
    nextKakao = { id: Math.floor(Math.random() * 1e9), email };
    const first = await socialFlow('kakao');
    const second = await socialFlow('kakao');
    const a = await me(first.cookies);
    const b = await me(second.cookies);
    expect(b?.user.id).toBe(a?.user.id);
    const accs = await t.db.select().from(account).where(eq(account.userId, a!.user.id));
    expect(accs).toHaveLength(1);
    expect(accs[0]!.accessToken).toBeNull();
  });

  it('Google 로 새 회원', async () => {
    const email = `google-${randomUUID().slice(0, 8)}@example.test`;
    nextGoogle = { sub: randomUUID(), email };
    const r = await socialFlow('google');
    expect(r.location).toBe(`${WEB}/`);
    const s = await me(r.cookies);
    expect(s?.user.email).toBe(email);
    expect(s?.user.image ?? null).toBeNull();
  });

  it('카카오 이메일 동의를 안 하면 가입하지 않고 안내 코드로 돌려보낸다', async () => {
    nextKakao = { id: Math.floor(Math.random() * 1e9) };
    const r = await socialFlow('kakao');
    expect(r.location.startsWith(`${WEB}/login`)).toBe(true);
    expect(errorOf(r.location)).toBe('email_not_found');
    expect(await me(r.cookies)).toBeNull();
  });

  it('인증되지 않은 카카오 이메일로는 가입하지 않는다(다른 사람 이메일 선점 방지)', async () => {
    const email = `unverified-${randomUUID().slice(0, 8)}@example.test`;
    nextKakao = { id: Math.floor(Math.random() * 1e9), email, verified: false };
    const r = await socialFlow('kakao');
    expect(errorOf(r.location)).toBe('email_not_verified');
    expect(await t.db.select().from(user).where(eq(user.email, email))).toHaveLength(0);
  });
});

describe('기존 회원과의 연결', () => {
  let member: Client;
  beforeAll(async () => {
    member = await signUp(t, 'linker');
  });

  it('이메일이 같아도 자동으로 합치지 않는다', async () => {
    nextGoogle = { sub: randomUUID(), email: member.email };
    const r = await socialFlow('google');
    expect(errorOf(r.location)).toBe('account_not_linked');
    expect(await me(r.cookies)).toBeNull();
    const accs = await t.db.select().from(account).where(eq(account.userId, member.userId));
    expect(accs.map((a) => a.providerId)).toEqual(['credential']);
  });

  it('로그인한 회원이 직접 연결한다(이메일이 달라도), 여러 제공자 가능', async () => {
    const googleSub = randomUUID();
    nextGoogle = { sub: googleSub, email: `other-${randomUUID().slice(0, 6)}@example.test` };
    const g = await socialFlow('google', { cookies: member.cookies, link: true });
    expect(g.location).toBe(`${WEB}/`);

    nextKakao = { id: Math.floor(Math.random() * 1e9), email: member.email };
    const k = await socialFlow('kakao', { cookies: member.cookies, link: true });
    expect(k.location).toBe(`${WEB}/`);

    const accs = await listAccounts(member.cookies);
    expect(accs.map((a) => a.providerId).sort()).toEqual(['credential', 'google', 'kakao']);

    // 이제 Google 로 로그인하면 같은 회원
    nextGoogle = { sub: googleSub, email: 'changed@example.test' };
    const login = await socialFlow('google');
    expect((await me(login.cookies))?.user.id).toBe(member.userId);
    // 연결해도 회원 이메일·이름은 바뀌지 않는다
    expect((await me(login.cookies))?.user.email).toBe(member.email);
  });

  it('이미 다른 회원에 연결된 소셜 계정은 연결할 수 없다', async () => {
    const sub = randomUUID();
    nextGoogle = { sub, email: `owner-${randomUUID().slice(0, 6)}@example.test` };
    await socialFlow('google');
    const another = await signUp(t, 'another');
    nextGoogle = { sub, email: 'x@example.test' };
    const r = await socialFlow('google', { cookies: another.cookies, link: true });
    expect(errorOf(r.location)).toBe('account_already_linked_to_different_user');
    expect((await listAccounts(another.cookies)).map((a) => a.providerId)).toEqual(['credential']);
  });

  it('로그인한 지 오래된 세션으로는 연결·해제하지 못한다(다시 로그인)', async () => {
    const stale = await signUp(t, 'stale');
    await t.db
      .update(session)
      .set({ createdAt: new Date(Date.now() - 30 * 60 * 1000) })
      .where(eq(session.userId, stale.userId));
    nextGoogle = { sub: randomUUID(), email: 'stale@example.test' };
    const r = await socialFlow('google', { cookies: stale.cookies, link: true });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('REAUTH_REQUIRED');
    const u = await unlink(stale.cookies, 'credential');
    expect(u.status).toBe(403);
    expect(u.body.code).toBe('REAUTH_REQUIRED');
  });
});

describe('연결 해제', () => {
  it('하나뿐인 로그인 수단은 해제하지 못한다', async () => {
    nextKakao = { id: Math.floor(Math.random() * 1e9), email: `solo-${randomUUID().slice(0, 8)}@example.test` };
    const r = await socialFlow('kakao');
    const u = await unlink(r.cookies, 'kakao');
    expect(u.status).toBe(400);
    expect(u.body.code).toBe('FAILED_TO_UNLINK_LAST_ACCOUNT');
    expect(await listAccounts(r.cookies)).toHaveLength(1);
  });

  it('다른 수단이 남아 있으면 해제하고 기록을 남긴다', async () => {
    const m = await signUp(t, 'unlinker');
    nextGoogle = { sub: randomUUID(), email: `u-${randomUUID().slice(0, 6)}@example.test` };
    await socialFlow('google', { cookies: m.cookies, link: true });
    const u = await unlink(m.cookies, 'google');
    expect(u.status).toBe(200);
    expect((await listAccounts(m.cookies)).map((a) => a.providerId)).toEqual(['credential']);
    const logs = await t.db.select().from(auditLogs).where(and(eq(auditLogs.actorUserId, m.userId), eq(auditLogs.action, 'auth.social_unlinked')));
    expect(logs).toHaveLength(1);
  });

  it('소셜로만 가입한 회원도 비밀번호 재설정으로 이메일 로그인을 더할 수 있다', async () => {
    const email = `addpw-${randomUUID().slice(0, 8)}@example.test`;
    nextKakao = { id: Math.floor(Math.random() * 1e9), email };
    const r = await socialFlow('kakao');
    const s = await me(r.cookies);
    const token = randomBytes(16).toString('hex');
    await t.db.insert(verification).values({
      id: randomUUID(),
      identifier: `reset-password:${token}`,
      value: s!.user.id,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const reset = await t.app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      headers: { origin: WEB },
      payload: { token, newPassword: 'a-new-long-password' },
    });
    expect(reset.statusCode).toBe(200);
    const login = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { origin: WEB },
      payload: { email, password: 'a-new-long-password' },
    });
    expect(login.statusCode).toBe(200);
    expect((await t.db.select().from(account).where(eq(account.userId, s!.user.id))).map((a) => a.providerId).sort()).toEqual(['credential', 'kakao']);
  });
});

describe('외부 AI 연결(OAuth) 중 소셜로그인', () => {
  it('로그인 화면에서 카카오로 로그인하면 동의 화면으로 이어진다', async () => {
    const reg = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/register',
      payload: {
        redirect_uris: ['https://ai.example.test/callback'],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code'],
        response_types: ['code'],
        client_name: 'Test AI',
      },
    });
    const clientId = JSON.parse(reg.body).client_id as string;
    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: 'https://ai.example.test/callback',
      scope: 'openid retail:read',
      state: 'st',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: 'http://localhost:3000/mcp',
    });
    const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${query}` });
    expect(authz.statusCode).toBe(302);
    const loginPage = new URL(String(authz.headers.location));
    expect(loginPage.origin + loginPage.pathname).toBe(`${WEB}/login`);

    nextKakao = { id: Math.floor(Math.random() * 1e9), email: `mcp-${randomUUID().slice(0, 8)}@example.test` };
    const r = await socialFlow('kakao', { extra: { oauth_query: loginPage.search.slice(1) } });
    expect(r.status).toBe(302);
    const next = new URL(r.location);
    expect(next.origin + next.pathname).toBe(`${WEB}/consent`);
    expect(next.searchParams.get('client_id')).toBe(clientId);
  });
});

describe('카카오 연결 해제 웹훅', () => {
  const ADMIN = 'KakaoAK fake-kakao-admin-key-for-tests';
  const hook = (method: 'GET' | 'POST', fields: Record<string, string>, authorization: string | null = ADMIN) =>
    t.app.inject({
      method,
      url: method === 'GET' ? `/api/kakao/unlink?${new URLSearchParams(fields)}` : '/api/kakao/unlink',
      headers: { ...(authorization ? { authorization } : {}), ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      ...(method === 'POST' ? { payload: new URLSearchParams(fields).toString() } : {}),
    });

  it('어드민 키가 틀리거나 없으면 401, 아무것도 바꾸지 않는다', async () => {
    nextKakao = { id: 7001, email: 'unlink-a@example.test' };
    const s = await socialFlow('kakao');
    expect(await me(s.cookies)).not.toBeNull();
    expect((await hook('POST', { app_id: '123456', user_id: '7001', referrer_type: 'UNLINK_FROM_APPS' }, 'KakaoAK wrong')).statusCode).toBe(401);
    expect((await hook('GET', { app_id: '123456', user_id: '7001' }, null)).statusCode).toBe(401);
    expect(await t.db.$count(account, and(eq(account.providerId, 'kakao'), eq(account.accountId, '7001')))).toBe(1);
    expect(await me(s.cookies)).not.toBeNull();
  });

  it('카카오만으로 가입한 회원: 연결을 지우고 세션을 끝낸다(POST)', async () => {
    const before = await t.db.select().from(account).where(and(eq(account.providerId, 'kakao'), eq(account.accountId, '7001')));
    const userId = before[0]!.userId;
    const r = await hook('POST', { app_id: '123456', user_id: '7001', referrer_type: 'UNLINK_FROM_APPS' });
    expect(r.statusCode).toBe(200);
    expect(await t.db.$count(account, eq(account.userId, userId))).toBe(0);
    expect(await t.db.$count(session, eq(session.userId, userId))).toBe(0);
    expect(await t.db.$count(user, eq(user.id, userId))).toBe(1); // 회원·업무 자료는 남긴다
    const [log] = await t.db.select().from(auditLogs).where(and(eq(auditLogs.action, 'auth.kakao_unlinked'), eq(auditLogs.targetId, userId)));
    expect(log?.detail).toMatchObject({ referrerType: 'UNLINK_FROM_APPS', remainingLogins: 0, sessionsEnded: true });
  });

  it('다른 로그인 수단이 있으면 카카오 연결만 지우고 로그인은 유지한다(GET)', async () => {
    const c = await signUp(t, 'kakao-unlink-keep');
    // 이메일 회원이 카카오를 연결(최근 로그인이라 바로 된다)
    nextKakao = { id: 7002, email: 'other-kakao@example.test' };
    const linked = await socialFlow('kakao', { cookies: c.cookies, link: true });
    expect(errorOf(linked.location)).toBeNull();
    expect((await listAccounts(c.cookies)).map((a) => a.providerId).sort()).toEqual(['credential', 'kakao']);
    const r = await hook('GET', { app_id: '123456', user_id: '7002', referrer_type: 'ACCOUNT_DELETE' });
    expect(r.statusCode).toBe(200);
    expect((await listAccounts(c.cookies)).map((a) => a.providerId)).toEqual(['credential']);
    expect(await me(c.cookies)).not.toBeNull();
  });

  it('모르는 회원번호·다른 앱·형식 오류도 200 으로 답하고 아무것도 지우지 않는다', async () => {
    const total = await t.db.$count(account);
    expect((await hook('POST', { app_id: '123456', user_id: '999999999' })).statusCode).toBe(200);
    expect((await hook('POST', { app_id: '654321', user_id: '7001' })).statusCode).toBe(200);
    expect((await hook('POST', { app_id: 'x', user_id: 'abc' })).statusCode).toBe(200);
    expect(await t.db.$count(account)).toBe(total);
  });
});

describe('O4O 쪽 해제·탈퇴 때 카카오 연결 끊기 API', () => {
  const asClient = (userId: string, cookies: string): Client => ({
    userId,
    email: '',
    cookies,
    async request(method, url, opts = {}) {
      const r = await t.app.inject({ method, url, headers: { cookie: cookies, origin: WEB }, ...(opts.body !== undefined ? { payload: opts.body as object } : {}) });
      return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
    },
  });

  it('내 계정에서 카카오를 해제하면 어드민 키로 카카오 쪽 연결도 끊고 결과를 남긴다', async () => {
    const c = await signUp(t, 'kakao-self-unlink');
    nextKakao = { id: 7101, email: 'self-unlink@example.test' };
    expect(errorOf((await socialFlow('kakao', { cookies: c.cookies, link: true })).location)).toBeNull();
    kakaoUnlinkCalls.length = 0;
    expect((await unlink(c.cookies, 'kakao')).status).toBe(200);
    expect(kakaoUnlinkCalls).toEqual([{ authorization: 'KakaoAK fake-kakao-admin-key-for-tests', body: 'target_id_type=user_id&target_id=7101' }]);
    const [log] = await t.db.select().from(auditLogs).where(and(eq(auditLogs.action, 'auth.kakao_unlink_api'), eq(auditLogs.targetId, c.userId)));
    expect(log?.detail).toEqual({ reason: 'self_unlink', ok: true, status: 200 });
  });

  it('Google 해제는 카카오 API 를 부르지 않는다', async () => {
    const c = await signUp(t, 'google-self-unlink');
    nextGoogle = { sub: 'g-7102', email: 'g-unlink@example.test' };
    expect(errorOf((await socialFlow('google', { cookies: c.cookies, link: true })).location)).toBeNull();
    kakaoUnlinkCalls.length = 0;
    expect((await unlink(c.cookies, 'google')).status).toBe(200);
    expect(kakaoUnlinkCalls).toHaveLength(0);
  });

  it('카카오 회원이 탈퇴하면 카카오 쪽 연결을 끊고, 카카오가 실패해도 탈퇴는 끝난다', async () => {
    nextKakao = { id: 7103, email: 'withdraw-kakao@example.test' };
    const s = await socialFlow('kakao');
    const userId = (await me(s.cookies))!.user.id;
    kakaoUnlinkCalls.length = 0;
    kakaoUnlinkFails = true;
    try {
      const r = await asClient(userId, s.cookies).request('POST', '/api/me/withdraw', { body: { confirm: '탈퇴' } });
      expect(r.status).toBe(200);
    } finally {
      kakaoUnlinkFails = false;
    }
    expect(kakaoUnlinkCalls.map((c) => c.body)).toEqual(['target_id_type=user_id&target_id=7103']);
    expect((await t.db.select().from(user).where(eq(user.id, userId)))[0]?.withdrawnAt).toBeTruthy();
    expect(await t.db.$count(account, eq(account.userId, userId))).toBe(0);
    const [log] = await t.db.select().from(auditLogs).where(and(eq(auditLogs.action, 'auth.kakao_unlink_api'), eq(auditLogs.targetId, userId)));
    expect(log?.detail).toEqual({ reason: 'withdraw', ok: false, status: 500 });
  });

  it('운영자 화면: 회원별 로그인 수단과 웹훅 수신 기록이 보인다', async () => {
    const admin = await signUp(t, 'auth-events-admin');
    await makeAdmin(t, admin);
    const c = await signUp(t, 'auth-events-user');
    nextKakao = { id: 7104, email: 'events@example.test' };
    expect(errorOf((await socialFlow('kakao', { cookies: c.cookies, link: true })).location)).toBeNull();
    const users = await admin.request('GET', `/api/admin/users?q=${encodeURIComponent(c.email)}`);
    expect(users.body[0].logins).toEqual(['credential', 'kakao']);
    await t.app.inject({
      method: 'POST',
      url: '/api/kakao/unlink',
      headers: { authorization: 'KakaoAK fake-kakao-admin-key-for-tests', 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'app_id=123456&user_id=7104&referrer_type=UNLINK_FROM_APPS',
    });
    const after = await admin.request('GET', `/api/admin/users?q=${encodeURIComponent(c.email)}`);
    expect(after.body[0].logins).toEqual(['credential']);
    const events = await admin.request('GET', '/api/admin/auth-events');
    expect(events.status).toBe(200);
    const mine = (events.body as { userId: string; action: string; detail: Record<string, unknown> }[]).filter((e) => e.userId === c.userId);
    expect(mine.map((e) => e.action)).toEqual(['auth.kakao_unlinked', 'auth.social_linked']);
    expect(mine[0]!.detail).toMatchObject({ referrerType: 'UNLINK_FROM_APPS', sessionsEnded: false });
    // 일반 회원은 볼 수 없다
    expect((await c.request('GET', '/api/admin/auth-events')).status).toBe(403);
  });
});
