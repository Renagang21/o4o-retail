import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * ChatGPT 연결 계정 유지(o4o-management #45 7939054052 2항, 로컬 모의·합성 계정).
 * A(연결한 사람: 매장 둘의 경영자 + 다른 매장 직원)와 B(체험 매장)가 같은 브라우저를 번갈아 쓴다.
 * - 웹 로그인 쿠키를 A → B → 없음으로 바꿔도, 토큰을 갱신해도 연결은 A 만 본다
 * - A 의 권한이 빠지면 그 매장만 빠지고, 연결을 해제하면 401 + 다시 연결 신호. 어느 경우에도 B 로 넘어가지 않는다
 * - 공개 가이드는 로그인 없이 열린다(연결에 영향 없음)
 * 실제 ChatGPT 화면(같은 대화에서 앱 고르기)은 아니다.
 */
const ORIGIN = 'http://localhost:5173';
const SCOPE = 'retail:read retail:write ledger:write content:write offline_access';
let t: Awaited<ReturnType<typeof createTestApp>>;
let m: ReturnType<typeof mcpClient>;
let A: Client, B: Client, boss: Client, shopper: Client;
let a1: string, a2: string, bStore: string, bossStore: string, staffMembership: string;

/** 같은 브라우저의 로그인 쿠키 하나 */
const browser = {
  cookies: '',
  async signIn(email: string) {
    const r = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password: 'correct-horse-battery' } });
    expect(r.statusCode).toBe(200);
    const sc = r.headers['set-cookie'];
    this.cookies = (Array.isArray(sc) ? sc : [sc ?? '']).map((c) => c.split(';')[0]).join('; ');
  },
  async signOut() {
    const r = await t.app.inject({ method: 'POST', url: '/api/auth/sign-out', headers: { cookie: this.cookies, origin: ORIGIN }, payload: {} });
    expect(r.statusCode).toBe(200);
    this.cookies = '';
  },
  async userId() {
    const r = await t.app.inject({ method: 'GET', url: '/api/me', headers: this.cookies ? { cookie: this.cookies } : {} });
    return r.statusCode === 200 ? (JSON.parse(r.body).user.userId as string) : null;
  },
};
async function call(access: string, name: string, args: object = {}) {
  const r = await m.rpc(access, 'tools/call', { name, arguments: args });
  expect(r.status).toBe(200);
  const res = r.body.result as { isError?: boolean; structuredContent?: any };
  return { ok: !res.isError, data: res.structuredContent ?? {}, code: res.structuredContent?.error?.code as string | undefined };
}
async function orgIds(access: string) {
  const w = await call(access, 'workspace');
  expect(w.ok).toBe(true);
  return { ids: (w.data.memberships as any[]).filter((x) => x.screenUrl).map((x) => x.orgId as string).sort(), defaultStore: w.data.defaultOrgs?.store as string | undefined };
}

beforeAll(async () => {
  t = await createTestApp({ env: { MCP_TOOLSET: 'unified' } });
  m = mcpClient(t);
  const admin = await signUp(t, 'ab-admin');
  await makeAdmin(t, admin);
  A = await signUp(t, 'ab-a');
  B = await signUp(t, 'ab-b');
  boss = await signUp(t, 'ab-boss');
  shopper = await signUp(t, 'ab-shopper');
  a1 = await activeOrg(admin, A, 'store', 'A 첫째 매장');
  a2 = await activeOrg(admin, A, 'store', 'A 둘째 매장');
  bStore = await activeOrg(admin, B, 'store', 'B 체험 매장');
  bossStore = await activeOrg(admin, boss, 'store', 'A 가 직원인 매장');
  const inv = await boss.request('POST', '/api/org/invitations', { org: bossStore, body: { email: A.email, role: 'staff' } });
  const acc = await A.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
  staffMembership = acc.body.membershipId;
  expect((await B.request('POST', '/api/org/site', { org: bStore, body: { slug: 'ab-role-store', title: '역할 시험 매장 홈페이지', enabled: true } })).status).toBe(200);
  await boss.request('POST', `/api/org/members/${staffMembership}/approve`, { org: bossStore });
});
afterAll(async () => {
  await t.app.close();
});

