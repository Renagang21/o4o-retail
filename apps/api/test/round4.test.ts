import { normalizeGtin } from '@o4o-retail/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLogs, orderItems, userNotices } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 4차 보완(W10·W11) 수용시험: 공급자 일부 수량 접수(품절·사유·재고 되돌리기), 공급자 연락처,
 * 알림 읽음 기준(upTo), 내 알림(구성원 승인·역할·해제), 이름·비밀번호 바꾸기, PC 절차 고치기, 상품 분류 검색.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error('unreachable');
}

/** 공급자와 검수된 공급 상품 2개(재고 5, 재고 미표시) */
async function supplier(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'supplier', `${label} 유통`);
  const rows = [
    { name: `${label} 수분크림`, barcode: newGtin(), supplierCode: `${label}-A`, supplyPriceWon: 1200, stock: 5, category: '화장품·미용' },
    { name: `${label} 핸드워시`, barcode: newGtin(), supplierCode: `${label}-B`, supplyPriceWon: 3000 },
  ];
  const sub = await owner.request('POST', '/api/org/supplier-import/submit', { org, body: { requestId: randomUUID(), rows } });
  expect(sub.status).toBe(200);
  for (const r of sub.body.rows) {
    const rv = await admin.request('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } });
    expect(rv.status, JSON.stringify([r, rv.body])).toBe(200);
  }
  const offers = (await owner.request('GET', '/api/org/offers', { org })).body as { id: string; supplierCode: string; stock: number | null; product: { id: string } }[];
  const by = (c: string) => offers.find((o) => o.supplierCode === c)!;
  return { owner, org, cream: by(`${label}-A`).product.id, wash: by(`${label}-B`).product.id, creamOffer: by(`${label}-A`).id };
}

const offerStock = async (sup: { owner: Client; org: string; creamOffer: string }) =>
  ((await sup.owner.request('GET', '/api/org/offers', { org: sup.org })).body as { id: string; stock: number | null }[]).find((o) => o.id === sup.creamOffer)!.stock;

/** 초대 → 수락(경영자 승인 전) */
async function invited(owner: Client, orgId: string, label: string) {
  const c = await signUp(t, label);
  const inv = await owner.request('POST', '/api/org/invitations', { org: orgId, body: { email: c.email, role: 'staff' } });
  const acc = await c.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
  return { client: c, membershipId: acc.body.membershipId as string };
}

