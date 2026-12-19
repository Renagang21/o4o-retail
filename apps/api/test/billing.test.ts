import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TossError, type TossClient, type TossPayment } from '../src/billing/toss.js';
import { auditLogs, notifications, payments, subscriptions } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 단일 SaaS 구독·토스 자동결제 수용시험 (WO 4장: 결제 중복·웹훅·만료).
 * 토스는 가짜 클라이언트로 대체하고 시계를 직접 움직인다. 실제 결제는 일어나지 않는다.
 */

class FakeToss implements TossClient {
  charges: { orderId: string; amount: number; idempotencyKey: string; billingKey: string }[] = [];
  payments = new Map<string, TossPayment>();
  /** 빌링키별로 다음 청구 한 번을 실패시킨다 (다른 매장 갱신에 영향 없음) */
  failNext = new Map<string, TossError | Error>();
  chargesFor = (authKey: string) => this.charges.filter((c) => c.billingKey === `bk_${authKey}`).length;

  async issueBillingKey({ authKey }: { authKey: string; customerKey: string }) {
    if (authKey === 'bad') throw new TossError(400, 'INVALID_CARD', '유효하지 않은 카드입니다.');
    return { billingKey: `bk_${authKey}`, card: { number: '43301234****1234' }, cardCompany: '현대' };
  }
  async chargeBillingKey(input: Parameters<TossClient['chargeBillingKey']>[0]) {
    const fail = this.failNext.get(input.billingKey);
    if (fail) {
      this.failNext.delete(input.billingKey);
      throw fail;
    }
    // 같은 멱등키 재요청은 첫 응답을 돌려준다 (토스 동작과 같음)
    const prior = this.charges.find((c) => c.idempotencyKey === input.idempotencyKey);
    if (prior) return this.payments.get(prior.orderId)!;
    this.charges.push({ orderId: input.orderId, amount: input.amount, idempotencyKey: input.idempotencyKey, billingKey: input.billingKey });
    const p: TossPayment = {
      paymentKey: `pk_${input.orderId}`,
      orderId: input.orderId,
      status: 'DONE',
      totalAmount: input.amount,
      approvedAt: new Date().toISOString(),
    };
    this.payments.set(input.orderId, p);
    return p;
  }
  async getPayment(paymentKey: string) {
    const p = [...this.payments.values()].find((x) => x.paymentKey === paymentKey);
    if (!p) throw new TossError(404, 'NOT_FOUND_PAYMENT', '없음');
    return p;
  }
}

const toss = new FakeToss();
let clock = new Date('2027-01-31T01:00:00Z');
const advance = (iso: string) => {
  clock = new Date(iso);
};

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp({ toss, now: () => clock });
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
  expect((await admin.request('POST', '/api/admin/billing/price', { body: { amountWon: 30000, effectiveFrom: '2027-01-01T00:00:00+09:00' } })).status).toBe(201);
});
afterAll(async () => {
  await t.app.close();
});

async function storeWithOwner(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'store', `${label} 매장`);
  return { owner, org };
}

