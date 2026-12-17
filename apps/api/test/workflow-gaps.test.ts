import { normalizeGtin } from '@o4o-retail/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { campaigns, fundingParticipants, fundings, notifications, publicInquiries } from '../src/db/schema/index.js';
import { kstToday } from '../src/policy.js';
import { runDeadlineReminders } from '../src/reminders.js';
import { runRetention } from '../src/retention.js';
import { workSummary } from '../src/ai/tools.js';
import type { OrgScope } from '../src/http/context.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 업무 보완(W2) 수용시험: 발주 목록 거르기·쪽 나눔, 보내기 전 품목 대조(CART_CHANGED), 받은 발주 여러 건 처리,
 * 재고 적음 기준, 협동조합 탈퇴·제명, 처리할 일 신호, 활동 기록, 마감 하루 전 알림(한 번만), 로그인 전 공개 문의.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error('unreachable');
}

/** 공급자와 검수된 공급 상품 2개(재고 8, 재고 30) */
async function supplier(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, 'supplier', `${label} 유통`);
  const rows = [
    { name: `${label} 크림`, barcode: newGtin(), supplierCode: `${label}-A`, supplyPriceWon: 1000, stock: 8 },
    { name: `${label} 로션`, barcode: newGtin(), supplierCode: `${label}-B`, supplyPriceWon: 2000, stock: 30 },
  ];
  const sub = await owner.request('POST', '/api/org/supplier-import/submit', { org, body: { requestId: randomUUID(), rows } });
  expect(sub.status).toBe(200);
  for (const r of sub.body.rows) expect((await admin.request('POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } })).status).toBe(200);
  return { owner, org, products: sub.body.rows.map((r: { productId: string }) => r.productId) as [string, string] };
}

async function store(label: string) {
  const owner = await signUp(t, label);
  return { owner, org: await activeOrg(admin, owner, 'store', `${label} 매장`) };
}

const draft = (c: Client, org: string, supplierOrgId: string, items: { productId: string; quantity: number }[]) =>
  c.request('POST', '/api/org/orders', { org, body: { requestId: randomUUID(), supplierOrgId, items } });

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('발주 목록과 보내기 대조', () => {
  it('상태·기간으로 거르고 before 로 다음 쪽을 본다', async () => {
    const sup = await supplier('pg');
    const s = await store('pgstore');
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await draft(s.owner, s.org, sup.org, [{ productId: sup.products[1], quantity: 1 }])).body.id);
    expect((await s.owner.request('POST', `/api/org/orders/${ids[0]}/submit`, { org: s.org })).status).toBe(200);

    const page1 = await s.owner.request('GET', '/api/org/orders?limit=2', { org: s.org });
    expect(page1.body).toHaveLength(2);
    const page2 = await s.owner.request('GET', `/api/org/orders?limit=2&before=${encodeURIComponent(page1.body[1].createdAt)}`, { org: s.org });
    expect(page2.body).toHaveLength(2);
    expect(page2.body.map((o: { id: string }) => o.id)).not.toContain(page1.body[0].id);
    const drafts = await s.owner.request('GET', '/api/org/orders?status=draft', { org: s.org });
    expect(drafts.body).toHaveLength(4);
    const submitted = await s.owner.request('GET', '/api/org/orders?status=submitted', { org: s.org });
    expect(submitted.body.map((o: { id: string }) => o.id)).toEqual([ids[0]]);
    const today = kstToday();
    expect((await s.owner.request('GET', `/api/org/orders?from=${today}&to=${today}`, { org: s.org })).body).toHaveLength(5);
    expect((await s.owner.request('GET', '/api/org/orders?from=2020-01-01&to=2020-01-02', { org: s.org })).body).toHaveLength(0);
    expect((await s.owner.request('GET', '/api/org/orders?limit=500', { org: s.org })).status).toBe(400);
  });

  it('경영자가 본 품목·수량과 다르면 보내지 않는다(CART_CHANGED)', async () => {
    const sup = await supplier('cc');
    const s = await store('ccstore');
    const d = await draft(s.owner, s.org, sup.org, [{ productId: sup.products[1], quantity: 2 }]);
    const seen = [{ productId: sup.products[1], quantity: 2 }];
    // 그 사이 다른 사람이 수량을 바꿈
    await s.owner.request('POST', `/api/org/orders/${d.body.id}/items`, { org: s.org, body: { items: [{ productId: sup.products[1], quantity: 3 }] } });
    const stale = await s.owner.request('POST', `/api/org/orders/${d.body.id}/submit`, { org: s.org, body: { expected: seen } });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('CART_CHANGED');
    const ok = await s.owner.request('POST', `/api/org/orders/${d.body.id}/submit`, { org: s.org, body: { expected: [{ productId: sup.products[1], quantity: 3 }] } });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('submitted');
  });
});

