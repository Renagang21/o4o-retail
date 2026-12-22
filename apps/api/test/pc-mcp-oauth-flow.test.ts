import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { get as httpGet } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js';
import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 일반 외부 AI(OAuth) → retailtok MCP → 매장 PC 한 흐름 통합 시험 (o4o-management #45 Muse 후속, 격리 환경·합성 자료만).
 *
 * 단위 시험(app.inject 로 토큰을 미리 만들어 부르는 unified20·play 등)과 다른 점:
 * - 서버를 실제 HTTP 로 띄우고, 공식 MCP SDK 클라이언트의 표준 OAuth 처리(보호 자원 안내 → 인가 서버 안내 → 동적 등록 →
 *   PKCE·resource 인가 → 토큰)를 그대로 쓴다. 특정 AI(Muse·카카오) 전용 처리는 없다.
 * - 매장 PC 는 실제 연결 프로그램(apps/pc-agent/agent.mjs)의 연결 코드 등록·heartbeat·업무 실행·결과 보내기로 움직인다.
 *   등록 폴더는 임시 폴더의 합성 CSV 하나다(운영 PC·실제 Windows 아님).
 * - 사용자 확인이 필요한 업무는 대기까지만 본다(확인·실행하지 않는다).
 *
 * 실제 Muse·실제 Windows PC 연결을 대신하지 않는다. 그 확인은 운영 검증 목록(CHECK 4-2)에 남는다.
 */

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

let t: Awaited<ReturnType<typeof createTestApp>>;
let base: string;
let owner: Client;
let storeId: string;
let folder: string;
let agentHome: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let agent: any;
const WEB = 'http://localhost:5173';
const REDIRECT = 'https://ai-client.example.test/oauth/callback'; // 가상 일반 AI 클라이언트

beforeAll(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  // retailtok 서비스 + 공통 20개(PC 3개 포함). 보호 자원 주소가 실제로 띄운 주소와 같아야 SDK 가 resource 를 맞춘다
  t = await createTestApp({ env: { APP_SERVICE: 'retailtok', MCP_TOOLSET: 'unified', BETTER_AUTH_URL: base } });
  await t.app.listen({ port, host: '127.0.0.1' });
  const admin = await signUp(t, 'flow-admin');
  await makeAdmin(t, admin);
  owner = await signUp(t, 'flow-owner');
  storeId = await activeOrg(admin, owner, 'store', '흐름 시험 매장');
  agentHome = await mkdtemp(join(tmpdir(), 'o4o-agent-flow-'));
  process.env.O4O_AGENT_HOME = agentHome;
  agent = await import(/* @vite-ignore */ new URL('../../pc-agent/agent.mjs', import.meta.url).href);
  folder = await mkdtemp(join(tmpdir(), 'o4o-flow-folder-'));
  // 합성 자료: 가상 상품·가상 연락처(가림 확인용)
  await writeFile(join(folder, '입고예정.csv'), '\uFEFF상품명,수량,담당 연락처\n가상 보리차 1L,12,010-0000-0000\n가상 쌀과자,30,010-0000-0001\n');
});
afterAll(async () => {
  await t?.app.close();
  for (const d of [folder, agentHome]) if (d) await rm(d, { recursive: true, force: true });
});

