import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TossClient, TossPayment } from '../src/billing/toss.js';
import { notifications, subscriptionPrices, subscriptions } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 이용료 인상·무료→유료 전환 동의 (전자상거래법 제13조⑥, 시행령 제20조의2, 소비자보호 지침 8, 다크패턴 가이드라인 '숨은갱신').
 * - 오른 금액이 처음 결제되는 날 전 30일 안에 받은 명시적 동의가 있어야 결제한다.
 * - 거부·무응답이면 결제하지 않고 그 결제일에 구독이 끝난다.
 * 토스는 가짜 클라이언트로 대체한다. 실제 결제는 일어나지 않는다.
 */

class FakeToss implements TossClient {
  charges: { orderId: string; amount: number; billingKey: string }[] = [];
  amountsFor = (authKey: string) => this.charges.filter((c) => c.billingKey === `bk_${authKey}`).map((c) => c.amount);
  async issueBillingKey({ authKey }: { authKey: string; customerKey: string }) {
    return { billingKey: `bk_${authKey}`, card: { number: '43301234****1234' }, cardCompany: '현대' };
  }
  async chargeBillingKey(input: Parameters<TossClient['chargeBillingKey']>[0]): Promise<TossPayment> {
    this.charges.push({ orderId: input.orderId, amount: input.amount, billingKey: input.billingKey });
    return { paymentKey: `pk_${input.orderId}`, orderId: input.orderId, status: 'DONE', totalAmount: input.amount, approvedAt: new Date().toISOString() };
  }
  async getPayment(): Promise<TossPayment> {
    throw new Error('not used');
  }
}

const toss = new FakeToss();
let clock = new Date('2027-01-20T01:00:00Z');
const advance = (iso: string) => {
  clock = new Date(iso);
};

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let priceIds: string[] = [];

beforeAll(async () => {
  t = await createTestApp({ toss, now: () => clock });
  admin = await signUp(t, 'pc-admin');
  await makeAdmin(t, admin);
  // 30,000원 → 2027-02-15부터 40,000원 (가격 이력은 시계와 무관하게 직접 넣는다)
  priceIds = (
    await t.db
      .insert(subscriptionPrices)
      .values([
        { amountWon: 30000, effectiveFrom: new Date('2027-01-01T00:00:00Z') },
        { amountWon: 40000, effectiveFrom: new Date('2027-02-15T00:00:00Z') },
      ])
      .returning({ id: subscriptionPrices.id })
  ).map((r) => r.id);
});
afterAll(async () => {
  // 시험 파일들이 한 DB 를 함께 쓴다. 이 파일의 인상 가격이 남으면 뒤 파일(billing 등)의 갱신이 '동의 대기'가 된다
  if (priceIds.length) await t.db.delete(subscriptionPrices).where(inArray(subscriptionPrices.id, priceIds));
  await t.app.close();
});

async function subscribed(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'store', `${label} 매장`);
  const key = (await owner.request('GET', '/api/org/billing', { org })).body.subscription.customerKey;
  const reg = await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: label, customerKey: key, agreeRecurring: true } });
  expect(reg.body.payment).toMatchObject({ status: 'done', amountWon: 30000 });
  return { owner, org };
}
const subOf = async (org: string) => (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, org) }))!;
// 동의 요청 작업은 DB 의 모든 구독을 본다. 다른 시험 파일이 실제 날짜로 만든 구독도 있으므로 이 시험이 만든 구독만 확인한다
const requestedFor = async (org: string) => (await subOf(org)).priceConsentRequestedFor?.toISOString() ?? null;
const kinds = async (org: string, kind: string) =>
  (await t.db.select().from(notifications).where(and(eq(notifications.orgId, org), eq(notifications.kind, kind)))).map((n) => n.message);

let early: { owner: Client; org: string };
let rejecter: { owner: Client; org: string };
let accepter: { owner: Client; org: string };
let converted: { owner: Client; org: string };

