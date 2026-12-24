import { mailedNotificationKinds, ORG_HEADER, requiredNoticeKinds } from '@o4o-retail/shared';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withdrawAccount } from '../src/account.js';
import { viewerSandbox } from '../src/db/sandbox.js';
import { contentItems, mailOutbox, organizations, storeListings, subscriptions } from '../src/db/schema/index.js';
import { resolveOrgScope } from '../src/http/context.js';
import { queueNoticeMails } from '../src/mail/outbox.js';
import { runRetention } from '../src/retention.js';
import { TRIAL_BLOCKED, TRIAL_DAYS } from '../src/trial.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 체험 매장(o4o-management #36 개발 1): 체험자별 서버 저장·재개와 격리, 실제 거래·발송 차단.
 * 모든 자료는 시험 안에서 만든 합성 값이다.
 */
type App = Awaited<ReturnType<typeof createTestApp>>;
let t: App;
let admin: Client;
let a: Client; // 체험자 A
let b: Client; // 체험자 B
let real: Client; // 일반 회원(실제 매장)
let reviewer: Client; // 심사용(시험·심사용 사업체) 계정
let trialA: string;
let trialB: string;
let realStore: string;
let reviewStore: string;
let sbxProduct: string;
let realProduct: string;

/** 같은 계정으로 다시 로그인(새 세션). 다시 접속해 이어서 보는지 확인한다 */
async function relogin(c: Client): Promise<Client> {
  const res = await t.app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: 'http://localhost:5173' }, payload: { email: c.email, password: 'correct-horse-battery' } });
  expect(res.statusCode).toBe(200);
  const set = res.headers['set-cookie'];
  const cookies = (Array.isArray(set) ? set : [set ?? '']).map((x) => x.split(';')[0]).join('; ');
  expect(cookies).not.toBe(c.cookies);
  return {
    ...c,
    cookies,
    async request(method, url, opts = {}) {
      const r = await t.app.inject({ method, url, headers: { cookie: cookies, ...(opts.org ? { [ORG_HEADER]: opts.org } : {}) }, ...(opts.body !== undefined ? { payload: opts.body as object } : {}) });
      return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
    },
  };
}

const draft = (c: Client, org: string, title: string) =>
  c.request('POST', '/api/org/contents', { org, body: { requestId: randomUUID(), title, body: '<p>합성 초안</p>' } });

beforeAll(async () => {
  // 구독 제한을 켠 상태: 체험 매장은 구독 없이도 체험 범위를 쓴다
  // 메일은 가짜 발송기(아무 데도 보내지 않는다). 사업체 알림 메일 대기열이 켜진 상태에서 확인한다
  t = await createTestApp({ env: { SUBSCRIPTION_ENFORCEMENT: 'on', TRIAL_STORE: 'on' }, mailer: { async send() {} } });
  admin = await signUp(t, 'tr-admin');
  await makeAdmin(t, admin);
  a = await signUp(t, 'tr-a');
  b = await signUp(t, 'tr-b');
  real = await signUp(t, 'tr-real');
  reviewer = await signUp(t, 'tr-review');

  // 일반 회원: 실제 매장(구독 중)·실제 공급자 상품
  realStore = await activeOrg(admin, real, 'store', '합성 실제 매장');
  await t.db.insert(subscriptions).values({ orgId: realStore, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) });
  const realSupplier = await activeOrg(admin, real, 'supplier', '합성 실제 공급자');
  const rp = await real.request('POST', '/api/org/products', { org: realSupplier, body: { name: '합성 실제 상품', barcode: '8809990000012' } });
  realProduct = rp.body.id;
  expect((await admin.request('POST', `/api/admin/products/${realProduct}/review`, { body: { decision: 'verified' } })).status).toBe(200);
  await real.request('POST', '/api/org/listings', { org: realStore, body: { productId: realProduct, priceWon: 1000 } });

  // 심사용(시험·심사용) 매장·공급자: 승인 전에 운영자가 지정하는 기존 흐름
  const mk = async (kind: 'store' | 'supplier', name: string) => {
    const c = await reviewer.request('POST', '/api/organizations', { body: { kind, name } });
    expect((await admin.request('POST', `/api/admin/organizations/${c.body.id}/sandbox`, { body: { sandbox: true } })).status).toBe(200);
    expect((await admin.request('POST', `/api/admin/organizations/${c.body.id}/approve`)).status).toBe(200);
    return c.body.id as string;
  };
  reviewStore = await mk('store', '합성 심사 매장');
  await t.db.insert(subscriptions).values({ orgId: reviewStore, customerKey: `ck_${randomUUID()}`, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) });
  const reviewSupplier = await mk('supplier', '합성 심사 공급자');
  const sp = await reviewer.request('POST', '/api/org/products', { org: reviewSupplier, body: { name: '합성 시험 상품', barcode: '8809990000029' } });
  sbxProduct = sp.body.id;
  expect((await admin.request('POST', `/api/admin/products/${sbxProduct}/review`, { body: { decision: 'verified' } })).status).toBe(200);
  await reviewer.request('POST', '/api/org/listings', { org: reviewStore, body: { productId: sbxProduct, priceWon: 900 } });
  await draft(reviewer, reviewStore, '심사 매장 초안');
});
afterAll(async () => {
  await t.app.close();
});

