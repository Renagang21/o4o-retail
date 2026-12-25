import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
/**
 * 공용 Demo 가상 PC 체험 자료·시나리오(o4o-management #45 8050460257 B안, 개발 2팀).
 * 고정 성공 문구가 아니라 자료 값(품목·수량·단가)과 결과가 맞는지 본다. 가상 처리기(세 도구)는 개발 1팀 pc-virtual.ts.
 * 격리 시험 DB·retailtok 시범 시드·합성 계정만 쓴다. 값은 모두 가상.
 */
import { DEMO_PC, DEMO_PC_EXAMPLES, DEMO_PC_EXPECTED, DEMO_PC_NOTICE, DEMO_PC_PRICES } from '../src/demo-pc-data.js';
import { cleanupDemoAdded } from '../src/demo-data.js';
import { configureDemo, designateDemo } from '../src/demo.js';
import { importRequests, pcJobs } from '../src/db/schema/index.js';
import { aiResult, maskPii } from '../src/mcp/tools/pc-common.js';
import { DEMO_PRODUCTS, seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { createTestApp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

const [orders, prices] = [DEMO_PC.files.find((f) => f.name === '입고예정표_체험.csv')!, DEMO_PC.files.find((f) => f.name === '거래처단가_체험.csv')!];
const folder = DEMO_PC.device.folders[0]!;
const col = (header: string[], name: string) => header.indexOf(name);

describe('자료 값(서버 없이)', () => {
  it('입고예정표 품목·수량·합계가 예상값과 같고, 취급 여부가 시범매장 상품과 맞는다', () => {
    const [n, q] = [col(orders.header, '상품명'), col(orders.header, '수량')];
    expect(orders.rows.map((r) => ({ name: r[n], quantity: Number(r[q]) }))).toEqual(DEMO_PC_EXPECTED.map(({ name, quantity }) => ({ name, quantity })));
    expect(orders.rows.reduce((s, r) => s + Number(r[q]), 0)).toBe(102);
    const store = new Set<string>(DEMO_PRODUCTS.map((p) => p.name));
    for (const p of DEMO_PC_EXPECTED) expect(store.has(p.name), p.name).toBe(p.inStore);
  });

  it('거래처 단가표가 시범 공급자 공급가와 같다', () => {
    const supply = new Map<string, number>(DEMO_PRODUCTS.map((p) => [p.name, p.supplyPriceWon]));
    expect(prices.rows.map(([name, won]) => [name, Number(won)])).toEqual(DEMO_PC_PRICES.map((p) => [p.name, p.supplyPriceWon]));
    for (const p of DEMO_PC_PRICES) expect(supply.get(p.name), p.name).toBe(p.supplyPriceWon);
  });

  it('가상임을 드러내고, 파일은 연결 프로그램이 읽는 형식뿐이며, 개인정보 모양이 없다(가상 결과는 aiResult 를 거치지 않음)', () => {
    expect(DEMO_PC.device.platform).toBe('virtual');
    expect(DEMO_PC.device.name).toContain('가상');
    expect(DEMO_PC_NOTICE).toMatch(/실제 PC에 연결되지 않/);
    for (const f of DEMO_PC.files) {
      expect(f.name).toMatch(/\.(xlsx|csv|txt)$/);
      expect(DEMO_PC.device.folders).toContain(f.folder);
      for (const v of [...f.header, ...f.rows.flat()]) expect(maskPii(String(v)), String(v)).toBe(String(v));
    }
    expect(DEMO_PC_EXAMPLES.join(' ')).toContain(orders.name);
  });
});

describe('실제 연결 프로그램과 같은 자료(기존 합성 CSV 시험 재사용)', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'demo-pc-'));
    const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    for (const f of DEMO_PC.files) await writeFile(join(dir, f.name), `\uFEFF${[f.header, ...f.rows].map((r) => r.map(cell).join(',')).join('\n')}\n`);
  });
  afterAll(async () => rm(dir, { recursive: true, force: true }));

  it('같은 표를 CSV 로 저장해 실제 연결 프로그램(agent.mjs)으로 읽으면 같은 머리글·행이 나온다', async () => {
    const agent = await import(/* @vite-ignore */ new URL('../../pc-agent/agent.mjs', import.meta.url).href);
    for (const f of DEMO_PC.files) {
      const real = aiResult('excel.read', await agent.runTask({ folders: { [folder]: dir } }, 'excel.read', { folder, file: f.name })) as { header: string[]; rows: string[][]; totalRows: number };
      expect(real.header).toEqual(f.header);
      expect(real.rows).toEqual(f.rows.map((r) => r.map(String))); // 실제 CSV 는 칸이 글자. 값은 같다
      expect(real.totalRows).toBe(f.rows.length);
    }
  });
});

