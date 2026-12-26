import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { REVIEW_PC, REVIEW_PC_EXPECTED, REVIEW_PC_FOLDER } from '../src/review-pc-data.js';
import { configureReviewPc, parseReviewPcPair, reviewVirtualMatch } from '../src/review-virtual-pc.js';
import { seedMuseReview } from '../src/scripts/muse-seed.js';
import { seedRetailtokDemo } from '../src/scripts/retailtok-seed.js';
import { createTestApp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 심사용 지정 쌍 가상 PC (o4o-management #45 WO-RT-MUSE-VPC-01). 격리 DB·합성 계정만.
 * retailtok + 공통 20개 + Demo 보호 켬. 카카오 공개 시범매장과 Muse 심사 매장(시드)을 함께 둔다.
 * - 지정 쌍(Muse 경영자·Muse 매장)만 PC 3개가 가상 처리된다. 실제 PC·작업 큐·연결 코드·PC 등록은 0
 * - 설정 없음·불일치·모양 오류·계정 sandbox 아님이면 가상도 실기도 아닌 PC_VIRTUAL_ONLY
 * - 웹·API·연결 프로그램 경로도 같은 매장에서 막힌다. 카카오 시범매장(일반 매장) PC 동작은 그대로
 */
const ORIGIN = 'http://localhost:5173';
const password = randomBytes(18).toString('base64url');
const tag = randomUUID().slice(0, 6);
const muse = { owner: `vpc-o-${tag}@example.test`, consumer: `vpc-c-${tag}@example.test` };
const kakao = { owner: `vpc-ko-${tag}@example.test`, consumer: `vpc-kc-${tag}@example.test` };
const FULL = ['openid', 'profile', ...MCP_SCOPES].join(' ');
const NO_PC = ['openid', 'profile', ...MCP_SCOPES.filter((s) => s !== 'pc:use')].join(' ');

let t: Awaited<ReturnType<typeof createTestApp>>;
let seeded: Awaited<ReturnType<typeof seedMuseReview>>;
let demo: Awaited<ReturnType<typeof seedRetailtokDemo>>;
let owner: Client, consumer: Client, kakaoOwner: Client;
let pair: string;

async function login(email: string) {
  const r = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email, password } });
  expect(r.statusCode, r.body).toBe(200);
  const cookies = ([] as string[]).concat(r.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  return { userId: JSON.parse(r.body).user.id as string, email, cookies } as Client;
}
const web = async (u: Client, method: 'GET' | 'POST', url: string, org: string, body?: object) => {
  const r = await t.app.inject({ method, url, headers: { cookie: u.cookies, origin: ORIGIN, 'x-org-id': org }, ...(body ? { payload: body } : {}) });
  return { status: r.statusCode, code: r.body ? (JSON.parse(r.body).code ?? JSON.parse(r.body).error?.code) : undefined, body: r.body ? JSON.parse(r.body) : null };
};
function ai(token: string) {
  const c = mcpClient(t);
  const call = async (name: string, args: object = {}) => {
    const r = (await c.rpc(token, 'tools/call', { name, arguments: args })).body.result as { isError?: boolean; structuredContent?: Record<string, any> };
    return { ok: !r.isError, code: r.isError ? (r.structuredContent?.error?.code as string) : 'ok', data: r.structuredContent ?? {} };
  };
  return { call, list: async () => ((await c.rpc(token, 'tools/list')).body.result.tools as { name: string }[]).map((x) => x.name) };
}
const count = async (table: string, org: string) => Number((await t.db.execute<{ n: string }>(sql.raw(`select count(*)::text n from ${table} where org_id = '${org}'`))).rows[0]!.n);

beforeAll(async () => {
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok', MCP_TOOLSET: 'unified', DEMO_PROTECT: 'on' } });
  demo = await seedRetailtokDemo(t.app, t.db, { accounts: kakao, password, origin: ORIGIN, slug: `demo-${tag}` });
  seeded = await seedMuseReview(t.app, t.db, { accounts: muse, password, origin: ORIGIN, slug: `muse-${tag}` });
  owner = await login(muse.owner);
  consumer = await login(muse.consumer);
  kakaoOwner = await login(kakao.owner);
  pair = `${seeded.accounts.owner.userId}:${seeded.orgs.store}`;
  configureReviewPc({ service: 'retailtok', pair });
}, 120_000);
afterAll(async () => {
  await t?.app.close();
});

