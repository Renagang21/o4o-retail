import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { seedReviewEnvironment, type ReviewSeedResult } from '../src/scripts/review-seed.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * PlayMCP 주소(/mcp/play)의 서버 처리 시간을 공통 17개 도구 전부(공개·조회·작성)로 잰다.
 * - 네트워크 없이 서버 안에서 잰 값(Server-Timing app)이라, 바깥에서 잰 응답 시간에서 이 값을 빼면 네트워크 몫이다.
 * - 첫 호출(그 도구가 처음 불릴 때)과 이어지는 호출을 나눈다.
 * - CI 에서는 머리글이 붙는지와 터무니없이 느린 도구가 없는지(p99 3초)만 본다. 기록은 MCP_TIMING_REPORT=<파일> 로 남긴다.
 *   예: MCP_TIMING_RUNS=50 MCP_TIMING_REPORT=/tmp/mcp-timing.md npx vitest run test/mcp-timing.test.ts
 */
const RUNS = Number(process.env.MCP_TIMING_RUNS ?? 8);
const PLAY_CALLBACK = 'https://playmcp.kakao.com/api/v1/applied-mcps/timing/authorize/oauth:callback';
const SCOPE = ['openid', 'profile', ...MCP_SCOPES.filter((s) => s !== 'pc:use')].join(' ');
const ORIGIN = 'http://localhost:5173';

type App = Awaited<ReturnType<typeof createTestApp>>;
let t: App;
let seeded: ReviewSeedResult;
let bootMs = 0;
const tokens: Record<string, string> = {};
const reviewerEmail = `timing-${randomUUID().slice(0, 8)}@example.test`;
const password = randomBytes(18).toString('base64url');

/** 심어 둔 심사 계정으로 로그인한 Client(OAuth 동의 흐름용) */
async function signIn(email: string, pw: string): Promise<Client> {
  const res = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password: pw } });
  expect(res.statusCode).toBe(200);
  const set = res.headers['set-cookie'];
  const cookies = (Array.isArray(set) ? set : [set ?? '']).map((c) => c.split(';')[0]).join('; ');
  return { userId: '', email, cookies, request: async () => ({ status: 0, body: null }) };
}

interface Sample { serverMs: number; wallMs: number; up: number; ok: boolean }
async function call(who: string | null, method: string, params: object): Promise<Sample & { body: any }> {
  const started = performance.now();
  const res = await t.app.inject({
    method: 'POST', url: '/mcp/play',
    headers: { ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}), 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    payload: { jsonrpc: '2.0', id: 1, method, params },
  });
  const wallMs = performance.now() - started;
  const timing = String(res.headers['server-timing'] ?? '');
  const serverMs = Number(/app;dur=([\d.]+)/.exec(timing)?.[1] ?? NaN);
  const up = Number(/up;dur=(\d+)/.exec(timing)?.[1] ?? NaN);
  const body = res.body ? JSON.parse(res.body) : null;
  return { serverMs, wallMs, up, ok: res.statusCode === 200 && !body?.error && !body?.result?.isError, body };
}

const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)]!;
function stats(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  return { avg: s.reduce((a, b) => a + b, 0) / s.length, p95: pct(s, 0.95), p99: pct(s, 0.99), max: s[s.length - 1]! };
}

interface Case { name: string; group: '공개' | '조회' | '작성'; who: string | null; args: () => object }
const results: { c: Case; first: Sample; rest: Sample[] }[] = [];

