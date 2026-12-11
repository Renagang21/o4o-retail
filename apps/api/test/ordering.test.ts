import { normalizeGtin } from '@o4o-retail/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 매장 → 공급자 발주 수용시험.
 * 공급 상품 보기 → 공급자별 초안 → 보내기(공급가 고정·재고 확인·알림) → 공급자 접수(재고 차감)·거절·출고·배송 완료,
 * 매장 취소(접수 전만)·받음 확인, 동시 처리 한 번만, 권한(직원은 초안까지), 다른 사업체 차단, CSV, 공급가·재고 일괄 수정.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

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

/** 공급자 하나와 검수된 공급 상품 3개(재고 5, 재고 미표시, 판매 중지) */
async function supplierWithOffers(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'supplier', `${label} 유통`);
  const codes = [`${label}-A`, `${label}-B`, `${label}-C`];
  const rows = [
    { name: `${label} 수분크림`, barcode: newGtin(), supplierCode: codes[0], supplyPriceWon: 1200, stock: 5 },
    { name: `${label} 핸드워시`, barcode: newGtin(), supplierCode: codes[1], supplyPriceWon: 3000 },
    { name: `${label} 단종 상품`, barcode: newGtin(), supplierCode: codes[2], supplyPriceWon: 500, stock: 100 },
  ];
  const sub = await owner.request('POST', '/api/org/supplier-import/submit', { org, body: { requestId: randomUUID(), rows } });
  expect(sub.status).toBe(200);
  for (const r of sub.body.rows) {
    expect((await admin.request('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } })).status).toBe(200);
  }
  const offers = (await owner.request('GET', '/api/org/offers', { org })).body as { id: string; supplierCode: string; product: { id: string } }[];
  const byCode = (c: string) => offers.find((o) => o.supplierCode === c)!;
  // 세 번째는 판매 중지
  expect((await owner.request('POST', `/api/org/offers/${byCode(codes[2]!).id}`, { org, body: { active: false } })).status).toBe(200);
  return { owner, org, products: codes.map((c) => byCode(c).product.id) as [string, string, string], offers: codes.map((c) => byCode(c).id) };
}

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('매장 → 공급자 발주', () => {
  it('공급 상품으로 초안 → 보내기 → 접수(재고 차감) → 출고 → 받음, 알림과 CSV', async () => {
    const sup = await supplierWithOffers('ord1');
    const owner = await signUp(t, 'ord-store');
    const store = await activeOrg(admin, owner, 'store', '발주 시험 매장');
    const staff = await memberWithRole(owner, store, 'staff');
    const [cream, wash, discontinued] = sup.products;

    // 공급 상품: 판매 중인 것만, 재고는 숫자 대신 상태
    const offers = await staff.request('GET', `/api/org/supply-offers?supplierOrgId=${sup.org}`, { org: store });
    expect(offers.status).toBe(200);
    expect(offers.body.map((o: { product: { id: string } }) => o.product.id).sort()).toEqual([cream, wash].sort());
    const creamOffer = offers.body.find((o: { product: { id: string } }) => o.product.id === cream);
    expect(creamOffer).toMatchObject({ supplyPriceWon: 1200, stockState: 'low', listed: false, supplier: { id: sup.org } });
    expect(creamOffer.stock).toBeUndefined();
    expect(offers.body.find((o: { product: { id: string } }) => o.product.id === wash).stockState).toBe('untracked');

    // 직원이 공급자 앞으로 초안(취급상품이 아니어도 그 공급자의 공급 상품이면 담을 수 있음)
    const draft = await staff.request('POST', '/api/org/orders', {
      org: store,
      body: { requestId: randomUUID(), supplierOrgId: sup.org, items: [{ productId: cream, quantity: 6 }, { productId: wash, quantity: 2 }] },
    });
    expect(draft.status).toBe(201);
    expect(draft.body.status).toBe('draft');
    // 직원은 보낼 수 없다
    expect((await staff.request('POST', `/api/org/orders/${draft.body.id}/submit`, { org: store })).status).toBe(403);
    // 초안은 공급자에게 보이지 않는다
    expect((await sup.owner.request('GET', `/api/org/supplier-orders/${draft.body.id}`, { org: sup.org })).status).toBe(404);

    // 재고(5)보다 많이 담아 보내면 409, 판매 중지 상품은 초안에도 못 담음
    const over = await owner.request('POST', `/api/org/orders/${draft.body.id}/submit`, { org: store });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('OUT_OF_STOCK');
    const bad = await staff.request('POST', `/api/org/orders/${draft.body.id}/items`, { org: store, body: { items: [{ productId: discontinued, quantity: 1 }] } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('NOT_LISTED');
    const fixed = await staff.request('POST', `/api/org/orders/${draft.body.id}/items`, {
      org: store,
      body: { items: [{ productId: cream, quantity: 4 }, { productId: wash, quantity: 2 }], memo: '오전 배송 부탁' },
    });
    expect(fixed.status).toBe(200);
    expect(fixed.body.memo).toBe('오전 배송 부탁');

    // 보내기: 공급가 고정, 합계, 공급자 알림. 동시에 두 번 눌러도 한 번만
    const [s1, s2] = await Promise.all([
      owner.request('POST', `/api/org/orders/${draft.body.id}/submit`, { org: store }),
      owner.request('POST', `/api/org/orders/${draft.body.id}/submit`, { org: store }),
    ]);
    expect([s1.status, s2.status].sort()).toEqual([200, 409]);
    const sent = (s1.status === 200 ? s1 : s2).body;
    expect(sent).toMatchObject({ status: 'submitted', totalWon: 4 * 1200 + 2 * 3000, supplierName: 'ord1 유통' });
    expect(sent.items.find((i: { productId: string }) => i.productId === cream).unitPriceWon).toBe(1200);
    // 보낸 발주는 고칠 수 없다
    expect((await staff.request('POST', `/api/org/orders/${draft.body.id}/items`, { org: store, body: { items: [{ productId: wash, quantity: 1 }] } })).status).toBe(409);

    const supNotes = await sup.owner.request('GET', '/api/org/notifications', { org: sup.org });
    expect(supNotes.body.unread).toBeGreaterThanOrEqual(1);
    expect(supNotes.body.items[0]).toMatchObject({ kind: 'order.submitted', targetId: draft.body.id, unread: true });
    expect((await sup.owner.request('POST', '/api/org/notifications/seen', { org: sup.org })).status).toBe(200);
    expect((await sup.owner.request('GET', '/api/org/notifications', { org: sup.org })).body.unread).toBe(0);

    // 공급자: 목록·요약·상세(공급자 코드·현재 재고)
    const list = await sup.owner.request('GET', '/api/org/supplier-orders?status=submitted', { org: sup.org });
    expect(list.body.map((o: { id: string }) => o.id)).toContain(draft.body.id);
    expect((await sup.owner.request('GET', '/api/org/supplier-orders/summary', { org: sup.org })).body.toAccept).toBe(1);
    const detail = await sup.owner.request('GET', `/api/org/supplier-orders/${draft.body.id}`, { org: sup.org });
    expect(detail.body).toMatchObject({ storeName: '발주 시험 매장', status: 'submitted' });
    expect(detail.body.items.find((i: { productId: string }) => i.productId === cream)).toMatchObject({ supplierCode: 'ord1-A', stock: 5 });

    // 출고는 접수 후에만, 접수하면 재고 5 → 1
    expect((await sup.owner.request('POST', `/api/org/supplier-orders/${draft.body.id}`, { org: sup.org, body: { action: 'ship', carrier: '예시택배' } })).status).toBe(409);
    const acc = await sup.owner.request('POST', `/api/org/supplier-orders/${draft.body.id}`, { org: sup.org, body: { action: 'accept' } });
    expect(acc.status).toBe(200);
    expect(acc.body.items.find((i: { productId: string }) => i.productId === cream).stock).toBe(1);
    // 접수 후 매장은 취소할 수 없다
    const late = await owner.request('POST', `/api/org/orders/${draft.body.id}/cancel`, { org: store, body: {} });
    expect(late.status).toBe(409);
    expect(late.body.error.nextAction).toContain('공급자');

    const ship = await sup.owner.request('POST', `/api/org/supplier-orders/${draft.body.id}`, {
      org: sup.org,
      body: { action: 'ship', carrier: '예시택배', trackingNumber: '1234-5678' },
    });
    expect(ship.body).toMatchObject({ status: 'shipped', carrier: '예시택배', trackingNumber: '1234-5678' });
    const storeNotes = await staff.request('GET', '/api/org/notifications', { org: store });
    expect(storeNotes.body.items.map((n: { kind: string }) => n.kind)).toEqual(expect.arrayContaining(['order.accepted', 'order.shipped']));

    // 직원은 받음 확인 불가, 경영자는 가능
    expect((await staff.request('POST', `/api/org/orders/${draft.body.id}/received`, { org: store })).status).toBe(403);
    const got = await owner.request('POST', `/api/org/orders/${draft.body.id}/received`, { org: store });
    expect(got.body.status).toBe('delivered');
    expect((await sup.owner.request('POST', `/api/org/supplier-orders/${draft.body.id}`, { org: sup.org, body: { action: 'deliver' } })).status).toBe(409);

    // 매장 목록에 상태·공급자, CSV(BOM·수식 방지)
    const mine = await staff.request('GET', '/api/org/orders', { org: store });
    expect(mine.body[0]).toMatchObject({ id: draft.body.id, status: 'delivered', supplierName: 'ord1 유통', itemCount: 2 });
    const csv = await t.app.inject({ method: 'GET', url: '/api/org/supplier-orders/export', headers: { cookie: sup.owner.cookies, 'x-org-id': sup.org } });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body.charCodeAt(0)).toBe(0xfeff);
    expect(csv.body).toContain('발주 시험 매장');
    expect(csv.body).toContain('4800');
    const storeCsv = await t.app.inject({ method: 'GET', url: '/api/org/orders/export', headers: { cookie: owner.cookies, 'x-org-id': store } });
    expect(storeCsv.body).toContain('ord1 유통');
  });

  it('거절·매장 취소·접수 후 공급자 취소(재고 되돌림), 공급자가 바뀐 초안, 다른 사업체 차단', async () => {
    const sup = await supplierWithOffers('ord2');
    const other = await supplierWithOffers('ord3');
    const owner = await signUp(t, 'ord2-store');
    const store = await activeOrg(admin, owner, 'store', '발주 시험 매장 2');
    const intruder = await signUp(t, 'ord2-intruder');
    const otherStore = await activeOrg(admin, intruder, 'store', '다른 매장');
    const [cream] = sup.products;
    const mk = async () =>
      (
        await owner.request('POST', '/api/org/orders', {
          org: store,
          body: { requestId: randomUUID(), supplierOrgId: sup.org, items: [{ productId: cream, quantity: 2 }] },
        })
      ).body.id as string;

    // 거절에는 사유
    const o1 = await mk();
    await owner.request('POST', `/api/org/orders/${o1}/submit`, { org: store });
    expect((await sup.owner.request('POST', `/api/org/supplier-orders/${o1}`, { org: sup.org, body: { action: 'reject' } })).status).toBe(400);
    const rej = await sup.owner.request('POST', `/api/org/supplier-orders/${o1}`, { org: sup.org, body: { action: 'reject', reason: '이번 주 출고 마감' } });
    expect(rej.body).toMatchObject({ status: 'rejected', closeReason: '이번 주 출고 마감' });

    // 매장 취소(접수 전)
    const o2 = await mk();
    await owner.request('POST', `/api/org/orders/${o2}/submit`, { org: store });
    const can = await owner.request('POST', `/api/org/orders/${o2}/cancel`, { org: store, body: { reason: '수량 다시 확인' } });
    expect(can.body.status).toBe('cancelled');
    expect((await sup.owner.request('POST', `/api/org/supplier-orders/${o2}`, { org: sup.org, body: { action: 'accept' } })).status).toBe(409);

    // 접수 후 공급자 취소 → 재고 되돌림 (5 → 3 → 5)
    const o3 = await mk();
    await owner.request('POST', `/api/org/orders/${o3}/submit`, { org: store });
    const a3 = await sup.owner.request('POST', `/api/org/supplier-orders/${o3}`, { org: sup.org, body: { action: 'accept' } });
    expect(a3.body.items[0].stock).toBe(3);
    const c3 = await sup.owner.request('POST', `/api/org/supplier-orders/${o3}`, { org: sup.org, body: { action: 'cancel', reason: '포장 파손' } });
    expect(c3.body.status).toBe('cancelled');
    expect(c3.body.items[0].stock).toBe(5);

    // 다른 공급자 앞으로 보내기 거부, 공급자 없이 만든 초안은 보낼 때 정하고 그 공급자가 팔지 않으면 거부
    const o4 = await mk();
    const wrong = await owner.request('POST', `/api/org/orders/${o4}/submit`, { org: store, body: { supplierOrgId: other.org } });
    expect(wrong.body.error.code).toBe('ORDER_SUPPLIER');
    await owner.request('POST', '/api/org/listings', { org: store, body: { productId: cream } });
    const noSup = await owner.request('POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), items: [{ productId: cream, quantity: 1 }] } });
    expect(noSup.status).toBe(201);
    expect((await owner.request('POST', `/api/org/orders/${noSup.body.id}/submit`, { org: store })).body.error.code).toBe('ORDER_SUPPLIER');
    const notOffered = await owner.request('POST', `/api/org/orders/${noSup.body.id}/submit`, { org: store, body: { supplierOrgId: other.org } });
    expect(notOffered.status).toBe(409);
    expect(notOffered.body.error.code).toBe('NOT_OFFERED');
    expect((await owner.request('POST', `/api/org/orders/${noSup.body.id}/submit`, { org: store, body: { supplierOrgId: sup.org } })).body.status).toBe('submitted');

    // 다른 공급자·다른 매장은 볼 수도 바꿀 수도 없다
    expect((await other.owner.request('GET', `/api/org/supplier-orders/${o4}`, { org: other.org })).status).toBe(404);
    expect((await other.owner.request('POST', `/api/org/supplier-orders/${noSup.body.id}`, { org: other.org, body: { action: 'accept' } })).status).toBe(404);
    expect((await intruder.request('GET', `/api/org/orders/${o4}`, { org: otherStore })).status).toBe(404);
    expect((await intruder.request('POST', `/api/org/orders/${o4}/cancel`, { org: otherStore, body: {} })).status).toBe(404);
    expect((await intruder.request('GET', '/api/org/supplier-orders', { org: otherStore })).status).toBe(403);
    expect((await sup.owner.request('GET', '/api/org/supply-offers', { org: sup.org })).status).toBe(403);
    // 공급자 직원은 보기만
    const supStaff = await memberWithRole(sup.owner, sup.org, 'staff');
    expect((await supStaff.request('GET', '/api/org/supplier-orders', { org: sup.org })).status).toBe(200);
    expect((await supStaff.request('POST', `/api/org/supplier-orders/${noSup.body.id}`, { org: sup.org, body: { action: 'accept' } })).status).toBe(403);
  });

  it('공급가·재고 일괄 수정: 공급자 코드·ID, 못 찾은 줄 알림, requestId 멱등', async () => {
    const sup = await supplierWithOffers('ord4');
    const requestId = randomUUID();
    const rows = [
      { supplierCode: 'ord4-A', supplyPriceWon: 1300, stock: 0 },
      { offerId: sup.offers[1], stock: 40 },
      { supplierCode: 'NO-SUCH', active: false },
    ];
    const r = await sup.owner.request('POST', '/api/org/offers/bulk', { org: sup.org, body: { requestId, rows } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ summary: { updated: 2, notFound: 1 }, replayed: false });
    expect((await sup.owner.request('POST', '/api/org/offers/bulk', { org: sup.org, body: { requestId, rows } })).body.replayed).toBe(true);
    expect((await sup.owner.request('POST', '/api/org/offers/bulk', { org: sup.org, body: { requestId, rows: rows.slice(0, 1) } })).status).toBe(409);
    // 값 없는 줄·두 식별자 동시 거부
    expect((await sup.owner.request('POST', '/api/org/offers/bulk', { org: sup.org, body: { requestId: randomUUID(), rows: [{ supplierCode: 'ord4-A' }] } })).status).toBe(400);
    const offers = (await sup.owner.request('GET', '/api/org/offers', { org: sup.org })).body as { supplierCode: string; supplyPriceWon: number; stock: number }[];
    expect(offers.find((o) => o.supplierCode === 'ord4-A')).toMatchObject({ supplyPriceWon: 1300, stock: 0 });
    expect(offers.find((o) => o.supplierCode === 'ord4-B')!.stock).toBe(40);
    // 품절 상품은 매장에 품절로 보이고, 보내면 거부
    const owner = await signUp(t, 'ord4-store');
    const store = await activeOrg(admin, owner, 'store', '품절 시험 매장');
    const so = await owner.request('GET', `/api/org/supply-offers?supplierOrgId=${sup.org}&q=${encodeURIComponent('수분크림')}`, { org: store });
    expect(so.body[0].stockState).toBe('out');
    const d = await owner.request('POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: sup.org, items: [{ productId: sup.products[0], quantity: 1 }] } });
    expect((await owner.request('POST', `/api/org/orders/${d.body.id}/submit`, { org: store })).body.error.code).toBe('OUT_OF_STOCK');
    // 매장은 공급 상품을 고칠 수 없다
    expect((await owner.request('POST', '/api/org/offers/bulk', { org: store, body: { requestId: randomUUID(), rows: [{ supplierCode: 'ord4-A', stock: 9 }] } })).status).toBe(403);
  });

  it('모집 신청·결정, 협동조합 신청, 구성원 승인 대기는 알림으로 남고 직원에게는 관리자 알림이 보이지 않는다', async () => {
    const owner = await signUp(t, 'note-store');
    const store = await activeOrg(admin, owner, 'store', '알림 매장');
    const staff = await memberWithRole(owner, store, 'staff');
    const coopOwner = await signUp(t, 'note-coop');
    const coop = await activeOrg(admin, coopOwner, 'cooperative', '알림 조합');
    expect((await owner.request('POST', '/api/org/cooperatives', { org: store, body: { cooperativeOrgId: coop } })).status).toBe(201);
    const coopNotes = await coopOwner.request('GET', '/api/org/notifications', { org: coop });
    expect(coopNotes.body.items[0].kind).toBe('cooperative.applied');
    await coopOwner.request('POST', `/api/org/cooperative-members/${store}/approve`, { org: coop });
    const ownerNotes = await owner.request('GET', '/api/org/notifications', { org: store });
    expect(ownerNotes.body.items.map((n: { kind: string }) => n.kind)).toEqual(expect.arrayContaining(['member.pending', 'cooperative.decided']));
    // 관리자 대상(managers) 알림은 직원에게 보이지 않는다
    const staffNotes = await staff.request('GET', '/api/org/notifications', { org: store });
    expect(staffNotes.body.items.map((n: { kind: string }) => n.kind)).not.toContain('member.pending');
    // 다른 사업체 알림은 볼 수 없다
    expect((await staff.request('GET', '/api/org/notifications', { org: coop })).status).toBe(403);
  });
});

describe('발주 분석', () => {
  it('매장은 공급자·상품별, 공급자는 매장·상품별로 보낸 발주를 모은다(취소·초안 제외)', async () => {
    const sup = await supplierWithOffers('ana');
    const owner = await signUp(t, 'ana-store');
    const store = await activeOrg(admin, owner, 'store', '분석 매장');
    const [cream, wash] = sup.products;
    const send = async (items: { productId: string; quantity: number }[]) => {
      const d = await owner.request('POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: sup.org, items } });
      expect((await owner.request('POST', `/api/org/orders/${d.body.id}/submit`, { org: store })).status).toBe(200);
      return d.body.id as string;
    };
    await send([{ productId: cream, quantity: 2 }, { productId: wash, quantity: 1 }]);
    await send([{ productId: wash, quantity: 2 }]);
    const cancelled = await send([{ productId: cream, quantity: 1 }]);
    expect((await owner.request('POST', `/api/org/orders/${cancelled}/cancel`, { org: store, body: {} })).status).toBe(200);
    // 초안은 세지 않는다
    await owner.request('POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: sup.org, items: [{ productId: cream, quantity: 9 }] } });

    const mine = await owner.request('GET', '/api/org/orders/analysis', { org: store });
    expect(mine.status).toBe(200);
    expect(mine.body.totals).toEqual({ orders: 2, quantity: 5, amountWon: 2 * 1200 + 3 * 3000 });
    expect(mine.body.byCounterpart).toEqual([{ orgId: sup.org, name: 'ana 유통', orders: 2, quantity: 5, amountWon: 11400 }]);
    expect(mine.body.byProduct.map((p: { productId: string; quantity: number }) => [p.productId, p.quantity])).toEqual([
      [wash, 3],
      [cream, 2],
    ]);
    expect(mine.body.byDay).toHaveLength(1);

    const theirs = await sup.owner.request('GET', '/api/org/supplier-orders/analysis', { org: sup.org });
    expect(theirs.body.byCounterpart).toEqual([{ orgId: store, name: '분석 매장', orders: 2, quantity: 5, amountWon: 11400 }]);

    // 기간 밖·잘못된 기간
    const old = await owner.request('GET', '/api/org/orders/analysis?from=2020-01-01&to=2020-01-31', { org: store });
    expect(old.body.totals).toEqual({ orders: 0, quantity: 0, amountWon: 0 });
    expect((await owner.request('GET', '/api/org/orders/analysis?from=2026-02-01&to=2026-01-01', { org: store })).status).toBe(400);
    // 매장은 공급자 분석을 볼 수 없다
    expect((await owner.request('GET', '/api/org/supplier-orders/analysis', { org: store })).status).toBe(403);
  });
});
