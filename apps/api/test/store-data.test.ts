import { normalizeGtin } from '@o4o-retail/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 매장 판매·재고 수집 수용시험 (대표자 결정 12 A).
 * 경영자가 켠 수집만·허용한 항목만 받고, 같은 기간을 다시 가져오면 바꾸고, 상품을 공통 상품에 잇고,
 * 판매 요약·발주 추천(계산값)·CSV·가져오기 취소, 권한(직원 제외)·사업체 격리.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

const kstToday = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error('unreachable');
}

async function memberWithRole(owner: Client, org: string, role: 'manager' | 'staff') {
  const u = await signUp(t, role);
  const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: u.email, role } });
  const acc = await u.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
  await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org });
  return u;
}

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('매장 판매·재고 수집', () => {
  it('켜기·항목 허용·가져오기·바꾸기·요약·추천·CSV·취소·권한·격리', async () => {
    // 공급자의 검수된 공급 상품 하나(표준 바코드)
    const sup = await signUp(t, 'sd-sup');
    const supOrg = await activeOrg(admin, sup, 'supplier', '가상 유통');
    const gtin = newGtin();
    const sub = await sup.request('POST', '/api/org/supplier-import/submit', {
      org: supOrg,
      body: { requestId: randomUUID(), rows: [{ name: '가상 보리차', barcode: gtin, supplierCode: 'SD-1', supplyPriceWon: 900, stock: 50 }] },
    });
    expect(sub.status).toBe(200);
    const productId = sub.body.rows[0].productId as string;
    expect((await admin.request('POST', `/api/admin/products/${productId}/review`, { body: { decision: 'verified' } })).status).toBe(200);

    const owner = await signUp(t, 'sd-owner');
    const org = await activeOrg(admin, owner, 'store', '가상 상회');
    const manager = await memberWithRole(owner, org, 'manager');
    const staff = await memberWithRole(owner, org, 'staff');
    const d0 = kstToday();
    const d1 = addDays(d0, -2);
    const d2 = addDays(d0, -1);
    const sales = (rows: unknown[], from = d1, to = d0, extra: Record<string, unknown> = {}) =>
      manager.request('POST', '/api/org/store-data/import', { org, body: { kind: 'sales', fileName: 'pos-sales.xlsx', from, to, rows, ...extra } });

    // 켜기 전에는 가져올 수 없고, 켜기는 경영자만
    expect((await sales([{ day: d1, name: 'x', qty: 1 }])).body.error.code).toBe('STORE_DATA_DISABLED');
    expect((await manager.request('POST', '/api/org/store-data/settings', { org, body: { enabled: true, collectAmount: true } })).status).toBe(403);
    expect((await owner.request('POST', '/api/org/store-data/settings', { org, body: { enabled: true, collectAmount: false } })).status).toBe(200);

    // 금액을 허용하지 않았으면 금액 열을 받지 않는다
    expect((await sales([{ day: d1, barcode: gtin, qty: 1, amountWon: 1000 }])).body.error.code).toBe('STORE_DATA_FIELD_NOT_ALLOWED');
    await owner.request('POST', '/api/org/store-data/settings', { org, body: { enabled: true, collectAmount: true } });

    // 기간 밖 날짜는 줄 번호와 함께 돌려준다
    const outOfRange = await sales([{ day: addDays(d0, -10), name: '가상 두부', qty: 1 }]);
    expect(outOfRange.status).toBe(400);
    expect(outOfRange.body.error.code).toBe('STORE_DATA_ROWS_INVALID');
    expect(outOfRange.body.error.details.rows[0].index).toBe(0);
    // 가짜 PC 업무 id 는 받지 않는다
    expect((await sales([{ day: d1, name: '가상 두부', qty: 1 }], d1, d0, { pcJobId: randomUUID() })).body.error.code).toBe('PC_JOB_NOT_FOUND');

    const first = await sales([
      { day: d1, barcode: gtin, name: '보리차 500ml', qty: 2, amountWon: 2000 },
      { day: d1, barcode: gtin, qty: 1, amountWon: 1000 }, // 같은 날 같은 상품은 합친다
      { day: d2, barcode: 'P-001', name: '자체 반찬', qty: 5 }, // 표준 바코드가 아닌 매장 코드
      { day: d0, name: '가상 두부', qty: 4 },
    ]);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ items: 3, matched: 1, replaced: 0 });

    let summary = (await manager.request('GET', '/api/org/store-data/summary?days=7', { org })).body;
    expect(summary.total).toEqual({ qty: 12, amountWon: 3000 });
    expect(summary.daysWithData).toBe(3);
    expect(summary.top[0]).toMatchObject({ barcode: normalizeGtin(gtin), productId, qty: 3, amountWon: 3000 });
    expect(summary.latestSalesDay).toBe(d0);

    // 같은 기간을 다시 가져오면 그 기간만 바꾼다(POS 가 원본)
    const again = await sales([{ barcode: 'P-001', name: '자체 반찬', qty: 7 }], d2, d2);
    expect(again.body).toMatchObject({ items: 1, replaced: 1 });
    summary = (await manager.request('GET', '/api/org/store-data/summary?days=7', { org })).body;
    expect(summary.total.qty).toBe(14);
    const imports = (await manager.request('GET', '/api/org/store-data/imports', { org })).body;
    expect(imports.map((i: { remaining: number }) => i.remaining)).toEqual([1, 2]);

    // 재고: 하루 기준, 금액 없음
    const stock = (rows: unknown[]) => manager.request('POST', '/api/org/store-data/import', { org, body: { kind: 'stock', fileName: 'pos-stock.csv', from: d0, to: d0, rows } });
    expect((await stock([{ barcode: gtin, qty: 1, amountWon: 5 }])).status).toBe(400);
    expect((await manager.request('POST', '/api/org/store-data/import', { org, body: { kind: 'stock', fileName: 's.csv', from: d1, to: d0, rows: [{ name: 'a', qty: 1 }] } })).status).toBe(400);
    expect((await stock([{ barcode: gtin, qty: 1 }, { barcode: 'P-001', qty: 0 }, { name: '가상 두부', qty: 100 }])).body).toMatchObject({ items: 3, matched: 1 });

    // 발주 추천: 판매 자료가 있는 날의 평균 × 14일 − 재고. 7일 중 자료는 3일뿐이므로 3으로 나눈다(없는 날을 판매 0으로 세지 않음)
    // 재고 넉넉한 두부는 빠지고, 다 떨어진 반찬이 먼저
    const rec = (await manager.request('GET', '/api/org/store-data/recommendations?days=7&coverDays=14', { org })).body;
    expect(rec.stockDay).toBe(d0);
    expect(rec.notes.join(' ')).toContain('판매 자료가 있는 날은 3일');
    expect(rec.items.map((i: { name: string }) => i.name)).toEqual(['자체 반찬', '보리차 500ml']);
    expect(rec.items[0]).toMatchObject({ stock: 0, avgDaily: 2.33, suggestQty: 33, daysLeft: 0, supplyOffers: 0 });
    expect(rec.items[1]).toMatchObject({ stock: 1, avgDaily: 1, suggestQty: 13, productId, supplyOffers: 1 });
    // 추천에 공급자·공급가가 함께 오고, 그 공급자로 발주 초안을 바로 만든다(5차 보완)
    expect(rec.items[1].offers).toEqual([{ supplierOrgId: supOrg, supplierName: '가상 유통', supplyPriceWon: 900 }]);
    const fromRec = await manager.request('POST', '/api/org/orders', {
      org,
      body: { requestId: randomUUID(), supplierOrgId: rec.items[1].offers[0].supplierOrgId, memo: '발주 추천에서 만듦', items: [{ productId, quantity: rec.items[1].suggestQty }] },
    });
    expect(fromRec.status).toBe(201);
    expect(fromRec.body).toMatchObject({ status: 'draft', supplierOrgId: supOrg });

    // CSV
    const csv = await t.app.inject({ method: 'GET', url: `/api/org/store-data/export?kind=sales&from=${d1}&to=${d0}`, headers: { cookie: manager.cookies, 'x-org-id': org } });
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toContain('날짜,바코드/코드,상품명,수량,금액(원),연결된 공통 상품');
    expect(csv.body).toContain('가상 보리차');

    // 직원은 경영자료를 보지 못하고, 다른 매장은 자료가 없다
    expect((await staff.request('GET', '/api/org/store-data/summary', { org })).status).toBe(403);
    const other = await signUp(t, 'sd-other');
    const otherOrg = await activeOrg(admin, other, 'store', '다른 상회');
    expect((await other.request('GET', '/api/org/store-data/summary', { org: otherOrg })).body.total.qty).toBe(0);
    expect((await other.request('DELETE', `/api/org/store-data/imports/${first.body.id}`, { org: otherOrg })).status).toBe(404);

    // 가져오기 취소: 그 가져오기로 남아 있던 줄만 지운다
    expect((await manager.request('DELETE', `/api/org/store-data/imports/${first.body.id}`, { org })).status).toBe(200);
    summary = (await manager.request('GET', '/api/org/store-data/summary?days=7', { org })).body;
    expect(summary.total).toEqual({ qty: 7, amountWon: null });
  });
});

