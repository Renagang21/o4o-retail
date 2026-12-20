import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TossClient } from '../src/billing/toss.js';
import { runContractTasks } from '../src/contract.js';
import { organizations, subscriptions } from '../src/db/schema/index.js';
import { addDays, kstToday } from '../src/policy.js';
import { createMemoryStore } from '../src/storage.js';
import { purgeClosed } from '../src/storage-tasks.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 이용계약 해지(구독 해지와 구분): 자료 반환 기간·종료일·파기 예정일, 철회, 운영자 지정, 매일 작업(알림·종료),
 * 파기 예정일 기준 파일 파기. 자동결제 7일 전 안내, 이용료 인상 30일 전 공지.
 */

const toss: TossClient = {
  async issueBillingKey({ authKey }) {
    return { billingKey: `bk_${authKey}`, card: null, cardCompany: '가상카드' };
  },
  async chargeBillingKey(input) {
    return { paymentKey: `pk_${input.orderId}`, orderId: input.orderId, status: 'DONE', totalAmount: input.amount, approvedAt: new Date().toISOString() };
  },
  async getPayment() {
    throw new Error('not used');
  },
};

let clock = new Date();
const files = createMemoryStore();
let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let owner: Client;
let store = '';
const myOrgs: string[] = [];

beforeAll(async () => {
  t = await createTestApp({ toss, files, now: () => clock });
  admin = await signUp(t, 'cadmin');
  await makeAdmin(t, admin);
  // 같은 DB 를 쓰는 다른 시험 파일이 남긴 구독은 이 파일의 ‘이용 중 매장’ 판단에 섞이지 않게 끝낸다
  await t.db.execute(sql`update subscriptions set status = 'expired' where status in ('active', 'past_due')`);
  await t.db.execute(sql`delete from subscription_prices where amount_won in (21000, 990000)`);
  expect((await admin.request('POST', '/api/admin/billing/price', { body: { amountWon: 21000, effectiveFrom: new Date(Date.now() - 3_600_000).toISOString() } })).status).toBe(201);
  owner = await signUp(t, 'cowner');
  store = await activeOrg(admin, owner, 'store', '해지 시험 매장');
  myOrgs.push(store);
  const view = await owner.request('GET', '/api/org/billing', { org: store });
  const card = await owner.request('POST', '/api/org/billing/card', { org: store, body: { authKey: 'c1', customerKey: view.body.subscription.customerKey, agreeRecurring: true } });
  expect(card.status, JSON.stringify(card.body)).toBe(200);
});
afterAll(async () => {
  // 다른 시험 파일의 가격 변경 규칙에 영향을 주지 않게 정리한다
  await t.db.update(subscriptions).set({ status: 'expired' }).where(inArray(subscriptions.orgId, myOrgs));
  await t.db.execute(sql`delete from subscription_prices where amount_won in (21000, 990000)`);
  await t.app.close();
});

describe('자동결제 사전 안내', () => {
  it('결제 화면에 다음 결제 예정을 보이고, 7일 전에 한 번 알린다', async () => {
    const view = await owner.request('GET', '/api/org/billing', { org: store });
    // 결제일 기준 가격(다른 시험이 정해 둔 미래 가격이 있으면 그 값)
    expect(view.body.nextCharge).toMatchObject({ noticeDays: 7 });
    const amount: number = view.body.nextCharge.amountWon;
    expect(typeof amount).toBe('number');
    const end = new Date(view.body.subscription.currentPeriodEnd);

    clock = new Date(end.getTime() - 10 * 86_400_000);
    await t.billing.runRenewalNotices();
    let sub = await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, store) });
    expect(sub!.renewalNoticeFor).toBeNull();

    clock = new Date(end.getTime() - 6 * 86_400_000);
    await t.billing.runRenewalNotices();
    sub = await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, store) });
    expect(sub!.renewalNoticeFor?.getTime()).toBe(end.getTime());
    const again = await t.billing.runRenewalNotices();
    const notes = await owner.request('GET', '/api/org/notifications', { org: store });
    const renewal = notes.body.items.filter((n: { kind: string }) => n.kind === 'billing.renewal');
    expect(renewal).toHaveLength(1);
    expect(renewal[0].message).toContain(`${amount.toLocaleString('ko-KR')}원`);
    expect(again.noticed).toBeGreaterThanOrEqual(0);
    clock = new Date();
  });

  it('이용 중 매장이 있으면 이용료 인상은 30일 전까지 공지해야 하고, 매장에 알린다', async () => {
    const soon = await admin.request('POST', '/api/admin/billing/price', { body: { amountWon: 990000, effectiveFrom: new Date(Date.now() + 10 * 86_400_000).toISOString() } });
    expect(soon.status).toBe(400);
    expect(soon.body.error.code).toBe('PRICE_NOTICE_PERIOD');
    const ok = await admin.request('POST', '/api/admin/billing/price', { body: { amountWon: 990000, effectiveFrom: new Date(Date.now() + 31 * 86_400_000).toISOString() } });
    expect(ok.status).toBe(201);
    const notes = await owner.request('GET', '/api/org/notifications', { org: store });
    expect(notes.body.items.find((n: { kind: string }) => n.kind === 'billing.price_change').message).toContain('990,000원');
  });
});