describe('구독 조회와 권한', () => {
  it('경영자만 카드를 등록할 수 있고 customerKey 는 경영자에게만 보인다', async () => {
    const { owner, org } = await storeWithOwner('perm');
    const manager = await signUp(t, 'mgr');
    const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: manager.email, role: 'manager' } });
    const acc = await manager.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org });

    const asOwner = await owner.request('GET', '/api/org/billing', { org });
    expect(asOwner.status).toBe(200);
    expect(asOwner.body).toMatchObject({ configured: true, priceWon: 30000, clientKey: 'fake-client-key' });
    expect(asOwner.body.subscription).toMatchObject({ status: 'pending', hasPaymentMethod: false });
    expect(asOwner.body.subscription.customerKey).toMatch(/^ck_/);

    const asManager = await manager.request('GET', '/api/org/billing', { org });
    expect(asManager.status).toBe(200);
    expect(asManager.body.subscription.customerKey).toBeNull();
    const card = await manager.request('POST', '/api/org/billing/card', {
      org,
      body: { authKey: 'ok', customerKey: asOwner.body.subscription.customerKey, agreeRecurring: true },
    });
    expect(card.status).toBe(403);
  });

  it('다른 매장의 customerKey 로는 카드를 등록할 수 없다', async () => {
    const a = await storeWithOwner('ckA');
    const b = await storeWithOwner('ckB');
    const keyA = (await a.owner.request('GET', '/api/org/billing', { org: a.org })).body.subscription.customerKey;
    const res = await b.owner.request('POST', '/api/org/billing/card', { org: b.org, body: { authKey: 'ok', customerKey: keyA, agreeRecurring: true } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CUSTOMER_KEY_MISMATCH');
  });

  it('카드 발급 오류는 결제 없이 안내한다', async () => {
    const { owner, org } = await storeWithOwner('badcard');
    const key = (await owner.request('GET', '/api/org/billing', { org })).body.subscription.customerKey;
    const res = await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'bad', customerKey: key, agreeRecurring: true } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('TOSS_INVALID_CARD');
  });
});

