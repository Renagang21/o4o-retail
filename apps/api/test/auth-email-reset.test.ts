import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureVerifiedEmailUser } from '../src/account.js';
import { account, auditLogs, mailOutbox, user } from '../src/db/schema/index.js';
import { designateDemo } from '../src/demo.js';
import type { Mailer, MailMessage } from '../src/mail/mailer.js';
import { dispatchMail, mailIdle } from '../src/mail/outbox.js';
import { createTestApp, signUp } from './helpers.js';

/**
 * 비밀번호 변경은 등록 이메일 링크로만(A), 이메일 변경은 꺼 둠(B), 시험용 계정도 본인 인증 메일은 받음(D1).
 * o4o-management #45 8055624947(부장 판정). 모든 계정·주소는 시험 안에서 만든 합성 값이다.
 */
const ORIGIN = 'http://localhost:5173';
const PW = 'correct-horse-battery';
const sent: MailMessage[] = [];
const mailer: Mailer = { async send(m) { sent.push(m); } };
let t: Awaited<ReturnType<typeof createTestApp>>;

const post = (url: string, payload: object, cookie?: string) =>
  t.app.inject({ method: 'POST', url, headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) }, payload });
const cookieOf = (r: { headers: Record<string, unknown> }) =>
  ([] as string[]).concat((r.headers['set-cookie'] as string[]) ?? []).map((c) => c.split(';')[0]).join('; ');
const signIn = async (email: string, password: string) => {
  const r = await post('/api/auth/sign-in/email', { email, password });
  return { status: r.statusCode, cookie: cookieOf(r) };
};
const alive = async (cookie: string) => (await t.app.inject({ method: 'GET', url: '/api/me/mail-settings', headers: { cookie } })).statusCode === 200;
const settle = async () => {
  await mailIdle();
  while ((await dispatchMail(t.db, mailer)).claimed) {
    /* 남은 것 */
  }
};
/** My Home 의 '등록 이메일로 변경 링크 받기'와 로그인 화면의 '비밀번호 찾기'가 쓰는 같은 요청 */
const askLink = async (email: string) => {
  const n = sent.length;
  const r = await post('/api/auth/request-password-reset', { email, redirectTo: `${ORIGIN}/reset-password` });
  expect(r.statusCode).toBe(200);
  await settle();
  return { body: JSON.parse(r.body), mail: sent.slice(n).find((m) => m.to === email) ?? null };
};
const tokenOf = async (mail: MailMessage) => {
  const u = new URL(mail.text.match(/https?:\/\/\S+/)![0]);
  const go = await t.app.inject({ method: 'GET', url: u.pathname + u.search });
  expect(go.statusCode).toBe(302);
  return new URL(go.headers.location as string).searchParams.get('token')!;
};
const reset = (token: string, newPassword: string) => post('/api/auth/reset-password', { token, newPassword });
const outbox = (email: string, kind: string) =>
  t.db.select({ s: mailOutbox.status }).from(mailOutbox).where(and(eq(mailOutbox.toEmail, email), eq(mailOutbox.kind, kind)));

beforeAll(async () => {
  // 공용 Demo 보호를 켠 앱(지정되지 않은 계정에는 영향 없음)
  t = await createTestApp({ env: { DEMO_PROTECT: 'on' }, mailer });
}, 60_000);
afterAll(async () => {
  await t?.app.close();
});

