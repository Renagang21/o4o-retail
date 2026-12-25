import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertDemoAllowed, configureDemo, demoVirtualMatch, designateDemo } from '../src/demo.js';
import { DEMO_PC, DEMO_PC_EXPECTED, DEMO_PC_FOLDER } from '../src/demo-pc-data.js';
import { memberships, pcDevices, pcJobs, pcProcedureRuns } from '../src/db/schema/index.js';
import { mcpToolCatalog } from '../src/mcp.js';
import { seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 공용 체험 가상 PC(o4o-management #45 8050460257 B안, 개발 1): 공통 20개의 PC 3개 도구.
 * 보호 ON·Demo 매장·Demo 계정이 모두 맞을 때만 가상 처리하고, 이름·입력·동의·권한 검사는 그대로, 실제 PC 자료는 만들지 않는다.
 * 격리 시험 DB·retailtok 시범 시드·합성 계정만 쓴다.
 */
const ORIGIN = 'http://localhost:5173';
const CALLBACK = 'https://playmcp.kakao.com/api/v1/applied-mcps/demo-pc/authorize/oauth:callback';
const FULL = ['openid', 'profile', 'email', 'offline_access', ...MCP_SCOPES].join(' ');
const NO_PC = ['openid', 'profile', 'email', 'offline_access', ...MCP_SCOPES.filter((s) => s !== 'pc:use')].join(' ');
const password = randomBytes(18).toString('base64url');
const tag = randomUUID().slice(0, 6);
const accounts = { owner: `vp-owner-${tag}@example.test`, consumer: `vp-consumer-${tag}@example.test` };
const slug = `retailtok-demo-vp-${tag}`;
let t: Awaited<ReturnType<typeof createTestApp>>;
let seeded: Awaited<ReturnType<typeof seedRetailtokDemo>>;
let staff: Client; // 같은 Demo 매장의 두 번째 Demo 계정(다른 사용자의 작업 ID 확인)
let plain: Client; // 같은 Demo 매장의 Demo 아닌 구성원(조건 불일치)
let realOwner: Client; // 일반 매장(정상 PC 경로 회귀)
let realStore: string;
const tokens: Record<string, string> = {};
const file = { folder: DEMO_PC_FOLDER, name: '입고예정.csv' };

async function connect(email: string, pass: string, scope = FULL) {
  const login = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password: pass } });
  expect(login.statusCode, login.body).toBe(200);
  const cookies = ([] as string[]).concat(login.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  const c = mcpClient(t, CALLBACK);
  const reg = await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/register', payload: {
    client_name: 'Demo virtual pc', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'client_secret_post',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] } });
  expect(reg.statusCode).toBe(201);
  const { client_id: clientId, client_secret: clientSecret } = JSON.parse(reg.body) as { client_id: string; client_secret: string };
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, scope, state: 'st',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  });
  const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${query}`, headers: { cookie: cookies } });
  expect(authz.statusCode).toBe(302);
  const back = await c.consent({ cookies } as Client, new URL(String(authz.headers.location)), true);
  const tok = await c.token({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: CALLBACK, client_id: clientId, client_secret: clientSecret, code_verifier: verifier });
  expect(tok.status).toBe(200);
  return tok.body.access_token as string;
}

async function call(who: string, name: string, args: object = {}) {
  const res = await t.app.inject({
    method: 'POST', url: '/mcp',
    headers: { authorization: `Bearer ${tokens[who]}`, accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  });
  expect(res.statusCode, `${name}: ${res.body}`).toBe(200);
  const r = JSON.parse(res.body).result as { isError?: boolean; structuredContent?: any; content: { text: string }[] };
  return { ok: !r.isError, data: r.structuredContent ?? {}, code: r.structuredContent?.error?.code as string | undefined, text: r.content[0]!.text };
}
const store = () => seeded.orgs.store;
const pcRows = async (orgId: string) => {
  const [j] = await t.db.select({ n: sql<number>`count(*)::int` }).from(pcJobs).where(eq(pcJobs.orgId, orgId));
  const [d] = await t.db.select({ n: sql<number>`count(*)::int` }).from(pcDevices).where(eq(pcDevices.orgId, orgId));
  const [r] = await t.db.select({ n: sql<number>`count(*)::int` }).from(pcProcedureRuns).where(eq(pcProcedureRuns.orgId, orgId));
  return { jobs: j!.n, devices: d!.n, runs: r!.n };
};

beforeAll(async () => {
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok', MCP_TOOLSET: 'unified', DEMO_PROTECT: 'on' } });
  configureDemo({ on: true, mailAllow: [] });
  seeded = await seedRetailtokDemo(t.app, t.db, { accounts, password, origin: ORIGIN, slug });
  const admin = await signUp(t, 'vp-admin');
  await makeAdmin(t, admin);
  staff = await signUp(t, 'vp-staff');
  plain = await signUp(t, 'vp-plain');
  realOwner = await signUp(t, 'vp-real');
  realStore = await activeOrg(admin, realOwner, 'store', '합성 일반 매장');
  // 지정은 공용 계정만 있는 상태에서 하고(REAL_MEMBERS 조건), 그 뒤에 Demo 아닌 구성원을 넣어 조건 불일치를 본다
  await t.db.insert(memberships).values({ orgId: store(), userId: staff.userId, role: 'staff', status: 'active' });
  await designateDemo(t.db, { userEmails: [accounts.owner, accounts.consumer, staff.email], orgIds: [store(), seeded.orgs.supplier], on: true, apply: true });
  await t.db.insert(memberships).values({ orgId: store(), userId: plain.userId, role: 'staff', status: 'active' });
  tokens.owner = await connect(accounts.owner, password);
  tokens.ownerNoPc = await connect(accounts.owner, password, NO_PC);
  tokens.staff = await connect(staff.email, 'correct-horse-battery');
  tokens.plain = await connect(plain.email, 'correct-horse-battery');
  tokens.real = await connect(realOwner.email, 'correct-horse-battery');
}, 120_000);
afterAll(async () => {
  // 시범 공급자는 다른 시험 파일의 시드가 이름으로 다시 쓰므로 지정을 풀어 둔다
  if (seeded) await designateDemo(t.db, { userEmails: [accounts.owner, accounts.consumer, staff.email], orgIds: [store(), seeded.orgs.supplier], on: false, apply: true });
  configureDemo({ on: false, mailAllow: [] });
  await t?.app.close();
});

describe('정의 불변', () => {
  it('공통 20개 이름·입력·설명은 그대로이고 가상 처리기는 목록에 드러나지 않는다', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/mcp', headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } });
    const tools = JSON.parse(res.body).result.tools as { name: string }[];
    expect(tools).toHaveLength(20);
    expect(JSON.stringify(tools)).not.toContain('demoVirtual');
    expect(mcpToolCatalog('play').length).toBe(17);
  });
});

describe('보호 ON · Demo 매장 · Demo 계정: 가상 PC', () => {
  it('get_pc_connection: 가상 체험 PC 임을 밝히고 읽기 두 업무만 알린다', async () => {
    const r = await call('owner', 'get_pc_connection', { orgId: store() });
    expect(r.ok, r.text).toBe(true);
    expect(r.data).toMatchObject({ virtual: true, designated: { name: DEMO_PC.name, platform: 'virtual', online: true, folders: [...DEMO_PC.folders] }, procedures: [] });
    expect(r.data.tasks.map((x: any) => x.kind)).toEqual(['files.list', 'excel.read']);
    expect(r.text).toContain('가상');
  });

  it('files.list → excel.read → get_pc_task: 결과가 합성 자료 값과 맞고, 요청 ID 별로 다시 본다', async () => {
    const list = await call('owner', 'request_pc_task', { orgId: store(), requestId: randomUUID(), kind: 'files.list', folder: file.folder });
    expect(list.ok, list.text).toBe(true);
    expect(list.data).toMatchObject({ virtual: true, status: 'completed', kind: 'files.list' });
    expect(list.data.result.files.map((f: any) => f.name)).toContain(file.name);

    const requestId = randomUUID();
    const read = await call('owner', 'request_pc_task', { orgId: store(), requestId, kind: 'excel.read', folder: file.folder, file: file.name, maxRows: 2 });
    expect(read.ok, read.text).toBe(true);
    // 예상 품목·수량(2팀 자료의 DEMO_PC_EXPECTED)과 결과 값 대조, 연락처는 가려진다
    const { header, rows, totalRows, truncated } = read.data.result;
    const name = header.indexOf('상품명');
    const qty = header.indexOf('수량');
    expect(rows.map((row: string[]) => [row[name], Number(row[qty])])).toEqual(DEMO_PC_EXPECTED.slice(0, 2).map((p) => [p.name, p.quantity]));
    expect({ totalRows, truncated }).toEqual({ totalRows: DEMO_PC_EXPECTED.length, truncated: true });
    expect(JSON.stringify(rows)).not.toMatch(/010-0000/);
    expect(JSON.stringify(rows)).toContain('[가림]');

    const again = await call('owner', 'get_pc_task', { orgId: store(), id: read.data.id });
    expect(again.ok, again.text).toBe(true);
    expect(again.data).toMatchObject({ id: read.data.id, virtual: true, result: read.data.result });
    // 재전송: 같은 입력은 같은 결과, 다른 입력은 REQUEST_ID_REUSED
    const replay = await call('owner', 'request_pc_task', { orgId: store(), requestId, kind: 'excel.read', folder: file.folder, file: file.name, maxRows: 2 });
    expect(replay.data.id).toBe(read.data.id);
    const reused = await call('owner', 'request_pc_task', { orgId: store(), requestId, kind: 'excel.read', folder: file.folder, file: file.name, maxRows: 1 });
    expect(reused.code).toBe('REQUEST_ID_REUSED');
    // 같은 매장의 다른 Demo 계정은 그 ID 를 보지 못한다(공유 매장에서 결과가 섞이지 않음)
    expect((await call('staff', 'get_pc_task', { orgId: store(), id: read.data.id })).code).toBe('NOT_FOUND');
    expect((await call('staff', 'request_pc_task', { orgId: store(), requestId, kind: 'excel.read', folder: file.folder, file: file.name, maxRows: 2 })).code).toBe('REQUEST_ID_REUSED');
  });

  it('가상 대상 밖 요청·잘못된 칸·없는 폴더·파일은 거절한다', async () => {
    const req = (args: object) => call('owner', 'request_pc_task', { orgId: store(), requestId: randomUUID(), ...args });
    expect((await req({ kind: 'window.check' })).code).toBe('DEMO_PC_UNSUPPORTED');
    expect((await req({ kind: 'web.open', url: 'https://example.com' })).code).toBe('DEMO_PC_UNSUPPORTED');
    expect((await req({ procedureId: randomUUID() })).code).toBe('DEMO_PC_UNSUPPORTED');
    expect((await req({ kind: 'files.list', folder: file.folder, url: 'https://example.com' })).code).toBe('PC_REQUEST_INVALID');
    expect((await req({ kind: 'files.list', folder: '바탕화면' })).code).toBe('PC_FOLDER_UNKNOWN');
    expect((await req({ kind: 'excel.read', folder: file.folder, file: '없는파일.xlsx' })).code).toBe('PC_FILE_NOT_FOUND');
    expect((await call('owner', 'get_pc_task', { orgId: store(), id: randomUUID() })).code).toBe('NOT_FOUND');
    expect((await call('owner', 'get_pc_task', { orgId: store(), id: randomUUID(), type: 'procedure' })).code).toBe('NOT_FOUND');
  });

  it('동의(pc:use) 없는 연결은 지금처럼 거절한다', async () => {
    expect((await call('ownerNoPc', 'get_pc_connection', { orgId: store() })).code).toBe('SCOPE_REQUIRED');
    expect((await call('ownerNoPc', 'request_pc_task', { orgId: store(), requestId: randomUUID(), kind: 'files.list', folder: file.folder })).code).toBe('SCOPE_REQUIRED');
  });

  it('실제 PC 자료(기기·작업·절차 실행)는 하나도 생기지 않는다', async () => {
    expect(await pcRows(store())).toEqual({ jobs: 0, devices: 0, runs: 0 });
  });
});

describe('조건이 하나라도 다르면 가상 처리하지 않는다', () => {
  it('Demo 매장의 Demo 아닌 구성원: 지금처럼 DEMO_PROTECTED', async () => {
    expect((await call('plain', 'get_pc_connection', { orgId: store() })).code).toBe('DEMO_PROTECTED');
    expect((await call('plain', 'request_pc_task', { orgId: store(), requestId: randomUUID(), kind: 'files.list', folder: file.folder })).code).toBe('DEMO_PROTECTED');
  });

  it('일반 매장·일반 계정: 정상 PC 경로(가상 표시 없음, 지정 PC 없음)', async () => {
    const r = await call('real', 'get_pc_connection', { orgId: realStore });
    expect(r.ok, r.text).toBe(true);
    expect(r.data.virtual).toBeUndefined();
    expect(r.data.designated).toBeNull();
    expect((await call('real', 'request_pc_task', { orgId: realStore, requestId: randomUUID(), kind: 'files.list', folder: DEMO_PC_FOLDER })).code).not.toBe('DEMO_PC_UNSUPPORTED');
  });

  it('Demo 계정이 Demo 아닌 매장에 쓰면 가상으로 가지 않는다(계정만 Demo)', async () => {
    await t.db.insert(memberships).values({ orgId: realStore, userId: staff.userId, role: 'staff', status: 'active' });
    expect((await call('staff', 'get_pc_connection', { orgId: realStore })).code).toBe('DEMO_PROTECTED');
  });

  it('판정 조회가 실패하면 가상으로 보내지 않고 막는다(닫힘)', async () => {
    const broken = { select: () => { throw new Error('db down'); } } as never;
    expect(await demoVirtualMatch(broken, { orgDemo: true, userId: 'x', permission: 'pc.use' })).toBe(false);
    await expect(assertDemoAllowed(broken, { orgDemo: false, userId: 'x', permission: 'pc.use' })).rejects.toMatchObject({ code: 'DEMO_PROTECTED' });
    expect(await demoVirtualMatch(broken, { orgDemo: true, userId: 'x', permission: 'listings.read' as never })).toBe(false);
  });

  it('보호 OFF(심사 중 기준): Demo 표시가 있어도 정상 경로이고 가상 표시가 없다', async () => {
    configureDemo({ on: false, mailAllow: [] });
    try {
      const r = await call('owner', 'get_pc_connection', { orgId: store() });
      expect(r.ok, r.text).toBe(true);
      expect(r.data.virtual).toBeUndefined();
      expect(r.data.designated).toBeNull();
    } finally {
      configureDemo({ on: true, mailAllow: [] });
    }
    expect(await pcRows(store())).toEqual({ jobs: 0, devices: 0, runs: 0 });
  });
});