describe('결제·갱신·멱등성', () => {
  it('카드 등록 시 첫 달을 청구하고, 갱신은 기간마다 한 번만 청구한다', async () => {
    advance('2027-01-31T01:00:00Z');
    const { owner, org } = await storeWithOwner('renew');
    const key = (await owner.request('GET', '/api/org/billing', { org })).body.subscription.customerKey;
    const reg = await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'renew', customerKey: key, agreeRecurring: true } });
    expect(reg.status).toBe(200);
    expect(reg.body.payment).toMatchObject({ status: 'done', amountWon: 30000 });
    expect(toss.chargesFor('renew')).toBe(1);

    const sub = (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!;
    expect(sub.status).toBe('active');
    // 1/31 시작 → 말일 보정으로 2/28 종료
    expect(sub.currentPeriodEnd!.toISOString()).toBe('2027-02-28T01:00:00.000Z');
    // 빌링키는 암호화되어 저장된다
    expect(sub.billingKeyEnc).not.toContain('bk_renew');

    // 기간 종료 전 갱신 실행: 청구 없음
    await t.billing.runRenewals();
    expect(toss.chargesFor('renew')).toBe(1);

    // 기간 종료 후: 한 번 청구, 다시 실행해도 추가 청구 없음
    advance('2027-02-28T02:00:00Z');
    await t.billing.runRenewals();
    await t.billing.runRenewals();
    expect(toss.chargesFor('renew')).toBe(2);
    const after = (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!;
    expect(after.currentPeriodEnd!.toISOString()).toBe('2027-03-28T01:00:00.000Z');
  });

  it('갱신 결제가 실패하면 past_due 가 되고, 재시도는 새 주문번호로 한 번만 청구한다', async () => {
    advance('2027-03-01T00:00:00Z');
    const { owner, org } = await storeWithOwner('fail');
    const key = (await owner.request('GET', '/api/org/billing', { org })).body.subscription.customerKey;
    await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'fail', customerKey: key, agreeRecurring: true } });

    advance('2027-04-01T01:00:00Z');
    toss.failNext.set('bk_fail', new TossError(400, 'REJECT_CARD_PAYMENT', '한도초과 혹은 잔액부족'));
    await t.billing.runRenewals();
    let sub = (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!;
    expect(sub).toMatchObject({ status: 'past_due', failedAttempts: 1 });

    const view = await owner.request('GET', '/api/org/billing', { org });
    expect(view.body.payments[0]).toMatchObject({ status: 'failed', failureMessage: '한도초과 혹은 잔액부족' });

    await t.billing.runRenewals();
    sub = (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!;
    expect(sub).toMatchObject({ status: 'active', failedAttempts: 0 });
    const rows = await t.db.query.payments.findMany({ where: eq(payments.orgId, org) });
    expect(rows).toHaveLength(2); // 첫 달 + 재시도로 성공한 둘째 달 (같은 행)
    const retried = rows.find((r) => r.attempt === 2)!;
    expect(retried.status).toBe('done');
    expect(retried.orderId).toMatch(/_2$/);
  });

  it('응답을 받지 못한 결제는 pending 으로 두고 같은 멱등키로 재시도한다', async () => {
    advance('2027-05-01T00:00:00Z');
    const { owner, org } = await storeWithOwner('network');
    const key = (await owner.request('GET', '/api/org/billing', { org })).body.subscription.customerKey;
    await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'net', customerKey: key, agreeRecurring: true } });

    advance('2027-06-01T01:00:00Z');
    toss.failNext.set('bk_net', new Error('socket hang up'));
    const r1 = await t.billing.runRenewals();
    expect(r1.pending).toBeGreaterThanOrEqual(1);
    const pending = (await t.db.query.payments.findMany({ where: eq(payments.orgId, org) })).find((p) => p.status === 'pending')!;
    expect(pending).toBeTruthy();

    const charged = toss.chargesFor('net');
    await t.billing.runRenewals();
    const done = (await t.db.query.payments.findFirst({ where: eq(payments.id, pending.id) }))!;
    expect(done.status).toBe('done');
    expect(done.idempotencyKey).toBe(pending.idempotencyKey);
    expect(toss.chargesFor('net')).toBe(charged + 1);
  });

  it('결제가 실패하면 7일 동안 매일 다시 시도·안내하고, 그래도 안 되면 만료되어 업무가 제한된다(자료·구성원은 그대로)', async () => {
    advance('2027-07-01T00:00:00Z');
    const { owner, org } = await storeWithOwner('expire');
    // 구독 전(미구독)에는 조회만 되고 업무는 제한된다
    expect((await owner.request('GET', '/api/org/listings', { org })).status).toBe(200);
    const before = await owner.request('POST', '/api/org/listings', { org, body: { productId: '00000000-0000-4000-8000-000000000000' } });
    expect(before.status).toBe(403);
    expect(before.body.error.code).toBe('SUBSCRIPTION_REQUIRED');

    const key = (await owner.request('GET', '/api/org/billing', { org })).body.subscription.customerKey;
    await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'exp', customerKey: key, agreeRecurring: true } });
    // 구독 중에는 업무 요청이 권한 검사를 지나 업무 규칙까지 간다(없는 상품 → 404)
    expect((await owner.request('POST', '/api/org/listings', { org, body: { productId: '00000000-0000-4000-8000-000000000000' } })).status).not.toBe(403);
    const slug = `exp-${org.slice(0, 8)}`;
    expect((await owner.request('POST', '/api/org/site', { org, body: { slug, title: '만료 시험 매장', enabled: true } })).status).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: `/pub/h/${slug}` })).statusCode).toBe(200);

    advance('2027-08-01T01:00:00Z');
    for (let day = 0; day < 6; day++) {
      advance(`2027-08-0${day + 1}T01:00:00Z`);
      toss.failNext.set('bk_exp', new TossError(400, 'REJECT_CARD_PAYMENT', '잔액부족'));
      await t.billing.runRenewals();
    }
    let sub = (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!;
    expect(sub.status).toBe('past_due'); // 7일 안에는 업무를 계속 쓴다
    expect((await owner.request('POST', '/api/org/listings', { org, body: { productId: '00000000-0000-4000-8000-000000000000' } })).status).not.toBe(403);
    const notes = await t.db.query.notifications.findMany({ where: eq(notifications.orgId, org) });
    expect(notes.filter((n) => n.kind === 'billing.failed').length).toBe(6);

    advance('2027-08-08T01:00:00Z');
    toss.failNext.set('bk_exp', new TossError(400, 'REJECT_CARD_PAYMENT', '잔액부족'));
    await t.billing.runRenewals();
    sub = (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!;
    expect(sub.status).toBe('expired');
    expect((await t.db.query.notifications.findMany({ where: eq(notifications.orgId, org) })).some((n) => n.kind === 'billing.expired')).toBe(true);

    // 만료: 조회·구독 화면은 되고 업무는 막힌다. 매장·구성원 관계는 그대로다
    expect((await owner.request('GET', '/api/org/listings', { org })).status).toBe(200);
    expect((await owner.request('GET', '/api/org/billing', { org })).status).toBe(200);
    expect((await owner.request('POST', '/api/org/listings', { org, body: { productId: '00000000-0000-4000-8000-000000000000' } })).body.error.code).toBe('SUBSCRIPTION_REQUIRED');
    expect((await owner.request('POST', '/api/org/ai/chat', { org, body: { messages: [{ role: 'user', text: '안녕' }] } })).body.error.code).toBe('SUBSCRIPTION_REQUIRED');
    const me = await owner.request('GET', '/api/me');
    expect(me.body.memberships.find((m: { orgId: string }) => m.orgId === org).serviceLimited).toBe(true);
    // 공개 홈페이지도 멈춘다(주소와 자료는 보관)
    const pausedPage = await t.app.inject({ method: 'GET', url: `/pub/h/${slug}` });
    expect(pausedPage.statusCode).toBe(403);
    expect(pausedPage.body).toContain('중지');

    // 결제수단을 다시 등록하면 밀린 기간을 결제하고 이전 환경 그대로 다시 쓴다
    await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'exp', customerKey: key, agreeRecurring: true } });
    sub = (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!;
    expect(sub.status).toBe('active');
    expect((await owner.request('POST', '/api/org/listings', { org, body: { productId: '00000000-0000-4000-8000-000000000000' } })).status).not.toBe(403);
    expect((await t.app.inject({ method: 'GET', url: `/pub/h/${slug}` })).statusCode).toBe(200);
  });

  it('해지 예약하면 기간 종료 시 청구 없이 종료되고, 종료 전에는 되돌릴 수 있다', async () => {
    advance('2027-09-01T00:00:00Z');
    const { owner, org } = await storeWithOwner('cancel');
    const key = (await owner.request('GET', '/api/org/billing', { org })).body.subscription.customerKey;
    await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'cancel', customerKey: key, agreeRecurring: true } });

    expect((await owner.request('POST', '/api/org/billing/cancel', { org })).status).toBe(200);
    expect((await owner.request('POST', '/api/org/billing/resume', { org })).status).toBe(200);
    expect((await owner.request('POST', '/api/org/billing/cancel', { org })).status).toBe(200);

    advance('2027-10-01T01:00:00Z');
    await t.billing.runRenewals();
    expect(toss.chargesFor('cancel')).toBe(1);
    const sub = (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!;
    expect(sub.status).toBe('expired');
  });

  it('결제 실패로 재시도 중일 때 해지하면 바로 끝나고 더는 청구하지 않는다(해지·환불 정책 제4조)', async () => {
    advance('2027-11-01T00:00:00Z');
    const { owner, org } = await storeWithOwner('pdcancel');
    const key = (await owner.request('GET', '/api/org/billing', { org })).body.subscription.customerKey;
    await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'pdcancel', customerKey: key, agreeRecurring: true } });

    advance('2027-12-01T01:00:00Z');
    toss.failNext.set('bk_pdcancel', new TossError(400, 'REJECT_CARD_PAYMENT', '한도초과 혹은 잔액부족'));
    await t.billing.runRenewals();
    expect((await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!.status).toBe('past_due');

    expect((await owner.request('POST', '/api/org/billing/cancel', { org })).status).toBe(200);
    const sub = (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!;
    expect(sub).toMatchObject({ status: 'expired', cancelAtPeriodEnd: false });
    // 다음 날 갱신 작업이 돌아도 다시 청구하지 않는다
    advance('2027-12-02T01:00:00Z');
    await t.billing.runRenewals();
    expect(toss.chargesFor('pdcancel')).toBe(1);
    // 만료 뒤 해지는 할 일이 없으므로 거절한다
    expect((await owner.request('POST', '/api/org/billing/cancel', { org })).status).toBe(400);
  });
});