describe('ChatGPT 연결 계정 유지(A/B)', () => {
  let conn: { clientId: string; accessToken: string; refreshToken: string };

  it('같은 브라우저에서 웹 계정을 바꾸고 토큰을 갱신해도 연결은 A 만 본다(다매장은 사용자가 고름)', async () => {
    await browser.signIn(A.email);
    const c = await m.connect({ ...A, cookies: browser.cookies }, SCOPE);
    conn = { clientId: c.clientId, accessToken: c.accessToken, refreshToken: c.refreshToken! };
    const mine = [a1, a2, bossStore].sort();
    const first = await orgIds(conn.accessToken);
    expect(first.ids).toEqual(mine);
    expect(first.defaultStore).toBeUndefined(); // 매장이 여럿이면 기본값 없이 사용자에게 묻는다

    await browser.signOut();
    await browser.signIn(B.email);
    expect(await browser.userId()).toBe(B.userId);
    expect((await orgIds(conn.accessToken)).ids).toEqual(mine);
    expect((await call(conn.accessToken, 'list_listings', { orgId: bStore })).ok).toBe(false);

    await browser.signOut();
    expect(await browser.userId()).toBeNull();
    expect((await orgIds(conn.accessToken)).ids).toEqual(mine);

    const ref = await m.refresh(conn.clientId, conn.refreshToken);
    expect(ref.status).toBe(200);
    conn = { ...conn, accessToken: ref.body.access_token, refreshToken: ref.body.refresh_token ?? conn.refreshToken };
    expect((await orgIds(conn.accessToken)).ids).toEqual(mine);
    for (const id of [a1, a2]) expect((await call(conn.accessToken, 'list_listings', { orgId: id })).ok).toBe(true);
  });

  it('A 의 권한이 빠지면 그 매장만 빠지고 B 로 넘어가지 않는다', async () => {
    expect((await boss.request('POST', `/api/org/members/${staffMembership}/revoke`, { org: bossStore })).status).toBe(200);
    expect((await orgIds(conn.accessToken)).ids).toEqual([a1, a2].sort());
    expect((await call(conn.accessToken, 'list_listings', { orgId: bossStore })).code).toBe('FORBIDDEN');
  });

  it('연결을 해제하면 401 + 다시 연결 신호, 갱신도 실패한다. 다시 연결은 그때 로그인한 계정의 동의 화면으로 간다', async () => {
    await m.revokeConsent(A, conn.clientId);
    const r = await m.rpc(conn.accessToken, 'tools/call', { name: 'workspace', arguments: {} });
    expect(r.status).toBe(401);
    expect(String(r.headers['www-authenticate'])).toContain('connection revoked');
    expect((await m.refresh(conn.clientId, conn.refreshToken)).status).not.toBe(200);
    // B 가 로그인된 브라우저에서 다시 연결하면 동의 화면(연결할 계정 B 표시, 다른 계정으로 로그인 가능)으로 간다: 계정 확인은 사람이 한다
    await browser.signIn(B.email);
    const page = await m.authorize({ ...B, cookies: browser.cookies }, await m.registerClient(), SCOPE, 'v'.repeat(43));
    expect(page.pathname).toBe('/consent');
  });

  it('공개 가이드는 로그인 없이 열리고 연결에 영향이 없다', async () => {
    const c = await m.connect(A, SCOPE);
    expect((await t.app.inject({ method: 'GET', url: '/api/public/guide-videos' })).statusCode).toBe(200);
    expect((await orgIds(c.accessToken)).ids).toEqual([a1, a2].sort());
  });
});

/**
 * 첫 요청 역할 분기 대표 시나리오(o4o-management #45 7942837525, SKILL 0·1장 순서 그대로 호출).
 * 소비자는 사업체 없이 workspace 를 거치지 않고 바로 매장·상품 조회와 문의를 끝낸다(도구 결과에 가입 권유 없음).
 * 경영자는 workspace 하나로 자기 매장을 고르고 바로 업무를 한다. 대화 화면의 안내 문구 자체는 SKILL 문구 시험이 본다.
 */
describe('ChatGPT 첫 요청 역할 분기(대표 합성 시나리오)', () => {
  it('소비자: workspace 없이 매장 찾기 → 상품 조회 → 문의 → 내 문의, 가입·업무 안내 없이 끝난다', async () => {
    const c = await m.connect(shopper, SCOPE);
    const steps = [
      await call(c.accessToken, 'find_stores', { query: '역할 시험' }),
      await call(c.accessToken, 'search_public_products', { slug: 'ab-role-store', query: '보리차' }),
      await call(c.accessToken, 'send_store_message', { storeSlug: 'ab-role-store', body: '보리차 티백 있나요?' }),
      await call(c.accessToken, 'list_my_store_messages'),
    ];
    for (const s of steps) expect(s.ok, JSON.stringify(s.data)).toBe(true);
    expect(steps[0]!.data.stores).toContainEqual(expect.objectContaining({ slug: 'ab-role-store' }));
    const out = JSON.stringify(steps.map((s) => s.data));
    expect(out).not.toMatch(/applyUrl|\/my\/services#apply|\/start\//);
  });

  it('경영자: workspace 한 번으로 자기 매장을 정하고 바로 업무(오늘 할 일·상품)를 한다', async () => {
    const c = await m.connect(B, SCOPE);
    const w = await call(c.accessToken, 'workspace');
    const store = w.data.defaultOrgs?.store as string;
    expect(store).toBe(bStore);
    expect((await call(c.accessToken, 'get_today_tasks', { orgId: store })).ok).toBe(true);
    expect((await call(c.accessToken, 'list_listings', { orgId: store })).ok).toBe(true);
    // 다른 사람의 매장은 여전히 거절된다
    expect((await call(c.accessToken, 'list_listings', { orgId: a1 })).code).toBe('FORBIDDEN');
  });
});
