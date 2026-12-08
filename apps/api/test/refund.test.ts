import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TossError, type TossClient, type TossPayment } from '../src/billing/toss.js';
import { paymentRefunds, payments, subscriptions } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 이용료 환불(토스 결제 취소): 일할 계산·부분/전액 취소·이중 환불 방지·결과 불명 재시도,
 * 응답을 못 받은 결제의 주문번호 재조회(이중 청구 방지), 상점관리자 취소 웹훅 반영.
 */

class FakeToss implements TossClient {
  payments = new Map<string, TossPayment>();
  charges = 0;
  cancels: { paymentKey: string; amount: number | undefined; key: string }[] = [];
  /** 다음 청구를 ‘승인은 됐지만 응답을 못 받은’ 상태로 만든다 */
  loseNextChargeResponse = false;
  failNextCancel: Error | null = null;

  async issueBillingKey({ authKey }: { authKey: string }) {
    return { billingKey: `bk_${authKey}`, card: null, cardCompany: '가상카드' };
  }
  async chargeBillingKey(input: Parameters<TossClient['chargeBillingKey']>[0]) {
    const prior = [...this.payments.values()].find((p) => p.orderId === input.orderId);
    if (prior) return prior;
    this.charges++;
    const p: TossPayment = { paymentKey: `pk_${input.orderId}`, orderId: input.orderId, status: 'DONE', totalAmount: input.amount, balanceAmount: input.amount, approvedAt: new Date().toISOString() };
    this.payments.set(p.paymentKey, p);
    if (this.loseNextChargeResponse) {
      this.loseNextChargeResponse = false;
      throw new Error('socket hang up');
    }
    return p;
  }
  async getPayment(paymentKey: string) {
    const p = this.payments.get(paymentKey);
    if (!p) throw new TossError(404, 'NOT_FOUND_PAYMENT', '없음');
    return p;
  }
  async getPaymentByOrderId(orderId: string) {
    const p = [...this.payments.values()].find((x) => x.orderId === orderId);
    if (!p) throw new TossError(404, 'NOT_FOUND_PAYMENT', '없음');
    return p;
  }
  async cancelPayment(input: { paymentKey: string; cancelReason: string; cancelAmount?: number; idempotencyKey: string }) {
    const p = this.payments.get(input.paymentKey)!;
    const done = this.cancels.find((c) => c.key === input.idempotencyKey);
    if (done) return p; // 같은 멱등키: 한 번만 취소
    if (this.failNextCancel) {
      const e = this.failNextCancel;
      this.failNextCancel = null;
      throw e;
    }
    const amount = input.cancelAmount ?? p.balanceAmount ?? p.totalAmount;
    this.cancels.push({ paymentKey: input.paymentKey, amount: input.cancelAmount, key: input.idempotencyKey });
    p.balanceAmount = (p.balanceAmount ?? p.totalAmount) - amount;
    p.status = p.balanceAmount === 0 ? 'CANCELED' : 'PARTIAL_CANCELED';
    return p;
  }
}

const PRICE = 30_000;
const toss = new FakeToss();
let clock = new Date();
let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let owner: Client;
let store = '';

async function paymentOf(orgId: string) {
  return (await t.db.select().from(payments).where(eq(payments.orgId, orgId)))[0]!;
}

