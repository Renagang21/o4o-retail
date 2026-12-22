import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { listMyStoreMessages, sendStoreMessage } from '../src/modules/store-messages.js';
import { publicDirectory } from '../src/modules/public-pages.js';
import { MUSE_COUNTS, MUSE_NAMES, MUSE_PREFIX, checkMuseReview, cleanupMuseReview, seedMuseReview } from '../src/scripts/muse-seed.js';
import { seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { accountSession, checkIsolation, checkReviewEnvironment } from '../src/scripts/review-seed.js';
import { createTestApp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * Muse 심사 전용 계정·합성 자료: 다른 심사(카카오 시범매장·OpenAI [심사용])와 분리된 시험·심사용 매장,
 * 소비자 본인 문의, 경영자 업무 자료, PC 지정 가능. 로그인·MCP 호출·격리·다시 실행·정리를 확인한다.
 */
const ORIGIN = 'http://localhost:5173';
const password = randomBytes(18).toString('base64url');
const tag = randomUUID().slice(0, 6);
const muse = { owner: `muse-owner-${tag}@example.test`, consumer: `muse-consumer-${tag}@example.test` };
const kakao = { owner: `kakao-owner-${tag}@example.test`, consumer: `kakao-consumer-${tag}@example.test` };
const museSlug = `muse-review-${tag}`;
const kakaoSlug = `demo-${tag}`;
const SCOPE = ['openid', 'profile', ...MCP_SCOPES].join(' ');

let t: Awaited<ReturnType<typeof createTestApp>>;
let seeded: Awaited<ReturnType<typeof seedMuseReview>>;
let demo: Awaited<ReturnType<typeof seedRetailtokDemo>>;
let leaksBefore: Record<string, number>;
/** Muse 와 관계없는 다른 시험용 계정(시험용 표시, 다른 이름) */
let otherSandbox: { email: string; userId: string };

/** 이메일·비밀번호 로그인(화면과 같은 경로). 쿠키로 업무 API 를 부르는 함수를 돌려준다 */
async function login(email: string) {
  const r = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password } });
  expect(r.statusCode, r.body).toBe(200);
  const cookie = ([] as string[]).concat(r.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  const userId = JSON.parse(r.body).user.id as string;
  const request = async (method: 'GET' | 'POST', url: string, opts: { org?: string; body?: object } = {}) => {
    const res = await t.app.inject({ method, url, headers: { cookie, origin: ORIGIN, ...(opts.org ? { 'x-org-id': opts.org } : {}) }, ...(opts.body ? { payload: opts.body } : {}) });
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
  return { userId, email, request, cookies: cookie } as Client & { request: typeof request };
}

beforeAll(async () => {
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok', MCP_TOOLSET: 'unified' } });
  leaksBefore = (await checkIsolation(t.db)).leaks;
  const other = `other-sandbox-${tag}@example.test`;
  otherSandbox = { email: other, userId: (await accountSession(t.app, t.db, { email: other, password, name: '다른 시험 계정', origin: ORIGIN, host: 'localhost:3000', sandbox: true })).userId };
  // 다른 심사 자료(카카오 시범매장)가 이미 있는 DB 에 만든다
  demo = await seedRetailtokDemo(t.app, t.db, { accounts: kakao, password, origin: ORIGIN, slug: kakaoSlug });
  seeded = await seedMuseReview(t.app, t.db, { accounts: muse, password, origin: ORIGIN, slug: museSlug });
}, 120_000);
afterAll(async () => {
  await t?.app.close();
});

describe('Muse 심사 전용 자료', () => {
  it('시험·심사용 매장·공급자와 업무 자료를 만들고, 다시 실행해도 늘지 않는다', async () => {
    expect(seeded).toMatchObject({ orgs: { created: true }, listings: MUSE_COUNTS.listings, messages: MUSE_COUNTS.messages });
    const orgs = (await t.db.execute<{ name: string; sandbox: boolean; status: string }>(sql`select name, sandbox, status::text from organizations where id in (${seeded.orgs.store}, ${seeded.orgs.supplier})`)).rows;
    expect(orgs).toHaveLength(2);
    for (const o of orgs) expect(o).toMatchObject({ sandbox: true, status: 'active', name: expect.stringMatching(/^\[Muse 심사\]/) });
    const users = (await t.db.execute<{ sandbox: boolean; email_verified: boolean }>(sql`select sandbox, email_verified from auth_user where id in (${seeded.accounts.owner.userId}, ${seeded.accounts.consumer.userId})`)).rows;
    expect(users).toEqual([{ sandbox: true, email_verified: true }, { sandbox: true, email_verified: true }]);

    const again = await seedMuseReview(t.app, t.db, { accounts: muse, password, origin: ORIGIN, slug: museSlug });
    expect(again).toMatchObject({ orgs: { store: seeded.orgs.store, supplier: seeded.orgs.supplier, created: false }, listings: 0, messages: 0 });
    expect(again.accounts.owner).toEqual({ userId: seeded.accounts.owner.userId, created: false });
    // 다른 비밀번호로는 기존 계정을 쓰지 않는다
    await expect(seedMuseReview(t.app, t.db, { accounts: muse, password: randomBytes(18).toString('base64url'), origin: ORIGIN, slug: museSlug })).rejects.toThrow(/비밀번호/);
    // 실제 회원(카카오 시범 소비자, 사업체 없음)·다른 시험용 계정은 Muse 계정으로 쓰지 않는다(비밀번호가 같아도)
    await expect(seedMuseReview(t.app, t.db, { accounts: { owner: `x-${tag}@example.test`, consumer: kakao.consumer }, password, origin: ORIGIN })).rejects.toThrow(/다른 계정/);
    await expect(seedMuseReview(t.app, t.db, { accounts: { owner: kakao.owner, consumer: `y-${tag}@example.test` }, password, origin: ORIGIN })).rejects.toThrow(/다른 계정/);
    await expect(seedMuseReview(t.app, t.db, { accounts: { owner: `z-${tag}@example.test`, consumer: otherSandbox.email }, password, origin: ORIGIN })).rejects.toThrow(/다른 계정/);
    // 거절된 실행은 아무 계정도 만들지 않는다
    expect((await t.db.execute(sql`select 1 from auth_user where email in (${`x-${tag}@example.test`}, ${`y-${tag}@example.test`}, ${`z-${tag}@example.test`})`)).rows).toHaveLength(0);
  });

  it('경영자는 로그인해 진열 상품·발주·소식 초안·고객 문의를 보고, PC 연결 코드를 만들 수 있다', async () => {
    const owner = await login(muse.owner);
    const org = seeded.orgs.store;
    expect((await owner.request('GET', '/api/org/listings', { org })).status).toBe(200);
    const orders = JSON.stringify((await owner.request('GET', '/api/org/orders', { org })).body);
    expect(orders).toContain(`${MUSE_PREFIX} 보내지 않은 발주 초안`);
    expect(orders).toContain(`${MUSE_PREFIX} 보낸 발주`);
    expect((await owner.request('GET', '/api/org/store-messages', { org })).body.items).toHaveLength(MUSE_COUNTS.messages);
    // pc.use: 연결 코드 발급(값은 출력하지 않는다)
    const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org });
    expect(code.status).toBe(200);
    expect(typeof code.body.code).toBe('string');
  });

  it('소비자는 사업체 없이 자기 문의(답변·방문 예약 포함)만 본다', async () => {
    const consumer = await login(muse.consumer);
    expect((await consumer.request('GET', '/api/me/store-messages')).body.items).toHaveLength(MUSE_COUNTS.messages);
    const mine = await listMyStoreMessages(t.db, seeded.accounts.consumer.userId);
    expect(mine.filter((m) => m.reply)).toHaveLength(2);
    expect(mine.find((m) => m.kind === 'visit_purchase')).toMatchObject({ reservation: 'confirmed' });
    const memberships = (await t.db.execute(sql`select 1 from memberships where user_id = ${seeded.accounts.consumer.userId}`)).rows;
    expect(memberships).toHaveLength(0);
  });

  it('MCP(공통 20개, resource JWT)로 경영자 업무·소비자 문의·PC 지정을 확인한다', async () => {
    const owner = await login(muse.owner);
    const consumer = await login(muse.consumer);
    const ai = mcpClient(t);
    const ownerToken = (await ai.connect(owner, SCOPE)).accessToken;
    const consumerToken = (await mcpClient(t).connect(consumer, SCOPE)).accessToken;
    // 구조화 결과(structuredContent)로 본다
    const call = async (token: string, name: string, args: object = {}) => {
      const res = await ai.rpc(token, 'tools/call', { name, arguments: args });
      expect(res.status).toBe(200);
      const out = res.body.result as { isError?: boolean; structuredContent?: Record<string, any> };
      return { ok: !out.isError, data: out.structuredContent ?? {} };
    };
    const ws = await call(ownerToken, 'workspace');
    expect(JSON.stringify(ws.data)).toContain(MUSE_NAMES.store);
    expect(JSON.stringify(ws.data)).not.toContain('retailtok 시범매장');
    const listings = await call(ownerToken, 'list_listings', { orgId: seeded.orgs.store });
    expect(listings.data.items).toHaveLength(MUSE_COUNTS.listings);
    expect((await call(ownerToken, 'list_customer_messages', { orgId: seeded.orgs.store })).ok).toBe(true);
    expect((await call(consumerToken, 'list_my_store_messages')).data.items).toHaveLength(MUSE_COUNTS.messages);
    // 지정 PC 없음 → 연결 안내. 가짜 PC 프로그램으로 연결하면(실제 PC 아님) 지정 PC 가 된다
    const before = await call(ownerToken, 'get_pc_connection', { orgId: seeded.orgs.store });
    expect(before.data.designated).toBeNull();
    const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org: seeded.orgs.store });
    const pair = await t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code: code.body.code, name: 'Muse 시험용 가상 PC', platform: 'windows', agentVersion: '0.4.0' } });
    expect(pair.statusCode).toBe(200);
    const after = await call(ownerToken, 'get_pc_connection', { orgId: seeded.orgs.store });
    expect(after.data.designated).toMatchObject({ name: 'Muse 시험용 가상 PC' });
    // 가상 PC 는 정리한다(Muse 매장을 지울 때 함께 지워지지만, 여기서 바로 연결을 끊는다)
    await t.db.execute(sql`delete from pc_devices where org_id = ${seeded.orgs.store}`);
  });

  it('다른 심사·실제 쪽과 서로 보이지 않는다', async () => {
    const museOwner = await login(muse.owner);
    const kakaoOwner = await login(kakao.owner);
    // 사업체 권한: 서로의 매장 자료에 접근하지 못한다
    expect((await museOwner.request('GET', '/api/org/listings', { org: demo.orgs.store })).status).toBeGreaterThanOrEqual(403);
    expect((await kakaoOwner.request('GET', '/api/org/listings', { org: seeded.orgs.store })).status).toBeGreaterThanOrEqual(403);
    // 공개 찾기: 카카오 시범매장은 나오고 Muse 매장은 나오지 않는다
    expect(await publicDirectory(t.db, ORIGIN, { slug: museSlug })).toEqual([]);
    expect(await publicDirectory(t.db, ORIGIN, { slug: kakaoSlug })).toHaveLength(1);
    // 문의 격리: 실제 회원·다른 시험 계정은 Muse(시험·심사용) 매장에 보낼 수 없다. Muse 소비자는 지정 매장(시드가 첫 문의를 남긴 매장)에만 보낸다
    for (const userId of [demo.accounts.consumer.userId, otherSandbox.userId]) {
      await expect(sendStoreMessage(t.db, userId, { storeSlug: museSlug, body: '문의' })).rejects.toMatchObject({ code: 'STORE_NOT_FOUND' });
    }
    // Muse 소비자는 공개 카카오 시범매장에 보낼 수 없다(#45 개발 1 검증의 틈)
    await expect(sendStoreMessage(t.db, seeded.accounts.consumer.userId, { storeSlug: kakaoSlug, body: '문의' })).rejects.toMatchObject({ code: 'STORE_NOT_FOUND' });
    // 실패한 시도는 아무 문의도 남기지 않는다
    expect(await listMyStoreMessages(t.db, otherSandbox.userId)).toHaveLength(0);
    expect(await listMyStoreMessages(t.db, seeded.accounts.consumer.userId)).toHaveLength(MUSE_COUNTS.messages);
    // 지정 매장에는 이어 쓰기가 된다(수는 그대로, 상세 시험은 review-inquiry-isolation.test)
    const mine = await listMyStoreMessages(t.db, seeded.accounts.consumer.userId);
    await sendStoreMessage(t.db, seeded.accounts.consumer.userId, { threadId: mine[0]!.id, body: '이어 쓰기' });
    expect(await listMyStoreMessages(t.db, seeded.accounts.consumer.userId)).toHaveLength(MUSE_COUNTS.messages);
    // OpenAI 심사 정리 대상([심사용])에 Muse 자료가 들어가지 않는다
    const openai = await checkReviewEnvironment(t.db);
    expect(openai.orgs.map((o) => o.id)).not.toContain(seeded.orgs.store);
    // 실제↔시험 섞인 자료는 늘지 않는다
    const leaks = (await checkIsolation(t.db)).leaks;
    for (const [k, v] of Object.entries(leaks)) expect(v, k).toBeLessThanOrEqual(leaksBefore[k] ?? 0);
  });

  it('정리하면 Muse 자료만 지우고 Muse 계정을 탈퇴 처리한다(카카오 시범매장·다른 계정은 그대로)', async () => {
    // 실제·다른 심사 계정 이메일을 넘겨도 정리 대상이 아니다
    const foreign = await cleanupMuseReview(t.db, { accounts: { owner: kakao.owner, consumer: otherSandbox.email } });
    expect(foreign.keptUsers).toBe(2);
    await cleanupMuseReview(t.db, { accounts: { owner: kakao.owner, consumer: otherSandbox.email }, apply: true });
    for (const email of [kakao.owner, otherSandbox.email]) {
      const r = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password } });
      expect(r.statusCode, email).toBe(200);
    }
    // 위 실행으로 Muse 사업체는 지워졌으므로 계정만 남는다 → Muse 계정 이름으로 정리
    const preview = await cleanupMuseReview(t.db, { accounts: muse });
    expect(preview).toMatchObject({ mode: 'preview', orgs: 0, notSandbox: 0, keptUsers: 0 });
    expect(preview.users).toBeGreaterThanOrEqual(2);
    const done = await cleanupMuseReview(t.db, { accounts: muse, apply: true });
    expect(done.mode).toBe('applied');
    expect(await checkMuseReview(t.db, muse)).toMatchObject({ orgs: 0, users: 0 });
    const left = (await t.db.execute(sql`select 1 from organizations where id = ${demo.orgs.store}`)).rows;
    expect(left).toHaveLength(1);
    const r = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email: muse.owner, password } });
    expect(r.statusCode).not.toBe(200);
  });
});
