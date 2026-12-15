import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyRequest } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv, publicOrigin } from '../src/env.js';
import { CLIENT_IP_HEADER, toWebRequest } from '../src/http/web.js';
import { createTestApp } from './helpers.js';

/** 배포 준비(ADR-0003): 환경변수 검사, 앱·공개 출처 분리, 웹 화면 서빙, 상태 확인, 접속자 IP */

const base = { DATABASE_URL: 'postgres://x@localhost/x', BETTER_AUTH_SECRET: 'a'.repeat(64), BETTER_AUTH_URL: 'https://app.test' };

describe('환경변수', () => {
  it('빈 값은 설정하지 않은 것으로 본다', () => {
    const env = loadEnv({ ...base, TOSS_SECRET_KEY: '', GEMINI_API_KEY: '', PUBLIC_ORIGIN: '' });
    expect(env.TOSS_SECRET_KEY).toBeUndefined();
    expect(env.PUBLIC_ORIGIN).toBeUndefined();
    expect(env.TRUST_PROXY_HOPS).toBe(0);
  });

  it('공개 출처는 경로 없이 적고, 비우면 앱 출처를 쓴다', () => {
    expect(() => loadEnv({ ...base, PUBLIC_ORIGIN: 'https://pub.test/pub' })).toThrow(/PUBLIC_ORIGIN/);
    expect(publicOrigin(loadEnv({ ...base, WEB_ORIGINS: 'https://app.test' }))).toBe('https://app.test');
    expect(publicOrigin(loadEnv({ ...base, PUBLIC_ORIGIN: 'https://pub.test/' }))).toBe('https://pub.test');
  });

  it('운영에서는 https 주소만 받는다', () => {
    const prod = { ...base, NODE_ENV: 'production', WEB_ORIGINS: 'https://app.test', PUBLIC_ORIGIN: 'https://pub.test' };
    expect(loadEnv(prod).NODE_ENV).toBe('production');
    expect(() => loadEnv({ ...prod, WEB_ORIGINS: 'http://app.test' })).toThrow(/https/);
    expect(() => loadEnv({ ...prod, PUBLIC_ORIGIN: 'http://pub.test' })).toThrow(/https/);
    expect(() => loadEnv({ ...prod, RETAILTOK_ORIGIN: 'http://rt.test' })).toThrow(/https/);
    expect(() => loadEnv({ ...prod, RETAILTOK_ORIGIN: 'https://rt.test/mcp' })).toThrow(/RETAILTOK_ORIGIN/);
  });
});

describe('접속자 IP', () => {
  const fake = (headers: Record<string, string>, ip: string) =>
    ({ headers, ip, method: 'GET', url: '/api/auth/get-session', body: undefined }) as unknown as FastifyRequest;

  it('Better Auth 에는 Fastify 가 판정한 IP 만 넘기고 접속자가 보낸 IP 헤더는 버린다', () => {
    const req = toWebRequest(fake({ 'x-forwarded-for': '6.6.6.6, 1.2.3.4', [CLIENT_IP_HEADER]: '6.6.6.6', 'x-real-ip': '6.6.6.6' }, '1.2.3.4'), 'https://app.test');
    expect(req.headers.get(CLIENT_IP_HEADER)).toBe('1.2.3.4');
    expect(req.headers.get('x-forwarded-for')).toBeNull();
    expect(req.headers.get('x-real-ip')).toBeNull();
  });
});

describe('앱·공개 출처 분리 + 웹 화면 서빙', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  const dist = mkdtempSync(join(tmpdir(), 'web-dist-'));

  beforeAll(async () => {
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>O4O</title>');
    writeFileSync(join(dist, 'assets', 'app-1a2b.js'), 'console.log(1)');
    t = await createTestApp({
      env: { WEB_ORIGINS: 'https://app.test', BETTER_AUTH_URL: 'https://app.test', PUBLIC_ORIGIN: 'https://pub.test', WEB_DIST_DIR: dist, TRUST_PROXY_HOPS: '2' },
    });
  });
  afterAll(async () => {
    await t.app.close();
  });

  const get = (url: string, host: string, method: 'GET' | 'POST' = 'GET') => t.app.inject({ method, url, headers: { host } });

  it('공개 HTML 은 공개 호스트에서만 내고, 앱 호스트로 오면 공개 호스트로 옮긴다', async () => {
    const moved = await get('/pub/q/AbCd1234?x=1', 'app.test');
    expect(moved.statusCode).toBe(301);
    expect(moved.headers.location).toBe('https://pub.test/pub/q/AbCd1234?x=1');
    expect((await get('/pub/s/somekey/call', 'app.test', 'POST')).statusCode).toBe(404);

    const onPub = await get('/pub/q/AbCd1234', 'pub.test');
    expect(onPub.statusCode).not.toBe(301);
    expect(onPub.body).not.toBe('Not Found');
  });

  it('공개 호스트는 앱·API·MCP·화면 경로를 내지 않는다', async () => {
    for (const url of ['/', '/api/me', '/mcp', '/.well-known/oauth-authorization-server', '/assets/app-1a2b.js']) {
      const r = await get(url, 'pub.test');
      expect(r.statusCode, url).toBe(404);
      expect(r.body, url).toBe('Not Found');
    }
  });

  it('이미지와 상태 확인은 두 호스트 모두에서 낸다', async () => {
    for (const host of ['app.test', 'pub.test']) {
      expect((await get('/pub/m/00000000-0000-0000-0000-000000000000', host)).body).not.toBe('Not Found');
      expect((await get('/health', host)).statusCode).toBe(200);
    }
  });

  it('등록되지 않은 호스트(기본 주소 직접 접속)는 상태 확인만 받는다', async () => {
    expect((await get('/health/ready', 'svc-abc.a.run.app')).json()).toEqual({ ok: true });
    expect((await get('/api/me', 'svc-abc.a.run.app')).statusCode).toBe(404);
    expect((await get('/', 'svc-abc.a.run.app')).statusCode).toBe(404);
  });

  it('웹 화면: 파일은 그대로, 화면 경로는 index.html, 없는 자산·API 는 404', async () => {
    const index = await get('/', 'app.test');
    expect(index.statusCode).toBe(200);
    expect(index.headers['content-type']).toContain('text/html');
    expect(index.headers['cache-control']).toBe('no-cache');
    expect(index.headers['content-security-policy']).toContain("frame-ancestors 'none'");

    const deep = await get('/stores/abc?org=1', 'app.test');
    expect(deep.statusCode).toBe(200);
    expect(deep.body).toContain('<title>O4O</title>');

    const asset = await get('/assets/app-1a2b.js', 'app.test');
    expect(asset.headers['content-type']).toContain('text/javascript');
    expect(asset.headers['cache-control']).toContain('immutable');

    expect((await get('/assets/old-9999.js', 'app.test')).statusCode).toBe(404);
    expect((await get('/../package.json', 'app.test')).body).toContain('<title>O4O</title>');
    const api = await get('/api/no-such-thing', 'app.test');
    expect(api.statusCode).toBe(404);
    expect(api.json().error.code).toBe('NOT_FOUND');
    expect((await get('/anything', 'app.test', 'POST')).statusCode).toBe(404);
    expect((await get('/%E0%A4%A', 'app.test')).statusCode).toBe(400);
  });

  it('DB 상태 확인', async () => {
    expect((await get('/health/ready', 'app.test')).json()).toEqual({ ok: true });
  });
});