describe('세 도구 종단(개발 1팀 가상 처리기 결합): 값 대조·공유 계정·정리', () => {
  const ORIGIN = 'http://localhost:5173';
  const CALLBACK = 'https://playmcp.kakao.com/api/v1/applied-mcps/demo-pc2/authorize/oauth:callback';
  const SCOPE = ['openid', 'profile', 'email', 'offline_access', ...MCP_SCOPES].join(' ');
  const password = randomBytes(18).toString('base64url');
  const tag = randomUUID().slice(0, 6);
  const accounts = { owner: `pc2-owner-${tag}@example.test`, consumer: `pc2-consumer-${tag}@example.test` };
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let seeded: Awaited<ReturnType<typeof seedRetailtokDemo>>;
  const tokens: Record<'a' | 'b', string> = { a: '', b: '' };

  async function connect() {
    const login = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email: accounts.owner, password } });
    expect(login.statusCode).toBe(200);
    const cookies = ([] as string[]).concat(login.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
    const c = mcpClient(t, CALLBACK);
    const reg = await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/register', payload: { client_name: 'Demo pc data', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'client_secret_post', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] } });
    const { client_id: clientId, client_secret: clientSecret } = JSON.parse(reg.body) as { client_id: string; client_secret: string };
    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, scope: SCOPE, state: 'st', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${query}`, headers: { cookie: cookies } });
    const back = await c.consent({ cookies } as Client, new URL(String(authz.headers.location)), true);
    const tok = await c.token({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: CALLBACK, client_id: clientId, client_secret: clientSecret, code_verifier: verifier });
    return tok.body.access_token as string;
  }
  async function call(who: 'a' | 'b', name: string, args: object = {}) {
    const res = await t.app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${tokens[who]}`, accept: 'application/json, text/event-stream', 'content-type': 'application/json' }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } });
    const r = JSON.parse(res.body).result as { isError?: boolean; structuredContent?: any };
    return { ok: !r.isError, data: r.structuredContent ?? {}, code: r.structuredContent?.error?.code as string | undefined };
  }

  beforeAll(async () => {
    t = await createTestApp({ env: { APP_SERVICE: 'retailtok', MCP_TOOLSET: 'unified', DEMO_PROTECT: 'on' } });
    configureDemo({ on: true, mailAllow: [] });
    seeded = await seedRetailtokDemo(t.app, t.db, { accounts, password, origin: ORIGIN, slug: `retailtok-demo-pc2-${tag}` });
    await designateDemo(t.db, { userEmails: [accounts.owner, accounts.consumer], orgIds: [seeded.orgs.store, seeded.orgs.supplier], on: true, apply: true });
    // 같은 공용 경영자 계정을 두 체험자가 각자 AI 에 연결한 상황
    tokens.a = await connect();
    tokens.b = await connect();
  }, 120_000);
  afterAll(async () => {
    // 시범 공급자는 다른 시험 파일의 시드가 이름으로 다시 쓰므로 지정을 풀어 둔다(개발 1팀 시험과 같게)
    if (seeded) await designateDemo(t.db, { userEmails: [accounts.owner, accounts.consumer], orgIds: [seeded.orgs.store, seeded.orgs.supplier], on: false, apply: true });
    configureDemo({ on: false, mailAllow: [] });
    await t?.app.close();
  });

  it('업무 예시 순서대로: 연결 확인 → 파일 목록 → 입고예정표 읽기 → 취급상품에 없는 품목, 값이 자료와 같다', async () => {
    const orgId = seeded.orgs.store;
    const baseUntil = new Date();
    await new Promise((r) => setTimeout(r, 20));
    const conn = await call('a', 'get_pc_connection', { orgId });
    expect(conn.data).toMatchObject({ virtual: true, designated: { platform: 'virtual', folders: DEMO_PC.device.folders } });
    expect(conn.data.notice).toBe(DEMO_PC_NOTICE);

    const list = await call('a', 'request_pc_task', { orgId, requestId: randomUUID(), kind: 'files.list', folder });
    expect(list.data.result.files.map((f: { name: string }) => f.name).sort()).toEqual(DEMO_PC.files.map((f) => f.name).sort());

    const read = await call('a', 'request_pc_task', { orgId, requestId: randomUUID(), kind: 'excel.read', folder, file: orders.name });
    expect(read.data).toMatchObject({ virtual: true, status: 'completed' });
    const { header, rows } = read.data.result as { header: string[]; rows: (string | number)[][] };
    const got = rows.map((r) => ({ name: String(r[col(header, '상품명')]), quantity: Number(r[col(header, '수량')]) }));
    expect(got).toEqual(DEMO_PC_EXPECTED.map(({ name, quantity }) => ({ name, quantity })));
    // 시범매장 취급상품(같은 공용 계정의 list_listings)과 비교한 결과
    const listings = await call('a', 'list_listings', { orgId });
    const listed = new Set<string>(JSON.stringify(listings.data).match(/"name":"([^"]+)"/g)!.map((m) => m.slice(8, -1)));
    expect(got.filter((g) => !listed.has(g.name)).map((g) => g.name)).toEqual(DEMO_PC_EXPECTED.filter((p) => !p.inStore).map((p) => p.name));

    // 공유 계정의 두 체험자: 결과는 요청 ID 로만 갈리고 서로 섞이지 않는다
    const a = await call('a', 'request_pc_task', { orgId, requestId: randomUUID(), kind: 'excel.read', folder, file: orders.name, maxRows: 2 });
    const b = await call('b', 'request_pc_task', { orgId, requestId: randomUUID(), kind: 'excel.read', folder, file: prices.name });
    expect(a.data.id).not.toBe(b.data.id);
    for (const who of ['a', 'b'] as const) {
      expect((await call(who, 'get_pc_task', { orgId, id: a.data.id })).data.result).toMatchObject({ file: orders.name, rows: orders.rows.slice(0, 2), totalRows: orders.rows.length, truncated: true });
      expect((await call(who, 'get_pc_task', { orgId, id: b.data.id })).data.result).toMatchObject({ file: prices.name, rows: prices.rows, truncated: false });
    }
    // 실제 PC 작업은 하나도 생기지 않는다
    expect((await t.db.select({ n: sql<number>`count(*)::int` }).from(pcJobs).where(eq(pcJobs.orgId, orgId)))[0]!.n).toBe(0);

    // 정리: 체험 결과(가상 PC)만 지워지고 다시 조회하면 찾지 못함
    const count = async () => (await t.db.select({ n: sql<number>`count(*)::int` }).from(importRequests).where(eq(importRequests.orgId, orgId)))[0]!.n;
    const before = await count(); // 시드가 남긴 일반 요청 기록 + 가상 결과 4건
    const plan = await cleanupDemoAdded(t.db, { storeOrgId: orgId, baseUntil });
    expect(plan.pcResults).toBe(4);
    await cleanupDemoAdded(t.db, { storeOrgId: orgId, baseUntil }, { apply: true });
    expect(await count()).toBe(before - 4); // 가상 PC 결과만 지워지고 일반 요청 기록은 남는다
    expect((await call('a', 'get_pc_task', { orgId, id: a.data.id })).code).toBe('NOT_FOUND');
  });
});