describe('체험 매장 만들기·저장·다시 접속', () => {
  it('TRIAL_STORE 를 켜지 않은 서버(기본)에서는 새 체험 매장을 열 수 없고, /api/me 도 꺼짐으로 알린다', async () => {
    // 메일 설정은 프로세스 전체 값이라 같은 가짜 발송기를 준다(아래 메일 시험이 꺼진 설정을 물려받지 않게)
    const off = await createTestApp({ mailer: { async send() {} } });
    try {
      const c = await signUp(off, 'tr-off');
      const r = await c.request('POST', '/api/trial-store');
      expect(r.status).toBe(403);
      expect((await c.request('GET', '/api/me')).body.trialStoreEnabled).toBe(false);
    } finally {
      await off.app.close();
    }
    expect((await a.request('GET', '/api/me')).body.trialStoreEnabled).toBe(true);
  });

  it('본인 계정으로 서비스마다 하나 만든다. 다시 누르면 같은 체험 매장을 돌려준다', async () => {
    const first = await a.request('POST', '/api/trial-store');
    expect(first.status).toBe(201);
    trialA = first.body.trial.orgId;
    expect(first.body.trial.blocked).toContain('orders.submit');
    const again = await a.request('POST', '/api/trial-store');
    expect(again.status).toBe(200);
    expect(again.body.trial.orgId).toBe(trialA);
    const [row] = await t.db.select().from(organizations).where(eq(organizations.id, trialA));
    expect(row?.sandbox).toBe(true);
    expect(row?.status).toBe('active');
    expect(row!.trialExpiresAt!.getTime() - row!.createdAt.getTime()).toBeGreaterThan((TRIAL_DAYS - 1) * 86_400_000);
    const me = await a.request('GET', '/api/me');
    expect(me.body.memberships.find((m: { orgId: string }) => m.orgId === trialA)).toMatchObject({ trial: true, role: 'owner' });
    trialB = (await b.request('POST', '/api/trial-store')).body.trial.orgId;
    expect(trialB).not.toBe(trialA);
  });

  it('구독 없이도 상품 취급·콘텐츠 초안을 저장하고, 다시 로그인하면 그대로 이어서 본다', async () => {
    // 체험 쪽에는 시험·심사용 쪽의 검수 상품만 보인다(실제 상품은 보이지 않는다)
    const catalog = await a.request('GET', '/api/catalog/products', { org: trialA });
    if (catalog.status === 200) expect(JSON.stringify(catalog.body)).not.toContain(realProduct);
    expect((await a.request('POST', '/api/org/listings', { org: trialA, body: { productId: realProduct } })).status).toBeGreaterThanOrEqual(400);
    expect((await a.request('POST', '/api/org/listings', { org: trialA, body: { productId: sbxProduct, priceWon: 1200 } })).status).toBe(201);
    const d = await draft(a, trialA, '체험 A 초안');
    expect(d.status).toBe(200);

    const again = await relogin(a);
    expect((await again.request('GET', '/api/trial-store')).body.trial.orgId).toBe(trialA);
    const listings = await again.request('GET', '/api/org/listings', { org: trialA });
    expect(listings.status).toBe(200);
    expect(JSON.stringify(listings.body)).toContain(sbxProduct);
    const contents = await again.request('GET', '/api/org/contents', { org: trialA });
    expect(JSON.stringify(contents.body)).toContain('체험 A 초안');
  });
});

