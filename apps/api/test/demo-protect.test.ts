import { ORG_HEADER } from '@o4o-retail/shared';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_BLOCKED, demoBlockedEmails, designateDemo, isDemoOrg, isDemoUser } from '../src/demo.js';
import { mailOutbox, storeMessages, storeSites, subscriptions } from '../src/db/schema/index.js';
import { resolveOrgScope } from '../src/http/context.js';
import { dispatchMail, sendDirect } from '../src/mail/outbox.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 공용 체험(Demo) 보호(o4o-management #36 8023211100 1번 개발 1): 서버·권한.
 * 모든 계정·매장·주소는 시험 안에서 만든 합성 값이다(운영·심사 계정을 쓰지 않는다).
 */
type App = Awaited<ReturnType<typeof createTestApp>>;
const ORIGIN = 'http://localhost:5173';
let t: App;
let admin: Client;
let owner: Client; // Demo 경영자(공용)
let consumer: Client; // Demo 소비자(공용)
let operator: Client; // 지정 운영자 알림을 받는 Demo 계정(DEMO_MAIL_ALLOW)
let reviewer: Client; // 기존 심사 흐름 계정(Demo 아님)
let real: Client; // 일반 회원
let realCustomer: Client; // 일반 소비자
let demoStore: string;
let reviewStore: string;
let realStore: string;
let earlyThread: string;
let sent: string[] = [];
const mailer = { async send(m: { to: string }) { sent.push(m.to); } };

const sandboxOrg = async (c: Client, kind: 'store' | 'supplier', name: string) => {
  const r = await c.request('POST', '/api/organizations', { body: { kind, name } });
  expect((await admin.request('POST', `/api/admin/organizations/${r.body.id}/sandbox`, { body: { sandbox: true } })).status).toBe(200);
  expect((await admin.request('POST', `/api/admin/organizations/${r.body.id}/approve`)).status).toBe(200);
  await t.db.insert(subscriptions).values({ orgId: r.body.id, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) });
  return r.body.id as string;
};
const site = (orgId: string, slug: string, by: string) => t.db.insert(storeSites).values({ orgId, slug, title: slug, enabled: true, updatedBy: by });
/** better-auth 경로(로그인한 본인 쿠키) */
const authPost = (c: Client, path: string, payload: object) =>
  t.app.inject({ method: 'POST', url: `/api/auth${path}`, headers: { cookie: c.cookies, origin: ORIGIN }, payload });
const ask = (c: Client, storeSlug: string, body = '합성 문의입니다') => c.request('POST', '/api/me/store-messages', { body: { storeSlug, body } });

beforeAll(async () => {
  t = await createTestApp({ env: { SUBSCRIPTION_ENFORCEMENT: 'on', DEMO_PROTECT: 'on', DEMO_MAIL_ALLOW: 'placeholder@example.test' }, mailer });
  admin = await signUp(t, 'dm-admin');
  await makeAdmin(t, admin);
  owner = await signUp(t, 'dm-owner');
  consumer = await signUp(t, 'dm-consumer');
  operator = await signUp(t, 'dm-operator');
  reviewer = await signUp(t, 'dm-review');
  real = await signUp(t, 'dm-real');
  realCustomer = await signUp(t, 'dm-cust');

  // 지정 운영자 주소는 시험마다 새로 만든 합성 주소라 여기서 다시 설정한다
  const { configureDemo } = await import('../src/demo.js');
  configureDemo({ on: true, mailAllow: [operator.email] });

  demoStore = await sandboxOrg(owner, 'store', '합성 Demo 매장');
  reviewStore = await sandboxOrg(reviewer, 'store', '합성 심사 매장');
  realStore = await activeOrg(admin, real, 'store', '합성 실제 매장');
  await t.db.insert(subscriptions).values({ orgId: realStore, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) });
  await site(demoStore, `demo-${randomUUID().slice(0, 6)}`, owner.userId);
  await site(reviewStore, `rev-${randomUUID().slice(0, 6)}`, reviewer.userId);
  await site(realStore, `real-${randomUUID().slice(0, 6)}`, real.userId);

  // Demo 로 지정하기 전에 일반 계정이 남긴 문의(통합 검증 (A)). 지정 뒤 Demo 경영자에게 보이면 안 된다
  const [early] = await t.db.insert(storeMessages).values({ orgId: demoStore, userId: realCustomer.userId, body: '합성 지정 전 일반 문의', kind: 'question', lastAt: new Date() }).returning({ id: storeMessages.id });
  earlyThread = early!.id;

  await designateDemo(t.db, { userEmails: [owner.email, consumer.email, operator.email], orgIds: [demoStore], on: true, apply: true });
});

