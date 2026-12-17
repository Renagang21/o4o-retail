import { normalizeGtin } from '@o4o-retail/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { safeReceipt } from '../src/billing/service.js';
import { auditLogs, fundingParticipants, products } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 3차 보완(W7·W8) 수용시험: 사업체 정보·역할 변경, 발주 배송지 보관, 상품 분류·규격·과세,
 * 새 알림(사업 참여 상태·상품 검수), 큰 합계, 영수증 주소 거르기, 초대 두 번 수락, 시험 없던 경로.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error('unreachable');
}

async function org(kind: 'store' | 'supplier' | 'cooperative', label: string) {
  const owner = await signUp(t, label);
  return { owner, id: await activeOrg(admin, owner, kind, `${label} 사업체`) };
}

/** 초대 → 수락 → 경영자 승인까지 마친 구성원 */
async function member(owner: Client, orgId: string, role: 'manager' | 'staff', label: string) {
  const c = await signUp(t, label);
  const inv = await owner.request('POST', '/api/org/invitations', { org: orgId, body: { email: c.email, role } });
  const acc = await c.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
  expect((await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org: orgId })).status).toBe(200);
  return { client: c, membershipId: acc.body.membershipId as string, token: inv.body.token as string };
}

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('사업체 정보와 역할', () => {
  it('신청 때 적은 정보가 승인 목록에 보이고, 경영자·관리자만 고치며 감사에는 항목 이름만 남는다', async () => {
    const owner = await signUp(t, 'prof');
    const created = await owner.request('POST', '/api/organizations', {
      body: { kind: 'store', name: '정보 매장', profile: { bizNo: '123-45-67890', ceoName: '가상 대표', phone: '02-000-0000', address: '' } },
    });
    expect(created.status).toBe(201);
    const pending = await admin.request('GET', '/api/admin/organizations?status=pending&q=정보 매장');
    expect(pending.body.items.find((o: { id: string }) => o.id === created.body.id)).toMatchObject({ bizNo: '1234567890', ceoName: '가상 대표', address: null });
    expect((await admin.request('POST', `/api/admin/organizations/${created.body.id}/approve`)).status).toBe(200);
    const orgId = created.body.id as string;

    // 승인 알림(사업 참여 상태)
    const notes = await owner.request('GET', '/api/org/notifications', { org: orgId });
    expect(notes.body.items.some((n: { kind: string }) => n.kind === 'org.status')).toBe(true);

    expect((await owner.request('POST', '/api/org/profile', { org: orgId, body: { bizNo: '12-34' } })).status).toBe(400);
    const saved = await owner.request('POST', '/api/org/profile', { org: orgId, body: { address: '가상시 가상로 1', businessHours: '10:00~20:00' } });
    expect(saved.body).toMatchObject({ address: '가상시 가상로 1', businessHours: '10:00~20:00', bizNo: '1234567890' });

    const mgr = await member(owner, orgId, 'manager', 'prof-mgr');
    const staff = await member(owner, orgId, 'staff', 'prof-staff');
    expect((await staff.client.request('GET', '/api/org/profile', { org: orgId })).status).toBe(200);
    expect((await staff.client.request('POST', '/api/org/profile', { org: orgId, body: { phone: '010' } })).status).toBe(403);
    expect((await mgr.client.request('POST', '/api/org/profile', { org: orgId, body: { phone: '02-111-1111' } })).body.phone).toBe('02-111-1111');

    const logs = await t.db.select().from(auditLogs).where(and(eq(auditLogs.orgId, orgId), eq(auditLogs.action, 'organization.profile')));
    expect(logs.length).toBe(2);
    expect(JSON.stringify(logs.map((l) => l.detail))).not.toContain('가상시');

    // 역할 변경: 경영자만, 경영자 본인은 안 되고, 바꾸면 바로 권한이 바뀐다
    expect((await mgr.client.request('POST', `/api/org/members/${staff.membershipId}/role`, { org: orgId, body: { role: 'manager' } })).status).toBe(403);
    const members = await owner.request('GET', '/api/org/members', { org: orgId });
    const ownerRow = members.body.members.find((m: { role: string }) => m.role === 'owner');
    expect((await owner.request('POST', `/api/org/members/${ownerRow.id}/role`, { org: orgId, body: { role: 'staff' } })).status).toBe(403);
    expect((await owner.request('POST', `/api/org/members/${staff.membershipId}/role`, { org: orgId, body: { role: 'manager' } })).body.role).toBe('manager');
    expect((await staff.client.request('POST', '/api/org/profile', { org: orgId, body: { phone: '02-222-2222' } })).status).toBe(200);
    expect((await owner.request('POST', `/api/org/members/${mgr.membershipId}/role`, { org: orgId, body: { role: 'staff' } })).body.role).toBe('staff');
    expect((await mgr.client.request('POST', '/api/org/profile', { org: orgId, body: { phone: '02-333-3333' } })).status).toBe(403);
  });

  it('같은 초대를 동시에 두 번 수락해도 한 번만 처리된다', async () => {
    const s = await org('store', 'dbl');
    const c = await signUp(t, 'dbl-staff');
    const inv = await s.owner.request('POST', '/api/org/invitations', { org: s.id, body: { email: c.email, role: 'staff' } });
    const both = await Promise.all([
      c.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } }),
      c.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 404]);
  });
});

