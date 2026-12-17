import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/env.js';
import { appOrigins, spaceOfHost } from '../src/http/spaces.js';
import { createTestApp } from './helpers.js';

/*
 * retailtok 도 O4O Retail 과 같은 서브도메인 구조(대표자 결정 2026-12-17). 다만 상품 런칭·캠페인은
 * 약국 공동 공간을 쓰므로 하위 주소를 열지 않는다(SPACES_OFF=funding,campaign).
 */
const APEX = 'http://rt.test';
const rtEnv = { APP_SERVICE: 'retailtok', WEB_ORIGINS: APEX, BETTER_AUTH_URL: APEX, PUBLIC_ORIGIN: 'http://pub.rt.test', SPACES_ENABLED: 'true', SPACES_OFF: 'funding campaign', GOOGLE_CLIENT_ID: 'test-google-client-id', GOOGLE_CLIENT_SECRET: 'test-google-client-secret' };
const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: 'postgres://x/y', BETTER_AUTH_SECRET: 'x'.repeat(32), ...rtEnv });
let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp({ env: rtEnv });
});
afterAll(async () => {
  await t?.app.close();
});

const get = (host: string, url: string) => t.app.inject({ method: 'GET', url, headers: { host } });

describe('꺼진 업무 공간(SPACES_OFF)', () => {
  it('주소 안내에 꺼진 공간을 알리고, 나머지 공간은 하위 주소', async () => {
    const site = JSON.parse((await get('rt.test', '/api/site')).body);
    expect(site.offSpaces).toEqual(['funding', 'campaign']);
    expect(site.spaces.store).toBe('http://store.rt.test');
    expect(site.spaces.community).toBe('http://community.rt.test');
    expect(site.publicOrigin).toBe('http://pub.rt.test');
  });

  it('꺼진 공간의 하위 주소는 받지 않고 출처로도 허용하지 않는다', async () => {
    expect((await get('store.rt.test', '/api/me')).statusCode).toBe(401);
    expect((await get('funding.rt.test', '/api/me')).body).toBe('Not Found');
    expect((await get('campaign.rt.test', '/api/me')).body).toBe('Not Found');
    expect((await get('launch.rt.test', '/api/me')).body).toBe('Not Found');
    const origins = appOrigins(env);
    expect(origins).toContain('http://coop.rt.test');
    expect(origins).not.toContain('http://funding.rt.test');
    expect(origins).not.toContain('http://campaign.rt.test');
    expect(spaceOfHost({ service: 'retailtok', apex: APEX, publicOrigin: 'http://pub.rt.test', spaces: JSON.parse((await get('rt.test', '/api/site')).body).spaces, offSpaces: ['funding', 'campaign'] }, 'funding.rt.test')).toBeNull();
  });

  it('잘못된 공간 이름은 시작할 때 막는다', async () => {
    await expect(createTestApp({ env: { SPACES_OFF: 'store' } })).rejects.toThrow();
  });
});
