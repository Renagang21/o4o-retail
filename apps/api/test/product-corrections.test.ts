import { normalizeGtin } from '@o4o-retail/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 공통 상품 정보 정정 요청(5차 보완).
 * 매장·공급자가 틀린 정보를 알리고 → 운영자가 반영(운영자 고치기와 같은 경로) 또는 반려 → 요청한 사업체에 알림.
 * 보이지 않는 상품에는 요청할 수 없고, 같은 상품의 검토 대기 요청은 사업체당 한 건.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error('unreachable');
}

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'pc-admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('공통 상품 정보 정정 요청', () => {
  it('요청 → 운영자 반영(바뀐 값으로) → 알림, 반려는 이유 필수, 중복·남의 상품·형식 오류는 거절', async () => {
    const owner = await signUp(t, 'pc-store');
    const store = await activeOrg(admin, owner, 'store', '가상 정정 상회');
    const p = await owner.request('POST', '/api/org/products', { org: store, body: { name: '가상 녹차 50O ml', barcode: newGtin() } });
    expect(p.status).toBe(201);
    await admin.request('POST', `/api/admin/products/${p.body.id}/review`, { body: { decision: 'verified' } });
    const url = `/api/org/products/${p.body.id}/corrections`;

    // 형식 오류·빈 요청
    expect((await owner.request('POST', url, { org: store, body: { fields: { barcode: '1234567890123' }, note: '바코드 틀림' } })).body.error.code).toBe('INVALID_BARCODE');
    expect((await owner.request('POST', url, { org: store, body: { fields: {}, note: '아무것도' } })).status).toBe(400);
    expect((await owner.request('POST', url, { org: store, body: { fields: { status: 'verified' }, note: '상태 바꿔 줘' } })).status).toBe(400);

    const sent = await owner.request('POST', url, { org: store, body: { fields: { name: '가상 녹차 500ml', spec: '500ml' }, note: '상품명에 영문 O 가 섞였습니다' } });
    expect(sent.status).toBe(201);
    // 같은 상품에 검토 대기는 한 건
    expect((await owner.request('POST', url, { org: store, body: { fields: { spec: '500 ml' }, note: '한 번 더' } })).body.error.code).toBe('CORRECTION_PENDING');

    // 다른 사업체의 미검수 상품에는 요청할 수 없다(이름이 새지 않게 404)
    const other = await signUp(t, 'pc-other');
    const otherOrg = await activeOrg(admin, other, 'supplier', '가상 정정 유통');
    const hidden = await other.request('POST', '/api/org/products', { org: otherOrg, body: { name: '남의 미검수 상품' } });
    expect((await owner.request('POST', `/api/org/products/${hidden.body.id}/corrections`, { org: store, body: { fields: { name: 'x' }, note: '고쳐 줘' } })).status).toBe(404);
    // 공급자도 같은 검수 상품에 따로 요청할 수 있다
    expect((await other.request('POST', url, { org: otherOrg, body: { fields: { brand: '가상 차밭' }, note: '브랜드 빠짐' } })).status).toBe(201);

    // 운영자만 목록·처리
    expect((await owner.request('GET', '/api/admin/product-corrections')).status).toBe(403);
    const queue = (await admin.request('GET', '/api/admin/product-corrections')).body as { id: string; org: { name: string }; product: { id: string } }[];
    const mine = queue.find((q) => q.org.name === '가상 정정 상회' && q.product.id === p.body.id)!;
    const theirs = queue.find((q) => q.org.name === '가상 정정 유통' && q.product.id === p.body.id)!;
    expect(mine).toBeTruthy();

    // 반영: 운영자가 규격만 다듬어 반영할 수 있다 → 공통 상품이 바뀌고 감사 기록·알림
    const applied = await admin.request('POST', `/api/admin/product-corrections/${mine.id}/resolve`, {
      body: { decision: 'apply', fields: { name: '가상 녹차 500ml', spec: '500 ml' }, resolution: '규격 표기를 맞췄습니다' },
    });
    expect(applied.status).toBe(200);
    expect(applied.body).toMatchObject({ status: 'applied', appliedFields: { name: '가상 녹차 500ml', spec: '500 ml' } });
    const after = (await admin.request('GET', `/api/admin/products?status=verified&q=${encodeURIComponent('가상 녹차 500ml')}`)).body;
    expect(after.find((x: { id: string }) => x.id === p.body.id)).toMatchObject({ name: '가상 녹차 500ml', spec: '500 ml' });
    expect((await admin.request('POST', `/api/admin/product-corrections/${mine.id}/resolve`, { body: { decision: 'reject', resolution: '두 번' } })).body.error.code).toBe('CORRECTION_RESOLVED');

    // 반려는 이유가 있어야 한다
    expect((await admin.request('POST', `/api/admin/product-corrections/${theirs.id}/resolve`, { body: { decision: 'reject' } })).body.error.code).toBe('REASON_REQUIRED');
    expect((await admin.request('POST', `/api/admin/product-corrections/${theirs.id}/resolve`, { body: { decision: 'reject', resolution: '제조사 표기와 다릅니다' } })).body.status).toBe('rejected');

    // 요청한 사업체: 결과 목록과 알림. 처리 뒤에는 다시 요청할 수 있다
    const list = (await owner.request('GET', '/api/org/product-corrections', { org: store })).body;
    expect(list[0]).toMatchObject({ status: 'applied', resolution: '규격 표기를 맞췄습니다', product: { name: '가상 녹차 500ml' } });
    expect(JSON.stringify((await owner.request('GET', '/api/org/notifications', { org: store })).body)).toContain('보낸 정정 요청을 반영했습니다');
    expect(JSON.stringify((await other.request('GET', '/api/org/notifications', { org: otherOrg })).body)).toContain('제조사 표기와 다릅니다');
    expect((await owner.request('GET', '/api/org/product-corrections', { org: otherOrg })).status).toBe(403);
    expect((await owner.request('POST', url, { org: store, body: { fields: { brand: '가상 차밭' }, note: '브랜드도 넣어 주세요' } })).status).toBe(201);
  });
});