describe('받은 발주 여러 건 처리와 재고 기준', () => {
  it('여러 건을 접수·출고(건별 송장)하고, 실패한 건은 따로 알려 준다', async () => {
    const sup = await supplier('bulk');
    const s = await store('bulkstore');
    const orders: string[] = [];
    for (const q of [3, 4, 5]) {
      const d = await draft(s.owner, s.org, sup.org, [{ productId: sup.products[0], quantity: q }]);
      expect((await s.owner.request('POST', `/api/org/orders/${d.body.id}/submit`, { org: s.org })).status).toBe(200);
      orders.push(d.body.id);
    }
    // 재고 8: 3·4 는 접수되고 5 는 재고 부족
    const acc = await sup.owner.request('POST', '/api/org/supplier-orders/bulk', { org: sup.org, body: { action: 'accept', items: orders.map((orderId) => ({ orderId })) } });
    expect(acc.status).toBe(200);
    expect(acc.body).toMatchObject({ done: 2, failed: 1 });
    expect(acc.body.results.find((r: { ok: boolean }) => !r.ok)).toMatchObject({ orderId: orders[2], error: { code: 'OUT_OF_STOCK' } });

    expect((await sup.owner.request('POST', '/api/org/supplier-orders/bulk', { org: sup.org, body: { action: 'ship', items: [{ orderId: orders[0] }] } })).status).toBe(400);
    const ship = await sup.owner.request('POST', '/api/org/supplier-orders/bulk', {
      org: sup.org,
      body: { action: 'ship', carrier: '시험택배', items: [{ orderId: orders[0], trackingNumber: 'T-1' }, { orderId: orders[1], trackingNumber: 'T-2' }, { orderId: orders[2] }] },
    });
    expect(ship.body).toMatchObject({ done: 2, failed: 1 });
    const one = await s.owner.request('GET', `/api/org/orders/${orders[1]}`, { org: s.org });
    expect(one.body).toMatchObject({ status: 'shipped', carrier: '시험택배', trackingNumber: 'T-2' });
    // 다른 공급자의 발주는 처리되지 않는다
    const other = await supplier('bulk2');
    const foreign = await other.owner.request('POST', '/api/org/supplier-orders/bulk', { org: other.org, body: { action: 'deliver', items: [{ orderId: orders[0] }] } });
    expect(foreign.body).toMatchObject({ done: 0, failed: 1 });
    // 매장은 받은 발주를 처리할 수 없다
    expect((await s.owner.request('POST', '/api/org/supplier-orders/bulk', { org: s.org, body: { action: 'deliver', items: [{ orderId: orders[0] }] } })).status).toBe(403);
  });

  it('공급자가 정한 ‘재고 적음’ 기준이 매장 화면과 요약에 쓰인다', async () => {
    const sup = await supplier('thr');
    const s = await store('thrstore');
    const state = async () =>
      ((await s.owner.request('GET', `/api/org/supply-offers?supplierOrgId=${sup.org}`, { org: s.org })).body as { product: { id: string }; stockState: string }[]).find(
        (o) => o.product.id === sup.products[1],
      )!.stockState;
    expect(await state()).toBe('in_stock'); // 30 > 10
    const set = await sup.owner.request('POST', '/api/org/supplier-settings', { org: sup.org, body: { lowStockThreshold: 50 } });
    expect(set.body).toMatchObject({ lowStockThreshold: 50, customThreshold: 50, lowStock: 2 });
    expect(await state()).toBe('low');
    // AI 업무 요약도 같은 기준(예전 5개 고정이 아니라 공급자 설정값)
    const scope = { org: { id: sup.org, name: 'thr', kind: 'supplier' }, role: 'owner', serviceLimited: false, actor: { userId: sup.owner.userId } } as unknown as OrgScope;
    const sum50 = (await workSummary(t.db, scope)).offers as { lowStockThreshold: number; lowStock: { stock: number }[] };
    expect(sum50.lowStockThreshold).toBe(50);
    expect(sum50.lowStock.map((o) => o.stock).sort()).toEqual([30, 8]);
    expect((await sup.owner.request('POST', '/api/org/supplier-settings', { org: sup.org, body: { lowStockThreshold: null } })).body.lowStockThreshold).toBe(10);
    const sum10 = (await workSummary(t.db, scope)).offers as { lowStockThreshold: number; lowStock: { stock: number }[] };
    expect(sum10).toMatchObject({ lowStockThreshold: 10, lowStock: [{ stock: 8, stockState: 'low' }] });
    expect((await s.owner.request('POST', '/api/org/supplier-settings', { org: s.org, body: { lowStockThreshold: 5 } })).status).toBe(403);
  });
});