/** better-auth 경로는 브라우저 출처(origin)를 확인한다 */
async function authPost(c: Client, path: string, payload: object) {
  const r = await t.app.inject({ method: 'POST', url: `/api/auth${path}`, headers: { cookie: c.cookies, origin: 'http://localhost:5173' }, payload });
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
}

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('공급자 일부 수량 접수', () => {
  it('줄이거나 품절(0)로 접수하면 사유가 필요하고, 합계·재고·알림에 반영되며 취소하면 뺀 재고만 돌아온다', async () => {
    const sup = await supplier('r4a');
    await sup.owner.request('POST', '/api/org/profile', { org: sup.org, body: { phone: '02-000-1111', address: '가상시 공급로 1' } });
    const owner = await signUp(t, 'r4a-store');
    const store = await activeOrg(admin, owner, 'store', '일부 접수 매장');
    const draft = await owner.request('POST', '/api/org/orders', {
      org: store,
      body: { requestId: randomUUID(), supplierOrgId: sup.org, items: [{ productId: sup.cream, quantity: 3 }, { productId: sup.wash, quantity: 2 }] },
    });
    // 초안에는 공급자 연락처가 없다
    expect((await owner.request('GET', `/api/org/orders/${draft.body.id}`, { org: store })).body.supplierContact).toBeNull();
    expect((await owner.request('POST', `/api/org/orders/${draft.body.id}/submit`, { org: store })).status).toBe(200);
    const sent = await owner.request('GET', `/api/org/orders/${draft.body.id}`, { org: store });
    expect(sent.body.supplierContact).toEqual({ phone: '02-000-1111', address: '가상시 공급로 1' });

    const act = (body: object) => sup.owner.request('POST', `/api/org/supplier-orders/${draft.body.id}`, { org: sup.org, body });
    expect((await act({ action: 'accept', adjust: [{ productId: sup.cream, quantity: 1 }] })).status).toBe(400); // 사유 없음
    expect((await act({ action: 'accept', adjust: [{ productId: sup.cream, quantity: 4 }], note: '수량 조정' })).body.error.code).toBe('QUANTITY_INCREASE');
    expect((await act({ action: 'accept', adjust: [{ productId: randomUUID(), quantity: 0 }], note: '수량 조정' })).body.error.code).toBe('UNKNOWN_ITEM');
    expect(
      (await act({ action: 'accept', adjust: [{ productId: sup.cream, quantity: 0 }, { productId: sup.wash, quantity: 0 }], note: '전부 품절' })).body.error.code,
    ).toBe('ALL_REMOVED');

    const ok = await act({ action: 'accept', adjust: [{ productId: sup.cream, quantity: 1 }, { productId: sup.wash, quantity: 0 }], note: '재고 부족' });
    expect(ok.status).toBe(200);
    const after = await owner.request('GET', `/api/org/orders/${draft.body.id}`, { org: store });
    expect(after.body).toMatchObject({ status: 'accepted', totalWon: 1200, adjustNote: '재고 부족' });
    const items = Object.fromEntries(after.body.items.map((i: { productId: string }) => [i.productId, i]));
    expect(items[sup.cream]).toMatchObject({ quantity: 1, requestedQuantity: 3 });
    expect(items[sup.wash]).toMatchObject({ quantity: 0, requestedQuantity: 2 });
    expect(await offerStock(sup)).toBe(4);
    const taken = await t.db.select({ p: orderItems.productId, s: orderItems.stockTaken }).from(orderItems).where(eq(orderItems.orderId, draft.body.id));
    expect(Object.fromEntries(taken.map((r) => [r.p, r.s]))).toEqual({ [sup.cream]: 1, [sup.wash]: null });

    const notes = await owner.request('GET', '/api/org/notifications', { org: store });
    const accepted = notes.body.items.find((n: { kind: string }) => n.kind === 'order.accepted');
    expect(accepted.message).toContain('품절');
    expect(accepted.message).toContain('재고 부족');

    // 같은 사이 재고를 공급자가 고쳤어도, 취소하면 실제로 뺀 1개만 돌아온다
    expect((await act({ action: 'cancel', reason: '포장 파손' })).status).toBe(200);
    expect(await offerStock(sup)).toBe(5);
    const log = await t.db.select().from(auditLogs).where(and(eq(auditLogs.targetId, draft.body.id), eq(auditLogs.action, 'supplier_order.accept')));
    expect(JSON.stringify(log[0]?.detail)).toContain('adjusted');
  });

  it('알림 읽음은 화면에 보인 마지막 알림(upTo)까지만 처리된다', async () => {
    const sup = await supplier('r4b');
    const owner = await signUp(t, 'r4b-store');
    const store = await activeOrg(admin, owner, 'store', '읽음 매장');
    const mk = async () => {
      const d = await owner.request('POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: sup.org, items: [{ productId: sup.wash, quantity: 1 }] } });
      await owner.request('POST', `/api/org/orders/${d.body.id}/submit`, { org: store });
      return d.body.id as string;
    };
    await mk();
    const first = await sup.owner.request('GET', '/api/org/notifications', { org: sup.org });
    expect(first.body.unread).toBeGreaterThanOrEqual(1);
    const shownUpTo = first.body.items[0].createdAt as string;
    await new Promise((r) => setTimeout(r, 20));
    await mk(); // 화면을 본 뒤 새로 온 알림
    expect((await sup.owner.request('POST', '/api/org/notifications/seen', { org: sup.org, body: { upTo: shownUpTo } })).status).toBe(200);
    expect((await sup.owner.request('GET', '/api/org/notifications', { org: sup.org })).body.unread).toBe(1);
    await sup.owner.request('POST', '/api/org/notifications/seen', { org: sup.org, body: {} });
    expect((await sup.owner.request('GET', '/api/org/notifications', { org: sup.org })).body.unread).toBe(0);
    // 예전 시각을 다시 보내도 읽음 기준이 뒤로 가지 않는다
    await sup.owner.request('POST', '/api/org/notifications/seen', { org: sup.org, body: { upTo: shownUpTo } });
    expect((await sup.owner.request('GET', '/api/org/notifications', { org: sup.org })).body.unread).toBe(0);
  });
});

describe('내 알림', () => {
  it('승인 대기·해제된 구성원도 승인·역할 변경·해제 소식을 본인 알림으로 받는다', async () => {
    const owner = await signUp(t, 'r4c');
    const store = await activeOrg(admin, owner, 'store', '내 알림 매장');
    const m = await invited(owner, store, 'r4c-staff');
    expect((await m.client.request('GET', '/api/me')).body.noticesUnread).toBe(0);

    expect((await owner.request('POST', `/api/org/members/${m.membershipId}/approve`, { org: store })).status).toBe(200);
    expect((await owner.request('POST', `/api/org/members/${m.membershipId}/role`, { org: store, body: { role: 'manager' } })).status).toBe(200);
    expect((await owner.request('POST', `/api/org/members/${m.membershipId}/revoke`, { org: store })).status).toBe(200);

    expect((await m.client.request('GET', '/api/me')).body.noticesUnread).toBe(3);
    const list = await m.client.request('GET', '/api/me/notices');
    expect(list.body.items.map((n: { kind: string }) => n.kind).sort()).toEqual(['member.approved', 'member.revoked', 'member.role']);
    expect(list.body.items.every((n: { message: string }) => n.message.includes('내 알림 매장'))).toBe(true);

    // 다른 사람의 알림은 읽음 처리되지 않는다
    expect((await owner.request('POST', '/api/me/notices/read', { body: { ids: list.body.items.map((n: { id: string }) => n.id) } })).body.read).toBe(0);
    expect((await m.client.request('POST', '/api/me/notices/read', { body: { ids: [list.body.items[0].id] } })).body.read).toBe(1);
    expect((await m.client.request('GET', '/api/me')).body.noticesUnread).toBe(2);
    expect((await owner.request('GET', '/api/me/notices')).body.items).toEqual([]);
  });
});

describe('내 계정: 이름·비밀번호', () => {
  it('이름만 고칠 수 있고(1~50자), 비밀번호는 현재 비밀번호가 맞아야 바뀌며 감사에 남는다', async () => {
    const c = await signUp(t, 'r4d');
    expect((await authPost(c, '/update-user', { name: '' })).status).toBe(400);
    expect((await authPost(c, '/update-user', { name: 'x'.repeat(51) })).status).toBe(400);
    expect((await authPost(c, '/update-user', { name: '새 이름', image: 'https://example.test/a.png' })).status).toBe(400);
    expect((await authPost(c, '/update-user', { name: '  새 이름  ' })).status).toBe(200);
    expect((await c.request('GET', '/api/me')).body.user.name).toBe('새 이름');

    expect((await authPost(c, '/change-password', { currentPassword: 'wrong-password-1', newPassword: 'new-horse-battery-9' })).status).toBe(400);
    expect((await authPost(c, '/change-password', { currentPassword: 'correct-horse-battery', newPassword: 'new-horse-battery-9' })).status).toBe(200);
    const signIn = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { origin: 'http://localhost:5173' },
      payload: { email: c.email, password: 'new-horse-battery-9' },
    });
    expect(signIn.statusCode).toBe(200);

    const logs = await t.db.select({ action: auditLogs.action, detail: auditLogs.detail }).from(auditLogs).where(eq(auditLogs.actorUserId, c.userId));
    const actions = logs.map((l) => l.action);
    expect(actions).toContain('account.name_changed');
    expect(actions).toContain('account.password_changed');
    expect(actions.filter((a) => a === 'account.name_changed').length).toBe(1);
    expect(JSON.stringify(logs)).not.toContain('new-horse');
  });
});