describe('지정 쌍: Muse 경영자 + Muse 매장', () => {
  it('연결 → 목록 → 입고표 읽기 → 결과 다시 보기, 실제 PC·작업 0', async () => {
    const org = seeded.orgs.store;
    const { call, list } = ai((await mcpClient(t).connect(owner, FULL)).accessToken);
    expect(await list()).toHaveLength(20);
    const conn = await call('get_pc_connection', { orgId: org });
    expect(conn.data).toMatchObject({ virtual: true, designated: { name: REVIEW_PC.name, virtual: true, folders: [REVIEW_PC_FOLDER] }, procedures: [] });
    expect(conn.data.tasks.map((x: { kind: string }) => x.kind)).toEqual(['files.list', 'excel.read']);

    const listed = await call('request_pc_task', { orgId: org, requestId: randomUUID(), kind: 'files.list', folder: REVIEW_PC_FOLDER });
    expect(listed.data).toMatchObject({ status: 'completed', virtual: true });
    expect(JSON.stringify(listed.data.result)).toContain('입고예정.csv');
    // 목록 결과도 그 id 로 다시 본다
    const listedAgain = await call('get_pc_task', { orgId: org, id: listed.data.id });
    expect(listedAgain.data).toMatchObject({ id: listed.data.id, kind: 'files.list', status: 'completed', virtual: true });
    expect(listedAgain.data.result).toEqual(listed.data.result);

    const rid = randomUUID();
    const read = await call('request_pc_task', { orgId: org, requestId: rid, kind: 'excel.read', folder: REVIEW_PC_FOLDER, file: '입고예정.csv' });
    expect(read.ok).toBe(true);
    const text = JSON.stringify(read.data.result);
    for (const p of REVIEW_PC_EXPECTED) expect(text).toContain(p.name);
    expect(text).not.toContain('retailtok 시범'); // 공용 Demo 자료가 아니다

    const again = await call('get_pc_task', { orgId: org, id: read.data.id });
    expect(again.data).toMatchObject({ id: read.data.id, kind: 'excel.read', status: 'completed', virtual: true });
    expect(again.data.result).toEqual(read.data.result);
    // 같은 요청 번호·같은 입력은 같은 결과, 다른 입력이면 거절
    expect((await call('request_pc_task', { orgId: org, requestId: rid, kind: 'excel.read', folder: REVIEW_PC_FOLDER, file: '입고예정.csv' })).data.id).toBe(read.data.id);
    expect((await call('request_pc_task', { orgId: org, requestId: rid, kind: 'files.list', folder: REVIEW_PC_FOLDER })).code).toBe('REQUEST_ID_REUSED');
    // 비지원 업무·폴더·파일
    expect((await call('request_pc_task', { orgId: org, requestId: randomUUID(), kind: 'web.open', url: 'https://example.com' })).code).toBe('DEMO_PC_UNSUPPORTED');
    expect((await call('request_pc_task', { orgId: org, requestId: randomUUID(), kind: 'window.check', program: 'excel' })).code).toBe('DEMO_PC_UNSUPPORTED');
    expect((await call('request_pc_task', { orgId: org, requestId: randomUUID(), kind: 'files.list', folder: '바탕화면' })).code).toBe('PC_FOLDER_UNKNOWN');
    expect((await call('get_pc_task', { orgId: org, id: randomUUID() })).code).toBe('NOT_FOUND');
    // 실제 기기·지정·작업 큐는 그대로 0
    expect(await count('pc_devices', org)).toBe(0);
    expect(await count('pc_designations', org)).toBe(0);
    expect(await count('pc_jobs', org)).toBe(0);
    expect(await count('pc_procedure_runs', org)).toBe(0);
  });

  it('pc:use 미동의면 PC 3개만 SCOPE_REQUIRED, 다른 업무는 그대로', async () => {
    const { call } = ai((await mcpClient(t).connect(owner, NO_PC)).accessToken);
    expect((await call('get_pc_connection', { orgId: seeded.orgs.store })).code).toBe('SCOPE_REQUIRED');
    expect((await call('request_pc_task', { orgId: seeded.orgs.store, requestId: randomUUID(), kind: 'files.list', folder: REVIEW_PC_FOLDER })).code).toBe('SCOPE_REQUIRED');
    expect((await call('list_listings', { orgId: seeded.orgs.store })).ok).toBe(true);
  });

  it('소비자·다른 매장 경영자는 Muse 매장 PC 를 못 쓰고 결과도 못 본다', async () => {
    const mine = ai((await mcpClient(t).connect(owner, FULL)).accessToken);
    const job = await mine.call('request_pc_task', { orgId: seeded.orgs.store, requestId: randomUUID(), kind: 'files.list', folder: REVIEW_PC_FOLDER });
    const c = ai((await mcpClient(t).connect(consumer, FULL)).accessToken);
    expect((await c.call('get_pc_connection', { orgId: seeded.orgs.store })).code).toBe('FORBIDDEN');
    expect((await c.call('get_pc_task', { orgId: seeded.orgs.store, id: job.data.id })).code).toBe('FORBIDDEN');
    const k = ai((await mcpClient(t).connect(kakaoOwner, FULL)).accessToken);
    expect((await k.call('get_pc_task', { orgId: seeded.orgs.store, id: job.data.id })).code).toBe('FORBIDDEN');
    // 카카오 시범매장(일반 매장)의 PC 는 지금 동작 그대로: 가상 아님, 지정 PC 없음 안내
    const kc = await k.call('get_pc_connection', { orgId: demo.orgs.store });
    expect(kc.ok).toBe(true);
    expect(kc.data.virtual).toBeUndefined();
    expect(kc.data.designated).toBeNull();
    expect((await k.call('get_pc_task', { orgId: demo.orgs.store, id: job.data.id })).code).toBe('NOT_FOUND');
  });
});

