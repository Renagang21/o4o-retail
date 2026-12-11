import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { priorRequest, recordRequest, requestFingerprint } from '../src/http/idempotency.js';
import { notify } from '../src/notify.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * Core record 계약 시험(STAGE 5 S5-C).
 * - 알림 '관리자만'(managers)은 직원에게 보이지 않는다. 알림 43곳 중 34곳이 이 대상을 쓴다.
 * - requestId 재전송: 같은 작업·같은 입력이면 같은 결과, 다른 작업이나 다른 입력이면 409.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

async function memberWithRole(owner: Client, org: string, role: 'manager' | 'staff') {
  const u = await signUp(t, role);
  const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: u.email, role } });
  const acc = await u.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
  await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org });
  return u;
}

describe('알림 대상', () => {
  it("'관리자만' 알림은 경영자·관리자만 보고, 직원은 '모두' 알림만 본다", async () => {
    const owner = await signUp(t, 'nt-owner');
    const store = await activeOrg(admin, owner, 'store', '알림 대상 매장');
    const manager = await memberWithRole(owner, store, 'manager');
    const staff = await memberWithRole(owner, store, 'staff');
    const tag = randomUUID().slice(0, 8);
    await notify(t.db, { orgId: store, kind: 'order.submitted', message: `관리자만 ${tag}`, audience: 'managers' });
    await notify(t.db, { orgId: store, kind: 'order.submitted', message: `모두 ${tag}` });

    const seen = async (c: Client) =>
      ((await c.request('GET', '/api/org/notifications', { org: store })).body.items as { message: string }[]).map((i) => i.message).filter((m) => m.endsWith(tag)).sort();
    expect(await seen(owner)).toEqual([`관리자만 ${tag}`, `모두 ${tag}`]);
    expect(await seen(manager)).toEqual([`관리자만 ${tag}`, `모두 ${tag}`]);
    expect(await seen(staff)).toEqual([`모두 ${tag}`]);
  });
});

describe('requestId 재전송', () => {
  it('지문은 작업 이름을 담는다: 같은 입력이라도 다른 작업이면 다른 요청이다', () => {
    const rows = [{ supplierCode: 'A', supplyPriceWon: 1000 }];
    expect(requestFingerprint('supplier_offers.update', rows)).toBe(requestFingerprint('supplier_offers.update', rows));
    expect(requestFingerprint('supplier_offers.update', rows)).not.toBe(requestFingerprint('supplier_products.import', rows));
  });

  it('같은 요청이면 앞선 결과, 같은 requestId 로 다른 작업이면 409', async () => {
    const owner = await signUp(t, 'idem-owner');
    const org = await activeOrg(admin, owner, 'supplier', '재전송 공급');
    const requestId = randomUUID();
    const rows = [{ supplierCode: 'X', supplyPriceWon: 1 }];
    const fp = requestFingerprint('supplier_offers.update', rows);
    expect(await priorRequest(t.db, org, requestId, fp)).toBeNull();
    await recordRequest(t.db, { orgId: org, requestId, fingerprint: fp, result: { ok: 1 }, userId: owner.userId });
    expect(await priorRequest(t.db, org, requestId, fp)).toEqual({ ok: 1 });
    await expect(priorRequest(t.db, org, requestId, requestFingerprint('supplier_products.import', rows))).rejects.toMatchObject({ code: 'REQUEST_ID_REUSED' });

    // 화면 API 도 같은 규칙: 공급가 일괄 수정에 쓴 requestId 를 상품 일괄 등록에 다시 쓰면 409
    const bulk = await owner.request('POST', '/api/org/offers/bulk', { org, body: { requestId: randomUUID(), rows: [{ supplierCode: 'none', supplyPriceWon: 10 }] } });
    expect(bulk.status).toBe(200);
    const reused = await owner.request('POST', '/api/org/supplier-import/submit', { org, body: { requestId, rows: [{ name: '재전송 시험 상품', supplyPriceWon: 10 }] } });
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('REQUEST_ID_REUSED');
  });
});