afterAll(async () => {
  // 지정 전 일반 계정 문의는 격리 점검이 잡아야 하는 섞인 자료다. 이 파일 밖의 격리 점검 시험에 남지 않게 지운다
  if (earlyThread) await t?.db.delete(storeMessages).where(eq(storeMessages.id, earlyThread));
  await t?.app.close();
});

const slugOf = async (orgId: string) => (await t.db.query.storeSites.findFirst({ where: eq(storeSites.orgId, orgId) }))!.slug;

describe('지정', () => {
  it('미리 보기는 바꾸지 않고, 실제 매장은 Demo 매장으로 지정할 수 없다', async () => {
    const preview = await designateDemo(t.db, { orgIds: [reviewStore], on: true, apply: false });
    expect(preview.orgs[0]!.demo).toBe(false);
    // 실제 직원(공용 계정 아님)이 있는 공개 매장은 지정되지 않는다(공개 시범매장 지정 조건은 demo-public-store.test.ts)
    await expect(designateDemo(t.db, { orgIds: [realStore], on: true, apply: true })).rejects.toMatchObject({ code: 'REAL_MEMBERS' });
  });

  it('/api/me 에 Demo 표시가 붙고, 일반 계정에는 붙지 않는다', async () => {
    const me = await owner.request('GET', '/api/me');
    expect(me.body.demo).toBe(true);
    expect(me.body.memberships.find((m: { orgId: string }) => m.orgId === demoStore).demo).toBe(true);
    const other = await reviewer.request('GET', '/api/me');
    expect(other.body.demo).toBe(false);
    expect(other.body.memberships.find((m: { orgId: string }) => m.orgId === reviewStore).demo).toBeUndefined();
  });
});

describe('계정 보호', () => {
  it('비밀번호·메일·이름·소셜 연결·탈퇴·다른 기기 로그아웃을 막는다', async () => {
    const cases: [string, object][] = [
      ['/change-password', { currentPassword: 'correct-horse-battery', newPassword: 'another-horse-battery' }],
      ['/change-email', { newEmail: `x-${randomUUID().slice(0, 6)}@example.test` }],
      ['/update-user', { name: '바뀐 이름' }],
      ['/link-social', { provider: 'google' }],
      ['/unlink-account', { providerId: 'google' }],
      ['/delete-user', {}],
      ['/revoke-other-sessions', {}],
      ['/revoke-sessions', {}],
    ];
    for (const [path, body] of cases) {
      const r = await authPost(owner, path, body);
      expect([r.statusCode, path]).toEqual([403, path]);
      expect(JSON.parse(r.body).code).toBe('DEMO_PROTECTED');
    }
    expect((await owner.request('POST', '/api/me/withdraw', { body: { confirm: true } })).body.error.code).toBe('DEMO_PROTECTED');
    // 그대로 로그인할 수 있다(비밀번호가 바뀌지 않았다)
    const again = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: ORIGIN }, payload: { email: owner.email, password: 'correct-horse-battery' } });
    expect(again.statusCode).toBe(200);
  });

  it('새 사업체 만들기·초대 수락을 막는다', async () => {
    expect((await consumer.request('POST', '/api/organizations', { body: { kind: 'store', name: '합성 새 매장' } })).body.error.code).toBe('DEMO_PROTECTED');
    expect((await consumer.request('POST', '/api/invitations/accept', { body: { token: 'x'.repeat(43) } })).body.error.code).toBe('DEMO_PROTECTED');
  });

  it('일반 계정의 같은 작업은 그대로 된다(회귀)', async () => {
    const r = await authPost(real, '/update-user', { name: '합성 일반 이름' });
    expect(r.statusCode).toBe(200);
  });
});