beforeAll(async () => {
  const bootStarted = performance.now();
  // 운영과 같이 요청 제한을 켠다(호출마다 DB 계수가 들어간다). 시험 호출 수만큼 한도만 넉넉히
  t = await createTestApp({ env: { MCP_TOOLSET: 'common', RATE_LIMITS: 'on', RATE_LIMIT_OVERRIDES: 'mcp-connection=100000,mcp-user=100000,mcp-unauth=100000,oauth-register=100000/3600' } });
  bootMs = performance.now() - bootStarted;
  seeded = await seedReviewEnvironment(t.app, t.db, { reviewerEmail, reviewerPassword: password, origin: ORIGIN, internalDomain: 'example.test' });
  // 공개 매장(홈페이지 켬)과 소비자: 공개 도구·문의 도구용
  const admin = await signUp(t, 'tm-admin');
  await makeAdmin(t, admin);
  const pubOwner = await signUp(t, 'tm-owner');
  const consumer = await signUp(t, 'tm-consumer');
  const pubStore = await activeOrg(admin, pubOwner, 'store', '응답시간 시험 매장');
  expect((await pubOwner.request('POST', '/api/org/site', { org: pubStore, body: { slug: 'timing-store', title: '응답시간 시험 매장', enabled: true } })).status).toBe(200);
  const play = mcpClient(t, PLAY_CALLBACK);
  tokens.reviewer = (await play.connect(await signIn(reviewerEmail, password), SCOPE)).accessToken;
  tokens.pubOwner = (await play.connect(pubOwner, SCOPE)).accessToken;
  tokens.consumer = (await play.connect(consumer, SCOPE)).accessToken;
  Object.assign(ids, { pubStore, consumerId: consumer.userId });
});
afterAll(async () => {
  // 요청 제한 계수는 DB 에 남아 같은 주소(127.0.0.1)를 쓰는 다음 시험 파일의 로그인을 막을 수 있어 지운다
  await t.db.execute(sql`delete from request_limits`);
  await t.app.close();
});

const ids: { consumerId?: string; pubStore?: string; listingId?: string; productIds?: string[]; messageId?: string } = {};
const store = () => seeded.orgs.store;