describe('A. 비밀번호 변경은 등록 이메일 링크로만', () => {
  it('직접 변경은 현재 비밀번호가 맞아도 서버가 막는다', async () => {
    const c = await signUp(t, 'er-direct');
    for (const body of [
      { currentPassword: PW, newPassword: 'er-new-password-1', revokeOtherSessions: true },
      { currentPassword: PW, newPassword: 'er-new-password-1' },
    ]) {
      const r = await post('/api/auth/change-password', body, c.cookies);
      expect(r.statusCode).toBe(403);
      expect(JSON.parse(r.body).code).toBe('PASSWORD_CHANGE_BY_EMAIL');
    }
    expect((await signIn(c.email, PW)).status).toBe(200);
  });

  it('등록 이메일 링크로 바꾸면 모든 기기 로그인이 끊기고, 링크는 한 번만 쓴다. 감사에 남고 값은 남지 않는다', async () => {
    const c = await signUp(t, 'er-link');
    const other = await signIn(c.email, PW);
    const { mail } = await askLink(c.email);
    expect(mail?.subject).toContain('비밀번호');
    const token = await tokenOf(mail!);
    expect((await reset(token, 'er-link-new-pass-1')).statusCode).toBe(200);
    expect(await alive(c.cookies)).toBe(false);
    expect(await alive(other.cookie)).toBe(false);
    expect((await signIn(c.email, PW)).status).toBe(401);
    expect((await signIn(c.email, 'er-link-new-pass-1')).status).toBe(200);
    // 같은 링크는 다시 쓰지 못한다
    expect((await reset(token, 'er-link-new-pass-2')).statusCode).toBe(400);
    const logs = await t.db.select({ action: auditLogs.action, detail: auditLogs.detail }).from(auditLogs).where(eq(auditLogs.actorUserId, c.userId));
    expect(logs.filter((l) => l.action === 'account.password_changed')).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain('er-link-new');
  });

  it('없는 주소도 같은 응답이고 메일을 보내지 않는다', async () => {
    const known = await signUp(t, 'er-known');
    const a = await askLink(known.email);
    const b = await askLink(`er-nobody-${randomUUID().slice(0, 6)}@example.test`);
    expect(b.body).toEqual(a.body);
    expect(b.mail).toBeNull();
  });

  it('소셜 전용 계정도 같은 링크로 비밀번호를 만들고, 소셜 연결은 그대로 남는다', async () => {
    const email = `er-social-${randomUUID().slice(0, 8)}@example.test`;
    const { userId } = await ensureVerifiedEmailUser(t.db, { email, password: 'er-unused-pass-1', name: 'social' });
    await t.db.update(account).set({ providerId: 'google', accountId: `g-${userId}`, password: null }).where(and(eq(account.userId, userId), eq(account.providerId, 'credential')));
    expect((await signIn(email, 'er-unused-pass-1')).status).toBe(401);
    const { mail } = await askLink(email);
    expect((await reset(await tokenOf(mail!), 'er-social-pass-1')).statusCode).toBe(200);
    expect((await signIn(email, 'er-social-pass-1')).status).toBe(200);
    const providers = (await t.db.select({ p: account.providerId }).from(account).where(eq(account.userId, userId))).map((r) => r.p).sort();
    expect(providers).toEqual(['credential', 'google']);
  });
});

describe('B. 이메일 변경은 꺼져 있다', () => {
  it('change-email 은 기능 꺼짐으로 거절되고 이메일이 그대로다', async () => {
    const c = await signUp(t, 'er-email');
    const r = await post('/api/auth/change-email', { newEmail: `er-other-${randomUUID().slice(0, 6)}@example.test` }, c.cookies);
    expect(r.statusCode).toBe(400);
    expect(JSON.parse(r.body).code).toBe('CHANGE_EMAIL_DISABLED');
    const [row] = await t.db.select({ email: user.email }).from(user).where(eq(user.id, c.userId));
    expect(row!.email).toBe(c.email);
  });
});

describe('D1. 시험용(sandbox) 계정은 본인 인증 메일만 받는다', () => {
  it('비밀번호 재설정 메일이 등록 주소로 가고, 링크로 복구된다', async () => {
    const c = await signUp(t, 'er-sandbox');
    await t.db.update(user).set({ sandbox: true }).where(eq(user.id, c.userId));
    const { mail } = await askLink(c.email);
    expect(mail?.to).toBe(c.email);
    expect((await outbox(c.email, 'auth.reset')).map((r) => r.s)).toEqual(['sent']);
    expect((await reset(await tokenOf(mail!), 'er-sandbox-pass-1')).statusCode).toBe(200);
    expect((await signIn(c.email, 'er-sandbox-pass-1')).status).toBe(200);
  });
});

describe('공용 Demo 보호는 그대로', () => {
  it('Demo 계정은 직접 변경이 Demo 보호로 막히고, 재설정 메일은 같은 응답이지만 보내지 않는다(시험용 계정이어도)', async () => {
    const c = await signUp(t, 'er-demo');
    await t.db.update(user).set({ sandbox: true }).where(eq(user.id, c.userId));
    await designateDemo(t.db, { userEmails: [c.email], on: true, apply: true });
    const direct = await post('/api/auth/change-password', { currentPassword: PW, newPassword: 'er-demo-new-pass-1' }, c.cookies);
    expect(direct.statusCode).toBe(403);
    expect(JSON.parse(direct.body).code).toBe('DEMO_PROTECTED');
    const { mail } = await askLink(c.email);
    expect(mail).toBeNull();
    expect((await outbox(c.email, 'auth.reset')).map((r) => r.s)).toEqual(['skipped']);
    expect((await signIn(c.email, PW)).status).toBe(200);
  });
});