describe('협동조합 탈퇴·제명', () => {
  it('매장은 탈퇴·신청 철회, 조합은 사유를 붙여 제명한다. 다시 신청할 수 있다', async () => {
    const s = await store('coopleave');
    const coopOwner = await signUp(t, 'coopx');
    const coop = await activeOrg(admin, coopOwner, 'cooperative', '탈퇴 시험 조합');
    await s.owner.request('POST', '/api/org/cooperatives', { org: s.org, body: { cooperativeOrgId: coop } });
    // 결정 전 철회
    expect((await s.owner.request('POST', `/api/org/cooperatives/${coop}/leave`, { org: s.org })).body.status).toBe('left');
    expect((await s.owner.request('POST', `/api/org/cooperatives/${coop}/leave`, { org: s.org })).status).toBe(409);
    // 다시 신청 → 승인 → 탈퇴
    expect((await s.owner.request('POST', '/api/org/cooperatives', { org: s.org, body: { cooperativeOrgId: coop } })).status).toBe(201);
    await coopOwner.request('POST', `/api/org/cooperative-members/${s.org}/approve`, { org: coop });
    expect((await s.owner.request('POST', `/api/org/cooperatives/${coop}/leave`, { org: s.org })).body.status).toBe('left');
    const coopNotes = await coopOwner.request('GET', '/api/org/notifications', { org: coop });
    expect(coopNotes.body.items.map((n: { message: string }) => n.message).join()).toContain('탈퇴');

    // 다시 신청 → 승인 → 제명(사유 필수)
    await s.owner.request('POST', '/api/org/cooperatives', { org: s.org, body: { cooperativeOrgId: coop } });
    await coopOwner.request('POST', `/api/org/cooperative-members/${s.org}/approve`, { org: coop });
    expect((await coopOwner.request('POST', `/api/org/cooperative-members/${s.org}/remove`, { org: coop, body: {} })).status).toBe(400);
    const removed = await coopOwner.request('POST', `/api/org/cooperative-members/${s.org}/remove`, { org: coop, body: { reason: '회비 미납' } });
    expect(removed.body.status).toBe('removed');
    const mine = await s.owner.request('GET', '/api/org/cooperatives', { org: s.org });
    expect(mine.body[0].status).toBe('removed');
    const storeNotes = await s.owner.request('GET', '/api/org/notifications', { org: s.org });
    expect(storeNotes.body.items.map((n: { message: string }) => n.message).join()).toContain('회비 미납');
    // 다른 매장 결정은 할 수 없다
    const other = await store('coopother');
    expect((await coopOwner.request('POST', `/api/org/cooperative-members/${other.org}/remove`, { org: coop, body: { reason: '없는 매장' } })).status).toBe(404);
  });
});

