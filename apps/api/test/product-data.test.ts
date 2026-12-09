import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { normalizeGtin } from '@o4o-retail/shared';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { eq } from 'drizzle-orm';
import { productInfoSubmissions } from '../src/db/schema/index.js';

/**
 * 업무 02 수용시험: 매장 엑셀 상품 대조, 상품 AI 자료 검토, 공급자 일괄 등록.
 * 다른 시험 파일과 DB를 함께 쓰므로 바코드는 실행마다 새로 만든다.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

/** 체크숫자가 맞는 무작위 GTIN-13 */
function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) {
    if (normalizeGtin(body + d)) return body + d;
  }
  throw new Error('unreachable');
}

async function verifiedProduct(by: Client, org: string, name: string, barcode?: string) {
  const p = await by.request('POST', '/api/org/products', { org, body: { name, ...(barcode ? { barcode } : {}) } });
  expect(p.status).toBe(201);
  expect((await admin.request('POST', `/api/admin/products/${p.body.id}/review`, { body: { decision: 'verified' } })).status).toBe(200);
  return p.body.id as string;
}

async function memberWithRole(owner: Client, org: string, role: 'manager' | 'staff') {
  const u = await signUp(t, role);
  const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: u.email, role } });
  const acc = await u.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
  await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org });
  return u;
}

const infoItem = (name: string, barcode?: string) => ({
  name,
  ...(barcode ? { barcode } : {}),
  summary: '요약',
  sections: [{ title: '성분', kind: 'product-fact', text: '정제수, 글리세린', referenceUrls: ['https://maker.example.test/p/1'] }],
  evidence: [{ url: 'https://maker.example.test/p/1', publisher: '제조사', checkedOn: '2026-12-01' }],
});

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('바코드 정규화', () => {
  it('UPC-12·GTIN-14·GS1 접두어를 같은 값으로 맞추고 체크숫자가 틀리면 거부한다', () => {
    expect(normalizeGtin('012345678905')).toBe('0012345678905');
    expect(normalizeGtin('00012345678905')).toBe('0012345678905');
    expect(normalizeGtin('(01)00012345678905')).toBe('0012345678905');
    expect(normalizeGtin('0100012345678905')).toBe('0012345678905');
    expect(normalizeGtin('8800000000015')).toBe('8800000000015');
    expect(normalizeGtin('8800000000016')).toBeNull();
    expect(normalizeGtin('abc')).toBeNull();
  });
});

