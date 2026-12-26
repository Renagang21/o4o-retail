import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MCP_SCOPES } from '@o4o-retail/shared';
import {
  MUSE_REVIEW,
  RETAIL_REVIEW,
  REVIEW_DEMO_COUNTS,
  checkReviewDemo,
  cleanupReviewDemo,
  cliServiceError,
  seedReviewDemo,
} from '../src/scripts/muse-seed.js';
import { subscriptions } from '../src/db/schema/index.js';
import { REVIEW_INTERNAL_DOMAIN, checkIsolation } from '../src/scripts/review-seed.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * O4O Retail 심사 시험 자료(#45 12/22 결정): Muse 시드의 생성·정리 로직을 [Retail 심사] 프로필로 O4O Retail 서비스에서 쓴다.
 * 구독 제한을 켠 O4O Retail 서버에서 만들고, 다시 실행·정리·다시 만들기(복원)와 운영(실제) 자료 불변, 문의 격리, 메일·결제 없음을 본다.
 */
const ORIGIN = 'http://localhost:5173';
const password = randomBytes(18).toString('base64url');
const tag = randomUUID().slice(0, 6);
const accounts = { owner: `rtrv-owner-${tag}@example.test`, consumer: `rtrv-consumer-${tag}@example.test` };
const slug = `retail-review-${tag}`;
const realSlug = `rtrv-real-${tag}`;
const SCOPE = ['openid', 'profile', ...MCP_SCOPES].join(' ');
const sent: unknown[] = [];

let t: Awaited<ReturnType<typeof createTestApp>>;
let seeded: Awaited<ReturnType<typeof seedReviewDemo>>;
let realStore: string;
let realOwner: Client;
let realConsumer: Client;
let leaksBefore: Record<string, number>;

async function login(email: string) {
  const r = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password } });
  expect(r.statusCode, r.body).toBe(200);
  const cookie = ([] as string[]).concat(r.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  const userId = JSON.parse(r.body).user.id as string;
  const request = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, opts: { org?: string; body?: unknown } = {}) => {
    const res = await t.app.inject({ method, url, headers: { cookie, origin: ORIGIN, ...(opts.org ? { 'x-org-id': opts.org } : {}) }, ...(opts.body ? { payload: opts.body as object } : {}) });
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
  return { userId, email, request, cookies: cookie } as Client;
}

/** 실제(시험·심사용 아닌) 쪽 자료의 지문: 사업체·문의·상품·발주 수와 실제 매장 문의 본문 */
async function realSnapshot() {
  const n = async (q: ReturnType<typeof sql>) => Number((await t.db.execute<{ n: number }>(q)).rows[0]!.n);
  return {
    orgs: await n(sql`select count(*)::int as n from organizations where not sandbox`),
    messages: await n(sql`select count(*)::int as n from store_messages m join organizations o on o.id = m.org_id where not o.sandbox`),
    entries: await n(sql`select count(*)::int as n from store_message_entries e join store_messages m on m.id = e.message_id join organizations o on o.id = m.org_id where not o.sandbox`),
    listings: await n(sql`select count(*)::int as n from store_listings l join organizations o on o.id = l.store_org_id where not o.sandbox`),
    users: await n(sql`select count(*)::int as n from auth_user where not sandbox and withdrawn_at is null`),
    realStoreBodies: (await t.db.execute<{ b: string }>(sql`select string_agg(e.body, '|' order by e.created_at) as b from store_message_entries e join store_messages m on m.id = e.message_id where m.org_id = ${realStore}`)).rows[0]!.b,
  };
}

const seed = () => seedReviewDemo(RETAIL_REVIEW, t.app, t.db, { accounts, password, origin: ORIGIN, slug });

beforeAll(async () => {
  t = await createTestApp({ env: { SUBSCRIPTION_ENFORCEMENT: 'on', MCP_TOOLSET: 'unified' }, mailer: { async send(m) { sent.push(m); } } });
  leaksBefore = (await checkIsolation(t.db)).leaks;
  const admin = await signUp(t, 'rtrv-admin');
  await makeAdmin(t, admin);
  realOwner = await signUp(t, 'rtrv-real-owner');
  realStore = await activeOrg(admin, realOwner, 'store', `실제 매장 ${tag}`);
  // 구독 중인 실제 매장(구독 제한 서버)
  await t.db.insert(subscriptions).values({ orgId: realStore, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000), cancelAtPeriodEnd: true });
  expect((await realOwner.request('POST', '/api/org/site', { org: realStore, body: { slug: realSlug, title: '실제 매장', enabled: true } })).status).toBeLessThan(300);
  realConsumer = await signUp(t, 'rtrv-real-consumer');
  expect((await realConsumer.request('POST', '/api/me/store-messages', { body: { storeSlug: realSlug, body: '실제 회원 문의' } })).status).toBe(200);
  seeded = await seed();
}, 180_000);
afterAll(async () => {
  // 중간에 실패해도 이 파일이 만든 [Retail 심사] 자료를 남기지 않는다
  if (t) await cleanupReviewDemo(RETAIL_REVIEW, t.db, { accounts, apply: true }).catch(() => undefined);
  await t?.app.close();
});