describe('지원사업 기간', () => {
  it('지원기간에는 카드 없이 이용기간이 열리고 매장에 청구하지 않는다', async () => {
    advance('2027-11-10T00:00:00Z');
    const { owner, org } = await storeWithOwner('subsidy');

    const denied = await owner.request('POST', '/api/admin/subsidies', {
      body: { orgId: org, programName: '스마트상점', startsOn: '2027-11-01', endsOn: '2028-10-31' },
    });
    expect(denied.status).toBe(403);

    const added = await admin.request('POST', '/api/admin/subsidies', {
      body: { orgId: org, programName: '스마트상점', startsOn: '2027-11-01', endsOn: '2028-10-31' },
    });
    expect(added.status).toBe(201);

    const view = await owner.request('GET', '/api/org/billing', { org });
    expect(view.body.subscription.status).toBe('active');
    expect(view.body.payments[0]).toMatchObject({ status: 'subsidized', amountWon: 0 });

    // 다음 달 갱신도 지원기간이면 청구 없음
    advance('2027-12-10T01:00:00Z');
    await t.billing.runRenewals();
    const after = await owner.request('GET', '/api/org/billing', { org });
    expect(after.body.payments.map((p: { status: string }) => p.status)).toEqual(['subsidized', 'subsidized']);

    // 지원기간이 끝나고 카드가 없으면 이용기간이 종료된다
    advance('2028-11-15T01:00:00Z');
    for (let i = 0; i < 12; i++) await t.billing.runRenewals();
    const sub = (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!;
    expect(sub.status).toBe('expired');
  });

  it('지원사업 기간 고치기·지우기: 이미 처리한 이용기간 밖으로 줄이거나 지울 수 없다', async () => {
    advance('2028-11-20T00:00:00Z');
    const { owner, org } = await storeWithOwner('subsidyedit');
    const added = await admin.request('POST', '/api/admin/subsidies', { body: { orgId: org, programName: '스마트상점', startsOn: '2028-11-01', endsOn: '2029-10-31' } });
    expect(added.status).toBe(201);
    const id = added.body.id as string;
    const listed = (await admin.request('GET', '/api/admin/subsidies')).body.find((s: { id: string }) => s.id === id);
    expect(listed).toMatchObject({ used: 1, programName: '스마트상점' });

    const edit = (c: Client, body: object) => c.request('PATCH', `/api/admin/subsidies/${id}`, { body });
    expect((await edit(owner, { programName: 'x', startsOn: '2028-11-01', endsOn: '2029-10-31' })).status).toBe(403);
    // 처리한 이용기간(11-20 시작)이 범위 밖으로 나가면 거절
    expect((await edit(admin, { programName: '스마트상점', startsOn: '2028-11-01', endsOn: '2028-11-10' })).body.error.code).toBe('SUBSIDY_IN_USE');
    expect((await edit(admin, { programName: '스마트상점', startsOn: '2028-11-25', endsOn: '2029-10-31' })).body.error.code).toBe('SUBSIDY_IN_USE');
    const ok = await edit(admin, { programName: '스마트상점 2차', startsOn: '2028-11-01', endsOn: '2028-12-31' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ programName: '스마트상점 2차', endsOn: '2028-12-31' });
    expect((await admin.request('DELETE', `/api/admin/subsidies/${id}`)).body.error.code).toBe('SUBSIDY_IN_USE');

    // 아직 쓰지 않은 기간은 지울 수 있고, 감사 기록이 남는다
    const later = await admin.request('POST', '/api/admin/subsidies', { body: { orgId: org, programName: '다음 해', startsOn: '2030-01-01', endsOn: '2030-12-31' } });
    expect((await admin.request('DELETE', `/api/admin/subsidies/${later.body.id}`)).body).toEqual({ ok: true });
    const logs = await t.db.query.auditLogs.findMany({ where: eq(auditLogs.orgId, org) });
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(['billing.subsidy_update', 'billing.subsidy_delete']));
  });

  it('지원기간 시작·종료일이 뒤바뀌면 거부한다', async () => {
    const { org } = await storeWithOwner('subsidybad');
    const res = await admin.request('POST', '/api/admin/subsidies', {
      body: { orgId: org, programName: 'x', startsOn: '2027-12-01', endsOn: '2027-11-01' },
    });
    expect(res.status).toBe(400);
  });
});