describe('매장 엑셀 상품 대조', () => {
  it('바코드 우선, 상품명은 정확 일치 후보, 잘못된 바코드는 상품명으로 우회하지 않는다', async () => {
    const owner = await signUp(t, 'owner');
    const store = await activeOrg(admin, owner, 'store', '엑셀 매장');
    const bc = newGtin();
    const byBarcode = await verifiedProduct(owner, store, '엑셀 대조 크림 50ml', bc);
    const byName = await verifiedProduct(owner, store, `엑셀 핸드크림 ${randomUUID().slice(0, 4)}`);
    const nameOf = (await owner.request('GET', `/api/products/${byName}`, { org: store })).body.name as string;

    const res = await owner.request('POST', '/api/org/products/match', {
      org: store,
      body: {
        rows: [
          { row: 2, barcode: bc },
          { row: 3, name: `  ${nameOf.toUpperCase().replace(/ /g, '   ')} ` },
          { row: 4, barcode: '8800000000016', name: nameOf },
          { row: 5, barcode: newGtin() },
          { row: 6 },
        ],
      },
    });
    expect(res.status).toBe(200);
    const [r2, r3, r4, r5, r6] = res.body;
    expect(r2).toMatchObject({ status: 'candidates', preselect: byBarcode });
    expect(r2.candidates).toEqual([expect.objectContaining({ id: byBarcode, matchedBy: 'barcode', listed: false, hasInfo: false })]);
    // 상품명 후보는 미리 선택하지 않는다
    expect(r3).toMatchObject({ status: 'candidates', preselect: null });
    expect(r3.candidates[0]).toMatchObject({ id: byName, matchedBy: 'name' });
    expect(r4).toMatchObject({ status: 'invalid', candidates: [] });
    expect(r5).toMatchObject({ status: 'not_found' });
    expect(r6.status).toBe('invalid');

    // 일괄 취급 등록: 같은 상품 두 번 → already
    const bulk = await owner.request('POST', '/api/org/listings/bulk', {
      org: store,
      body: { items: [{ productId: byBarcode, priceWon: 12000 }, { productId: byBarcode }, { productId: randomUUID() }] },
    });
    expect(bulk.body.map((r: { outcome: string }) => r.outcome)).toEqual(['created', 'already', 'failed']);

    const again = await owner.request('POST', '/api/org/products/match', { org: store, body: { rows: [{ row: 2, barcode: bc }] } });
    expect(again.body[0]).toMatchObject({ preselect: null });
    expect(again.body[0].candidates[0].listed).toBe(true);
  });

  it('다른 매장이 요청한 미검수 상품은 후보로 보이지 않는다', async () => {
    const a = await signUp(t, 'a');
    const b = await signUp(t, 'b');
    const sa = await activeOrg(admin, a, 'store', 'A');
    const sb = await activeOrg(admin, b, 'store', 'B');
    const bc = newGtin();
    await a.request('POST', '/api/org/products', { org: sa, body: { name: '미검수', barcode: bc } });
    const res = await b.request('POST', '/api/org/products/match', { org: sb, body: { rows: [{ row: 1, barcode: bc }] } });
    expect(res.body[0].status).toBe('not_found');
    const mine = await a.request('POST', '/api/org/products/match', { org: sa, body: { rows: [{ row: 1, barcode: bc }] } });
    expect(mine.body[0].status).toBe('candidates');
  });

  it('미확인 상품 등록 요청은 검수 상품·이전 요청과 겹치면 새로 만들지 않는다', async () => {
    const owner = await signUp(t, 'owner');
    const store = await activeOrg(admin, owner, 'store', '요청 매장');
    const known = newGtin();
    const knownId = await verifiedProduct(owner, store, '이미 있는 상품', known);
    const fresh = newGtin();
    const items = [
      { name: '이미 있는 상품(다른 이름)', barcode: known },
      { name: '새 상품', barcode: fresh },
      { name: '바코드 없는 새 상품' },
    ];
    const first = await owner.request('POST', '/api/org/products/requests', { org: store, body: { items } });
    expect(first.status).toBe(200);
    expect(first.body.map((r: { outcome: string }) => r.outcome)).toEqual(['exists', 'requested', 'requested']);
    expect(first.body[0].productId).toBe(knownId);

    const second = await owner.request('POST', '/api/org/products/requests', { org: store, body: { items: items.slice(1) } });
    expect(second.body.map((r: { outcome: string }) => r.outcome)).toEqual(['exists', 'exists']);
    expect(second.body.map((r: { productId: string }) => r.productId)).toEqual(first.body.slice(1).map((r: { productId: string }) => r.productId));

    // 잘못된 바코드는 요청 자체를 거부
    const bad = await owner.request('POST', '/api/org/products/requests', { org: store, body: { items: [{ name: 'x', barcode: '123' }] } });
    expect(bad.status).toBe(400);
  });
});