describe('실기 차단: 웹·API·연결 프로그램', () => {
  it('Muse 매장은 화면 API 로 PC 를 보거나 연결 코드·작업을 만들 수 없다', async () => {
    const org = seeded.orgs.store;
    expect((await web(owner, 'GET', '/api/org/pc', org)).code).toBe('PC_VIRTUAL_ONLY');
    expect((await web(owner, 'POST', '/api/org/pc/pairing-codes', org)).code).toBe('PC_VIRTUAL_ONLY');
    expect((await web(owner, 'POST', '/api/org/pc/jobs', org, { requestId: randomUUID(), kind: 'files.list', input: { folder: 'x' } })).code).toBe('PC_VIRTUAL_ONLY');
    expect(await count('pc_pairing_codes', org)).toBe(0);
    expect(await count('pc_jobs', org)).toBe(0);
    // 카카오 시범매장(일반 매장)은 연결 코드를 그대로 만든다
    expect((await web(kakaoOwner, 'POST', '/api/org/pc/pairing-codes', demo.orgs.store)).status).toBe(200);
  });

  it('이미 있던 연결 코드·연결된 PC 가 있어도 등록·연결 프로그램 인증을 받지 않는다', async () => {
    const org = seeded.orgs.store;
    const code = 'VPCTEST' + randomBytes(2).toString('hex').toUpperCase().slice(0, 1);
    const sha = (v: string) => createHash('sha256').update(v).digest('hex');
    await t.db.execute(sql`insert into pc_pairing_codes (org_id, user_id, code_hash, expires_at) values (${org}, ${seeded.accounts.owner.userId}, ${sha(code)}, now() + interval '2 minutes')`);
    const pairRes = await t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code, name: '시험 PC', platform: 'windows', agentVersion: '0.4.0' } });
    expect(pairRes.statusCode).toBe(403);
    expect(JSON.parse(pairRes.body).code ?? JSON.parse(pairRes.body).error?.code).toBe('PC_VIRTUAL_ONLY');
    expect(await count('pc_devices', org)).toBe(0);
    // 차단 전에 연결돼 있던 PC(직접 넣음)도 연결 프로그램 인증에서 막힌다
    const secret = randomBytes(32).toString('base64url');
    const [dev] = (await t.db.execute<{ id: string }>(sql`insert into pc_devices (org_id, user_id, name, platform, agent_version, credential_hash) values (${org}, ${seeded.accounts.owner.userId}, '예전 PC', 'windows', '0.4.0', ${sha(secret)}) returning id`)).rows;
    const hb = await t.app.inject({ method: 'POST', url: '/api/pc-agent/heartbeat', headers: { authorization: `Bearer pcd_${dev!.id}.${secret}` }, payload: {} });
    expect(hb.statusCode).toBe(403);
    expect(JSON.parse(hb.body).code ?? JSON.parse(hb.body).error?.code).toBe('PC_VIRTUAL_ONLY');
    await t.db.execute(sql`delete from pc_devices where id = ${dev!.id}`);
  });
});

