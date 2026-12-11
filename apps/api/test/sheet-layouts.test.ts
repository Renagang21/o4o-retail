import { layoutKeyOf, mappingToColumns, columnsToMapping } from '@o4o-retail/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 엑셀·CSV 양식 기억(약국 file-understanding-core 구조 지문의 Retail 판).
 * 같은 머리글 구조(칸 순서가 달라도)는 지난 칸 맞춤을 돌려주고, 사업체·용도·역할로 나뉜다.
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

describe('양식 지문(공통 함수)', () => {
  it('공백·대소문자·순서와 무관, 자리 이름만 있는 머리글은 기억하지 않음', () => {
    expect(layoutKeyOf(['바코드', '상품 명', 'Qty'])).toEqual(layoutKeyOf(['qty', '상품명 ', ' 바코드']));
    expect(layoutKeyOf(['A열', 'B열', 'C열'])).toBeNull();
    expect(layoutKeyOf(['바코드'])).toBeNull();
    const header = ['판매일', '상품코드', '수량'];
    const m = columnsToMapping(header, { day: 0, barcode: 1, qty: 2, amount: -1 });
    expect(m).toEqual({ day: '판매일', barcode: '상품코드', qty: '수량' });
    // 칸이 옮겨져도 이름으로 맞는다
    expect(mappingToColumns(['수량', '판매일', '상품코드'], m, ['day', 'barcode', 'qty', 'amount'] as const)).toEqual({ day: 1, barcode: 2, qty: 0 });
  });
});

describe('양식 기억 API', () => {
  it('저장·불러오기·순서 바뀐 파일·덮어쓰기·용도별·사업체 격리·권한', async () => {
    const owner = await signUp(t, 'sl-owner');
    const org = await activeOrg(admin, owner, 'store', '가상 상회');
    const header = ['판매일', '상품코드', '상품명', '판매수량'];
    const find = (c: Client, o: string, purpose: string, h: string[]) => c.request('POST', '/api/org/sheet-layouts/find', { org: o, body: { purpose, header: h } });

    expect((await find(owner, org, 'sales', header)).body.layout).toBeNull();
    // 로그인하지 않으면 입력이 틀려도 401(다른 경로와 같이 로그인 확인이 먼저)
    for (const url of ['/api/org/sheet-layouts/find', '/api/org/sheet-layouts']) {
      expect((await t.app.inject({ method: 'POST', url, payload: {} })).statusCode, url).toBe(401);
    }
    const save = await owner.request('POST', '/api/org/sheet-layouts', {
      org,
      body: { purpose: 'sales', header, mapping: { day: '판매일', barcode: '상품코드', qty: '판매수량', name: '없는 칸' } },
    });
    expect(save.body).toEqual({ saved: true });
    // 머리글에 없는 이름은 저장하지 않는다
    expect((await find(owner, org, 'sales', [...header].reverse())).body.layout.mapping).toEqual({ day: '판매일', barcode: '상품코드', qty: '판매수량' });
    // 덮어쓰기
    await owner.request('POST', '/api/org/sheet-layouts', { org, body: { purpose: 'sales', header, mapping: { day: '판매일', name: '상품명', qty: '판매수량' } } });
    expect((await find(owner, org, 'sales', header)).body.layout.mapping).toEqual({ day: '판매일', name: '상품명', qty: '판매수량' });
    // 용도가 다르면 따로
    expect((await find(owner, org, 'stock', header)).body.layout).toBeNull();
    // 자리 이름만 있는 머리글은 저장하지 않음
    expect((await owner.request('POST', '/api/org/sheet-layouts', { org, body: { purpose: 'sales', header: ['A열', 'B열'], mapping: { qty: 'A열' } } })).body).toEqual({ saved: false });

    // 다른 매장은 같은 머리글이어도 못 본다
    const other = await signUp(t, 'sl-other');
    const otherOrg = await activeOrg(admin, other, 'store', '가상 다른 상회');
    expect((await find(other, otherOrg, 'sales', header)).body.layout).toBeNull();
    // 남의 사업체로 요청하면 거절
    expect((await find(other, org, 'sales', header)).status).toBe(403);

    // 공급자는 매장 용도(listings·sales)를 못 쓰고 자기 용도(offers)만
    const sup = await signUp(t, 'sl-sup');
    const supOrg = await activeOrg(admin, sup, 'supplier', '가상 유통');
    expect((await find(sup, supOrg, 'listings', header)).status).toBe(403);
    expect((await find(sup, supOrg, 'offers', header)).status).toBe(200);

    // 직원은 판매 자료를 못 다루므로 양식도 못 본다
    const staff = await signUp(t, 'sl-staff');
    const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: staff.email, role: 'staff' } });
    const acc = await staff.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org });
    expect((await find(staff, org, 'sales', header)).status).toBe(403);
  });

  it('용도마다 최근 20개만 남김', async () => {
    const owner = await signUp(t, 'sl-keep');
    const org = await activeOrg(admin, owner, 'store', '가상 보관 상회');
    for (let i = 0; i < 22; i++) {
      const header = [`날짜${i}`, '수량'];
      await owner.request('POST', '/api/org/sheet-layouts', { org, body: { purpose: 'stock', header, mapping: { qty: '수량' } } });
    }
    const first = await owner.request('POST', '/api/org/sheet-layouts/find', { org, body: { purpose: 'stock', header: ['날짜0', '수량'] } });
    const last = await owner.request('POST', '/api/org/sheet-layouts/find', { org, body: { purpose: 'stock', header: ['날짜21', '수량'] } });
    expect(first.body.layout).toBeNull();
    expect(last.body.layout.mapping).toEqual({ qty: '수량' });
  });
});