describe('상품 AI 자료', () => {
  it('근거 목록에 없는 주소·http 주소는 거부한다', async () => {
    const owner = await signUp(t, 'owner');
    const store = await activeOrg(admin, owner, 'store', 'AI자료 매장');
    const undeclared = infoItem('상품');
    undeclared.sections[0]!.referenceUrls = ['https://other.example.test/x'];
    const r1 = await owner.request('POST', '/api/org/product-info', { org: store, body: { format: 'retail-product-info-v1', items: [undeclared] } });
    expect(r1.status).toBe(400);

    const http = infoItem('상품');
    http.sections[0]!.referenceUrls = ['http://maker.example.test/p/1'];
    http.evidence[0]!.url = 'http://maker.example.test/p/1';
    const r2 = await owner.request('POST', '/api/org/product-info', { org: store, body: { format: 'retail-product-info-v1', items: [http] } });
    expect(r2.status).toBe(400);

    const r3 = await owner.request('POST', '/api/org/product-info', { org: store, body: { format: 'other', items: [infoItem('상품')] } });
    expect(r3.status).toBe(400);

    // 매장 조사 자료는 근거 주소가 있어야 한다
    const bare = { name: '근거 없는 상품', sections: [{ title: '성분', kind: 'product-fact', text: '정제수' }] };
    const r4 = await owner.request('POST', '/api/org/product-info', { org: store, body: { format: 'retail-product-info-v1', items: [bare] } });
    expect(r4.status).toBe(400);
    expect(r4.body.error.code).toBe('EVIDENCE_REQUIRED');
  });

  it('공급자가 직접 등록하는 자기 상품 정보는 근거 주소를 강제하지 않는다', async () => {
    const owner = await signUp(t, 'supplier');
    const supplier = await activeOrg(admin, owner, 'supplier', '직접 등록 공급자');
    const bare = { name: '공급자 직접 상품', sections: [{ title: '사용법', kind: 'usage', text: '하루 한 번 바릅니다.' }] };
    const r = await owner.request('POST', '/api/org/product-info', { org: supplier, body: { format: 'retail-product-info-v1', items: [bare] } });
    expect(r.status).toBe(201);
    expect(r.body[0].outcome).toBe('submitted');
    const [row] = await t.db.select().from(productInfoSubmissions).where(eq(productInfoSubmissions.id, r.body[0].id));
    expect(row!.payload).toMatchObject({ basis: 'supplier', evidence: [] });
    // 근거를 붙여 내면 근거 자료로 남는다
    const withEv = await owner.request('POST', '/api/org/product-info', { org: supplier, body: { format: 'retail-product-info-v1', items: [infoItem('공급자 근거 상품')] } });
    const [row2] = await t.db.select().from(productInfoSubmissions).where(eq(productInfoSubmissions.id, withEv.body[0].id));
    expect(row2!.payload).toMatchObject({ basis: 'evidence' });
  });

  it('제출 → 중복 제출 → 운영자 승인 시 상품에 반영, 바코드가 다르면 거부', async () => {
    const owner = await signUp(t, 'owner');
    const store = await activeOrg(admin, owner, 'store', 'AI자료 매장2');
    const staff = await memberWithRole(owner, store, 'staff');
    const bc = newGtin();
    const productId = await verifiedProduct(owner, store, 'AI 자료 상품', bc);
    const otherId = await verifiedProduct(owner, store, '다른 상품', newGtin());
    const body = { format: 'retail-product-info-v1', items: [infoItem('AI 자료 상품', bc)] };

    // 직원은 제출할 수 없다
    expect((await staff.request('POST', '/api/org/product-info', { org: store, body })).status).toBe(403);

    const sub = await owner.request('POST', '/api/org/product-info', { org: store, body });
    expect(sub.status).toBe(201);
    expect(sub.body[0].outcome).toBe('submitted');
    const dup = await owner.request('POST', '/api/org/product-info', { org: store, body });
    expect(dup.body[0]).toEqual({ index: 0, id: sub.body[0].id, outcome: 'duplicate' });

    // 운영자만 검토
    expect((await owner.request('GET', '/api/admin/product-info')).status).toBe(403);
    const pending = await admin.request('GET', '/api/admin/product-info');
    const mine = pending.body.find((r: { id: string }) => r.id === sub.body[0].id);
    expect(mine.suggested).toMatchObject({ id: productId, hasInfo: false });
    expect(mine.fingerprint).toBeUndefined();

    const mismatch = await admin.request('POST', `/api/admin/product-info/${sub.body[0].id}/review`, {
      body: { decision: 'approve', productId: otherId },
    });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('BARCODE_MISMATCH');

    const ok = await admin.request('POST', `/api/admin/product-info/${sub.body[0].id}/review`, { body: { decision: 'approve', productId } });
    expect(ok.status).toBe(200);
    const detail = await owner.request('GET', `/api/products/${productId}`, { org: store });
    expect(detail.body.info).toMatchObject({ summary: '요약', submissionId: sub.body[0].id });
    expect(detail.body.info.sections).toHaveLength(1);

    // 두 번 검토할 수 없다
    const twice = await admin.request('POST', `/api/admin/product-info/${sub.body[0].id}/review`, { body: { decision: 'reject', reason: 'x' } });
    expect(twice.status).toBe(409);

    // 승인 후 같은 내용 재제출은 새 검토 대상이 된다
    expect((await owner.request('POST', '/api/org/product-info', { org: store, body })).body[0].outcome).toBe('submitted');
  });

  it('미검수 상품에는 반영할 수 없고, 반려 사유는 제출 매장에 보인다', async () => {
    const owner = await signUp(t, 'owner');
    const store = await activeOrg(admin, owner, 'store', 'AI자료 매장3');
    const pending = await owner.request('POST', '/api/org/products', { org: store, body: { name: '미검수 상품' } });
    const sub = await owner.request('POST', '/api/org/product-info', {
      org: store,
      body: { format: 'retail-product-info-v1', items: [infoItem('미검수 상품')] },
    });
    const id = sub.body[0].id;
    const r = await admin.request('POST', `/api/admin/product-info/${id}/review`, { body: { decision: 'approve', productId: pending.body.id } });
    expect(r.status).toBe(404);
    expect((await admin.request('POST', `/api/admin/product-info/${id}/review`, { body: { decision: 'reject', reason: '근거 부족' } })).status).toBe(200);
    const list = await owner.request('GET', '/api/org/product-info', { org: store });
    expect(list.body[0]).toMatchObject({ id, status: 'rejected', rejectReason: '근거 부족' });
  });
});

