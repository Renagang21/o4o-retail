import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { eq, sql } from 'drizzle-orm';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
/**
 * 공용 Demo 가상 PC 체험 자료(o4o-management #45 8050460257 B안, 개발 2팀) 회귀 시험.
 * 고정 성공 문구가 아니라 자료 값(품목·수량·단가)과 결과가 맞는지, 실제 연결 프로그램이 같은 CSV 를 읽었을 때와 같은 모양인지 본다.
 * 앞 묶음은 실제 PC·서버·DB 없이, 마지막 묶음은 격리 시험 DB 에서 개발 1팀 가상 처리기와 결합해 돈다. 값은 모두 가상.
 */
import {
  DEMO_PC,
  DEMO_PC_EXAMPLES,
  DEMO_PC_EXPECTED,
  DEMO_PC_FOLDER,
  DEMO_PC_NOTICE,
  DEMO_PC_PRICES,
  demoPcCsv,
  demoPcResult,
} from '../src/demo-pc-data.js';
import { AI_PC_TASKS, aiResult } from '../src/mcp/tools/pc-common.js';
import { DEMO_PRODUCTS, seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { cleanupDemoAdded } from '../src/demo-data.js';
import { configureDemo, designateDemo } from '../src/demo.js';
import { importRequests, pcJobs } from '../src/db/schema/index.js';
import { createTestApp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

const NOW = new Date('2026-12-25T03:00:00Z');
type Read = { file: string; header: string[]; rows: string[][]; totalRows: number; truncated: boolean; personalInfoMasked?: boolean };

describe('가상 PC 표시·안내', () => {
  it('이름·표시·안내 모두 실제 PC 가 아님을 드러내고, 폴더는 하나뿐이다', () => {
    expect(DEMO_PC.virtual).toBe(true);
    expect(DEMO_PC.name).toContain('실제 PC 아님');
    expect(DEMO_PC.folders).toEqual([DEMO_PC_FOLDER]);
    expect(DEMO_PC_NOTICE).toMatch(/가상/);
    expect(DEMO_PC_NOTICE).toMatch(/실제 매장 PC 에 연결하지 않/);
    // 업무 예시는 지원하는 두 업무(목록·읽기)와 비교만 다룬다
    expect(DEMO_PC_EXAMPLES).toHaveLength(3);
    expect(DEMO_PC_EXAMPLES.join(' ')).toContain('입고예정.csv');
  });
});

describe('자료 값 대조', () => {
  it('입고예정표 품목·수량이 예상값과 같고, 취급 여부가 시범매장 상품과 맞는다', () => {
    const r = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '입고예정.csv' }, NOW) as unknown as Read;
    const nameAt = r.header.indexOf('상품명');
    const qtyAt = r.header.indexOf('수량');
    expect(nameAt).toBeGreaterThanOrEqual(0);
    expect(r.rows.map((row) => ({ name: row[nameAt], quantity: Number(row[qtyAt]) }))).toEqual(DEMO_PC_EXPECTED.map(({ name, quantity }) => ({ name, quantity })));
    expect(r.totalRows).toBe(DEMO_PC_EXPECTED.length);
    const store = new Set<string>(DEMO_PRODUCTS.map((p) => p.name));
    for (const p of DEMO_PC_EXPECTED) expect(store.has(p.name), p.name).toBe(p.inStore);
    // 합계: 체험 질문 "모두 몇 개 들어오나" 의 답
    expect(r.rows.reduce((s, row) => s + Number(row[qtyAt]), 0)).toBe(102);
  });

  it('거래처 단가표가 시범 공급자 공급가와 같다', () => {
    const r = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '거래처단가.csv' }, NOW) as unknown as Read;
    const supply = new Map<string, number>(DEMO_PRODUCTS.map((p) => [p.name, p.supplyPriceWon]));
    expect(r.rows.map(([n, w]) => [n, Number(w)])).toEqual(DEMO_PC_PRICES.map((p) => [p.name, p.supplyPriceWon]));
    for (const p of DEMO_PC_PRICES) expect(supply.get(p.name), p.name).toBe(p.supplyPriceWon);
  });

  it('요청마다 그 요청의 파일·행 수대로 답한다(공유 계정에서 다른 요청 결과와 섞이지 않음)', () => {
    const a = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '입고예정.csv', maxRows: 2 }, NOW) as unknown as Read;
    const b = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '거래처단가.csv' }, NOW) as unknown as Read;
    const c = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '입고예정.csv', maxRows: 2 }, NOW) as unknown as Read;
    expect(a).toMatchObject({ file: '입고예정.csv', totalRows: 5, truncated: true });
    expect(a.rows).toHaveLength(2);
    expect(b).toMatchObject({ file: '거래처단가.csv', truncated: false });
    expect(c).toEqual(a); // 같은 요청은 같은 결과
    a.rows[0]![1] = '바뀜'; // 받은 쪽이 고쳐도 다음 결과는 그대로
    expect((demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '입고예정.csv', maxRows: 2 }, NOW) as unknown as Read).rows[0]![1]).toBe('보리차 1L');
  });

  it('파일 목록: 두 파일, 형식 거르기, 최근 수정 순', () => {
    const all = demoPcResult('files.list', { folder: DEMO_PC_FOLDER }, NOW) as { files: { name: string; modifiedAt: string }[]; total: number };
    expect(all.files.map((f) => f.name)).toEqual(['입고예정.csv', '거래처단가.csv']);
    expect(all.total).toBe(2);
    expect(all.files[0]!.modifiedAt > all.files[1]!.modifiedAt).toBe(true);
    expect((demoPcResult('files.list', { folder: DEMO_PC_FOLDER, extension: 'xlsx' }, NOW) as { files: unknown[] }).files).toEqual([]);
  });
});