describe('PC 절차 고치기', () => {
  it('만든 사람·경영자는 이름·단계를 고치고, 다른 직원은 못 고치며, 겹치는 이름은 막는다', async () => {
    const owner = await signUp(t, 'r4e');
    const store = await activeOrg(admin, owner, 'store', 'PC 절차 매장');
    const save = (c: Client, name: string) => c.request('POST', '/api/org/pc/procedures', { org: store, body: { name, steps: [{ kind: 'system.info' }] } });
    const a = await save(owner, '절차 가');
    await save(owner, '절차 나');
    const staffUser = await invited(owner, store, 'r4e-staff');
    await owner.request('POST', `/api/org/members/${staffUser.membershipId}/approve`, { org: store });

    const upd = (c: Client, body: object) => c.request('POST', `/api/org/pc/procedures/${a.body.id}`, { org: store, body });
    expect((await upd(staffUser.client, { name: '직원이 고침', steps: [{ kind: 'system.info' }] })).status).toBe(403);
    expect((await upd(owner, { name: '절차 나', steps: [{ kind: 'system.info' }] })).body.error.code).toBe('PC_PROCEDURE_NAME');
    const ok = await upd(owner, {
      name: '절차 가(고침)',
      steps: [
        { kind: 'files.list', input: { folder: '입고', extension: 'csv' } },
        { kind: 'system.info', note: '마지막 확인' },
      ],
      followUp: '결과를 정리 화면에 붙여 넣기',
    });
    expect(ok.status).toBe(200);
    const list = await owner.request('GET', '/api/org/pc/procedures', { org: store });
    const p = list.body.find((x: { id: string }) => x.id === a.body.id);
    expect(p).toMatchObject({ name: '절차 가(고침)', followUp: '결과를 정리 화면에 붙여 넣기' });
    expect(p.steps.map((s: { kind: string }) => s.kind)).toEqual(['files.list', 'system.info']);
    expect(p.steps[1].note).toBe('마지막 확인');
    expect((await owner.request('POST', `/api/org/pc/procedures/${randomUUID()}`, { org: store, body: { name: 'x', steps: [{ kind: 'system.info' }] } })).status).toBe(404);
  });
});

