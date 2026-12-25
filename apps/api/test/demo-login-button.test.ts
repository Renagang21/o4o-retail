import { randomBytes, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureVerifiedEmailUser } from '../src/account.js';
import { legalProfile, platformAdmins, user } from '../src/db/schema/index.js';
import { configureDemo, designateDemo } from '../src/demo.js';
import { createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 로그인 화면 '공용 체험 계정으로 들어가기' 단추의 서버 쪽(o4o-management #45 8057240074, 2팀 가안 8055805025).
 * 값은 기존 '하단 사업자 정보'(legal_profile) 칸에 둔다. /api/public/features 는 보호 켜짐 · 두 값 있음 · 지정 Demo 계정 ·
 * sandbox 아님 · 운영자 아님 · 이메일 인증 · 탈퇴 안 함 · 비밀번호 일치일 때만 demoLogin 을 준다. 공개 사업자 정보에는 늘 빠진다.
 * 모든 계정·비밀번호는 시험 안에서 만든 합성 값이다.
 */
const ORIGIN = 'http://localhost:5173';
const tag = randomUUID().slice(0, 8);
const email = `demo-login-${tag}@example.test`;
const password = randomBytes(18).toString('base64url');
let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let userId: string;

const features = async () => {
  const r = await t.app.inject({ method: 'GET', url: '/api/public/features' });
  expect(r.statusCode).toBe(200);
  return { body: JSON.parse(r.body) as { mail: boolean; social: string[]; demoLogin?: { email: string; password: string } }, cache: r.headers['cache-control'] };
};
/** 관리자 '하단 사업자 정보' 저장(기존 경로) */
const saveProfile = async (demo: { demoLoginEmail?: string; demoLoginPassword?: string }) => {
  const r = await admin.request('POST', '/api/admin/legal-profile', { body: { companyName: '가상 상호', ...demo } });
  expect(r.status).toBe(200);
};
const demoLogin = async () => (await features()).body.demoLogin;

beforeAll(async () => {
  t = await createTestApp({ env: { DEMO_PROTECT: 'on' } });
  admin = await signUp(t, 'demo-login-admin');
  await makeAdmin(t, admin);
  ({ userId } = await ensureVerifiedEmailUser(t.db, { email, password, name: '공용 체험' }));
}, 60_000);
afterAll(async () => {
  await t?.db.delete(legalProfile);
  configureDemo({ on: false });
  await t?.app.close();
});

describe('공개 체험 계정 정보는 조건이 모두 맞을 때만', () => {
  it('Demo 로 지정되지 않은 계정이면 숨긴다(일반·운영·심사 계정)', async () => {
    await saveProfile({ demoLoginEmail: email, demoLoginPassword: password });
    expect(await demoLogin()).toBeUndefined();
  });

  it('지정된 Demo 계정이고 비밀번호가 맞으면 준다. 기존 이메일 로그인으로 들어가고 Demo 보호가 그대로 걸린다', async () => {
    await designateDemo(t.db, { userEmails: [email], on: true, apply: true });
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

  it('공개 사업자 정보에는 두 칸이 늘 빠지고, 관리자 화면에는 보인다', async () => {
    const pub = JSON.parse((await t.app.inject({ method: 'GET', url: '/api/public/legal-profile' })).body);
    expect(pub).toEqual({ companyName: '가상 상호' });
    const own = await admin.request('GET', '/api/admin/legal-profile');
    expect(own.body).toMatchObject({ demoLoginEmail: email, demoLoginPassword: password });
  });

  it('보호가 꺼져 있으면 숨긴다', async () => {
    configureDemo({ on: false });
    expect(await demoLogin()).toBeUndefined();
    configureDemo({ on: true });
    expect(await demoLogin()).toEqual({ email, password });
  });

  it('적은 비밀번호가 실제와 다르면 숨긴다(틀린 값을 공개하지 않음)', async () => {
    await saveProfile({ demoLoginEmail: email, demoLoginPassword: `${password}x` });
    expect(await demoLogin()).toBeUndefined();
  });

  it('값이 하나라도 없으면 숨긴다', async () => {
    await saveProfile({ demoLoginEmail: email });
    expect(await demoLogin()).toBeUndefined();
    await saveProfile({ demoLoginPassword: password });
    expect(await demoLogin()).toBeUndefined();
    await saveProfile({});
    expect(await demoLogin()).toBeUndefined();
  });

  it('없는 계정·이메일 미인증·탈퇴·sandbox·운영자 계정이면 숨긴다', async () => {
    await saveProfile({ demoLoginEmail: `nobody-${tag}@example.test`, demoLoginPassword: password });
    expect(await demoLogin()).toBeUndefined();
    await saveProfile({ demoLoginEmail: email, demoLoginPassword: password });
    expect(await demoLogin()).toEqual({ email, password });
    const flip = async (set: Partial<typeof user.$inferInsert>, back: Partial<typeof user.$inferInsert>) => {
      await t.db.update(user).set(set).where(eq(user.id, userId));
      expect(await demoLogin()).toBeUndefined();
      await t.db.update(user).set(back).where(eq(user.id, userId));
    };
    await flip({ emailVerified: false }, { emailVerified: true });
    await flip({ withdrawnAt: new Date() }, { withdrawnAt: null });
    await flip({ sandbox: true }, { sandbox: false });
    await t.db.insert(platformAdmins).values({ userId });
    expect(await demoLogin()).toBeUndefined();
    await t.db.delete(platformAdmins).where(eq(platformAdmins.userId, userId));
    expect(await demoLogin()).toEqual({ email, password });
  });

  it('Demo 지정을 풀면 바로 숨긴다', async () => {
    await designateDemo(t.db, { userEmails: [email], on: false, apply: true });
    expect(await demoLogin()).toBeUndefined();
  });

  it('값을 적지 않은 서비스(기본)는 지금과 같다', async () => {
    await saveProfile({});
    const r = JSON.parse((await t.app.inject({ method: 'GET', url: '/api/public/features' })).body);
    expect(Object.keys(r).sort()).toEqual(['mail', 'social']);
  });
});