/** 브라우저 대신: 로그인된 사용자가 인가 주소를 열고 동의 화면에서 '허용'(PC 사용 선택 포함)을 누른다 */
async function approveInBrowser(user: Client, authorizationUrl: URL) {
  // 브라우저 주소창 이동(fetch 가 아닌 문서 요청): 동의 화면으로 302
  const nav = await new Promise<{ status: number; location: string }>((resolve, reject) =>
    httpGet(authorizationUrl, { headers: { cookie: user.cookies, accept: 'text/html', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' } }, (r) => {
      r.resume();
      resolve({ status: r.statusCode ?? 0, location: String(r.headers.location ?? '') });
    }).on('error', reject),
  );
  expect(nav.status).toBe(302);
  const page = new URL(nav.location);
  expect(page.origin + page.pathname).toBe(`${WEB}/consent`);
  expect(page.searchParams.get('scope')).toContain('pc:use');
  const consent = await fetch(`${base}/api/auth/oauth2/consent`, {
    method: 'POST',
    headers: { cookie: user.cookies, origin: WEB, 'content-type': 'application/json' },
    body: JSON.stringify({ accept: true, oauth_query: page.search.slice(1) }),
  });
  expect(consent.status).toBe(200);
  const back = new URL(((await consent.json()) as { url: string }).url);
  expect(back.origin + back.pathname).toBe(REDIRECT);
  return back.searchParams.get('code')!;
}

/** 공식 SDK 의 OAuth 클라이언트 자리(메모리 보관). 비밀값은 기록하거나 출력하지 않는다 */
function memoryProvider(onAuthorize: (url: URL) => void): OAuthClientProvider & { saved: { tokens?: OAuthTokens; client?: OAuthClientInformationMixed } } {
  const saved: { tokens?: OAuthTokens; client?: OAuthClientInformationMixed; verifier?: string } = {};
  return {
    saved,
    get redirectUrl() {
      return REDIRECT;
    },
    get clientMetadata(): OAuthClientMetadata {
      return {
        client_name: 'Generic AI (test)',
        redirect_uris: [REDIRECT],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        scope: 'openid profile retail:read retail:write pc:use offline_access',
      };
    },
    clientInformation: () => saved.client,
    saveClientInformation: (c) => {
      saved.client = c;
    },
    tokens: () => saved.tokens,
    saveTokens: (tk) => {
      saved.tokens = tk;
    },
    redirectToAuthorization: (url) => onAuthorize(url),
    saveCodeVerifier: (v) => {
      saved.verifier = v;
    },
    codeVerifier: () => saved.verifier!,
  };
}

type ToolOut = { isError?: boolean; structuredContent?: Record<string, any> };

describe('일반 외부 AI OAuth → retailtok MCP PC 3도구 → 실제 연결 프로그램(모의 지정 PC)', () => {
  it('연결 코드로 PC 등록 → 로그인·동의 → PC 조회 → 합성 CSV 읽기 요청 → PC 수신·결과 반환, 확인 필요 업무는 대기', async () => {
    // 1. 매장 PC: 웹에서 연결 코드 발급 → 연결 프로그램이 그 코드로 등록(실제 HTTP) → 첫 heartbeat 로 폴더 별칭·온라인
    const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org: storeId });
    expect(code.status).toBe(200);
    const paired = await agent.pair({ server: base, code: code.body.code, name: '흐름 시험 PC' });
    const credential = (await agent.loadConnections()).find((c: { server: string }) => c.server === base)!.credential as string;
    const config = { ...(await agent.loadConfig()), server: base, folders: { 입고: folder } };
    expect((await agent.pollOnce(config, credential)).job).toBeNull();

    // 2. 일반 외부 AI: 공식 SDK 클라이언트. 로그인 전에는 목록만 받고, PC 도구를 부르면 401 → 표준 OAuth 로 로그인·동의
    let authorizationUrl: URL | null = null;
    const provider = memoryProvider((url) => {
      authorizationUrl = url;
    });
    const mcpUrl = new URL(`${base}/mcp`);
    const open = async () => {
      const client = new McpClient({ name: 'generic-ai-test', version: '1.0.0' });
      await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider }));
      return client;
    };
    let client = await open();
    const listed = (await client.listTools()).tools.map((x) => x.name);
    expect(listed).toHaveLength(20);
    expect(listed).toEqual(expect.arrayContaining(['get_pc_connection', 'request_pc_task', 'get_pc_task']));
    await expect(client.callTool({ name: 'get_pc_connection', arguments: { orgId: storeId } })).rejects.toBeInstanceOf(UnauthorizedError);
    await client.close();

    // SDK 가 만든 인가 주소: 동적 등록한 클라이언트, PKCE(S256), 보호 자원(resource) = 이 서버의 /mcp
    expect(authorizationUrl).not.toBeNull();
    const az = authorizationUrl! as URL;
    expect(az.searchParams.get('client_id')).toBe((provider.saved.client as { client_id: string }).client_id);
    expect(az.searchParams.get('code_challenge_method')).toBe('S256');
    expect(az.searchParams.get('resource')).toBe(mcpUrl.href);

    const authCode = await approveInBrowser(owner, az);
    const transport = new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider });
    await transport.finishAuth(authCode);
    expect(provider.saved.tokens?.access_token.split('.')).toHaveLength(3); // resource 를 넣은 표준 흐름은 JWT
    expect(provider.saved.tokens?.refresh_token).toBeTruthy();
    client = await open();

    // 3. PC 조회: 지정 PC 가 온라인, 등록 폴더 별칭만 보인다(경로는 넘기지 않음)
    const conn = (await client.callTool({ name: 'get_pc_connection', arguments: { orgId: storeId } })) as ToolOut;
    expect(conn.isError).toBeFalsy();
    expect(conn.structuredContent!.designated).toMatchObject({ name: '흐름 시험 PC', online: true, folders: ['입고'] });
    expect(JSON.stringify(conn.structuredContent)).not.toContain(folder);

    // 4. 안전한 합성 조회 1건: 등록 폴더의 CSV 읽기 → 대기열
    const req = (await client.callTool({
      name: 'request_pc_task',
      arguments: { orgId: storeId, requestId: crypto.randomUUID(), kind: 'excel.read', folder: '입고', file: '입고예정.csv' },
    })) as ToolOut;
    expect(req.isError).toBeFalsy();
    expect(req.structuredContent).toMatchObject({ type: 'task', kind: 'excel.read', status: 'queued' });

    // 5. 모의 지정 PC(실제 연결 프로그램)가 받아 실행하고 결과를 보낸다
    const polled = await agent.pollOnce(config, credential);
    expect(polled.job).toMatchObject({ id: req.structuredContent!.id, status: 'completed' });

    // 6. AI 는 결과를 본다: 필요한 칸만, 가상 연락처는 가림
    const got = (await client.callTool({ name: 'get_pc_task', arguments: { orgId: storeId, id: req.structuredContent!.id } })) as ToolOut;
    expect(got.isError).toBeFalsy();
    expect(got.structuredContent).toMatchObject({ type: 'task', status: 'completed' });
    expect(got.structuredContent!.result).toMatchObject({
      file: '입고예정.csv',
      header: ['상품명', '수량', '담당 연락처'],
      rows: [['가상 보리차 1L', '12', '[가림]'], ['가상 쌀과자', '30', '[가림]']],
      totalRows: 2,
      personalInfoMasked: true,
    });
    // 웹 화면(매장)은 PC 결과 원본 그대로
    const web = await owner.request('GET', `/api/org/pc/jobs/${req.structuredContent!.id}`, { org: storeId });
    expect(web.body.result.rows[0][2]).toBe('010-0000-0000');
    expect(web.body.deviceId ?? paired.deviceId).toBe(paired.deviceId);

    // 7. 사용자 확인이 필요한 업무는 대기까지만: PC 로 내려가지 않는다(확인하지 않음)
    const risky = (await client.callTool({
      name: 'request_pc_task',
      arguments: { orgId: storeId, requestId: crypto.randomUUID(), kind: 'web.open', url: 'https://example.com/' },
    })) as ToolOut;
    expect(risky.structuredContent).toMatchObject({ type: 'task', status: 'waiting_for_user' });
    expect((await agent.pollOnce(config, credential)).job).toBeNull();
    const still = (await client.callTool({ name: 'get_pc_task', arguments: { orgId: storeId, id: risky.structuredContent!.id } })) as ToolOut;
    expect(still.structuredContent).toMatchObject({ status: 'waiting_for_user' });
    await client.close();
  });
});