describe('A/B·심사·일반 계정 사이 읽기·쓰기 차단', () => {
  it('다른 체험자·일반 회원·심사 계정은 A 의 체험 매장을 읽지도 쓰지도 못한다', async () => {
    for (const other of [b, real, reviewer]) {
      expect((await other.request('GET', '/api/org/listings', { org: trialA })).status).toBe(403);
      expect((await other.request('GET', '/api/org/contents', { org: trialA })).status).toBe(403);
      expect((await other.request('POST', '/api/org/listings', { org: trialA, body: { productId: sbxProduct } })).status).toBe(403);
      expect((await draft(other, trialA, '끼어든 초안')).status).toBe(403);
    }
  });

  it('체험자는 다른 체험 매장·일반 매장·심사 매장을 읽지도 쓰지도 못한다', async () => {
    for (const org of [trialB, realStore, reviewStore]) {
      expect((await a.request('GET', '/api/org/listings', { org })).status).toBe(403);
      expect((await a.request('GET', '/api/org/contents', { org })).status).toBe(403);
      expect((await draft(a, org, '끼어든 초안')).status).toBe(403);
    }
    // B 의 체험 매장에는 A 의 자료가 없다
    const bList = await b.request('GET', '/api/org/listings', { org: trialB });
    expect(JSON.stringify(bList.body)).not.toContain(sbxProduct);
    const bContents = await b.request('GET', '/api/org/contents', { org: trialB });
    expect(JSON.stringify(bContents.body)).not.toContain('체험 A 초안');
  });

  it('체험 매장에는 다른 사람을 들일 수 없다(초대 메일도 보내지 않는다)', async () => {
    const r = await a.request('POST', '/api/org/invitations', { org: trialA, body: { email: b.email, role: 'staff' } });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('TRIAL_BLOCKED');
  });

  it('체험 매장 구성원이어도 그 사람의 개인 단위 화면은 실제 쪽 그대로다', async () => {
    expect(await viewerSandbox(t.db, a.userId)).toBe(false);
    expect(await viewerSandbox(t.db, reviewer.userId)).toBe(true);
  });
});

describe('실청구·실발주·외부 발송·PC 제어 서버 차단', () => {
  it('막는 권한은 화면·외부 AI 가 함께 쓰는 resolveOrgScope 에서 모두 거절된다', async () => {
    const actor = { userId: a.userId, email: a.email, name: 'tr-a' } as Parameters<typeof resolveOrgScope>[1];
    for (const p of TRIAL_BLOCKED) {
      await expect(resolveOrgScope(t.db, actor, trialA, p)).rejects.toMatchObject({ code: 'TRIAL_BLOCKED' });
    }
    // 체험 범위는 된다
    await expect(resolveOrgScope(t.db, actor, trialA, 'listings.write')).resolves.toMatchObject({ org: { id: trialA, trial: true } });
    await expect(resolveOrgScope(t.db, actor, trialA, 'content.write')).resolves.toBeTruthy();
  });

  it('결제수단 등록·발주 초안·PC 연결 코드·이미지 업로드·공통 상품 등록·공개 채널을 HTTP 로도 막는다', async () => {
    const calls: [string, unknown][] = [
      ['/api/org/billing/card', { authKey: 'fake', customerKey: 'fake' }],
      ['/api/org/orders', { supplierOrgId: randomUUID() }],
      ['/api/org/pc/pairing-codes', {}],
      ['/api/org/content-assets', { name: 'a.png', dataBase64: 'AAAA' }],
      ['/api/org/products', { name: '체험 등록 상품', barcode: '8809990000036' }],
    ];
    for (const [url, body] of calls) {
      const r = await a.request('POST', url, { org: trialA, body });
      expect(r.status, url).toBe(403);
      expect(r.body.error.code, url).toBe('TRIAL_BLOCKED');
    }
  });

  it('체험 매장의 사업체 알림은 메일 대기열에 넣지 않는다', async () => {
    const kind = mailedNotificationKinds.find((k) => !requiredNoticeKinds.includes(k))!;
    // 같은 호출이 실제 매장에는 메일을 넣는다(메일 경로가 살아 있음을 확인)
    expect(await queueNoticeMails(t.db, { orgId: realStore, kind, message: '합성 알림', audience: 'all' })).toBeGreaterThan(0);
    const before = await t.db.select({ id: mailOutbox.id }).from(mailOutbox).where(eq(mailOutbox.orgId, trialA));
    expect(await queueNoticeMails(t.db, { orgId: trialA, kind, message: '합성 알림', audience: 'all' })).toBe(0);
    // 법적 고지 종류(수신 설정과 무관하게 보내는 것)도 체험 매장에는 넣지 않는다
    expect(await queueNoticeMails(t.db, { orgId: trialA, kind: requiredNoticeKinds[0]!, message: '합성 알림', audience: 'all' })).toBe(0);
    const after = await t.db.select({ id: mailOutbox.id }).from(mailOutbox).where(eq(mailOutbox.orgId, trialA));
    expect(after.length).toBe(before.length);
  });
});