describe('처리할 일 신호와 활동 기록', () => {
  it('역할이 처리할 수 있는 일만 세고, 활동 기록은 경영자만 본다', async () => {
    const sup = await supplier('sig');
    const s = await store('sigstore');
    const d = await draft(s.owner, s.org, sup.org, [{ productId: sup.products[1], quantity: 1 }]);
    const storeHome = await s.owner.request('GET', '/api/org/home', { org: s.org });
    expect(storeHome.body.signals).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'orders.draft', count: 1, tab: 'orders' })]));
    await s.owner.request('POST', `/api/org/orders/${d.body.id}/submit`, { org: s.org });
    const supHome = await sup.owner.request('GET', '/api/org/home', { org: sup.org });
    expect(supHome.body.signals).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'supplier.toAccept', count: 1, tab: 'supplier-orders' })]));

    // 구성원 승인 대기는 경영자만
    const u = await signUp(t, 'sigstaff');
    const inv = await s.owner.request('POST', '/api/org/invitations', { org: s.org, body: { email: u.email, role: 'manager' } });
    await u.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    const ownerHome = await s.owner.request('GET', '/api/org/home', { org: s.org });
    expect(ownerHome.body.signals.find((x: { key: string }) => x.key === 'members.pending')).toMatchObject({ count: 1 });

    const act = await s.owner.request('GET', '/api/org/activity?limit=5', { org: s.org });
    expect(act.status).toBe(200);
    expect(act.body[0]).toMatchObject({ actorName: expect.any(String), label: expect.any(String) });
    expect(act.body.map((r: { action: string }) => r.action)).toEqual(expect.arrayContaining(['order.submit']));
    expect(act.body.find((r: { action: string }) => r.action === 'order.submit').label).toBe('발주 보냄');
    expect(act.body[0].detail).toBeUndefined();
    // 다른 사업체 기록은 섞이지 않는다
    expect((await sup.owner.request('GET', '/api/org/activity', { org: sup.org })).body.map((r: { action: string }) => r.action)).not.toContain('order.submit');
    // 출고된 발주의 받음 표시는 보내는 사람(경영자·관리자) 일: 보기만 하는 직원에게는 띄우지 않는다
    expect((await sup.owner.request('POST', '/api/org/supplier-orders/bulk', { org: sup.org, body: { action: 'accept', items: [{ orderId: d.body.id }] } })).status).toBe(200);
    expect((await sup.owner.request('POST', '/api/org/supplier-orders/bulk', { org: sup.org, body: { action: 'ship', carrier: '시험택배', items: [{ orderId: d.body.id }] } })).status).toBe(200);
    const shippedOwner = await s.owner.request('GET', '/api/org/home', { org: s.org });
    expect(shippedOwner.body.signals.find((x: { key: string }) => x.key === 'orders.shipped')).toMatchObject({ count: 1 });
    const clerk = await signUp(t, 'sigclerk');
    const inv2 = await s.owner.request('POST', '/api/org/invitations', { org: s.org, body: { email: clerk.email, role: 'staff' } });
    await clerk.request('POST', '/api/invitations/accept', { body: { token: inv2.body.token } });
    const pendingClerk = (await s.owner.request('GET', '/api/org/members', { org: s.org })).body.members.find((m: { userId: string }) => m.userId === clerk.userId);
    expect((await s.owner.request('POST', `/api/org/members/${pendingClerk.id}/approve`, { org: s.org })).status).toBe(200);
    const clerkHome = await clerk.request('GET', '/api/org/home', { org: s.org });
    expect(clerkHome.status).toBe(200);
    expect(clerkHome.body.signals.map((x: { key: string }) => x.key)).not.toContain('orders.shipped');
  });
});