describe('매장 보호(웹·API·MCP 공통 resolveOrgScope)', () => {
  it('막는 권한은 모두 DEMO_PROTECTED 이고, Demo 매장에 들어온 일반 계정도 막힌다', async () => {
    const actor = { userId: owner.userId, via: 'session' as const };
    for (const p of DEMO_BLOCKED) {
      await expect(resolveOrgScope(t.db, actor as never, demoStore, p)).rejects.toMatchObject({ code: expect.stringMatching(/^(DEMO_PROTECTED|FORBIDDEN|ORG_KIND)/) });
    }
    // 역할·종류로 쓸 수 있는 권한 중 대표 몇 개는 반드시 DEMO_PROTECTED
    for (const p of ['orders.submit', 'billing.manage', 'pc.use', 'members.invite', 'org.transfer', 'channels.manage'] as const) {
      await expect(resolveOrgScope(t.db, actor as never, demoStore, p)).rejects.toMatchObject({ code: 'DEMO_PROTECTED' });
    }
  });

  it('HTTP: 초대·소유권·결제·공개 채널·파일 올리기를 막는다', async () => {
    const calls: [string, string, object][] = [
      ['POST', '/api/org/invitations', { email: 'someone@example.test', role: 'staff' }],
      ['POST', '/api/org/transfer-owner', { userId: randomUUID() }],
      ['POST', '/api/org/billing/cancel', {}],
      ['POST', '/api/org/profile', { name: '바꾼 매장 이름' }],
      ['POST', '/api/org/content-assets', { name: 'a.png', mimeType: 'image/png', dataBase64: 'iVBORw0KGgo=' }],
    ];
    for (const [m, url, body] of calls) {
      const r = await owner.request(m as 'POST', url, { org: demoStore, body });
      expect([r.status, r.body.error?.code, url]).toEqual([403, 'DEMO_PROTECTED', url]);
    }
  });

  it('합성 영역은 허용: 비공개 글 초안을 저장하고 다시 본다', async () => {
    const r = await owner.request('POST', '/api/org/contents', { org: demoStore, body: { requestId: randomUUID(), title: '합성 Demo 글', body: '<p>합성</p>' } });
    expect(r.status).toBeLessThan(300);
    const list = await owner.request('GET', '/api/org/contents', { org: demoStore });
    expect(JSON.stringify(list.body)).toContain('합성 Demo 글');
  });

  it('다른 매장(실제·심사)에는 들어가지 못한다', async () => {
    for (const org of [realStore, reviewStore]) {
      expect((await owner.request('GET', '/api/org/contents', { org })).status).toBe(403);
    }
  });
});

describe('문의·답변', () => {
  it('Demo 소비자는 Demo 매장에만 문의하고, 실제·심사 매장은 찾을 수 없다', async () => {
    const ok = await ask(consumer, await slugOf(demoStore));
    expect(ok.status).toBeLessThan(300);
    for (const org of [realStore, reviewStore]) {
      expect((await ask(consumer, await slugOf(org))).body.error.code).toBe('STORE_NOT_FOUND');
    }
  });

  it('일반 소비자는 Demo 매장을 찾을 수 없고, 실제 매장 문의는 그대로 된다(회귀)', async () => {
    expect((await ask(realCustomer, await slugOf(demoStore))).body.error.code).toBe('STORE_NOT_FOUND');
    expect((await ask(realCustomer, await slugOf(realStore))).status).toBeLessThan(300);
  });

  it('Demo 매장은 Demo 문의에 답하고, 다른 Demo 계정도 같은 사례를 본다', async () => {
    const box = await owner.request('GET', '/api/org/store-messages', { org: demoStore });
    const thread = (box.body.items ?? box.body).find((x: { body: string }) => x.body === '합성 문의입니다');
    expect(thread).toBeTruthy();
    expect((await owner.request('POST', `/api/org/store-messages/${thread.id}/reply`, { org: demoStore, body: { reply: '합성 답변입니다' } })).status).toBe(200);
    const mine = await consumer.request('GET', '/api/me/store-messages');
    expect(JSON.stringify(mine.body)).toContain('합성 답변입니다');
  });
});

describe('지정 전 일반 계정 문의(통합 검증 A)', () => {

  it('Demo 매장 목록·답변·처리에서 보이지 않는다(웹·MCP 같은 함수)', async () => {
    const box = await owner.request('GET', '/api/org/store-messages', { org: demoStore });
    expect(JSON.stringify(box.body)).not.toContain('합성 지정 전 일반 문의');
    expect((await owner.request('POST', `/api/org/store-messages/${earlyThread}/reply`, { org: demoStore, body: { reply: '합성' } })).status).toBe(404);
    expect((await owner.request('POST', `/api/org/store-messages/${earlyThread}/close`, { org: demoStore })).status).toBe(404);
  });
});