describe('이용료 인상 동의', () => {
  it('첫 결제 금액이 동의 금액이 되고, 결제일 전 30일이 되기 전에는 동의를 받지 않는다', async () => {
    advance('2027-01-20T01:00:00Z');
    early = await subscribed('pc-early');
    expect((await subOf(early.org)).agreedAmountWon).toBe(30000);
    const view = await early.owner.request('GET', '/api/org/billing', { org: early.org });
    // 다음 결제 2/20 은 오른 금액(40,000원)이라 동의가 필요하지만, 동의 기간은 1/21 부터다
    expect(view.body.priceConsent).toMatchObject({ amountWon: 40000, previousWon: 30000, open: false, decision: null });
    expect(view.body.priceConsent.chargeAt).toBe('2027-02-20T01:00:00.000Z');
    const tooEarly = await early.owner.request('POST', '/api/org/billing/price-consent', {
      org: early.org,
      body: { chargeAt: view.body.priceConsent.chargeAt, amountWon: 40000, decision: 'accepted' },
    });
    expect(tooEarly.body.error.code).toBe('PRICE_CONSENT_NOT_OPEN');
    // 동의 요청도 아직 보내지 않는다
    await t.billing.runPriceConsentRequests();
    expect(await requestedFor(early.org)).toBeNull();
    expect(await kinds(early.org, 'billing.price_change')).toEqual([]);
  });

  it('결제일 전 30일 안에 들어오면 한 번만 동의를 요청한다', async () => {
    advance('2027-01-31T01:00:00Z');
    rejecter = await subscribed('pc-reject');
    accepter = await subscribed('pc-accept');
    // early(2/20), rejecter·accepter(2/28) 모두 30일 안
    expect((await t.billing.runPriceConsentRequests()).requested).toBeGreaterThanOrEqual(3);
    await t.billing.runPriceConsentRequests();
    expect(await requestedFor(early.org)).toBe('2027-02-20T01:00:00.000Z');
    for (const s of [early, rejecter, accepter]) {
      if (s !== early) expect(await requestedFor(s.org)).toBe('2027-02-28T01:00:00.000Z');
      // 두 번 돌려도 한 번만 알린다
      expect(await kinds(s.org, 'billing.price_change')).toHaveLength(1);
    }
    const [msg] = await kinds(rejecter.org, 'billing.price_change');
    expect(msg).toContain('40,000원');
    expect(msg).toContain('동의하지 않으면 결제되지 않고');
  });

  it('경영자만, 화면에 보인 금액 그대로 답할 수 있다', async () => {
    const view = await rejecter.owner.request('GET', '/api/org/billing', { org: rejecter.org });
    expect(view.body.priceConsent).toMatchObject({ open: true, amountWon: 40000 });
    const chargeAt = view.body.priceConsent.chargeAt;
    const manager = await signUp(t, 'pc-mgr');
    const inv = await rejecter.owner.request('POST', '/api/org/invitations', { org: rejecter.org, body: { email: manager.email, role: 'manager' } });
    await manager.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    const byManager = await manager.request('POST', '/api/org/billing/price-consent', { org: rejecter.org, body: { chargeAt, amountWon: 40000, decision: 'accepted' } });
    expect(byManager.status).toBe(403);
    const wrong = await rejecter.owner.request('POST', '/api/org/billing/price-consent', { org: rejecter.org, body: { chargeAt, amountWon: 35000, decision: 'accepted' } });
    expect(wrong.body.error.code).toBe('PRICE_CONSENT_CHANGED');

    const no = await rejecter.owner.request('POST', '/api/org/billing/price-consent', { org: rejecter.org, body: { chargeAt, amountWon: 40000, decision: 'rejected' } });
    expect(no.status).toBe(200);
    expect(no.body.priceConsent).toMatchObject({ decision: 'rejected' });

    const yes = await accepter.owner.request('POST', '/api/org/billing/price-consent', { org: accepter.org, body: { chargeAt, amountWon: 40000, decision: 'accepted' } });
    expect(yes.body.priceConsent).toMatchObject({ decision: 'accepted' });
  });

  it('무응답·거부한 구독은 오른 금액을 결제하지 않고 끝나며, 동의한 구독만 오른 금액으로 결제한다', async () => {
    // early: 2/20 결제일까지 답하지 않았다
    advance('2027-02-20T02:00:00Z');
    await t.billing.runRenewals();
    expect(toss.amountsFor('pc-early')).toEqual([30000]);
    expect((await subOf(early.org)).status).toBe('expired');
    expect((await kinds(early.org, 'billing.expired'))[0]).toContain('동의하지 않아');

    advance('2027-02-28T02:00:00Z');
    await t.billing.runRenewals();
    await t.billing.runRenewals();
    expect(toss.amountsFor('pc-reject')).toEqual([30000]);
    expect((await subOf(rejecter.org)).status).toBe('expired');
    expect(toss.amountsFor('pc-accept')).toEqual([30000, 40000]);
    const acc = await subOf(accepter.org);
    expect(acc.status).toBe('active');
    expect(acc.agreedAmountWon).toBe(40000);
    // 같은 금액으로 계속 결제할 때는 다시 묻지 않는다
    expect((await accepter.owner.request('GET', '/api/org/billing', { org: accepter.org })).body.priceConsent).toBeNull();
  });

  it('지원사업(0원) 기간이 끝나고 유료로 바뀔 때도 카드 등록과 별도로 동의가 있어야 결제한다', async () => {
    advance('2027-03-01T01:00:00Z');
    const owner = await signUp(t, 'pc-subsidy');
    const org = await activeOrg(admin, owner, 'store', 'pc-subsidy 매장');
    await admin.request('POST', '/api/admin/subsidies', { body: { orgId: org, programName: '스마트상점', startsOn: '2027-03-01', endsOn: '2027-03-20' } });
    const key = (await owner.request('GET', '/api/org/billing', { org })).body.subscription.customerKey;
    // 지원 기간 중 카드를 미리 등록해도 결제는 없고, 동의 금액도 정해지지 않는다
    const reg = await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'pc-subsidy', customerKey: key, agreeRecurring: true } });
    expect(reg.status).toBe(200);
    expect(toss.amountsFor('pc-subsidy')).toEqual([]);
    expect((await subOf(org)).agreedAmountWon).toBeNull();
    // 유료 첫 결제일(4/1) 전 30일이 되면 동의를 받는다
    advance('2027-03-05T01:00:00Z');
    const view = await owner.request('GET', '/api/org/billing', { org });
    expect(view.body.priceConsent).toMatchObject({ amountWon: 40000, previousWon: null, open: true });
    await t.billing.runPriceConsentRequests();
    expect(await requestedFor(org)).toBe('2027-04-01T01:00:00.000Z');
    const changed = await kinds(org, 'billing.price_change');
    expect(changed).toHaveLength(1);
    expect(changed[0]).toContain('무료 이용에서');
    converted = { owner, org };

    advance('2027-04-01T02:00:00Z');
    await t.billing.runRenewals();
    expect(toss.amountsFor('pc-subsidy')).toEqual([]);
    expect((await subOf(org)).status).toBe('expired');
  });

  it('구독이 끝난 뒤 다시 정기결제에 동의하고 카드를 등록하면 그 금액으로 새로 시작한다', async () => {
    const key = (await converted.owner.request('GET', '/api/org/billing', { org: converted.org })).body.subscription.customerKey;
    const again = await converted.owner.request('POST', '/api/org/billing/card', {
      org: converted.org,
      body: { authKey: 'pc-subsidy', customerKey: key, agreeRecurring: true },
    });
    expect(again.body.payment).toMatchObject({ status: 'done', amountWon: 40000 });
    expect((await subOf(converted.org)).agreedAmountWon).toBe(40000);
  });
});
