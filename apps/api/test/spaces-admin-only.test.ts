import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';

/*
 * 관리자만 따로 두는 주소 체계(SPACES_ENABLED=admin, retailtok): 업무·공개 페이지·회원 기능은 대표 주소 하나,
 * 운영 관리만 admin. (대표자 결정 2026-12-16, IR-RETAILTOK-DEVELOPMENT-STATUS-V1 R1).
 */
const APEX = 'http://rt.test';
const ADMIN = 'http://admin.rt.test';
const adminGoogle = { verifyIdToken: async () => false, getUserInfo: async () => null };

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp({
    env: {
      APP_SERVICE: 'retailtok',
      WEB_ORIGINS: APEX,
      BETTER_AUTH_URL: APEX,
      SPACES_ENABLED: 'admin',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
    },
    adminGoogle,
  });
});
afterAll(async () => {
  await t?.app.close();
});

const get = (host: string, url: string) => t.app.inject({ method: 'GET', url, headers: { host } });

describe('관리자만 따로 두는 주소 체계', () => {
  it('주소 안내: 관리자만 admin., 업무 공간·공개 주소는 대표 주소', async () => {
    const site = JSON.parse((await get('rt.test', '/api/site')).body);
    expect(site.publicOrigin).toBe(APEX);
    expect(site.spaces.admin).toBe(ADMIN);
    for (const k of ['store', 'supplier', 'coop', 'community', 'funding', 'campaign']) expect(site.spaces[k]).toBe(APEX);
  });

  it('대표 주소에서 업무 API·공개 페이지를 내고, 운영 API 는 admin. 에서만', async () => {
    expect((await get('rt.test', '/api/me')).statusCode).toBe(401);
    expect((await get('rt.test', '/pub/h/none')).statusCode).toBe(404);
    expect((await get('rt.test', '/pub/h/none')).body).not.toBe('Not Found');
    expect((await get('rt.test', '/api/admin/accounts')).body).toBe('Not Found');
    expect((await get('admin.rt.test', '/api/admin/accounts')).body).not.toBe('Not Found');
    expect((await get('admin.rt.test', '/api/me')).body).toBe('Not Found');
  });

  it('대표 주소 로그인 쿠키는 호스트 전용으로 남고 지우지 않는다', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/me', headers: { host: 'rt.test', cookie: 'better-auth.session_token=x' } });
    expect(String(res.headers['set-cookie'] ?? '')).not.toMatch(/better-auth\.session_token=;/);
  });

  it('없는 하위 주소(store.·pub.)는 받지 않는다', async () => {
    expect((await get('store.rt.test', '/api/site')).body).toBe('Not Found');
    expect((await get('pub.rt.test', '/health')).statusCode).toBe(200);
    expect((await get('pub.rt.test', '/pub/h/none')).body).toBe('Not Found');
  });
});