describe('발주 배송지와 상품 속성', () => {
  it('보낼 때의 매장 주소가 발주에 남고, 나중에 고쳐도 바뀌지 않는다', async () => {
    const sup = await org('supplier', 'ship-sup');
    const st = await org('store', 'ship-st');
    await st.owner.request('POST', '/api/org/profile', { org: st.id, body: { address: '가상시 1번지', phone: '02-000-1111' } });
    const rows = [
      { name: '배송 크림', barcode: newGtin(), supplierCode: 'SH-1', supplyPriceWon: 1000, stock: 10, category: '화장품·미용', spec: '50ml', taxType: '과세' },
      { name: '배송 사료', barcode: newGtin(), supplierCode: 'SH-2', supplyPriceWon: 2000, stock: 10, category: 'pet', spec: '1kg', taxType: 'exempt' },
    ];
    const sub = await sup.owner.request('POST', '/api/org/supplier-import/submit', { org: sup.id, body: { requestId: randomUUID(), rows } });
    expect(sub.status).toBe(200);
    const [cream, food] = sub.body.rows.map((r: { productId: string }) => r.productId) as [string, string];
    for (const id of [cream, food]) {
      const rev = await admin.request('POST', `/api/admin/products/${id}/review`, { body: { decision: 'verified' } });
      expect(rev.status).toBe(200);
    }
    // 검수 결과 알림
    const supNotes = await sup.owner.request('GET', '/api/org/notifications', { org: sup.id });
    expect(supNotes.body.items.some((n: { kind: string }) => n.kind === 'product.reviewed')).toBe(true);

    const [p] = await t.db.select().from(products).where(eq(products.id, cream));
    expect(p).toMatchObject({ category: 'beauty', spec: '50ml', taxType: 'taxable' });
    // 다시 올려도 이미 있는 값은 덮지 않는다
    await sup.owner.request('POST', '/api/org/supplier-import/submit', {
      org: sup.id,
      body: { requestId: randomUUID(), rows: [{ ...rows[0], category: 'food', spec: '100ml' }] },
    });
    expect((await t.db.select().from(products).where(eq(products.id, cream)))[0]).toMatchObject({ category: 'beauty', spec: '50ml' });
    // 운영자는 고칠 수 있다
    const edited = await admin.request('POST', `/api/admin/products/${cream}`, { body: { spec: '60ml', reason: '규격 오기' } });
    expect(edited.body.spec).toBe('60ml');

    const pets = await st.owner.request('GET', '/api/org/supply-offers?category=pet', { org: st.id });
    expect(pets.body.map((o: { product: { id: string } }) => o.product.id)).toEqual([food]);
    expect(pets.body[0].product).toMatchObject({ category: 'pet', spec: '1kg', taxType: 'exempt' });
    expect((await st.owner.request('GET', '/api/org/supply-offers?category=nope', { org: st.id })).status).toBe(400);

    const d = await st.owner.request('POST', '/api/org/orders', { org: st.id, body: { requestId: randomUUID(), supplierOrgId: sup.id, items: [{ productId: food, quantity: 2 }] } });
    expect(d.body.shipTo).toBeNull();
    const sent = await st.owner.request('POST', `/api/org/orders/${d.body.id}/submit`, { org: st.id });
    expect(sent.body.shipTo).toEqual({ name: 'ship-st 사업체', address: '가상시 1번지', phone: '02-000-1111' });
    await st.owner.request('POST', '/api/org/profile', { org: st.id, body: { address: '가상시 2번지' } });
    const seen = await sup.owner.request('GET', `/api/org/supplier-orders/${d.body.id}`, { org: sup.id });
    expect(seen.body.shipTo.address).toBe('가상시 1번지');
    const csv = await t.app.inject({ method: 'GET', url: '/api/org/supplier-orders/export', headers: { cookie: sup.owner.cookies, 'x-org-id': sup.id } });
    expect(csv.body).toContain('배송지');
    expect(csv.body).toContain('가상시 1번지');
  });
});