beforeAll(async () => {
  t = await createTestApp({ toss, now: () => clock });
  admin = await signUp(t, 'radmin');
  await makeAdmin(t, admin);
  await t.db.execute(sql`update subscriptions set status = 'expired' where status in ('active', 'past_due')`);
  await t.db.execute(sql`delete from subscription_prices where amount_won = ${PRICE}`);
  expect((await admin.request('POST', '/api/admin/billing/price', { body: { amountWon: PRICE, effectiveFrom: new Date(Date.now() - 3_600_000).toISOString() } })).status).toBe(201);
  owner = await signUp(t, 'rowner');
  store = await activeOrg(admin, owner, 'store', '환불 시험 매장');
  const view = await owner.request('GET', '/api/org/billing', { org: store });
  const card = await owner.request('POST', '/api/org/billing/card', { org: store, body: { authKey: 'r1', customerKey: view.body.subscription.customerKey, agreeRecurring: true } });
  expect(card.status, JSON.stringify(card.body)).toBe(200);
});
afterAll(async () => {
  await t.db.update(subscriptions).set({ status: 'expired' }).where(inArray(subscriptions.orgId, [store]));
  await t.db.execute(sql`delete from subscription_prices where amount_won = ${PRICE}`);
  await t.app.close();
});

describe('이용료 환불', () => {
  it('운영자만 환불하고, 일할 금액을 계산해 부분 취소한 뒤 남은 금액을 전액 취소한다', async () => {
    const p = await paymentOf(store);
    expect(p.status).toBe('done');
    const amount = p.amountWon;
    expect((await owner.request('POST', `/api/admin/payments/${p.id}/refund`, { body: { basis: 'full', reason: 'x' } })).status).toBe(403);

    // 이용기간의 1/3 쯤 지난 시점
    clock = new Date(p.periodStart.getTime() + 10 * 86_400_000 + 3_600_000);
    const quote = await admin.request('GET', `/api/admin/payments/${p.id}/refund-quote`);
    expect(quote.body.usedDays).toBe(11);
    expect(quote.body.proratedWon).toBe(Math.floor((amount * (quote.body.totalDays - 11)) / quote.body.totalDays));
    expect(quote.body.fullEligible).toBe(false);

    expect((await admin.request('POST', `/api/admin/payments/${p.id}/refund`, { body: { basis: 'custom', amountWon: amount + 1, reason: '많이' } })).body.error.code).toBe('REFUND_AMOUNT');

    const part = await admin.request('POST', `/api/admin/payments/${p.id}/refund`, { body: { basis: 'prorated', reason: '중도해지 일할 환불' } });
    expect(part.status, JSON.stringify(part.body)).toBe(200);
    expect(part.body.refundedWon).toBe(quote.body.proratedWon);
    expect((await paymentOf(store)).status).toBe('partial_canceled');
    expect(toss.cancels.at(-1)?.amount).toBe(quote.body.proratedWon);

    const rest = await admin.request('POST', `/api/admin/payments/${p.id}/refund`, { body: { basis: 'full', reason: '나머지', endSubscription: true } });
    expect(rest.status, JSON.stringify(rest.body)).toBe(200);
    const after = await paymentOf(store);
    expect(after.status).toBe('canceled');
    expect(after.refundedWon).toBe(amount);
    const sub = await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, store) });
    expect(sub?.status).toBe('expired');

    // 더 환불할 금액이 없다
    expect((await admin.request('POST', `/api/admin/payments/${p.id}/refund`, { body: { basis: 'full', reason: '또' } })).body.error.code).toBe('NOT_REFUNDABLE');
    const notes = await owner.request('GET', '/api/org/notifications', { org: store });
    expect(JSON.stringify(notes.body)).toContain('환불');
  });

  it('결과를 모르는 환불은 대기로 남고, 다시 실행하면 같은 멱등키로 한 번만 취소된다', async () => {
    const owner2 = await signUp(t, 'rowner2');
    const store2 = await activeOrg(admin, owner2, 'store', '환불 시험 매장2');
    clock = new Date();
    const view = await owner2.request('GET', '/api/org/billing', { org: store2 });
    expect((await owner2.request('POST', '/api/org/billing/card', { org: store2, body: { authKey: 'r2', customerKey: view.body.subscription.customerKey, agreeRecurring: true } })).status).toBe(200);
    const p = await paymentOf(store2);

    toss.failNextCancel = new Error('timeout');
    expect((await admin.request('POST', `/api/admin/payments/${p.id}/refund`, { body: { basis: 'full', reason: '결제 후 7일 이내' } })).status).toBe(500);
    const pending = await t.db.select().from(paymentRefunds).where(eq(paymentRefunds.paymentId, p.id));
    expect(pending.map((r) => r.status)).toEqual(['pending']);
    // 다른 금액으로는 실행할 수 없다
    expect((await admin.request('POST', `/api/admin/payments/${p.id}/refund`, { body: { basis: 'custom', amountWon: 100, reason: '다른 금액' } })).body.error.code).toBe('REFUND_PENDING');

    const again = await admin.request('POST', `/api/admin/payments/${p.id}/refund`, { body: { basis: 'full', reason: '결제 후 7일 이내' } });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(toss.cancels.filter((c) => c.paymentKey === p.paymentKey)).toHaveLength(1);
    const rows = await t.db.select().from(paymentRefunds).where(eq(paymentRefunds.paymentId, p.id));
    expect(rows.map((r) => r.status)).toEqual(['done']);
    await t.db.update(subscriptions).set({ status: 'expired' }).where(eq(subscriptions.orgId, store2));
  });

  it('응답을 못 받은 청구는 다음 실행에서 주문번호로 확인해 다시 청구하지 않는다', async () => {
    const owner3 = await signUp(t, 'rowner3');
    const store3 = await activeOrg(admin, owner3, 'store', '재조회 시험 매장');
    clock = new Date();
    const view = await owner3.request('GET', '/api/org/billing', { org: store3 });
    toss.loseNextChargeResponse = true;
    const before = toss.charges;
    const card = await owner3.request('POST', '/api/org/billing/card', { org: store3, body: { authKey: 'r3', customerKey: view.body.subscription.customerKey, agreeRecurring: true } });
    expect(card.status).toBeGreaterThanOrEqual(400);
    expect((await paymentOf(store3)).status).toBe('pending');

    // 경영자가 다시 시도(같은 기간 청구) → 먼저 주문번호로 조회해 승인된 결제를 반영한다
    clock = new Date(Date.now() + 5 * 60_000);
    const retry = await owner3.request('POST', '/api/org/billing/card', { org: store3, body: { authKey: 'r3', customerKey: view.body.subscription.customerKey, agreeRecurring: true } });
    expect(retry.status, JSON.stringify(retry.body)).toBe(200);
    const p = await paymentOf(store3);
    expect(p.status).toBe('done');
    expect(toss.charges - before).toBe(1);
    await t.db.update(subscriptions).set({ status: 'expired' }).where(eq(subscriptions.orgId, store3));
  });

  it('상점관리자에서 부분 취소한 결제를 웹훅으로 반영한다', async () => {
    const owner4 = await signUp(t, 'rowner4');
    const store4 = await activeOrg(admin, owner4, 'store', '웹훅 시험 매장');
    clock = new Date();
    const view = await owner4.request('GET', '/api/org/billing', { org: store4 });
    expect((await owner4.request('POST', '/api/org/billing/card', { org: store4, body: { authKey: 'r4', customerKey: view.body.subscription.customerKey, agreeRecurring: true } })).status).toBe(200);
    const p = await paymentOf(store4);
    await toss.cancelPayment({ paymentKey: p.paymentKey!, cancelReason: '상점관리자', cancelAmount: 1000, idempotencyKey: 'dashboard-1' });
    const hook = await t.app.inject({ method: 'POST', url: '/api/billing/toss/webhook', payload: { eventType: 'PAYMENT_STATUS_CHANGED', data: { paymentKey: p.paymentKey } } });
    expect(hook.statusCode).toBe(200);
    const after = await paymentOf(store4);
    expect(after.status).toBe('partial_canceled');
    expect(after.refundedWon).toBe(1000);
    await t.db.update(subscriptions).set({ status: 'expired' }).where(eq(subscriptions.orgId, store4));
  });
});