describe('O4O Retail 심사 시험 자료(retail-review-seed)', () => {
  it('O4O Retail 서버에서 [Retail 심사] 매장·공급자·경영자·소비자를 만들고, 다시 실행해도 늘지 않는다', async () => {
    expect(seeded).toMatchObject({ orgs: { created: true }, listings: REVIEW_DEMO_COUNTS.listings, messages: REVIEW_DEMO_COUNTS.messages, slug });
    const again = await seed();
    expect(again).toMatchObject({ orgs: { store: seeded.orgs.store, supplier: seeded.orgs.supplier, created: false }, listings: 0, messages: 0 });
    expect(again.accounts.owner).toMatchObject({ userId: seeded.accounts.owner.userId, created: false });
    const check = await checkReviewDemo(RETAIL_REVIEW, t.db, accounts);
    expect(check).toMatchObject({ orgs: 2, notSandbox: 0, users: expect.any(Number), keptUsers: 0 });
    // Muse 프로필은 Retail 계정을 자기 계정으로 보지 않는다(정리 대상 아님)
    expect(await checkReviewDemo(MUSE_REVIEW, t.db, accounts)).toMatchObject({ keptUsers: 2 });
  });

  it('서비스 혼동 방지: Muse 프로필은 O4O Retail 서버에서 만들지 않고, 명령줄은 --service·APP_SERVICE 가 맞아야 실행한다', async () => {
    await expect(seedReviewDemo(MUSE_REVIEW, t.app, t.db, { accounts: { owner: `m-${tag}@example.test`, consumer: `n-${tag}@example.test` }, password, origin: ORIGIN })).rejects.toThrow(/retailtok/);
    expect(cliServiceError(RETAIL_REVIEW, 'o4o-retail', 'o4o-retail')).toBeNull();
    expect(cliServiceError(RETAIL_REVIEW, undefined, 'o4o-retail')).toMatch(/--service o4o-retail/);
    expect(cliServiceError(RETAIL_REVIEW, 'o4o-retail', 'retailtok')).toMatch(/APP_SERVICE=o4o-retail/);
    expect(cliServiceError(MUSE_REVIEW, 'retailtok', 'o4o-retail')).toMatch(/retailtok/);
    expect(cliServiceError(MUSE_REVIEW, 'retailtok', 'retailtok')).toBeNull();
    // 실제 명령: retail-review-seed 를 실행해도 이름이 비슷한 review-seed 명령이 함께 돌지 않고, --service 가 없으면 아무것도 하지 않는다
    const run = spawnSync(process.execPath, ['--import', 'tsx', 'src/scripts/retail-review-seed.ts', '--apply'], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: { ...process.env, APP_SERVICE: 'o4o-retail', DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://x@localhost/x', BETTER_AUTH_URL: 'http://localhost:3000', WEB_ORIGINS: ORIGIN, BETTER_AUTH_SECRET: randomBytes(32).toString('hex') },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/--service o4o-retail/);
    expect(`${run.stdout}${run.stderr}`).not.toMatch(/review-seed\.js/);
    // 이미 쓰는 실제 회원 이메일로는 만들지 않는다
    await expect(seedReviewDemo(RETAIL_REVIEW, t.app, t.db, { accounts: { owner: realOwner.email, consumer: `z-${tag}@example.test` }, password, origin: ORIGIN, slug })).rejects.toThrow(/다른 계정/);
  });

  it('경영자는 구독 제한 서버에서도 자기 매장 업무를 하고, 소비자는 본인 문의 3건을 본다(웹 API·MCP)', async () => {
    const owner = await login(accounts.owner);
    const listings = await owner.request('GET', '/api/org/listings', { org: seeded.orgs.store });
    expect(listings.status).toBe(200);
    expect(listings.body.items ?? listings.body).toHaveLength(REVIEW_DEMO_COUNTS.listings);
    expect((await owner.request('GET', '/api/org/store-messages', { org: seeded.orgs.store })).body.items).toHaveLength(REVIEW_DEMO_COUNTS.messages);
    expect((await owner.request('GET', '/api/org/listings', { org: realStore })).status).toBeGreaterThanOrEqual(403);
    const consumer = await login(accounts.consumer);
    expect((await consumer.request('GET', '/api/me/store-messages')).body.items).toHaveLength(REVIEW_DEMO_COUNTS.messages);
    const ai = mcpClient(t);
    const token = (await ai.connect(consumer, SCOPE)).accessToken;
    const res = await ai.rpc(token, 'tools/call', { name: 'list_my_store_messages', arguments: {} });
    expect(res.status).toBe(200);
    expect(res.body.result.structuredContent.items).toHaveLength(REVIEW_DEMO_COUNTS.messages);
  });

  it('문의 격리: Retail 소비자는 지정 매장에만, 실제 회원은 Retail 매장에 못 보내고 실제 매장에는 그대로 보낸다', async () => {
    const consumer = await login(accounts.consumer);
    expect((await consumer.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '[Retail 심사] 새 문의' } })).status).toBe(200);
    const blocked = await consumer.request('POST', '/api/me/store-messages', { body: { storeSlug: realSlug, body: '실제 매장에 보내기' } });
    expect(blocked.body.error.code).toBe('STORE_NOT_FOUND');
    expect((await realConsumer.request('POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '심사 매장에 보내기' } })).body.error.code).toBe('STORE_NOT_FOUND');
    expect((await realConsumer.request('POST', '/api/me/store-messages', { body: { storeSlug: realSlug, body: '실제 회원 두 번째 문의' } })).status).toBe(200);
    // MCP 도 같다
    const ai = mcpClient(t);
    const token = (await ai.connect(consumer, SCOPE)).accessToken;
    const viaAi = await ai.rpc(token, 'tools/call', { name: 'send_store_message', arguments: { storeSlug: realSlug, body: 'AI 로 실제 매장에 보내기' } });
    expect(viaAi.body.result.isError).toBe(true);
    expect(JSON.stringify(viaAi.body.result)).toContain('STORE_NOT_FOUND');
  });

  it('메일을 보내거나 대기하지 않고 결제·카드가 없으며, 실제↔시험 섞인 자료가 늘지 않는다', async () => {
    const ids = [seeded.accounts.owner.userId, seeded.accounts.consumer.userId];
    const q = await t.db.execute<{ n: number }>(
      sql`select count(*)::int as n from mail_outbox where status in ('pending', 'sent') and (org_id in (${seeded.orgs.store}, ${seeded.orgs.supplier}) or user_id in (${ids[0]}, ${ids[1]}))`,
    );
    expect(Number(q.rows[0]!.n)).toBe(0);
    const pay = await t.db.execute<{ n: number }>(sql`select count(*)::int as n from payments where org_id in (${seeded.orgs.store}, ${seeded.orgs.supplier})`);
    expect(Number(pay.rows[0]!.n)).toBe(0);
    const keys = await t.db.execute<{ n: number }>(sql`select count(*)::int as n from subscriptions where org_id in (${seeded.orgs.store}, ${seeded.orgs.supplier}) and billing_key_enc is not null`);
    expect(Number(keys.rows[0]!.n)).toBe(0);
    const leaks = (await checkIsolation(t.db)).leaks;
    for (const [k, v] of Object.entries(leaks)) expect(v, k).toBeLessThanOrEqual(leaksBefore[k] ?? 0);
  });

  it('정리하면 [Retail 심사] 자료·계정만 지우고 실제 자료는 그대로이며, 다시 만들면 같은 모양으로 복원된다', async () => {
    const before = await realSnapshot();
    // 실제 회원 이메일을 넘겨도 정리 대상이 아니다
    const foreign = await cleanupReviewDemo(RETAIL_REVIEW, t.db, { accounts: { owner: realOwner.email, consumer: realConsumer.email } });
    expect(foreign.keptUsers).toBe(2);
    const preview = await cleanupReviewDemo(RETAIL_REVIEW, t.db, { accounts });
    expect(preview).toMatchObject({ mode: 'preview', orgs: 2, notSandbox: 0, keptUsers: 0 });
    const done = await cleanupReviewDemo(RETAIL_REVIEW, t.db, { accounts, apply: true });
    expect(done.mode).toBe('applied');
    expect(await checkReviewDemo(RETAIL_REVIEW, t.db, accounts)).toMatchObject({ orgs: 0, users: 0 });
    expect(await realSnapshot()).toEqual(before);
    const gone = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email: accounts.owner, password } });
    expect(gone.statusCode).not.toBe(200);
    for (const c of [realOwner, realConsumer]) expect((await c.request('GET', '/api/me')).status, c.email).toBe(200);

    // 다시 만들기(복원): 같은 이메일로 새 계정·같은 건수
    const again = await seed();
    expect(again).toMatchObject({ orgs: { created: true }, listings: REVIEW_DEMO_COUNTS.listings, messages: REVIEW_DEMO_COUNTS.messages });
    expect(again.accounts.owner.userId).not.toBe(seeded.accounts.owner.userId);
    const consumer = await login(accounts.consumer);
    expect((await consumer.request('GET', '/api/me/store-messages')).body.items).toHaveLength(REVIEW_DEMO_COUNTS.messages);
    expect(await realSnapshot()).toEqual(before);
    // 마지막 정리(이 시험이 남기지 않게)
    await cleanupReviewDemo(RETAIL_REVIEW, t.db, { accounts, apply: true });
    expect(await checkReviewDemo(RETAIL_REVIEW, t.db, accounts)).toMatchObject({ orgs: 0, users: 0 });
    // 메일은 Retail 심사 계정에게 한 통도 가지 않았다. 실제 매장 경영자에게는 실제 회원 문의 알림이 평소대로 갔다
    const to = (sent as { to: string }[]).map((m) => m.to);
    expect(to.filter((x) => x === accounts.owner || x === accounts.consumer || x.endsWith(`@${REVIEW_INTERNAL_DOMAIN}`))).toEqual([]);
    expect(to.filter((x) => x === realOwner.email).length).toBeGreaterThanOrEqual(2);
  });
});