describe('첫 사용 안내', () => {
  it('사업체 종류·역할별로 할 일과 해 둔 일을 실제 자료로 보인다', async () => {
    const owner = await signUp(t, 'onb-owner');
    const org = await activeOrg(admin, owner, 'store', '안내 상회');
    const steps = async (c: Client, o: string) => (await c.request('GET', '/api/org/onboarding', { org: o })).body.steps as { key: string; done: boolean; optional: boolean }[];
    const first = await steps(owner, org);
    expect(first.map((s) => s.key)).toEqual(['profile', 'billing', 'listings', 'order', 'sales', 'ledger', 'channels', 'coops', 'pc', 'members']);
    // 목적을 고르기 전에는 첫 발주가 필수가 아니다(첫 발주 위주 안내 아님)
    expect(first.filter((s) => !s.optional).map((s) => s.key)).toEqual(['profile', 'billing']);
    // 목적을 고르면 그 단계가 필수가 된다: 홍보 + 매입 정리
    const chosen = await owner.request('POST', '/api/org/onboarding/purposes', { org, body: { purposes: ['promotion', 'ledger'] } });
    expect(chosen.body.purposes).toEqual(['promotion', 'ledger']);
    expect((chosen.body.steps as { key: string; optional: boolean }[]).filter((s) => !s.optional).map((s) => s.key)).toEqual(['profile', 'billing', 'listings', 'ledger', 'channels']);
    expect((await owner.request('POST', '/api/org/onboarding/purposes', { org, body: { purposes: ['shopping'] } })).status).toBe(400);
    expect(first.find((s) => s.key === 'profile')!.done).toBe(false);

    await owner.request('POST', '/api/org/profile', { org, body: { bizNo: '123-45-67890', phone: '02-000-0000', address: '가상시 가상로 1' } });
    await owner.request('POST', '/api/org/store-data/settings', { org, body: { enabled: true, collectAmount: false } });
    const staff = await memberWithRole(owner, org, 'staff');
    const after = await steps(owner, org);
    expect(after.filter((s) => s.done).map((s) => s.key)).toEqual(['profile', 'sales', 'members']);

    // 관리자는 수집을 켤 수 없으므로(경영자만) 그 단계를 보이지 않는다
    const manager = await memberWithRole(owner, org, 'manager');
    expect((await steps(manager, org)).map((s) => s.key)).not.toContain('sales');
    // 직원은 자기가 할 수 있는 일만
    expect((await steps(staff, org)).map((s) => s.key)).toEqual(['pc']);
    expect((await staff.request('POST', '/api/org/onboarding/purposes', { org, body: { purposes: ['ordering'] } })).status).toBe(403);

    const sup = await signUp(t, 'onb-sup');
    const supOrg = await activeOrg(admin, sup, 'supplier', '안내 유통');
    expect((await steps(sup, supOrg)).map((s) => s.key)).toEqual(['profile', 'offers', 'contents', 'coop-proposals', 'members']);
    const coop = await signUp(t, 'onb-coop');
    const coopOrg = await activeOrg(admin, coop, 'cooperative', '안내 조합');
    expect((await steps(coop, coopOrg)).map((s) => s.key)).toEqual(['profile', 'coop-profile', 'coop-members', 'coop-notices', 'members']);
  });
});