describe('웹훅', () => {
  it('본문을 믿지 않고 토스 조회 결과로만 상태를 바꾼다', async () => {
    advance('2028-01-01T00:00:00Z');
    const { owner, org } = await storeWithOwner('hook');
    const key = (await owner.request('GET', '/api/org/billing', { org })).body.subscription.customerKey;
    await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'hook', customerKey: key, agreeRecurring: true } });
    const p = (await t.db.query.payments.findFirst({ where: eq(payments.orgId, org) }))!;

    const hook = (status: string) =>
      t.app.inject({
        method: 'POST',
        url: '/api/billing/toss/webhook',
        payload: { eventType: 'PAYMENT_STATUS_CHANGED', data: { paymentKey: p.paymentKey, orderId: p.orderId, status } },
      });

    // 위조: 본문은 CANCELED 지만 토스 조회는 DONE → 변경 없음
    expect((await hook('CANCELED')).statusCode).toBe(200);
    expect((await t.db.query.payments.findFirst({ where: eq(payments.id, p.id) }))!.status).toBe('done');

    // 실제 취소: 토스 조회도 CANCELED → 반영
    toss.payments.get(p.orderId)!.status = 'CANCELED';
    await hook('CANCELED');
    expect((await t.db.query.payments.findFirst({ where: eq(payments.id, p.id) }))!.status).toBe('canceled');

    const unknown = await t.app.inject({ method: 'POST', url: '/api/billing/toss/webhook', payload: { eventType: 'OTHER' } });
    expect(JSON.parse(unknown.body)).toEqual({ handled: false });
  });
});