describe('외부 AI 결과 계층(aiResult) 그대로', () => {
  it('연락처는 가리고, 행 수 제한·가림 표시가 붙는다', () => {
    const raw = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '입고예정.csv' }, NOW);
    const ai = aiResult('excel.read', raw as Record<string, unknown>) as unknown as Read;
    const phoneAt = ai.header.indexOf('담당 연락처');
    expect(ai.rows.every((row) => row[phoneAt] === '[가림]')).toBe(true);
    expect(ai.personalInfoMasked).toBe(true);
    expect(JSON.stringify(ai)).not.toMatch(/010-0000/);
    const list = aiResult('files.list', demoPcResult('files.list', { folder: DEMO_PC_FOLDER }, NOW) as Record<string, unknown>);
    expect(list).toMatchObject({ folder: DEMO_PC_FOLDER, total: 2, onlySpreadsheets: true });
  });
});

describe('지원 범위 밖은 오류 모양(실제 실행으로 넘기지 않게)', () => {
  it('목록·읽기 밖의 업무, 다른 폴더, 없는 파일', () => {
    for (const kind of AI_PC_TASKS.filter((k) => k !== 'files.list' && k !== 'excel.read')) {
      expect(demoPcResult(kind, { folder: DEMO_PC_FOLDER })).toMatchObject({ error: { code: 'DEMO_PC_UNSUPPORTED' } });
    }
    expect(demoPcResult('system.info', {})).toMatchObject({ error: { code: 'DEMO_PC_UNSUPPORTED' } });
    expect(demoPcResult('files.list', { folder: '바탕화면' })).toMatchObject({ error: { code: 'PC_FOLDER_UNKNOWN' } });
    expect(demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '../비밀.csv' })).toMatchObject({ error: { code: 'PC_FILE_NOT_FOUND' } });
    expect(demoPcResult('excel.read', { folder: DEMO_PC_FOLDER })).toMatchObject({ error: { code: 'PC_FILE_NOT_FOUND' } });
  });
});