describe('상품 분류 검색', () => {
  it('분류(코드 또는 이름)로 상품을 좁히고, 없는 분류는 400', async () => {
    const sup = await supplier('r4f');
    const r = await sup.owner.request('GET', `/api/products?category=${encodeURIComponent('화장품·미용')}&q=r4f`, { org: sup.org });
    expect(r.status).toBe(200);
    expect(r.body.map((p: { id: string }) => p.id)).toEqual([sup.cream]);
    expect((await sup.owner.request('GET', '/api/products?category=beauty&q=r4f', { org: sup.org })).body.length).toBe(1);
    expect((await sup.owner.request('GET', '/api/products?category=nope', { org: sup.org })).status).toBe(400);
  });
});

describe('탈퇴', () => {
  it('회원 탈퇴 때 내 알림도 지운다', async () => {
    const owner = await signUp(t, 'r4g');
    const store = await activeOrg(admin, owner, 'store', '탈퇴 알림 매장');
    const m = await invited(owner, store, 'r4g-staff');
    await owner.request('POST', `/api/org/members/${m.membershipId}/approve`, { org: store });
    expect((await t.db.select().from(userNotices).where(eq(userNotices.userId, m.client.userId))).length).toBe(1);
    const w = await m.client.request('POST', '/api/me/withdraw', { body: { confirm: '탈퇴' } });
    expect(w.status, JSON.stringify(w.body)).toBe(200);
    expect((await t.db.select().from(userNotices).where(eq(userNotices.userId, m.client.userId))).length).toBe(0);
  });
});