describe('보존기간·초기화·만료·탈퇴 때 자기 시험자료만 정리', () => {
  it('본인 초기화: B 의 체험 매장과 자료만 지우고, 새로 시작하면 새 체험 매장이다', async () => {
    await b.request('POST', '/api/org/listings', { org: trialB, body: { productId: sbxProduct } });
    await draft(b, trialB, '체험 B 초안');
    expect((await a.request('POST', '/api/trial-store/reset')).status).toBe(200); // A 가 눌러도 A 것만(아래에서 A 를 다시 만든다)
    trialA = (await a.request('POST', '/api/trial-store')).body.trial.orgId;
    await a.request('POST', '/api/org/listings', { org: trialA, body: { productId: sbxProduct } });

    const r = await b.request('POST', '/api/trial-store/reset');
    expect(r.body).toEqual({ deleted: true });
    expect(await t.db.select().from(organizations).where(eq(organizations.id, trialB))).toHaveLength(0);
    expect(await t.db.select().from(storeListings).where(eq(storeListings.storeOrgId, trialB))).toHaveLength(0);
    expect(await t.db.select().from(contentItems).where(eq(contentItems.orgId, trialB))).toHaveLength(0);
    // 다른 사람 자료는 그대로
    expect(await t.db.select().from(storeListings).where(eq(storeListings.storeOrgId, trialA))).toHaveLength(1);
    expect((await t.db.select().from(storeListings).where(inArray(storeListings.storeOrgId, [realStore, reviewStore]))).length).toBe(2);
    expect((await b.request('GET', '/api/trial-store')).body.trial).toBeNull();
    const fresh = await b.request('POST', '/api/trial-store');
    expect(fresh.status).toBe(201);
    trialB = fresh.body.trial.orgId;
  });

  it('기간이 지나면 매일 정리 작업이 기간이 지난 체험 매장만 지운다(실제·심사 매장과 기간 남은 체험은 그대로)', async () => {
    // B 는 방금 새로 만들었으므로 기간을 늘려 둔다(만료 대상 아님)
    await t.db.update(organizations).set({ trialExpiresAt: new Date(Date.now() + 60 * 86_400_000) }).where(eq(organizations.id, trialB));
    const later = new Date(Date.now() + (TRIAL_DAYS + 1) * 86_400_000);
    const dry = await runRetention(t.db, { now: later, dryRun: true });
    expect(dry.counts.expiredTrialStores).toBeGreaterThanOrEqual(1);
    expect(await t.db.select().from(organizations).where(eq(organizations.id, trialA))).toHaveLength(1);
    const res = await runRetention(t.db, { now: later });
    expect(res.counts.expiredTrialStores).toBeGreaterThanOrEqual(1);
    expect(await t.db.select().from(organizations).where(eq(organizations.id, trialA))).toHaveLength(0);
    expect(await t.db.select().from(storeListings).where(eq(storeListings.storeOrgId, trialA))).toHaveLength(0);
    expect(await t.db.select().from(organizations).where(inArray(organizations.id, [trialB, realStore, reviewStore]))).toHaveLength(3);
    expect((await t.db.select().from(storeListings).where(inArray(storeListings.storeOrgId, [realStore, reviewStore]))).length).toBe(2);
    // 공통 상품(심사 쪽·실제 쪽)은 지우지 않는다(정리 작업이 앞당긴 시각으로 세션도 정리하므로 DB 로 확인)
    const kept = await t.db.select({ productId: storeListings.productId }).from(storeListings).where(inArray(storeListings.storeOrgId, [realStore, reviewStore]));
    expect(kept.map((r) => r.productId).sort()).toEqual([realProduct, sbxProduct].sort());
  });

  it('체험 매장은 회원 탈퇴를 막지 않고, 탈퇴하면 함께 지운다', async () => {
    await withdrawAccount(t.db, b.userId, { processedBy: 'self', actorUserId: b.userId });
    expect(await t.db.select().from(organizations).where(eq(organizations.id, trialB))).toHaveLength(0);
    expect(await t.db.select().from(organizations).where(inArray(organizations.id, [realStore, reviewStore]))).toHaveLength(2);
  });
});