describe('설정 누락·중지·불일치·조회 조건 → 실기로 넘기지 않음', () => {
  const expectBlocked = async () => {
    const { call } = ai((await mcpClient(t).connect(owner, FULL)).accessToken);
    expect((await call('get_pc_connection', { orgId: seeded.orgs.store })).code).toBe('PC_VIRTUAL_ONLY');
    expect((await call('request_pc_task', { orgId: seeded.orgs.store, requestId: randomUUID(), kind: 'files.list', folder: REVIEW_PC_FOLDER })).code).toBe('PC_VIRTUAL_ONLY');
    expect(await count('pc_jobs', seeded.orgs.store)).toBe(0);
  };
  it('설정 없음(중지)', async () => {
    configureReviewPc({ service: 'retailtok' });
    await expectBlocked();
    configureReviewPc({ service: 'retailtok', pair });
  });
  it('쌍 불일치(다른 매장 ID·다른 계정 ID)와 모양 오류', async () => {
    configureReviewPc({ service: 'retailtok', pair: `${seeded.accounts.owner.userId}:${demo.orgs.store}` });
    await expectBlocked();
    configureReviewPc({ service: 'retailtok', pair: `${seeded.accounts.consumer.userId}:${seeded.orgs.store}` });
    await expectBlocked();
    configureReviewPc({ service: 'retailtok', pair: `muse:${seeded.orgs.store}` });
    await expectBlocked();
    configureReviewPc({ service: 'retailtok', pair });
  });
  it('계정이 sandbox 가 아니면(지정 쌍이어도) 가상 처리하지 않는다', async () => {
    await t.db.execute(sql`update auth_user set sandbox = false where id = ${seeded.accounts.owner.userId}`);
    try {
      await expectBlocked();
    } finally {
      await t.db.execute(sql`update auth_user set sandbox = true where id = ${seeded.accounts.owner.userId}`);
    }
  });
  it('지정 매장 ID 는 맞지만 매장 sandbox 표시가 꺼지면: 가상 아님, 실기도 아님(웹·API·연결 프로그램 포함)', async () => {
    const org = seeded.orgs.store;
    const codesBefore = await count('pc_pairing_codes', org);
    await t.db.execute(sql`update organizations set sandbox = false where id = ${org}`);
    try {
      await expectBlocked();
      expect((await web(owner, 'POST', '/api/org/pc/pairing-codes', org)).code).toBe('PC_VIRTUAL_ONLY');
      expect((await web(owner, 'POST', '/api/org/pc/jobs', org, { requestId: randomUUID(), kind: 'files.list', input: { folder: 'x' } })).code).toBe('PC_VIRTUAL_ONLY');
      expect(await count('pc_pairing_codes', org)).toBe(codesBefore);
      // 무관한 일반 매장(카카오 시범매장)은 그대로
      expect((await web(kakaoOwner, 'POST', '/api/org/pc/pairing-codes', demo.orgs.store)).status).toBe(200);
    } finally {
      await t.db.execute(sql`update organizations set sandbox = true where id = ${org}`);
    }
  });
  it('판정 함수: 역할·권한·서비스·sandbox 가 하나라도 다르면 false', async () => {
    const base = { orgId: seeded.orgs.store, orgSandbox: true, userId: seeded.accounts.owner.userId, role: 'owner' as const, permission: 'pc.use' as const };
    expect(await reviewVirtualMatch(t.db, base)).toBe(true);
    expect(await reviewVirtualMatch(t.db, { ...base, role: 'staff' })).toBe(false);
    expect(await reviewVirtualMatch(t.db, { ...base, permission: 'pc.manage' })).toBe(false);
    expect(await reviewVirtualMatch(t.db, { ...base, orgSandbox: false })).toBe(false);
    configureReviewPc({ service: 'o4o-retail', pair });
    expect(await reviewVirtualMatch(t.db, base)).toBe(false);
    configureReviewPc({ service: 'retailtok', pair });
    expect(parseReviewPcPair(undefined)).toBeNull();
    expect(parseReviewPcPair(`${pair}:x`)).toBeNull();
    expect(parseReviewPcPair(pair.toUpperCase())).toEqual({ userId: seeded.accounts.owner.userId, orgId: seeded.orgs.store });
  });
  it('o4o-retail 서비스에서는 sandbox 매장도 지금 동작 그대로(실기 차단 없음)', async () => {
    configureReviewPc({ service: 'o4o-retail', pair });
    try {
      expect((await web(owner, 'POST', '/api/org/pc/pairing-codes', seeded.orgs.store)).status).toBe(200);
    } finally {
      configureReviewPc({ service: 'retailtok', pair });
      await t.db.execute(sql`delete from pc_pairing_codes where org_id = ${seeded.orgs.store}`);
    }
  });
});