describe('정확성', () => {
  it('상품 런칭 참여 합계가 21억을 넘어도 맞게 더한다', async () => {
    const sup = await org('supplier', 'big-sup');
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const f = await sup.owner.request('POST', '/api/org/fundings', {
      org: sup.id,
      body: { title: '큰 상품 런칭', summary: '요약', targetAmountWon: 1_000_000_000, minPledgeWon: 100_000, maxParticipants: 10, startsOn: today, endsOn: today, rewardText: '없음' },
    });
    expect(f.status).toBe(201);
    for (const i of [1, 2, 3]) {
      const s = await org('store', `big-st${i}`);
      await t.db.insert(fundingParticipants).values({ fundingId: f.body.id, storeOrgId: s.id, pledgeWon: 1_000_000_000, joinedBy: s.owner.userId, agreedAt: new Date() });
    }
    const list = await sup.owner.request('GET', '/api/org/fundings', { org: sup.id });
    expect(list.body.find((x: { id: string }) => x.id === f.body.id).totals.pledgedWon).toBe(3_000_000_000);
  });

  it('영수증 주소는 토스 https 주소만 받는다', () => {
    const r = (url?: string) => safeReceipt({ receipt: url === undefined ? undefined : { url } } as never);
    expect(r('https://dashboard.tosspayments.com/receipt/x')).toBe('https://dashboard.tosspayments.com/receipt/x');
    expect(r('http://dashboard.tosspayments.com/receipt/x')).toBeNull();
    expect(r('https://tosspayments.com.evil.test/x')).toBeNull();
    expect(r('javascript:alert(1)')).toBeNull();
    expect(r(undefined)).toBeNull();
  });
});

describe('시험이 없던 경로', () => {
  it('운영자 결제 목록·협동조합 목록·화면 지우기·절차 보관 권한', async () => {
    const s = await org('store', 'misc');
    await org('cooperative', 'misc-coop');
    expect((await s.owner.request('GET', '/api/admin/billing/payments')).status).toBe(403);
    expect(Array.isArray((await admin.request('GET', `/api/admin/billing/payments?orgId=${s.id}`)).body)).toBe(true);
    const coops = await s.owner.request('GET', '/api/cooperatives');
    expect(coops.body.some((c: { name: string }) => c.name === 'misc-coop 사업체')).toBe(true);

    const screen = await s.owner.request('POST', '/api/org/screens', { org: s.id, body: { name: '지울 화면', enabled: true, items: [] } });
    const staff = await member(s.owner, s.id, 'staff', 'misc-staff');
    expect((await staff.client.request('POST', `/api/org/screens/${screen.body.id}/delete`, { org: s.id })).status).toBe(403);
    expect((await s.owner.request('POST', `/api/org/screens/${screen.body.id}/delete`, { org: s.id })).body.deleted).toBe(true);
    expect((await s.owner.request('POST', `/api/org/screens/${screen.body.id}/delete`, { org: s.id })).status).toBe(404);

    const proc = await s.owner.request('POST', '/api/org/pc/procedures', {
      org: s.id,
      body: { name: '경영자 절차', steps: [{ kind: 'files.list', input: { folder: '입고', extension: 'csv' } }] },
    });
    expect(proc.status).toBe(200);
    expect((await staff.client.request('POST', `/api/org/pc/procedures/${proc.body.id}/archive`, { org: s.id })).status).toBe(403);
    const mine = await staff.client.request('POST', '/api/org/pc/procedures', {
      org: s.id,
      body: { name: '직원 절차', steps: [{ kind: 'files.list', input: { folder: '입고', extension: 'csv' } }] },
    });
    expect((await staff.client.request('POST', `/api/org/pc/procedures/${mine.body.id}/archive`, { org: s.id })).body.archived).toBe(true);
    expect((await s.owner.request('POST', `/api/org/pc/procedures/${proc.body.id}/archive`, { org: s.id })).body.archived).toBe(true);
    expect((await s.owner.request('POST', `/api/org/pc/procedures/${proc.body.id}/archive`, { org: s.id })).status).toBe(404);
  });
});
