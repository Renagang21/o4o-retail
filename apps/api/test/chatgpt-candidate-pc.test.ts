import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * ChatGPT 공통 20개 후보(integrations/chatgpt-plugin-17, 2.0.0)의 PC 3종 권한·시나리오(o4o-management #45, 2026-12-22).
 * 패키지가 처음 연결 때 요청하는 범위(mcp.json baseScopes, pc:use 포함)로 실제 OAuth 동의를 거친다. 동의 화면에서 pc:use 는 선택·기본 꺼짐이다.
 * - 요청: pc:use 를 고르지 않으면 PC 도구만 SCOPE_REQUIRED + 다시 연결 신호(mcp/www_authenticate), 나머지 업무는 그대로(최소 권한)
 * - 거절·철회: 연결 자체를 거절하면 코드 없음, 연결 해제(AI 연결 메뉴)는 그 연결만 바로 막힌다
 * - 조직 권한 pc.use: 경영자·직원은 허용, 소비자·협업체·다른 매장은 거절
 * - 지정 PC 확인 → 작업 요청 → 결과 조회, 위험 업무는 사용자 확인 대기 → 웹 확인 뒤에만 PC 로 내려감
 * 로컬 모의(MCP_TOOLSET=unified 는 시험 앱에만). 운영 설정·실제 ChatGPT·실제 PC 는 아니다.
 */
const CHATGPT = 'https://chatgpt.com/connector_platform_oauth_redirect';
const ORIGIN = 'http://localhost:5173';
const RESOURCE = 'http://localhost:3000/mcp';
const mcpJson = JSON.parse(readFileSync(new URL('../../../integrations/chatgpt-plugin-17/mcp.json', import.meta.url), 'utf8'));
const BASE: string[] = mcpJson.mcpServers['o4o-retail'].extensions['com.openai'].auth.baseScopes;
const PC_TOOLS = ['get_pc_connection', 'request_pc_task', 'get_pc_task'];

let t: Awaited<ReturnType<typeof createTestApp>>;
let owner: Client, staff: Client, consumer: Client, coopOwner: Client, otherOwner: Client;
let storeId: string, coopId: string, otherStoreId: string;

/** 패키지 범위로 연결. allowPc=false 는 동의 화면에서 PC 선택을 끄고 허용한 것(웹 Consent.tsx 와 같은 요청) */
async function connect(u: Client, allowPc: boolean) {
  const reg = await t.app.inject({
    method: 'POST', url: '/api/auth/oauth2/register',
    payload: { redirect_uris: [CHATGPT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_name: 'ChatGPT' },
  });
  const clientId = JSON.parse(reg.body).client_id as string;
  const verifier = randomBytes(32).toString('base64url');
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: CHATGPT, state: 'st', resource: RESOURCE, scope: BASE.join(' '),
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  });
  const authz = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${q}`, headers: { cookie: u.cookies } });
  const page = new URL(String(authz.headers.location));
  expect(page.searchParams.get('scope')?.split(' ')).toContain('pc:use');
  const granted = BASE.filter((s) => s !== 'pc:use' || allowPc);
  const consent = await t.app.inject({
    method: 'POST', url: '/api/auth/oauth2/consent', headers: { cookie: u.cookies, origin: ORIGIN },
    payload: { accept: true, oauth_query: page.search.slice(1), ...(allowPc ? {} : { scope: granted.join(' ') }) },
  });
  expect(consent.statusCode).toBe(200);
  const code = new URL(JSON.parse(consent.body).url).searchParams.get('code')!;
  const token = await t.app.inject({
    method: 'POST', url: '/api/auth/oauth2/token', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: CHATGPT, client_id: clientId, code_verifier: verifier, resource: RESOURCE }).toString(),
  });
  expect(token.statusCode).toBe(200);
  const body = JSON.parse(token.body);
  return { clientId, access: body.access_token as string, scope: String(body.scope ?? '').split(' ') };
}

async function rpc(access: string, method: string, params: object = {}) {
  return t.app.inject({
    method: 'POST', url: '/mcp',
    headers: { authorization: `Bearer ${access}`, accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
    payload: { jsonrpc: '2.0', id: 1, method, params },
  });
}
async function call(access: string, name: string, args: object = {}) {
  const res = await rpc(access, 'tools/call', { name, arguments: args });
  expect(res.statusCode).toBe(200);
  const out = JSON.parse(res.body).result as { isError?: boolean; structuredContent?: Record<string, any>; _meta?: Record<string, unknown> };
  return { ok: !out.isError, data: out.structuredContent ?? {}, code: out.structuredContent?.error?.code as string | undefined, meta: out._meta };
}

beforeAll(async () => {
  t = await createTestApp({ env: { MCP_TOOLSET: 'unified' } });
  const admin = await signUp(t, 'c20-admin');
  await makeAdmin(t, admin);
  owner = await signUp(t, 'c20-owner');
  staff = await signUp(t, 'c20-staff');
  consumer = await signUp(t, 'c20-consumer');
  coopOwner = await signUp(t, 'c20-coop');
  otherOwner = await signUp(t, 'c20-other');
  storeId = await activeOrg(admin, owner, 'store', 'C20 시험 매장');
  coopId = await activeOrg(admin, coopOwner, 'cooperative', 'C20 시험 협동조합');
  otherStoreId = await activeOrg(admin, otherOwner, 'store', 'C20 다른 매장');
  const inv = await owner.request('POST', '/api/org/invitations', { org: storeId, body: { email: staff.email, role: 'staff' } });
  const acc = await staff.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
  await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org: storeId });
});
afterAll(async () => {
  await t.app.close();
});

describe('ChatGPT 20개 후보: PC 동의(pc:use) 요청·거절·철회', () => {
  it('패키지가 pc:use 를 요청해도 고르지 않으면 PC 도구만 막히고, 다시 연결 신호를 준다(나머지 업무·최소 권한 그대로)', async () => {
    const c = await connect(owner, false);
    expect(c.scope).not.toContain('pc:use');
    const list = JSON.parse((await rpc(c.access, 'tools/list')).body).result.tools as { name: string; _meta?: { securitySchemes?: { scopes: string[] }[] } }[];
    expect(list).toHaveLength(20);
    for (const name of PC_TOOLS) expect(list.find((x) => x.name === name)?._meta?.securitySchemes?.[0]?.scopes, name).toEqual(['pc:use']);
    const pc = await call(c.access, 'get_pc_connection', { orgId: storeId });
    expect(pc.code).toBe('SCOPE_REQUIRED');
    expect(String((pc.meta?.['mcp/www_authenticate'] as string[] | undefined)?.[0])).toContain('pc:use');
    expect((await call(c.access, 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'files.list', folder: '거래처' })).code).toBe('SCOPE_REQUIRED');
    expect((await call(c.access, 'get_pc_task', { orgId: storeId, id: randomUUID() })).code).toBe('SCOPE_REQUIRED');
    expect((await call(c.access, 'workspace')).ok).toBe(true);
    expect((await call(c.access, 'list_listings', { orgId: storeId })).ok).toBe(true);
  });

  it('연결을 거절하면 코드가 없고, 허용 후 연결 해제(철회)는 그 연결만 바로 막는다', async () => {
    const reg = await t.app.inject({
      method: 'POST', url: '/api/auth/oauth2/register',
      payload: { redirect_uris: [CHATGPT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code'], response_types: ['code'], client_name: 'ChatGPT' },
    });
    const clientId = JSON.parse(reg.body).client_id as string;
    const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: CHATGPT, state: 'st', resource: RESOURCE, scope: BASE.join(' '), code_challenge: 'x'.repeat(43), code_challenge_method: 'S256' });
    const page = new URL(String((await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${q}`, headers: { cookie: owner.cookies } })).headers.location));
    const denied = await t.app.inject({ method: 'POST', url: '/api/auth/oauth2/consent', headers: { cookie: owner.cookies, origin: ORIGIN }, payload: { accept: false, oauth_query: page.search.slice(1) } });
    const back = new URL(JSON.parse(denied.body).url);
    expect(back.searchParams.get('code')).toBeNull();
    expect(back.searchParams.get('error')).toBe('access_denied');

    const withPc = await connect(owner, true);
    const other = await connect(owner, false);
    expect(withPc.scope).toContain('pc:use');
    expect((await call(withPc.access, 'get_pc_connection', { orgId: storeId })).ok).toBe(true);
    await mcpClient(t, CHATGPT).revokeConsent(owner, withPc.clientId);
    const gone = await rpc(withPc.access, 'tools/call', { name: 'get_pc_connection', arguments: { orgId: storeId } });
    expect(gone.statusCode).toBe(401);
    expect(String(gone.headers['www-authenticate'])).toContain('connection revoked');
    expect((await call(other.access, 'workspace')).ok).toBe(true);
  });
});