describe('마감 하루 전 알림', () => {
  it('내일 마감 상품 런칭은 공급자·참여 매장에, 24시간 안 마감 캠페인은 공급자에 한 번만 알린다', async () => {
    const sup = await supplier('rem');
    const s = await store('remstore');
    const now = new Date();
    const tomorrow = kstToday(new Date(now.getTime() + 86_400_000));
    const [f] = await t.db
      .insert(fundings)
      .values({ supplierOrgId: sup.org, status: 'recruiting', title: '마감 시험 상품 런칭', targetAmountWon: 100000, minPledgeWon: 1000, maxParticipants: 10, startsOn: kstToday(now), endsOn: tomorrow, createdBy: sup.owner.userId })
      .returning();
    await t.db.insert(fundingParticipants).values({ fundingId: f!.id, storeOrgId: s.org, pledgeWon: 1000, joinedBy: s.owner.userId, agreedAt: now });
    const [c] = await t.db
      .insert(campaigns)
      .values({
        supplierOrgId: sup.org,
        status: 'open',
        title: '마감 시험 캠페인',
        type: 'post',
        deliverable: '후기 1건',
        headcount: 3,
        recruitDays: 7,
        deliveryDays: 7,
        fulfillment: 'none',
        rewardText: '제품 제공',
        openedAt: now,
        recruitEndsAt: new Date(now.getTime() + 3 * 3_600_000),
        createdBy: sup.owner.userId,
      })
      .returning();

    const first = await runDeadlineReminders(t.db, now);
    expect(first.fundings).toBeGreaterThanOrEqual(1);
    expect(first.campaigns).toBeGreaterThanOrEqual(1);
    const again = await runDeadlineReminders(t.db, now);
    expect(again).toEqual({ fundings: 0, campaigns: 0, deliveries: 0 });

    const supNotes = await t.db.select().from(notifications).where(and(eq(notifications.orgId, sup.org), eq(notifications.kind, 'deadline.soon')));
    expect(supNotes.map((n) => n.targetId).sort()).toEqual([f!.id, c!.id].sort());
    const storeNotes = await t.db.select().from(notifications).where(and(eq(notifications.orgId, s.org), eq(notifications.kind, 'deadline.soon')));
    expect(storeNotes).toHaveLength(1);
  });
});

describe('로그인 전 공개 문의', () => {
  const body = { kind: 'store', companyName: '시험 마트', contactName: '홍길동', email: 'lead@example.test', phone: '010-0000-0000', message: '도입 비용이 궁금합니다.', agreePrivacy: true };

  it('동의해야 접수되고, 운영자만 보고 처리한다. 숨은 칸이 채워지면 저장하지 않는다', async () => {
    expect((await t.app.inject({ method: 'POST', url: '/api/public/inquiries', payload: { ...body, agreePrivacy: false } })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'POST', url: '/api/public/inquiries', payload: body })).statusCode).toBe(201);
    const bot = await t.app.inject({ method: 'POST', url: '/api/public/inquiries', payload: { ...body, companyName: '봇 회사', website: 'http://spam.example' } });
    expect(bot.statusCode).toBe(201);
    expect(await t.db.select().from(publicInquiries).where(eq(publicInquiries.companyName, '봇 회사'))).toHaveLength(0);

    const someone = await signUp(t, 'pubq');
    expect((await someone.request('GET', '/api/admin/public-inquiries')).status).toBe(403);
    const list = await admin.request('GET', '/api/admin/public-inquiries?status=open&size=200');
    const mine = list.body.items.find((q: { companyName: string }) => q.companyName === '시험 마트');
    expect(mine).toMatchObject({ contactName: '홍길동', email: 'lead@example.test', status: 'open' });
    const done = await admin.request('POST', `/api/admin/public-inquiries/${mine.id}`, { body: { status: 'answered', note: '메일로 안내' } });
    expect(done.body).toMatchObject({ status: 'answered', note: '메일로 안내' });
    expect((await admin.request('GET', '/api/admin/overview')).body.publicInquiriesOpen).toBeGreaterThanOrEqual(0);
  });

  it('접수 1년이 지나면 보존기간 정리 대상이다', async () => {
    const [old] = await t.db
      .insert(publicInquiries)
      .values({ kind: 'other', companyName: '오래된 문의', contactName: '김', email: 'old@example.test', message: '오래된 문의입니다', agreedAt: new Date(), createdAt: new Date(Date.now() - 400 * 86_400_000) })
      .returning();
    const report = await runRetention(t.db);
    expect(report.counts.publicInquiries).toBeGreaterThanOrEqual(1);
    expect(await t.db.select().from(publicInquiries).where(eq(publicInquiries.id, old!.id))).toHaveLength(0);
  });
});