describe('실제 연결 프로그램과 같은 모양(기존 합성 CSV 시험 재사용)', () => {
  let folder: string;
  let agent: { runTask: (config: unknown, kind: string, input: unknown) => Promise<Record<string, unknown>> };
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'demo-pc-'));
    agent = await import(/* @vite-ignore */ new URL('../../pc-agent/agent.mjs', import.meta.url).href);
    for (const file of ['입고예정.csv', '거래처단가.csv']) {
      await writeFile(join(folder, file), `\uFEFF${demoPcCsv(file, NOW)}\n`);
    }
    await utimes(join(folder, '거래처단가.csv'), new Date(NOW.getTime() - 26 * 3600_000), new Date(NOW.getTime() - 26 * 3600_000));
  });
  afterAll(async () => rm(folder, { recursive: true, force: true }));

  it('같은 CSV 를 실제 연결 프로그램으로 읽은 결과와 가상 결과가 외부 AI 에서 같게 보인다', async () => {
    const config = { folders: { [DEMO_PC_FOLDER]: folder } };
    for (const [file, maxRows] of [['입고예정.csv', 3], ['입고예정.csv', undefined], ['거래처단가.csv', undefined]] as const) {
      const input = { folder: DEMO_PC_FOLDER, file, ...(maxRows ? { maxRows } : {}) };
      const real = aiResult('excel.read', await agent.runTask(config, 'excel.read', input));
      const virtual = aiResult('excel.read', demoPcResult('excel.read', input, NOW) as Record<string, unknown>);
      expect(virtual, `${file} ${maxRows}`).toEqual(real);
    }
    const realList = aiResult('files.list', await agent.runTask(config, 'files.list', { folder: DEMO_PC_FOLDER })) as { files: { name: string }[]; total: number };
    const virtualList = aiResult('files.list', demoPcResult('files.list', { folder: DEMO_PC_FOLDER }, NOW) as Record<string, unknown>) as typeof realList;
    expect(virtualList.files.map((f) => f.name)).toEqual(realList.files.map((f) => f.name));
    expect(virtualList.total).toBe(realList.total);
  });
});

const folder = DEMO_PC_FOLDER;
const [ORDERS, PRICES] = ['입고예정.csv', '거래처단가.csv'];
const col = (header: string[], name: string) => header.indexOf(name);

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
    expect(conn.data).toMatchObject({ virtual: true, designated: { platform: 'virtual', folders: DEMO_PC.folders } });
    expect(conn.data.notice).toBe(DEMO_PC_NOTICE);

    const list = await call('a', 'request_pc_task', { orgId, requestId: randomUUID(), kind: 'files.list', folder });
    expect(list.data.result.files.map((f: { name: string }) => f.name).sort()).toEqual(['거래처단가.csv', '입고예정.csv']);

    const read = await call('a', 'request_pc_task', { orgId, requestId: randomUUID(), kind: 'excel.read', folder, file: ORDERS });
    expect(read.data).toMatchObject({ virtual: true, status: 'completed' });
    const { header, rows } = read.data.result as { header: string[]; rows: (string | number)[][] };
    const got = rows.map((r) => ({ name: String(r[col(header, '상품명')]), quantity: Number(r[col(header, '수량')]) }));
    expect(got).toEqual(DEMO_PC_EXPECTED.map(({ name, quantity }) => ({ name, quantity })));
    // 시범매장 취급상품(같은 공용 계정의 list_listings)과 비교한 결과
    const listings = await call('a', 'list_listings', { orgId });
    const listed = new Set<string>(JSON.stringify(listings.data).match(/"name":"([^"]+)"/g)!.map((m) => m.slice(8, -1)));
    expect(got.filter((g) => !listed.has(g.name)).map((g) => g.name)).toEqual(DEMO_PC_EXPECTED.filter((p) => !p.inStore).map((p) => p.name));

    // 공유 계정의 두 체험자: 결과는 요청 ID 로만 갈리고 서로 섞이지 않는다
    const a = await call('a', 'request_pc_task', { orgId, requestId: randomUUID(), kind: 'excel.read', folder, file: ORDERS, maxRows: 2 });
    const b = await call('b', 'request_pc_task', { orgId, requestId: randomUUID(), kind: 'excel.read', folder, file: PRICES });
    expect(a.data.id).not.toBe(b.data.id);
    for (const who of ['a', 'b'] as const) {
      const ga = (await call(who, 'get_pc_task', { orgId, id: a.data.id })).data.result;
      expect(ga.rows.map((r: string[]) => r[col(ga.header, '상품명')])).toEqual(DEMO_PC_EXPECTED.slice(0, 2).map((p) => p.name));
      expect(ga).toMatchObject({ file: ORDERS, totalRows: DEMO_PC_EXPECTED.length, truncated: true });
      expect((await call(who, 'get_pc_task', { orgId, id: b.data.id })).data.result).toMatchObject({ file: PRICES, totalRows: DEMO_PC_PRICES.length, truncated: false });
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