describe('이용계약 해지', () => {
  it('경영자만 신청하고, 자료 반환·파기 안내를 확인해야 한다. 종료일은 결제한 기간 이후', async () => {
    const view = await owner.request('GET', '/api/org/contract', { org: store });
    expect(view.status).toBe(200);
    expect(view.body.termination).toBeNull();
    expect(view.body.exports.map((e: { path: string }) => e.path)).toContain('/api/org/trade-documents/export');
    expect(view.body.retention.length).toBeGreaterThan(0);
    const paidTo = new Date(new Date(view.body.subscription.currentPeriodEnd).getTime() + 9 * 3600_000).toISOString().slice(0, 10);
    const minEnd = addDays(kstToday(), 30);
    expect(view.body.earliestEndOn).toBe(paidTo > minEnd ? paidTo : minEnd);

    expect((await owner.request('POST', '/api/org/contract/termination', { org: store, body: { reason: '폐업' } })).status).toBe(400);
    const r = await owner.request('POST', '/api/org/contract/termination', { org: store, body: { reason: '폐업', acknowledged: true } });
    expect(r.status).toBe(200);
    expect(r.body.termination).toMatchObject({ endsOn: view.body.earliestEndOn, purgeOn: addDays(view.body.earliestEndOn, 7), byOperator: false });
    // 계약 해지 신청은 자동결제도 멈춘다(구독은 해지 예약 상태)
    expect(r.body.subscription).toMatchObject({ status: 'canceled', cancelAtPeriodEnd: true });
    expect((await owner.request('POST', '/api/org/contract/termination', { org: store, body: { acknowledged: true } })).body.error.code).toBe('TERMINATION_EXISTS');

    const c = await owner.request('POST', '/api/org/contract/termination/cancel', { org: store });
    expect(c.body.termination).toBeNull();
    const withdrawn = (await owner.request('GET', '/api/org/notifications', { org: store })).body.items.find((n: { message: string }) => n.message.startsWith('예정된 이용계약 해지가 철회'));
    expect(withdrawn.message).toContain('자동결제를 다시 켜'); // 구독이 있는 매장만 자동결제 안내
  });

  it('결제 실패로 재시도 중인 매장이 계약 해지를 신청하면 재시도 결제를 멈춘다', async () => {
    const pdOwner = await signUp(t, 'cpastdue');
    const pdStore = await activeOrg(admin, pdOwner, 'store', '재시도 중 매장');
    myOrgs.push(pdStore);
    const view = await pdOwner.request('GET', '/api/org/billing', { org: pdStore });
    expect((await pdOwner.request('POST', '/api/org/billing/card', { org: pdStore, body: { authKey: 'cpd', customerKey: view.body.subscription.customerKey, agreeRecurring: true } })).status).toBe(200);
    await t.db.update(subscriptions).set({ status: 'past_due', failedAttempts: 1 }).where(eq(subscriptions.orgId, pdStore));

    const r = await pdOwner.request('POST', '/api/org/contract/termination', { org: pdStore, body: { reason: '폐업', acknowledged: true } });
    expect(r.status).toBe(200);
    const sub = (await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, pdStore) }))!;
    expect(sub).toMatchObject({ status: 'expired', cancelAtPeriodEnd: false });
  });

  it('매일 작업: 종료 7일 전 알림, 종료일 다음 날 종료, 파기 예정일에 파일 파기', async () => {
    const r = await owner.request('POST', '/api/org/contract/termination', { org: store, body: { reason: '', acknowledged: true } });
    const endsOn: string = r.body.termination.endsOn;
    const purgeOn: string = r.body.termination.purgeOn;
    await files.put('private', `orgs/${store}/x.jpg`, Buffer.from('x'), { contentType: 'image/jpeg', metadata: {} });
    const at = (day: string) => new Date(`${day}T03:00:00+09:00`);

    expect((await runContractTasks(t.db, at(addDays(endsOn, -10)))).reminded).toBe(0);
    expect((await runContractTasks(t.db, at(addDays(endsOn, -5)))).reminded).toBeGreaterThanOrEqual(1);
    const second = await runContractTasks(t.db, at(addDays(endsOn, -4)));
    const org1 = await t.db.query.organizations.findFirst({ where: eq(organizations.id, store) });
    expect(org1!.terminationRemindedAt).not.toBeNull();
    expect(second.closed).toBe(0);

    // 종료일 당일까지는 이용한다
    await runContractTasks(t.db, at(endsOn));
    expect((await t.db.query.organizations.findFirst({ where: eq(organizations.id, store) }))!.status).toBe('active');
    await runContractTasks(t.db, at(addDays(endsOn, 1)));
    const closed = await t.db.query.organizations.findFirst({ where: eq(organizations.id, store) });
    expect(closed).toMatchObject({ status: 'closed', dataPurgeOn: purgeOn });
    expect((await t.db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, store) }))!.status).toBe('expired');

    expect((await purgeClosed(t.db, files, { now: at(addDays(purgeOn, -1)) })).purged.map((p) => p.orgId)).not.toContain(store);
    expect((await purgeClosed(t.db, files, { now: at(purgeOn) })).purged.map((p) => p.orgId)).toContain(store);
    expect(await files.list('private', `orgs/${store}/`)).toEqual([]);
  });

  it('운영자가 해지를 지정할 수 있고, 그 해지는 경영자가 철회할 수 없다', async () => {
    const supOwner = await signUp(t, 'csup');
    const sup = await activeOrg(admin, supOwner, 'supplier', '해지 시험 공급자');
    myOrgs.push(sup);
    expect((await supOwner.request('POST', `/api/admin/organizations/${sup}/termination`, { body: { endsOn: addDays(kstToday(), 3), reason: '약관 위반' } })).status).toBe(403);
    expect((await admin.request('POST', `/api/admin/organizations/${sup}/termination`, { body: { endsOn: addDays(kstToday(), -1), reason: '약관 위반' } })).body.error.code).toBe('TERMINATION_DATE_PAST');
    const r = await admin.request('POST', `/api/admin/organizations/${sup}/termination`, { body: { endsOn: addDays(kstToday(), 3), reason: '약관 위반' } });
    expect(r.status).toBe(200);
    const view = await supOwner.request('GET', '/api/org/contract', { org: sup });
    expect(view.body.termination).toMatchObject({ byOperator: true, endsOn: addDays(kstToday(), 3) });
    expect((await supOwner.request('POST', '/api/org/contract/termination/cancel', { org: sup })).body.error.code).toBe('TERMINATION_BY_OPERATOR');
    const list = await admin.request('GET', '/api/admin/contracts');
    expect(list.body.find((o: { id: string }) => o.id === sup)).toMatchObject({ byOperator: true, reason: '약관 위반' });
    expect((await admin.request('POST', `/api/admin/organizations/${sup}/termination/cancel`)).body).toEqual({ canceled: true });
    // 구독이 없는 사업체(공급자, retailtok 매장)에는 자동결제 안내를 붙이지 않는다
    const withdrawn = (await supOwner.request('GET', '/api/org/notifications', { org: sup })).body.items.find((n: { message: string }) => n.message.startsWith('예정된 이용계약 해지가 철회'));
    expect(withdrawn.message).toBe('예정된 이용계약 해지가 철회되었습니다.');
  });

  it('운영자 즉시 종료도 파기 예정일(7일 뒤)을 정한다', async () => {
    const o = await signUp(t, 'cclose');
    const coop = await activeOrg(admin, o, 'cooperative', '즉시 종료 조합');
    myOrgs.push(coop);
    await admin.request('POST', `/api/admin/organizations/${coop}/close`, { body: { reason: '시험 해지' } });
    const row = await t.db.query.organizations.findFirst({ where: eq(organizations.id, coop) });
    expect(row).toMatchObject({ status: 'closed', contractEndsOn: kstToday(), dataPurgeOn: addDays(kstToday(), 7) });
  });
});
