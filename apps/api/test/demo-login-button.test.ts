import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureDemo, designateDemo } from '../src/demo.js';
import { legalProfile, memberships, user } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/*
 * 로그인 화면 '공용 체험 계정으로 둘러보기'(o4o-management #45 8057240074 가안). 값은 모두 합성이다.
 * - 값은 기존 하단 사업자 정보 설정(legal_profile)의 공개 체험 계정 칸에만 둔다. 하단 공개 정보로는 나가지 않는다.
 * - /api/public/features 는 보호 ON · Demo 지정 · 시험·심사용/관리자/실제 사업체 소속 아님 · 비밀번호 일치일 때만 demoLogin 을 준다.
 * - 버튼은 기존 이메일 로그인을 그대로 쓰고, 들어간 계정은 기존 Demo 보호를 받는다.
 */
const PASSWORD = 'correct-horse-battery';
let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let demo: Client;

const setProfile = async (data: Record<string, string>) => {
  const r = await admin.request('POST', '/api/admin/legal-profile', { body: data });
  expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
};
const features = async () => (await t.app.inject({ method: 'GET', url: '/api/public/features' })).json() as { demoLogin?: { email: string; password: string } };

beforeAll(async () => {
  t = await createTestApp({ env: { DEMO_PROTECT: 'on' } });
  configureDemo({ on: true });
  admin = await signUp(t, 'dl-admin');
  await makeAdmin(t, admin);
  demo = await signUp(t, 'dl-demo');
  await designateDemo(t.db, { userEmails: [demo.email], on: true, apply: true });
});

afterAll(async () => {
  await t.db.delete(legalProfile);
  configureDemo({ on: false });
  await t?.app.close();
});

describe('공용 체험 계정 버튼 값', () => {
  it('적지 않았으면 주지 않는다', async () => {
    expect((await features()).demoLogin).toBeUndefined();
  });

  it('Demo 로 지정된 계정의 맞는 비밀번호면 준다. 하단 사업자 정보에는 나오지 않는다', async () => {
    await setProfile({ companyName: '합성 상호', demoLoginEmail: demo.email.toUpperCase(), demoLoginPassword: PASSWORD });
    expect((await features()).demoLogin).toEqual({ email: demo.email, password: PASSWORD });
    const pub = (await t.app.inject({ method: 'GET', url: '/api/public/legal-profile' })).json();
    expect(pub).toEqual({ companyName: '합성 상호' });
  });

  it('비밀번호가 틀리면 주지 않는다', async () => {
    await setProfile({ demoLoginEmail: demo.email, demoLoginPassword: 'wrong-password-123' });
    expect((await features()).demoLogin).toBeUndefined();
    await setProfile({ demoLoginEmail: demo.email, demoLoginPassword: PASSWORD });
    expect((await features()).demoLogin?.email).toBe(demo.email);
  });

  it('보호가 꺼져 있으면 주지 않는다', async () => {
    configureDemo({ on: false });
    try {
      expect((await features()).demoLogin).toBeUndefined();
    } finally {
      configureDemo({ on: true });
    }
  });

  it('일반 계정·시험·심사용 계정·운영 관리자·실제 사업체 구성원이면 주지 않는다', async () => {
    const real = await signUp(t, 'dl-real');
    await setProfile({ demoLoginEmail: real.email, demoLoginPassword: PASSWORD });
    expect((await features()).demoLogin).toBeUndefined();

    const review = await signUp(t, 'dl-review');
    await designateDemo(t.db, { userEmails: [review.email], on: true, apply: true });
    await t.db.update(user).set({ sandbox: true }).where(eq(user.id, review.userId));
    await setProfile({ demoLoginEmail: review.email, demoLoginPassword: PASSWORD });
    expect((await features()).demoLogin).toBeUndefined();

    const op = await signUp(t, 'dl-op');
    await makeAdmin(t, op);
    await designateDemo(t.db, { userEmails: [op.email], on: true, apply: true });
    await setProfile({ demoLoginEmail: op.email, demoLoginPassword: PASSWORD });
    expect((await features()).demoLogin).toBeUndefined();

    const staff = await signUp(t, 'dl-staff');
    const store = await activeOrg(admin, staff, 'store', `합성 실제 매장 ${randomUUID().slice(0, 4)}`);
    await designateDemo(t.db, { userEmails: [staff.email], on: true, apply: true });
    await setProfile({ demoLoginEmail: staff.email, demoLoginPassword: PASSWORD });
    expect((await features()).demoLogin).toBeUndefined();
    // 그 매장을 떠나면(실제 사업체 소속이 없어지면) 다시 준다
    await t.db.delete(memberships).where(eq(memberships.orgId, store));
    expect((await features()).demoLogin?.email).toBe(staff.email);
  });

  it('이메일 인증을 마치지 않았거나 탈퇴한 Demo 계정이면 주지 않는다', async () => {
    await setProfile({ demoLoginEmail: demo.email, demoLoginPassword: PASSWORD });
    expect((await features()).demoLogin?.email).toBe(demo.email);
    await t.db.update(user).set({ emailVerified: false }).where(eq(user.id, demo.userId));
    expect((await features()).demoLogin).toBeUndefined();
    await t.db.update(user).set({ emailVerified: true, withdrawnAt: new Date() }).where(eq(user.id, demo.userId));
    expect((await features()).demoLogin).toBeUndefined();
    await t.db.update(user).set({ withdrawnAt: null }).where(eq(user.id, demo.userId));
    expect((await features()).demoLogin?.email).toBe(demo.email);
  });

  it('버튼은 기존 이메일 로그인과 같고, 들어간 계정은 기존 Demo 보호를 받는다', async () => {
    await setProfile({ demoLoginEmail: demo.email, demoLoginPassword: PASSWORD });
    const { demoLogin } = await features();
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: 'http://localhost:5173' }, payload: demoLogin });
    expect(res.statusCode).toBe(200);
    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
    for (const url of ['/api/auth/change-password', '/api/auth/update-user', '/api/auth/delete-user']) {
      const r = await t.app.inject({ method: 'POST', url, headers: { cookie, origin: 'http://localhost:5173' }, payload: { currentPassword: PASSWORD, newPassword: 'another-password-9', name: 'x' } });
      expect(r.statusCode, url).toBe(403);
    }
    // 재설정 메일도 보내지 않는다(기존 Demo 보호). 화면 안내와 같은 동작
    const before = (await t.db.execute<{ n: number }>(sql`select count(*)::int as n from mail_outbox where to_email = ${demo.email} and status <> 'skipped'`)).rows[0]!.n;
    await t.app.inject({ method: 'POST', url: '/api/auth/request-password-reset', headers: { origin: 'http://localhost:5173' }, payload: { email: demo.email, redirectTo: 'http://localhost:5173/reset-password' } });
    const after = (await t.db.execute<{ n: number }>(sql`select count(*)::int as n from mail_outbox where to_email = ${demo.email} and status <> 'skipped'`)).rows[0]!.n;
    expect(after).toBe(before);
  });
});