describe('ChatGPT 20개 후보: 조직 권한 pc.use', () => {
  it('경영자·직원은 PC 도구를 쓰고, 소비자·협업체·다른 매장은 거절된다(pc:use 를 동의했어도)', async () => {
    const tok = async (u: Client) => (await connect(u, true)).access;
    expect((await call(await tok(owner), 'get_pc_connection', { orgId: storeId })).ok).toBe(true);
    expect((await call(await tok(staff), 'get_pc_connection', { orgId: storeId })).ok).toBe(true);
    expect((await call(await tok(consumer), 'get_pc_connection', { orgId: storeId })).code).toBe('FORBIDDEN');
    const coop = await tok(coopOwner);
    expect((await call(coop, 'get_pc_connection', { orgId: coopId })).code).toBe('FORBIDDEN');
    expect((await call(coop, 'request_pc_task', { orgId: coopId, requestId: randomUUID(), kind: 'files.list', folder: '거래처' })).code).toBe('FORBIDDEN');
    const other = await tok(otherOwner);
    expect((await call(other, 'get_pc_connection', { orgId: storeId })).code).toBe('FORBIDDEN');
    expect((await call(other, 'get_pc_connection', { orgId: otherStoreId })).ok).toBe(true);
  });
});

describe('ChatGPT 20개 후보: 지정 PC 확인 → 작업 요청 → 결과, 사용자 확인 대기', () => {
  it('내 지정 PC 에만 요청하고, 위험 업무는 웹에서 확인해야 PC 로 내려간다', async () => {
    const access = (await connect(owner, true)).access;
    const staffAccess = (await connect(staff, true)).access;
    const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org: storeId });
    const pair = await t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code: code.body.code, name: 'C20 매장 PC', platform: 'windows', agentVersion: '0.4.0' } });
    expect(pair.statusCode).toBe(200);
    const agentAuth = { authorization: `Bearer ${pair.json().credential}` };
    const heartbeat = async () => (await t.app.inject({ method: 'POST', url: '/api/pc-agent/heartbeat', headers: agentAuth, payload: { agentVersion: '0.4.0', folders: ['거래처'] } })).json().job as { id: string; kind?: string } | null;
    const finish = (id: string, result: object) => t.app.inject({ method: 'POST', url: `/api/pc-agent/jobs/${id}/result`, headers: agentAuth, payload: { status: 'completed', result } });
    expect(await heartbeat()).toBeNull();

    // 지정 PC 확인: 연결한 본인의 지정 PC(이름·연결·폴더 별칭)
    const conn = await call(access, 'get_pc_connection', { orgId: storeId });
    expect(conn.ok && conn.data.designated).toMatchObject({ name: 'C20 매장 PC', platform: 'windows', online: true, folders: ['거래처'] });
    // 지정은 사람마다: 직원은 경영자의 PC 를 쓰지 않는다
    expect((await call(staffAccess, 'get_pc_connection', { orgId: storeId })).data.designated).toBeNull();
    expect((await call(staffAccess, 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'files.list', folder: '거래처' })).code).toBe('PC_NOT_DESIGNATED');

    // 읽기 업무: 바로 대기열 → PC 가 받아 처리 → 결과 조회
    const list = await call(access, 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'files.list', folder: '거래처' });
    expect(list.ok && list.data).toMatchObject({ type: 'task', status: 'queued' });
    const lj = (await heartbeat())!;
    expect(lj.id).toBe(list.data.id);
    await finish(lj.id, { folder: '거래처', files: [{ name: '발주.xlsx', size: 10, modifiedAt: '2026-12-21T00:00:00Z' }], total: 1 });
    const listed = await call(access, 'get_pc_task', { orgId: storeId, id: list.data.id });
    expect(listed.ok && listed.data).toMatchObject({ type: 'task', status: 'completed' });
    expect(listed.data.result.files.map((f: { name: string }) => f.name)).toEqual(['발주.xlsx']);
    // 다른 사람의 요청은 결과를 볼 수 없다
    expect((await call(staffAccess, 'get_pc_task', { orgId: storeId, id: list.data.id })).ok).toBe(false);

    // 위험 업무: 사용자 확인 대기, 확인 전에는 PC 로 내려가지 않는다
    const web = await call(access, 'request_pc_task', { orgId: storeId, requestId: randomUUID(), kind: 'web.open', url: 'https://example.com/' });
    expect(web.ok && web.data).toMatchObject({ type: 'task', status: 'waiting_for_user' });
    expect(await heartbeat()).toBeNull();
    expect((await call(access, 'get_pc_task', { orgId: storeId, id: web.data.id })).data.status).toBe('waiting_for_user');
    // AI 쪽에는 확인 도구가 없다(확인은 웹 화면에서 사람이)
    const names = (JSON.parse((await rpc(access, 'tools/list')).body).result.tools as { name: string }[]).map((x) => x.name);
    expect(names.filter((n) => /confirm|approve/.test(n))).toEqual([]);
    const confirmed = await owner.request('POST', `/api/org/pc/jobs/${web.data.id}/confirm`, { org: storeId });
    expect(confirmed.body.status).toBe('queued');
    const wj = (await heartbeat())!;
    expect(wj.id).toBe(web.data.id);
    expect((await finish(wj.id, { url: 'https://example.com/', opened: true })).statusCode).toBe(200);
    expect((await call(access, 'get_pc_task', { orgId: storeId, id: web.data.id })).data.status).toBe('completed');
  });
});