describe('PlayMCP 서버 처리 시간(17개 도구)', () => {
  it('모든 MCP 응답에 Server-Timing(app·up)이 붙는다', async () => {
    const r = await call(null, 'tools/list', {});
    expect(r.ok).toBe(true);
    expect(r.serverMs).toBeGreaterThan(0);
    expect(r.up).toBeGreaterThan(0);
    // 401(로그인 필요)에도 붙는다
    const anon = await call(null, 'tools/call', { name: 'workspace', arguments: {} });
    expect(anon.serverMs).toBeGreaterThan(0);
  });

  it('공개·조회·작성 도구를 여러 번 불러 처리 시간을 잰다', async () => {
    // 호출에 쓸 값: 매장 취급상품·공통 상품·고객 문의
    const listings = (await call('reviewer', 'tools/call', { name: 'list_listings', arguments: { orgId: store() } })).body.result.structuredContent;
    const rows = (listings.items ?? listings) as { id: string; product: { id: string; name: string } }[];
    ids.listingId = rows[0]!.id;
    const found = (await call('reviewer', 'tools/call', { name: 'search_products', arguments: { orgId: store(), query: '[심사용]' } })).body.result.structuredContent;
    ids.productIds = ((found.items ?? found.products ?? []) as { id: string }[]).map((p) => p.id).slice(0, 2);
    expect(ids.productIds.length).toBeGreaterThan(0);
    const rice = rows.find((l) => l.product.name.includes('쌀과자'))!;
    expect((await call('consumer', 'tools/call', { name: 'send_store_message', arguments: { storeSlug: 'timing-store', body: '보리차 있나요?' } })).ok).toBe(true);
    const open = (await call('pubOwner', 'tools/call', { name: 'list_customer_messages', arguments: { orgId: ids.pubStore } })).body.result.structuredContent;
    ids.messageId = (open.items as { id: string }[])[0]!.id;
    const document = {
      sellerName: '응답시간 유통', issuedOn: '2026-12-01',
      rows: [{ id: 'r1', productName: '보리차 티백', quantity: '2', unit: '박스', unitPrice: '5000', amount: '10000' }],
      statedLineTotal: null, unresolved: ['statedLineTotal'],
    };

    const cases: Case[] = [
      { name: 'tools/list', group: '공개', who: null, args: () => ({}) },
      { name: 'find_stores', group: '공개', who: null, args: () => ({ query: '응답시간' }) },
      { name: 'get_store_homepage', group: '공개', who: null, args: () => ({ slug: 'timing-store' }) },
      { name: 'search_public_products', group: '공개', who: null, args: () => ({ slug: 'timing-store', query: '보리차' }) },
      { name: 'workspace', group: '조회', who: 'reviewer', args: () => ({}) },
      { name: 'get_today_tasks', group: '조회', who: 'reviewer', args: () => ({ orgId: store() }) },
      { name: 'search_products', group: '조회', who: 'reviewer', args: () => ({ orgId: store(), query: '보리차' }) },
      { name: 'list_listings', group: '조회', who: 'reviewer', args: () => ({ orgId: store() }) },
      { name: 'list_orders', group: '조회', who: 'reviewer', args: () => ({ orgId: store() }) },
      { name: 'list_customer_messages', group: '조회', who: 'pubOwner', args: () => ({ orgId: ids.pubStore }) },
      { name: 'list_my_store_messages', group: '조회', who: 'consumer', args: () => ({}) },
      { name: 'update_listing_price', group: '작성', who: 'reviewer', args: () => ({ orgId: store(), listingId: ids.listingId, priceWon: 7000 }) },
      { name: 'add_listings', group: '작성', who: 'reviewer', args: () => ({ orgId: store(), items: ids.productIds!.map((productId) => ({ productId })) }) },
      { name: 'create_order_draft', group: '작성', who: 'reviewer', args: () => ({ orgId: store(), requestId: randomUUID(), supplierOrgId: seeded.orgs.supplier, items: [{ productId: rice.product.id, quantity: 3 }] }) },
      { name: 'prepare_trade_document', group: '작성', who: 'reviewer', args: () => ({ orgId: store(), requestId: randomUUID(), document }) },
      { name: 'save_content_draft', group: '작성', who: 'reviewer', args: () => ({ orgId: store(), requestId: randomUUID(), title: '진열 안내', body: '<p>따뜻한 음료 옆에 있어요.</p>' }) },
      { name: 'send_store_message', group: '작성', who: 'consumer', args: () => ({ storeSlug: 'timing-store', body: '내일 들를게요. 보리차 남아 있나요?' }) },
      { name: 'reply_customer_message', group: '작성', who: 'pubOwner', args: () => ({ orgId: ids.pubStore, messageId: ids.messageId, reply: '네, 준비해 둘게요.' }) },
    ];
    for (const c of cases) {
      const run = () => (c.name === 'tools/list' ? call(c.who, 'tools/list', {}) : call(c.who, 'tools/call', { name: c.name, arguments: c.args() }));
      const first = await run();
      expect(first.ok, `${c.name}: ${JSON.stringify(first.body).slice(0, 300)}`).toBe(true);
      const rest: Sample[] = [];
      for (let i = 0; i < RUNS; i++) {
        rest.push(await run());
        // 문의 보내기는 회원당 1시간 한도가 있어, 잰 뒤 보낸 시각을 한 시간 전으로 옮겨 반복한다(재는 시간에는 들어가지 않음)
        if (c.name === 'send_store_message') await t.db.execute(sql`update store_message_entries set created_at = now() - interval '2 hours' where author_user_id = ${ids.consumerId}`);
      }
      expect(rest.every((r) => r.ok), c.name).toBe(true);
      results.push({ c, first, rest });
    }
    // 17개 도구 + 목록
    expect(new Set(results.map((r) => r.c.name)).size).toBe(18);
    for (const r of results) expect(stats(r.rest.map((x) => x.serverMs)).p99, r.c.name).toBeLessThan(3000);

    if (process.env.MCP_TIMING_REPORT) {
      const f = (n: number) => n.toFixed(1);
      const lines = [
        `서버 처리 시간(Server-Timing app, ms, 요청 제한 켬) — 도구마다 첫 호출 1회 + 이어서 ${RUNS}회. 앱 준비 ${Math.round(bootMs)}ms`,
        '',
        '| 도구 | 구분 | 첫 호출 | 평균 | p95 | p99 | 최대 |',
        '| --- | --- | --- | --- | --- | --- | --- |',
        ...results.map(({ c, first, rest }) => {
          const s = stats(rest.map((x) => x.serverMs));
          return `| \`${c.name}\` | ${c.group} | ${f(first.serverMs)} | ${f(s.avg)} | ${f(s.p95)} | ${f(s.p99)} | ${f(s.max)} |`;
        }),
      ];
      const all = stats(results.flatMap((r) => r.rest.map((x) => x.serverMs)));
      lines.push('', `전체(이어진 호출 ${results.length * RUNS}회): 평균 ${f(all.avg)} · p95 ${f(all.p95)} · p99 ${f(all.p99)} · 최대 ${f(all.max)}`);
      writeFileSync(process.env.MCP_TIMING_REPORT, lines.join('\n') + '\n');
    }
  }, 300_000);
});