describe('판정 실패 시 닫힘', () => {
  it('조회가 실패하면 Demo 로 보고, 메일 주소는 모두 보내지 않는다', async () => {
    const broken = { select() { throw new Error('합성 조회 실패'); } } as never;
    expect(await isDemoUser(broken, real.userId)).toBe(true);
    expect(await isDemoOrg(broken, realStore)).toBe(true);
    expect([...(await demoBlockedEmails(broken, [real.email]))]).toEqual([real.email.toLowerCase()]);
  });
});

describe('메일(모의 발송기)', () => {
  it('Demo 계정 주소로는 보내지 않고, 지정 운영자 주소만 보낸다. 일반 계정은 그대로', async () => {
    sent = [];
    const msg = (to: string) => ({ to, subject: '합성 제목', text: '합성', html: '<p>합성</p>' });
    expect(await sendDirect(t.db, mailer, 'auth.reset', msg(consumer.email))).toBe(false);
    expect(await sendDirect(t.db, mailer, 'auth.reset', msg(operator.email))).toBe(true);
    expect(await sendDirect(t.db, mailer, 'auth.reset', msg(real.email))).toBe(true);
    expect(sent).toEqual([operator.email, real.email]);
  });

  it('비밀번호 찾기는 같은 응답이고 Demo 주소로 메일이 나가지 않는다', async () => {
    sent = [];
    const r = await t.app.inject({ method: 'POST', url: '/api/auth/request-password-reset', headers: { origin: ORIGIN }, payload: { email: owner.email, redirectTo: `${ORIGIN}/reset-password` } });
    expect(r.statusCode).toBe(200);
    await dispatchMail(t.db, mailer, { limit: 500 });
    expect(sent).not.toContain(owner.email);
    const rows = await t.db.select().from(mailOutbox).where(and(eq(mailOutbox.toEmail, owner.email), eq(mailOutbox.kind, 'auth.reset')));
    expect(rows.map((x) => x.status)).toEqual(['skipped']);
  });

  it('문의 답변 알림 메일도 Demo 소비자에게는 나가지 않는다', async () => {
    sent = [];
    await dispatchMail(t.db, mailer, { limit: 200 });
    expect(sent).not.toContain(consumer.email);
  });
});

describe('꺼짐(DEMO_PROTECT=off) 회귀', () => {
  it('표시가 있어도 꺼져 있으면 지금처럼 동작한다', async () => {
    const off = await createTestApp({ mailer });
    try {
      // 같은 DB·같은 계정. 꺼짐에서는 Demo 판정을 하지 않는다
      const me = await t.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: owner.cookies } });
      expect(JSON.parse(me.body).demo).toBe(false);
      // 매장 범위의 Demo 표시도 꺼진다(기본 자료 보호 등 scope.org.demo 를 보는 곳이 함께 꺼진다)
      const scope = await resolveOrgScope(t.db, { userId: owner.userId, via: 'session' } as never, demoStore, 'org.read');
      expect(scope.org.demo).toBe(false);
      const r = await off.app.inject({ method: 'POST', url: '/api/org/profile', headers: { cookie: owner.cookies, [ORG_HEADER]: demoStore }, payload: { name: '합성 Demo 매장' } });
      expect(r.statusCode).toBe(200);
      sent = [];
      expect(await sendDirect(t.db, mailer, 'auth.reset', { to: consumer.email, subject: 's', text: 't', html: '<p>h</p>' })).toBe(true);
    } finally {
      await off.app.close();
    }
  });
});

describe('격리 점검(--isolation-check)과 Demo', () => {
  it('Demo 계정끼리의 문의는 섞인 자료로 세지 않고, 지정 전 일반 계정 문의만 잡는다', async () => {
    const { checkIsolation } = await import('../src/scripts/review-seed.js');
    const demoThreads = await t.db.execute<{ n: number }>(sql`select count(*)::int as n from store_messages where org_id = ${demoStore} and id <> ${earlyThread}`);
    expect(demoThreads.rows[0]!.n).toBeGreaterThan(0);
    const before = (await checkIsolation(t.db)).leaks.storeMessagesFromReal;
    await t.db.delete(storeMessages).where(eq(storeMessages.id, earlyThread));
    const after = (await checkIsolation(t.db)).leaks.storeMessagesFromReal;
    expect(before - after).toBe(1);
    // Demo 문의가 남아 있어도 이 매장 몫으로는 0건
    const left = await t.db.execute<{ n: number }>(sql`select count(*)::int as n from store_messages where org_id = ${demoStore}`);
    expect(left.rows[0]!.n).toBeGreaterThan(0);
    expect(after).toBe(0);
  });
});
