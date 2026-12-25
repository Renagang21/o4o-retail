import { randomBytes, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureVerifiedEmailUser } from '../src/account.js';
import { user } from '../src/db/schema/index.js';
import { configureDemo, designateDemo } from '../src/demo.js';
import { createTestApp } from './helpers.js';

/**
 * 로그인 화면 '공용 체험 계정으로 들어가기' 단추의 서버 쪽(o4o-management #45 8057240074, 2팀 가안 8055805025).
 * /api/public/features 는 보호 켜짐 · 설정값 있음 · 지정된 Demo 계정 · 이메일 인증 · 탈퇴 안 함 · 비밀번호 일치일 때만 demoLogin 을 준다.
 * 로그인은 기존 이메일 로그인 그대로. 모든 계정·비밀번호는 시험 안에서 만든 합성 값이다.
 */
const ORIGIN = 'http://localhost:5173';
const tag = randomUUID().slice(0, 8);
const email = `demo-login-${tag}@example.test`;
const password = randomBytes(18).toString('base64url');
let t: Awaited<ReturnType<typeof createTestApp>>;
let userId: string;

const features = async () => {
  const r = await t.app.inject({ method: 'GET', url: '/api/public/features' });
  expect(r.statusCode).toBe(200);
  return { body: JSON.parse(r.body) as { mail: boolean; social: string[]; demoLogin?: { email: string; password: string } }, cache: r.headers['cache-control'] };
};
/** 설정을 다시 읽힌다(판정 기억도 비운다) */
const setLogin = (on: boolean, login?: { email?: string; password?: string }) => configureDemo({ on, login });

beforeAll(async () => {
  t = await createTestApp({ env: { DEMO_PROTECT: 'on', DEMO_LOGIN_EMAIL: email, DEMO_LOGIN_PASSWORD: password } });
  ({ userId } = await ensureVerifiedEmailUser(t.db, { email, password, name: '공용 체험' }));
}, 60_000);
afterAll(async () => {
  await t?.app.close();
});

describe('공개 체험 계정 정보는 조건이 모두 맞을 때만', () => {
  it('Demo 로 지정되지 않은 계정이면 숨긴다(일반·운영·심사 계정)', async () => {
    setLogin(true, { email, password });
    expect((await features()).body.demoLogin).toBeUndefined();
  });

  it('지정된 Demo 계정이고 비밀번호가 맞으면 준다. 기존 이메일 로그인으로 들어가고 Demo 보호가 그대로 걸린다', async () => {
    await designateDemo(t.db, { userEmails: [email], on: true, apply: true });
    setLogin(true, { email, password });
    const f = await features();
    expect(f.body.demoLogin).toEqual({ email, password });
    expect(f.cache).toBe('no-store');
    const login = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: f.body.demoLogin! });
    expect(login.statusCode).toBe(200);
    const cookie = ([] as string[]).concat(login.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
    expect(JSON.parse((await t.app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).body).demo).toBe(true);
    const pw = await t.app.inject({ method: 'POST', url: '/api/auth/change-password', headers: { cookie, origin: ORIGIN }, payload: { currentPassword: password, newPassword: 'demo-new-password-1' } });
    expect(pw.statusCode).toBe(403);
    expect(JSON.parse(pw.body).code).toBe('DEMO_PROTECTED');
  });

  it('보호가 꺼져 있으면 숨긴다', async () => {
    setLogin(false, { email, password });
    expect((await features()).body.demoLogin).toBeUndefined();
  });

  it('설정 비밀번호가 실제와 다르면 숨긴다(틀린 값을 공개하지 않음)', async () => {
    setLogin(true, { email, password: `${password}x` });
    expect((await features()).body.demoLogin).toBeUndefined();
  });

  it('값이 하나라도 없으면 숨긴다', async () => {
    setLogin(true, { email });
    expect((await features()).body.demoLogin).toBeUndefined();
    setLogin(true, { password });
    expect((await features()).body.demoLogin).toBeUndefined();
    setLogin(true);
    expect((await features()).body.demoLogin).toBeUndefined();
  });

  it('없는 계정·이메일 미인증·탈퇴 계정이면 숨긴다', async () => {
    setLogin(true, { email: `nobody-${tag}@example.test`, password });
    expect((await features()).body.demoLogin).toBeUndefined();
    await t.db.update(user).set({ emailVerified: false }).where(eq(user.id, userId));
    setLogin(true, { email, password });
    expect((await features()).body.demoLogin).toBeUndefined();
    await t.db.update(user).set({ emailVerified: true, withdrawnAt: new Date() }).where(eq(user.id, userId));
    setLogin(true, { email, password });
    expect((await features()).body.demoLogin).toBeUndefined();
    await t.db.update(user).set({ withdrawnAt: null }).where(eq(user.id, userId));
  });

  it('Demo 지정을 풀면 다음 판정부터 숨긴다', async () => {
    await designateDemo(t.db, { userEmails: [email], on: false, apply: true });
    setLogin(true, { email, password });
    expect((await features()).body.demoLogin).toBeUndefined();
  });

  it('설정이 없는 서비스(기본)는 지금과 같다', async () => {
    const plain = await createTestApp();
    try {
      const r = JSON.parse((await plain.app.inject({ method: 'GET', url: '/api/public/features' })).body);
      expect(Object.keys(r).sort()).toEqual(['mail', 'social']);
    } finally {
      await plain.app.close();
    }
  });
});