describe('이용실적', () => {
  it('운영자만 사업체별 업무 기록 수를 볼 수 있다', async () => {
    const { owner, org } = await storeWithOwner('usage');
    expect((await owner.request('GET', '/api/admin/usage')).status).toBe(403);
    const res = await admin.request('GET', '/api/admin/usage?days=30');
    expect(res.status).toBe(200);
    const row = res.body.rows.find((r: { org_id: string }) => r.org_id === org);
    expect(row.actions).toBeGreaterThanOrEqual(2);
    expect(row).toMatchObject({ ai_requests: 0, pc_tasks: 0 });
  });
});

describe('결제 미설정', () => {
  it('토스 키가 없으면 조회는 되고 카드 등록은 설정 안 됨으로 응답한다', async () => {
    const plain = await createTestApp();
    try {
      const a = await signUp(plain, 'admin2');
      await makeAdmin(plain, a);
      const o = await signUp(plain, 'noconf');
      const org = await activeOrg(a, o, 'store', '미설정 매장');
      const view = await o.request('GET', '/api/org/billing', { org });
      expect(view.body.configured).toBe(false);
      const res = await o.request('POST', '/api/org/billing/card', {
        org,
        body: { authKey: 'x', customerKey: view.body.subscription.customerKey, agreeRecurring: true },
      });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('BILLING_NOT_CONFIGURED');
    } finally {
      await plain.app.close();
    }
  });
});
