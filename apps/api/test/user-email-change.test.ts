import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { user } from '../src/db/schema/index.js';
import { mask, userEmailChange } from '../src/scripts/user-email-change.js';
import { createTestApp, signUp } from './helpers.js';

/** 로그인 메일 바꾸기: 미리보기는 그대로 두고 메일을 가려 내며, 적용하면 같은 id·비밀번호로 새 메일 로그인, 이미 쓰는 메일이면 멈춘다 */
let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.app.close();
});

const signIn = (email: string) =>
  t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: 'http://localhost:5173' }, payload: { email, password: 'correct-horse-battery' } });

describe('user-email-change', () => {
  it('미리보기 → 적용, 같은 id 로 새 메일 로그인', async () => {
    const u = await signUp(t, 'email-move');
    const to = `moved-${u.userId.slice(0, 8)}@example.test`;
    const preview = await userEmailChange(t.db, u.email.toUpperCase(), to, false);
    expect(preview).toMatchObject({ ok: true, credential: true, socialLinks: 0, changed: false });
    expect(preview.ok && preview.sessions).toBeGreaterThan(0);
    expect(JSON.stringify(preview)).not.toContain(u.email);
    expect(JSON.stringify(preview)).not.toContain(to);
    expect((await t.db.select().from(user).where(eq(user.id, u.userId)))[0]?.email).toBe(u.email);

    expect(await userEmailChange(t.db, u.email, to, true)).toMatchObject({ ok: true, changed: true });
    const [row] = await t.db.select().from(user).where(eq(user.id, u.userId));
    expect(row).toMatchObject({ email: to, emailVerified: true });
    expect((await signIn(to)).statusCode).toBe(200);
    expect((await signIn(u.email)).statusCode).not.toBe(200);
  });

  it('새 메일을 이미 쓰거나 옛 메일이 없으면 멈춘다', async () => {
    const a = await signUp(t, 'email-a');
    const b = await signUp(t, 'email-b');
    expect(await userEmailChange(t.db, a.email, b.email, true)).toMatchObject({ ok: false });
    expect(await userEmailChange(t.db, 'nobody@example.test', 'x@example.test', true)).toMatchObject({ ok: false });
    expect(await userEmailChange(t.db, a.email, 'not-an-email', true)).toMatchObject({ ok: false });
    expect((await t.db.select().from(user).where(eq(user.id, a.userId)))[0]?.email).toBe(a.email);
    expect(mask('owner@example.test')).toBe('ow***@e***');
  });
});
