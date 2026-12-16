import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TossClient } from '../src/billing/toss.js';
import { loadEnv } from '../src/env.js';
import { serviceGateEnforced } from '../src/http/service-gate.js';
import { verifyEmailMail } from '../src/mail/templates.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/*
 * retailtok 서비스(APP_SERVICE=retailtok): 같은 이미지가 모두의 AI용 매장 서비스로 뜬다(대표자 지시 2026-12-15).
 * 구독 제한·구독 안내 없음, /mcp 는 PlayMCP 연결, ChatGPT 용 OAuth /mcp 는 없음.
 */
const toss: TossClient = {
  async issueBillingKey() {
    throw new Error('not used');
  },
  async chargeBillingKey() {
    throw new Error('not used');
  },
  async getPayment() {
    throw new Error('not used');
  },
};

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  // 토스 키가 있어도 구독 제한은 켜지지 않는다
  t = await createTestApp({ toss, env: { APP_SERVICE: 'retailtok' } });
  admin = await signUp(t, 'rt-admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t?.app.close();
});

describe('retailtok 서비스', () => {
  it('주소 안내에 서비스 이름을 싣고, 구독 제한을 켜지 않는다', async () => {
    const site = await t.app.inject({ method: 'GET', url: '/api/site' });
    expect(JSON.parse(site.body)).toMatchObject({ service: 'retailtok', spaces: null });
    expect(serviceGateEnforced(t.db)).toBe(false);
  });

  it('/mcp 는 PlayMCP 도구(공개+회원, 목록은 인증 없이)를 내고 /mcp/play 와 같다. OAuth 안내는 이 서비스 주소로 낸다', async () => {
    const rpc = (url: string) =>
      t.app.inject({ method: 'POST', url, headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } });
    const mcp = await rpc('/mcp');
    expect(mcp.statusCode).toBe(200);
    expect(JSON.parse(mcp.body).result.tools.map((x: { name: string }) => x.name)).toEqual(expect.arrayContaining(['find_stores', 'get_store_homepage', 'search_public_products', 'workspace']));
    expect(mcp.body).toBe((await rpc('/mcp/play')).body);
    // 401 이 가리키는 보호 자원 안내와 인증 서버 안내가 있어야 PlayMCP 가 OAuth 를 시작한다
    const prm = await t.app.inject({ method: 'GET', url: '/.well-known/oauth-protected-resource/mcp' });
    expect(prm.statusCode).toBe(200);
    expect(JSON.parse(prm.body).resource).toBe('http://localhost:3000/mcp');
    const as = await t.app.inject({ method: 'GET', url: '/.well-known/oauth-authorization-server' });
    expect(as.statusCode).toBe(200);
    expect(JSON.parse(as.body)).toMatchObject({ authorization_endpoint: expect.stringContaining('/api/auth/oauth2/authorize'), token_endpoint: expect.stringContaining('/api/auth/oauth2/token') });
    const unauth = await t.app.inject({ method: 'POST', url: '/mcp', headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
      payload: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'workspace', arguments: {} } } });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.headers['www-authenticate']).toContain('/.well-known/oauth-protected-resource/mcp');
    // ChatGPT 전용 안내(도메인 확인)는 이 서비스에 없다
    expect((await t.app.inject({ method: 'GET', url: '/.well-known/openai-apps-challenge' })).statusCode).toBe(404);
  });

  it('메일 제목·본문에 서비스 이름 retailtok 을 쓴다', () => {
    const m = verifyEmailMail('a@example.test', '시험', 'https://retailtok.co.kr/x');
    expect(m.subject).toBe('[retailtok] 이메일 주소를 확인해 주세요');
    expect(m.html).toContain('retailtok 가입을 환영합니다');
    expect(m.html).not.toContain('O4O Retail');
  });

  it('매장 처음 시작하기에 구독 단계가 없다', async () => {
    const owner = await signUp(t, 'rt-owner');
    const store = await activeOrg(admin, owner, 'store', 'retailtok 시험 매장');
    const steps = (await owner.request('GET', '/api/org/onboarding', { org: store })).body.steps as { key: string }[];
    expect(steps.map((s) => s.key)).toContain('profile');
    expect(steps.map((s) => s.key)).not.toContain('billing');
  });

  it('공개 홈페이지·llms.txt 는 retailtok 이름과 공개 홈페이지 아이콘을 쓴다(O4O 브랜드와 섞이지 않음)', async () => {
    const owner = await signUp(t, 'rt-site');
    const org = await activeOrg(admin, owner, 'store', 'retailtok 홈페이지 매장');
    const slug = `rt-site-${Date.now().toString(36)}`;
    await owner.request('POST', '/api/org/site', { org, body: { slug, title: '동네 가게', intro: '소개', enabled: true } });
    const d = await owner.request('POST', '/api/org/site/draft', { org, body: { pages: [{ path: '', title: '홈', html: '<p>안녕하세요</p>' }] } });
    await owner.request('POST', '/api/org/site/publish', { org, body: { confirmed: true, expectedVersion: d.body.version } });
    const home = (await t.app.inject({ method: 'GET', url: `/pub/h/${slug}` })).body;
    expect(home).toContain('<link rel="icon" href="/brand/retailtok/v1/space/pub.ico" sizes="any">');
    expect(home).toContain('이 홈페이지는 retailtok 에서 운영합니다.');
    expect(home).not.toContain('O4O Retail');
    expect(home).not.toContain('/brand/v1/');
    const llms = (await t.app.inject({ method: 'GET', url: '/llms.txt' })).body;
    expect(llms).toMatch(/^# retailtok\n/);
  });

  it('정기 작업 점검은 구독 작업(자동결제·마감 알림)과 메일 없는 메일 발송을 빼서, 운영 알림에 지연 경고가 뜨지 않는다', async () => {
    const jobs = await admin.request('GET', '/api/admin/jobs');
    expect(jobs.status).toBe(200);
    expect(jobs.body.jobs.map((j: { job: string }) => j.job)).toEqual(['storage-purge', 'ops-alerts', 'pc-leases']);
    const alerts = await admin.request('GET', '/api/admin/alerts');
    const keys = alerts.body.alerts.map((a: { key: string }) => a.key);
    for (const job of ['billing-renew', 'reminders', 'mail-dispatch']) expect(keys).not.toContain(`job-stale:${job}`);
    const system = await admin.request('GET', '/api/admin/system');
    expect(system.status).toBe(200);
    expect(JSON.stringify(system.body)).not.toContain('billing-renew');
  });

  it('구독 제한 켜기와 호스트 나누기 설정은 받지 않는다', () => {
    const base = { NODE_ENV: 'test', DATABASE_URL: 'postgres://x', BETTER_AUTH_SECRET: 'x'.repeat(32), BETTER_AUTH_URL: 'http://a.test', WEB_ORIGINS: 'http://a.test', APP_SERVICE: 'retailtok' };
    expect(loadEnv(base).APP_SERVICE).toBe('retailtok');
    expect(() => loadEnv({ ...base, SUBSCRIPTION_ENFORCEMENT: 'on' })).toThrow(/구독/);
    expect(() => loadEnv({ ...base, RETAILTOK_ORIGIN: 'http://rt.test' })).toThrow(/RETAILTOK_ORIGIN/);
    expect(loadEnv({ ...base, APP_SERVICE: undefined as unknown as string }).APP_SERVICE).toBe('o4o-retail');
  });
});
