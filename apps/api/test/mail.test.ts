import { eq, sql } from 'drizzle-orm';
import { requiredNoticeKinds } from '@o4o-retail/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mailOutbox, user } from '../src/db/schema/index.js';
import type { Mailer, MailMessage } from '../src/mail/mailer.js';
import { dispatchMail, mailIdle, MAX_ATTEMPTS } from '../src/mail/outbox.js';
import { addDays, kstToday } from '../src/policy.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/** 메일: 가입 인증, 비밀번호 찾기, 초대 메일, 업무 알림 메일 대기열·재시도, 수신 설정, 운영자 기록 */

function fakeMailer() {
  const sent: MailMessage[] = [];
  const state = { fail: false };
  const mailer: Mailer = {
    async send(m) {
      if (state.fail) throw Object.assign(new Error('boom user@example.test'), { code: 'ECONNECTION' });
      sent.push(m);
    },
  };
  return { mailer, sent, state };
}

const linkIn = (m: MailMessage) => m.text.match(/https?:\/\/\S+/)![0];
const pathOf = (url: string) => {
  const u = new URL(url);
  return u.pathname + u.search;
};

describe('메일', () => {
  const fake = fakeMailer();
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let admin: Client;

  beforeAll(async () => {
    t = await createTestApp({ mailer: fake.mailer });
    admin = await signUp(t, 'mail-admin');
    await makeAdmin(t, admin);
  });
  afterAll(async () => {
    await t.app.close();
  });

  /** 응답 뒤 한 번 보내기가 끝나도록 남은 것을 마저 보낸다 */
  const settle = async () => {
    await mailIdle();
    while ((await dispatchMail(t.db, fake.mailer)).claimed) {
      /* 남은 것 모두 */
    }
  };
  /** 직원 초대 → 초대 이메일로 가입 → 수락 (경영자에게 '구성원 승인 요청' 알림이 생긴다) */
  const inviteAndAccept = async (owner: Client, org: string) => {
    const staffEmail = `mail-staff-${Math.random().toString(36).slice(2, 10)}@example.test`;
    const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: staffEmail, role: 'staff' } });
    expect(inv.status).toBe(201);
    const { cookie } = await signUpAndVerify(staffEmail);
    const accepted = await t.app.inject({ method: 'POST', url: '/api/invitations/accept', headers: { cookie }, payload: { token: inv.body.token } });
    expect(accepted.statusCode).toBe(200);
    return { staffEmail, inv: inv.body as { token: string; mailed: boolean } };
  };
  /** 이메일 가입 → 인증 메일 링크 → 로그인(인증을 마쳐야 세션이 생긴다) */
  const signUpAndVerify = async (email: string) => {
    const up = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin: 'http://localhost:5173' },
      payload: { email, password: 'correct-horse-battery', name: 'staff' },
    });
    expect(up.statusCode).toBe(200);
    const mail = fake.sent.find((m) => m.to === email && m.subject.includes('이메일 주소'))!;
    const go = await t.app.inject({ method: 'GET', url: pathOf(linkIn(mail)) });
    expect([200, 302]).toContain(go.statusCode);
    const cookie = ([] as string[]).concat(go.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
    expect(cookie).toContain('session_token');
    return { cookie };
  };
  const verify = (c: Client) => t.db.update(user).set({ emailVerified: true }).where(eq(user.id, c.userId));

  it('메일이 켜져 있음을 알린다', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/api/public/features' });
    expect(r.json()).toEqual({ mail: true, social: [] });
  });

  it('가입하면 인증 메일이 가고, 인증 전에는 로그인되지 않으며 링크로 인증하면 가입이 끝난다', async () => {
    const email = `verify-${Math.random().toString(36).slice(2, 10)}@example.test`;
    const signIn = () =>
      t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: 'http://localhost:5173' }, payload: { email, password: 'correct-horse-battery' } });
    const up = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin: 'http://localhost:5173' },
      payload: { email, password: 'correct-horse-battery', name: 'verify' },
    });
    expect(up.statusCode).toBe(200);
    // 가입 신청만으로는 세션이 생기지 않는다
    expect(String(up.headers['set-cookie'] ?? '')).not.toContain('session_token=');
    const mail = fake.sent.find((m) => m.to === email && m.subject.includes('이메일 주소'));
    expect(mail).toBeDefined();
    expect(mail!.html).not.toContain('<script');
    // 인증 전 로그인은 막히고 인증 메일을 다시 보낸다
    const before = fake.sent.filter((m) => m.to === email).length;
    const early = await signIn();
    expect(early.statusCode).toBe(403);
    expect(early.json().code).toBe('EMAIL_NOT_VERIFIED');
    expect(fake.sent.filter((m) => m.to === email).length).toBe(before + 1);
    // 링크로 인증하면 로그인된다
    const r = await t.app.inject({ method: 'GET', url: pathOf(linkIn(mail!)) });
    expect([200, 302]).toContain(r.statusCode);
    expect((await signIn()).statusCode).toBe(200);
    const [row] = await t.db.select({ v: user.emailVerified }).from(user).where(eq(user.email, email));
    expect(row!.v).toBe(true);
    // 기록에는 본문(토큰)을 남기지 않는다
    const rows = await t.db.select().from(mailOutbox).where(eq(mailOutbox.toEmail, email));
    expect(rows.find((x) => x.kind === 'auth.verify')).toMatchObject({ status: 'sent', bodyText: null, bodyHtml: null });
  });

  it('인증을 마치지 않은 회원에게는 로그인 세션을 만들지 않는다', async () => {
    const c = await signUp(t, 'unverified-old');
    await t.db.update(user).set({ emailVerified: false }).where(eq(user.id, c.userId));
    // 새 세션은 만들지 않는다
    const again = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { origin: 'http://localhost:5173' },
      payload: { email: c.email, password: 'correct-horse-battery' },
    });
    expect(again.statusCode).toBe(403);
  });

  it('비밀번호 찾기: 메일 링크로 새 비밀번호를 정하고, 기존 로그인은 끊긴다. 없는 주소도 같은 응답', async () => {
    const c = await signUp(t, 'reset');
    const ask = (email: string) =>
      t.app.inject({
        method: 'POST',
        url: '/api/auth/request-password-reset',
        headers: { origin: 'http://localhost:5173' },
        payload: { email, redirectTo: 'http://localhost:5173/reset-password' },
      });
    const before = fake.sent.length;
    const none = await ask('nobody-here@example.test');
    expect(none.statusCode).toBe(200);
    expect(fake.sent.length).toBe(before);

    expect((await ask(c.email)).statusCode).toBe(200);
    const mail = fake.sent.find((m) => m.to === c.email && m.subject.includes('비밀번호'));
    expect(mail).toBeDefined();
    const go = await t.app.inject({ method: 'GET', url: pathOf(linkIn(mail!)) });
    expect(go.statusCode).toBe(302);
    const token = new URL(go.headers.location as string).searchParams.get('token');
    expect(token).toBeTruthy();
    const reset = await t.app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      headers: { origin: 'http://localhost:5173' },
      payload: { newPassword: 'new-correct-horse-1', token },
    });
    expect(reset.statusCode).toBe(200);
    // 기존 세션은 끊긴다
    expect((await c.request('GET', '/api/me/mail-settings')).status).toBe(401);
    const signIn = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { origin: 'http://localhost:5173' },
      payload: { email: c.email, password: 'new-correct-horse-1' },
    });
    expect(signIn.statusCode).toBe(200);
  });

  it('초대하면 초대 메일이 가고 링크로 초대를 받을 수 있다. 구성원 승인 요청은 인증된 경영자에게 알림 메일로 간다', async () => {
    const owner = await signUp(t, 'mail-owner');
    await verify(owner);
    const org = await activeOrg(admin, owner, 'store', '메일 시험 매장');
    const { staffEmail, inv } = await inviteAndAccept(owner, org);
    expect(inv.mailed).toBe(true);
    const mail = fake.sent.find((m) => m.to === staffEmail)!;
    expect(mail.subject).toContain('메일 시험 매장');
    expect(linkIn(mail)).toBe(`http://localhost:5173/?invite=${encodeURIComponent(inv.token)}`);
    await settle();
    const notice = fake.sent.find((m) => m.to === owner.email && m.subject.includes('구성원 승인 요청'));
    expect(notice).toBeDefined();
    expect(notice!.subject).toContain('메일 시험 매장');
    expect(linkIn(notice!)).toBe(`http://localhost:5173/?org=${org}`);
    // 직원 본인은 구성원 승인 요청 메일을 받지 않는다
    expect(fake.sent.some((m) => m.to === staffEmail && m.subject.includes('구성원'))).toBe(false);
    // 일반 알림 메일은 안내 문구만(내용은 로그인해서 본다), 보낸 뒤 본문을 남기지 않는다
    expect(notice!.text).toContain('새 알림이 있습니다');
    expect(notice!.text).not.toContain(staffEmail);
    const sentRows = await t.db.select().from(mailOutbox).where(eq(mailOutbox.toEmail, owner.email));
    expect(sentRows.filter((r) => r.status === 'sent').length).toBeGreaterThan(0);
    for (const r of sentRows.filter((x) => x.status === 'sent')) expect([r.bodyText, r.bodyHtml]).toEqual([null, null]);
  });

  it('알림 메일을 끄면 쌓이지 않는다', async () => {
    const owner = await signUp(t, 'mail-off');
    await verify(owner);
    expect((await owner.request('POST', '/api/me/mail-settings', { body: { notifyEmail: false } })).body).toEqual({ notifyEmail: false });
    const org = await activeOrg(admin, owner, 'store', '메일 끈 매장');
    expect((await owner.request('GET', '/api/me/mail-settings')).body.notifyEmail).toBe(false);
    await inviteAndAccept(owner, org);
    const rows = await t.db.select().from(mailOutbox).where(eq(mailOutbox.toEmail, owner.email));
    // 일반 업무 알림은 쌓이지 않고, 법적 고지 성격의 알림(사업 참여 승인 결과)만 설정과 관계없이 간다
    const notices = rows.filter((x) => x.kind.startsWith('notice:')).map((x) => x.kind);
    expect(notices.filter((k) => !requiredNoticeKinds.includes(k.slice('notice:'.length) as never))).toEqual([]);
    expect(notices).toContain('notice:org.status');
  });

  it('보내기에 실패하면 늦춰서 다시 시도하고, 정한 횟수를 넘으면 실패로 남긴다', async () => {
    await settle();
    const [row] = await t.db
      .insert(mailOutbox)
      .values({ kind: 'notice:order.submitted', toEmail: 'retry@example.test', subject: 's', bodyText: 't', bodyHtml: '<p>t</p>' })
      .returning();
    fake.state.fail = true;
    try {
      // DB 시각(마이크로초)과 JS 시각(밀리초) 차이로 방금 쌓은 행을 놓치지 않게 1초 뒤로 본다
      let now = new Date(Date.now() + 1000);
      for (let i = 1; i <= MAX_ATTEMPTS; i++) {
        await dispatchMail(t.db, fake.mailer, { now });
        const [cur] = await t.db.select().from(mailOutbox).where(eq(mailOutbox.id, row!.id));
        expect(cur!.attempts).toBe(i);
        expect(cur!.status).toBe(i < MAX_ATTEMPTS ? 'pending' : 'failed');
        // 기록되는 오류에는 주소를 넣지 않는다
        expect(cur!.lastError).toBe('ECONNECTION');
        // 아직 다음 시도 시각 전이면 잡지 않는다
        expect((await dispatchMail(t.db, fake.mailer, { now })).claimed).toBe(0);
        now = new Date(cur!.nextAttemptAt.getTime() + 1000);
      }
    } finally {
      fake.state.fail = false;
    }
  });

  it('운영자는 최근 메일 기록을 본다(주소 가림). 일반 사용자는 못 본다', async () => {
    const r = await admin.request('GET', '/api/admin/mail');
    expect(r.status).toBe(200);
    expect(r.body.mailEnabled).toBe(true);
    expect(r.body.items.length).toBeGreaterThan(0);
    for (const it of r.body.items) expect(it.toEmail).toMatch(/^.{2}\*+@/);
    expect(r.body.counts.failed).toBeGreaterThanOrEqual(1);
    const someone = await signUp(t, 'mail-nobody');
    expect((await someone.request('GET', '/api/admin/mail')).status).toBe(403);
  });

  it('약관 개정 게시는 알림 메일을 끈 회원에게도 개별 통지 메일을 보낸다', async () => {
    const off = await signUp(t, 'mail-policy');
    await off.request('POST', '/api/me/mail-settings', { body: { notifyEmail: false } });
    const mk = async (body: Record<string, unknown>) => (await admin.request('POST', '/api/admin/policies', { body: { kind: 'terms', title: '이용약관', content: '시험용 가상 약관 본문입니다.', ...body } })).body.id as string;
    try {
      const v1 = await mk({ effectiveDate: kstToday() });
      expect((await admin.request('POST', `/api/admin/policies/${v1}/publish`)).status).toBe(200);
      const v2 = await mk({ effectiveDate: addDays(kstToday(), 30), changeType: 'major', changeReason: '책임 범위 변경', content: '시험용 가상 약관 본문입니다. 바뀐 조항.' });
      const pub = await admin.request('POST', `/api/admin/policies/${v2}/publish`);
      expect(pub.body.mailed).toBeGreaterThan(0);
      const rows = await t.db.select().from(mailOutbox).where(eq(mailOutbox.userId, off.userId));
      const notice = rows.find((r) => r.kind === 'policy:notice');
      expect(notice?.subject).toContain('이용약관 개정 안내');
      expect(notice?.bodyText).toContain('책임 범위 변경');
      expect(notice?.bodyText).toContain('수신 설정과 관계없이');
      // 시행 전에 게시를 취소하면 개정 안내를 받은 사람에게 취소 안내가 간다
      const wd = await admin.request('POST', `/api/admin/policies/${v2}/withdraw`);
      expect(wd.status).toBe(200);
      expect(wd.body.mailed).toBe(pub.body.mailed);
      const after = await t.db.select().from(mailOutbox).where(eq(mailOutbox.userId, off.userId));
      const cancel = after.find((r) => r.kind === 'policy:withdrawn');
      expect(cancel?.subject).toContain('이용약관 개정 취소 안내');
      expect(cancel?.bodyText).toContain('시행되지 않습니다');
      expect(cancel?.bodyText).toMatch(/시행 중인 \d+판이 그대로/);
      await settle();
    } finally {
      await t.db.execute(sql`truncate policy_notices, policy_acceptances, policy_documents`);
    }
  });
});

describe('메일 꺼짐', () => {
  it('SMTP 가 없으면 메일 없이 동작한다(초대는 링크만, 대기열에 쌓지 않음)', async () => {
    const t = await createTestApp({ mailer: null });
    try {
      expect((await t.app.inject({ method: 'GET', url: '/api/public/features' })).json()).toEqual({ mail: false, social: [] });
      const admin = await signUp(t, 'nomail-admin');
      await makeAdmin(t, admin);
      const owner = await signUp(t, 'nomail-owner');
      await t.db.update(user).set({ emailVerified: true }).where(eq(user.id, owner.userId));
      const org = await activeOrg(admin, owner, 'store', '메일 없는 매장');
      const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: `nm-${Date.now()}@example.test`, role: 'staff' } });
      expect(inv.status).toBe(201);
      expect(inv.body.mailed).toBe(false);
      expect(inv.body.token).toBeTruthy();
      const rows = await t.db.select().from(mailOutbox).where(eq(mailOutbox.orgId, org));
      expect(rows).toHaveLength(0);
    } finally {
      await t.app.close();
    }
  });
});