describe('공급자 일괄 등록', () => {
  it('검사 → 등록: 파일 내 중복·잘못된 값은 건너뛰고, 검수 상품은 바코드로 연결, 공급자 코드로 갱신', async () => {
    const storeOwner = await signUp(t, 'store');
    const store = await activeOrg(admin, storeOwner, 'store', '공급 대상 매장');
    const owner = await signUp(t, 'supplier');
    const supplier = await activeOrg(admin, owner, 'supplier', '일괄 공급자');
    const known = newGtin();
    const knownId = await verifiedProduct(storeOwner, store, '공통 상품', known);
    const fresh = newGtin();
    const rows = [
      { _row: 2, name: '파일 상품명', barcode: known, supplierCode: 'S-1', supplyPriceWon: '12,000', stock: 5 },
      { _row: 3, name: '새 상품', barcode: fresh, supplierCode: 'S-2', supplyPriceWon: 3000 },
      { _row: 4, name: '중복 바코드', barcode: fresh, supplierCode: 'S-3', supplyPriceWon: 3000 },
      { _row: 5, name: '가격 없음', supplierCode: 'S-4' },
      { _row: 6, name: '틀린 바코드', barcode: '8800000000016', supplyPriceWon: 1000 },
    ];
    const check = await owner.request('POST', '/api/org/supplier-import/check', { org: supplier, body: { rows } });
    expect(check.status).toBe(200);
    expect(check.body.summary).toEqual({ total: 5, create: 1, link: 1, update: 0, error: 3 });
    expect(check.body.rows[0]).toMatchObject({ row: 2, action: 'link', productId: knownId });
    expect(check.body.rows[0].issues[0].code).toBe('NAME_DIFFERS');
    expect(check.body.rows[2].issues[0].code).toBe('DUPLICATE_IN_REQUEST');

    const requestId = randomUUID();
    const sub = await owner.request('POST', '/api/org/supplier-import/submit', { org: supplier, body: { requestId, rows } });
    expect(sub.status).toBe(200);
    expect(sub.body.replayed).toBe(false);
    expect(sub.body.rows.map((r: { outcome: string }) => r.outcome)).toEqual(['linked', 'created', 'skipped', 'skipped', 'skipped']);

    // 같은 요청 재전송은 저장된 결과, 다른 내용이면 거부
    const replay = await owner.request('POST', '/api/org/supplier-import/submit', { org: supplier, body: { requestId, rows } });
    expect(replay.body).toMatchObject({ replayed: true, summary: sub.body.summary });
    const reused = await owner.request('POST', '/api/org/supplier-import/submit', { org: supplier, body: { requestId, rows: rows.slice(0, 1) } });
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('REQUEST_ID_REUSED');

    // 같은 공급자 코드로 다시 올리면 공급가·재고를 고친다
    const upd = await owner.request('POST', '/api/org/supplier-import/submit', {
      org: supplier,
      body: { requestId: randomUUID(), rows: [{ name: '새 상품', supplierCode: 'S-2', supplyPriceWon: 3500, stock: 7 }] },
    });
    expect(upd.body.rows[0].outcome).toBe('updated');
    const offers = await owner.request('GET', '/api/org/offers', { org: supplier });
    expect(offers.body).toHaveLength(2);
    const s2 = offers.body.find((o: { supplierCode: string }) => o.supplierCode === 'S-2');
    expect(s2).toMatchObject({ supplyPriceWon: 3500, stock: 7, product: { barcode: fresh, status: 'unverified' } });
    const s1 = offers.body.find((o: { supplierCode: string }) => o.supplierCode === 'S-1');
    expect(s1).toMatchObject({ supplyPriceWon: 12000, product: { id: knownId, name: '공통 상품' } });

    // 다른 코드로 같은 상품을 올리면 오류
    const mismatch = await owner.request('POST', '/api/org/supplier-import/check', {
      org: supplier,
      body: { rows: [{ name: '공통 상품', barcode: known, supplierCode: 'OTHER', supplyPriceWon: 1 }] },
    });
    expect(mismatch.body.rows[0].issues[0].code).toBe('CODE_PRODUCT_MISMATCH');

    // 개별 수정
    const edit = await owner.request('POST', `/api/org/offers/${s1.id}`, { org: supplier, body: { active: false } });
    expect(edit.status).toBe(200);
  });

  it('동시 등록도 같은 상품을 두 번 만들지 않는다', async () => {
    const owner = await signUp(t, 'supplier');
    const supplier = await activeOrg(admin, owner, 'supplier', '동시 공급자');
    const bc = newGtin();
    const rows = [{ name: '동시 상품', barcode: bc, supplierCode: 'C-1', supplyPriceWon: 1000 }];
    const results = await Promise.all(
      [0, 1, 2].map(() => owner.request('POST', '/api/org/supplier-import/submit', { org: supplier, body: { requestId: randomUUID(), rows } })),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(results.map((r) => r.body.rows[0].outcome).sort()).toEqual(['created', 'updated', 'updated']);
    expect((await owner.request('GET', '/api/org/offers', { org: supplier })).body).toHaveLength(1);
  });

  it('매장은 공급 등록을 할 수 없고, 공급자 직원은 조회만 한다', async () => {
    const storeOwner = await signUp(t, 'store');
    const store = await activeOrg(admin, storeOwner, 'store', '매장');
    const row = { name: 'x', supplyPriceWon: 1 };
    expect((await storeOwner.request('POST', '/api/org/supplier-import/check', { org: store, body: { rows: [row] } })).status).toBe(403);

    const owner = await signUp(t, 'supplier');
    const supplier = await activeOrg(admin, owner, 'supplier', '권한 공급자');
    const staff = await memberWithRole(owner, supplier, 'staff');
    expect((await staff.request('GET', '/api/org/offers', { org: supplier })).status).toBe(200);
    expect(
      (await staff.request('POST', '/api/org/supplier-import/submit', { org: supplier, body: { requestId: randomUUID(), rows: [row] } })).status,
    ).toBe(403);

    // 다른 공급자의 공급 상품은 고칠 수 없다
    await owner.request('POST', '/api/org/supplier-import/submit', { org: supplier, body: { requestId: randomUUID(), rows: [{ ...row, supplierCode: 'P-1' }] } });
    const offer = (await owner.request('GET', '/api/org/offers', { org: supplier })).body[0];
    const intruder = await signUp(t, 'intruder');
    const other = await activeOrg(admin, intruder, 'supplier', '다른 공급자');
    expect((await intruder.request('POST', `/api/org/offers/${offer.id}`, { org: other, body: { supplyPriceWon: 1 } })).status).toBe(404);
  });
});

describe('공급자 줄 검사 메시지', () => {
  it('빈 재고는 허용하고, 빈 공급가는 열 이름으로 알려 준다', async () => {
    const owner = await signUp(t, 'supplier');
    const supplier = await activeOrg(admin, owner, 'supplier', '메시지 공급자');
    const res = await owner.request('POST', '/api/org/supplier-import/check', {
      org: supplier,
      body: { rows: [{ name: '재고 빈칸', supplyPriceWon: 100, stock: null }, { name: '가격 빈칸', supplyPriceWon: null }] },
    });
    expect(res.body.rows[0].status).toBe('ok');
    expect(res.body.rows[1].issues).toEqual([{ code: 'INVALID_FIELD', message: '공급가(원): 값이 필요합니다' }]);
  });
});

describe('공급자 줄 상품명 중복', () => {
  it('바코드 없는 같은 상품명은 공급자 코드가 한쪽에만 있어도 파일 안 중복으로 본다', async () => {
    const owner = await signUp(t, 'supplier');
    const supplier = await activeOrg(admin, owner, 'supplier', '이름중복 공급자');
    const rows = [
      { name: '수제 비누 100g', supplierCode: 'N-1', supplyPriceWon: 3000 },
      { name: '수제비누 100G', supplyPriceWon: 3000 },
    ];
    const res = await owner.request('POST', '/api/org/supplier-import/submit', { org: supplier, body: { requestId: randomUUID(), rows } });
    expect(res.body.rows.map((r: { outcome: string }) => r.outcome)).toEqual(['created', 'skipped']);
    expect(res.body.rows[1].issues[0].code).toBe('DUPLICATE_IN_REQUEST');
  });
});
