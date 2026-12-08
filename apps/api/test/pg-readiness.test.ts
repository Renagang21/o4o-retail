import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TossClient } from '../src/billing/toss.js';
import { kstToday } from '../src/policy.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * PG(토스페이먼츠) 신청 준비: 공개 이용요금, 해지·환불 정책 문서, 고객센터 운영시간,
 * 정기결제 동의, 운영자 신청 전 점검.
 * 같은 DB 를 다른 시험 파일과 순서대로 쓰므로 이전 파일이 남긴 값(가격·사업자 정보)이 있을 수 있다.
 */

const toss: TossClient = {
  async issueBillingKey({ authKey }) {
    return { billingKey: `bk_${authKey}`, card: null, cardCompany: null };
  },
  async chargeBillingKey(input) {
    return { paymentKey: `pk_${input.orderId}`, orderId: input.orderId, status: 'DONE', totalAmount: input.amount, approvedAt: new Date().toISOString() };
  },
  async getPayment() {
    throw new Error('not used');
  },
};

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp({ toss });
  // 다른 시험 파일이 남긴 이용 중 구독이 있으면 즉시 가격 인상이 막히므로(30일 공지) 끝낸다
  await t.db.execute(sql`update subscriptions set status = 'expired' where status in ('active', 'past_due')`);
  admin = await signUp(t, 'pgadmin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  // 다른 시험 파일이 빈 상태를 가정하므로 이 파일이 만든 공개 문서·사업자 정보·가격을 지운다.
  await t.db.execute(sql`truncate policy_notices, policy_acceptances, policy_documents`);
  await t.db.execute(sql`delete from legal_profile`);
  await t.db.execute(sql`delete from subscription_prices where amount_won in (33000, 44000)`);
  await t.app.close();
});

const pub = async (url: string) => {
  const res = await t.app.inject({ method: 'GET', url });
  return { status: res.statusCode, body: JSON.parse(res.body) };
};

const doc = (kind: 'terms' | 'privacy' | 'refund') => ({
  kind,
  title: `${kind} 시험 문서`,
  content: `${kind} 시험용 가상 본문입니다.`,
  effectiveDate: kstToday(),
});

async function publish(kind: 'terms' | 'privacy' | 'refund') {
  const made = await admin.request('POST', '/api/admin/policies', { body: doc(kind) });
  expect(made.status).toBe(201);
  expect((await admin.request('POST', `/api/admin/policies/${made.body.id}/publish`)).status).toBe(200);
  return made.body.id as string;
}

describe('공개 이용요금', () => {
  it('로그인 없이 운영자가 정한 현재·예정 가격을 본다', async () => {
    expect((await admin.request('POST', '/api/admin/billing/price', { body: { amountWon: 33000 } })).status).toBe(201);
    const now = await pub('/api/public/pricing');
    expect(now.status).toBe(200);
    expect(now.body).toMatchObject({ priceWon: 33000, period: 'month', unit: 'store', vatIncluded: true, maxFailedAttempts: 3 });

    await admin.request('POST', '/api/admin/billing/price', { body: { amountWon: 44000, effectiveFrom: '2031-01-01T00:00:00+09:00' } });
    const later = await pub('/api/public/pricing');
    expect(later.body.priceWon).toBe(33000);
    expect(later.body.nextPrice).not.toBeNull();
  });
});

describe('해지·환불 정책 문서', () => {
  it('공개 주소로 보이지만 가입 동의 목록·다시 동의 대상에는 들어가지 않는다', async () => {
    const refundId = await publish('refund');
    const page = await pub('/api/public/policies/refund');
    expect(page.status).toBe(200);
    expect(page.body.kind).toBe('refund');

    const list = await pub('/api/public/policies');
    expect(list.body.map((d: { kind: string }) => d.kind)).not.toContain('refund');

    const u = await signUp(t, 'pgmember');
    const pending = await u.request('GET', '/api/me/policies');
    expect(pending.body.required.map((d: { kind: string }) => d.kind)).not.toContain('refund');
    // 동의 대상이 아닌 문서로 동의 기록을 만들 수 없다
    expect((await u.request('POST', '/api/me/policy-acceptances', { body: { documentIds: [refundId] } })).status).toBe(409);
  });
});

describe('정기결제 동의', () => {
  it('정기결제 안내 동의 없이 카드를 등록할 수 없다', async () => {
    const owner = await signUp(t, 'pgowner');
    const org = await activeOrg(admin, owner, 'store', 'PG 시험 매장');
    const view = await owner.request('GET', '/api/org/billing', { org });
    const customerKey = view.body.subscription.customerKey;
    const without = await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'a', customerKey } });
    expect(without.status).toBe(400);
    const withConsent = await owner.request('POST', '/api/org/billing/card', { org, body: { authKey: 'a', customerKey, agreeRecurring: true } });
    expect(withConsent.status).toBe(200);
    expect(withConsent.body.payment.amountWon).toBe(33000);
  });
});

describe('운영자 PG 신청 전 점검', () => {
  it('빠진 항목을 알려 주고, 모두 채우면 준비 완료', async () => {
    const u = await signUp(t, 'pgnobody');
    expect((await u.request('GET', '/api/admin/pg-readiness')).status).toBe(403);

    await admin.request('POST', '/api/admin/legal-profile', { body: { companyName: '가상 상호' } });
    const before = await admin.request('GET', '/api/admin/pg-readiness');
    expect(before.status).toBe(200);
    expect(before.body.ready).toBe(false);
    const missing = before.body.items.filter((i: { ok: boolean }) => !i.ok).map((i: { key: string }) => i.key);
    expect(missing).toContain('profile.supportHours');
    expect(missing).toContain('profile.bizNo');

    const saved = await admin.request('POST', '/api/admin/legal-profile', {
      body: {
        companyName: '가상 상호',
        representative: '홍길동',
        bizNo: '000-00-00000',
        mailOrderNo: '제0000-가상-0000호',
        address: '가상시 가상구 가상로 1',
        phone: '00-0000-0000',
        fax: '0000-000-0000',
        email: 'help@example.test',
        privacyOfficer: '홍길동',
        hosting: 'Google Cloud',
        supportHours: '평일 10:00~17:00',
      },
    });
    expect(saved.status).toBe(200);
    const shown = (await pub('/api/public/legal-profile')).body;
    expect(shown.supportHours).toBe('평일 10:00~17:00');
    expect(shown.fax).toBe('0000-000-0000');
    await publish('terms');
    await publish('privacy');

    const after = await admin.request('GET', '/api/admin/pg-readiness');
    expect(after.body.items.filter((i: { ok: boolean }) => !i.ok)).toEqual([]);
    expect(after.body.ready).toBe(true);
  });
});
