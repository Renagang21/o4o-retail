import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { orders, organizations, payments, platformAdmins, products, subscriptions, user } from '../src/db/schema/index.js';
import { applyCleanup, planCleanup } from '../src/scripts/cleanup-test-data.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/** 시험 사업체 정리 스크립트: 미리 보기 기본, 해지·파일 정리 전·결제 기록·공통 상품은 막고, 운영자·계정은 남긴다 */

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

describe('시험 자료 정리', () => {
  it('미리 보기 → 막힘 확인 → 확인 수와 함께 실제 삭제', async () => {
    const owner = await signUp(t, 'owner');
    const store = await activeOrg(admin, owner, 'store', '정리 시험 매장');
    const supplier = await activeOrg(admin, owner, 'supplier', '정리 시험 공급자');
    const keep = await activeOrg(admin, owner, 'store', '남길 매장');
    await t.db.insert(orders).values({ storeOrgId: store, supplierOrgId: supplier, requestId: randomUUID(), createdBy: owner.userId });
    const [verified] = await t.db.insert(products).values({ name: '검수 상품', status: 'verified', submittedByOrgId: store, submittedBy: owner.userId }).returning();
    const [pending] = await t.db.insert(products).values({ name: '검수 전 상품', submittedByOrgId: store, submittedBy: owner.userId }).returning();

    // 이용 중인 사업체는 막는다(먼저 해지)
    const p1 = await planCleanup(t.db, [store, supplier]);
    expect(p1.blocks.map((b) => b.reason).sort()).toEqual(['NOT_CLOSED', 'NOT_CLOSED', 'SHARED_PRODUCTS']);
    expect(p1.rows['orders.store_org_id']).toBe(1);

    // 해지했지만 파일 정리 전이면 막는다
    await t.db.update(organizations).set({ status: 'closed' }).where(inArray(organizations.id, [store, supplier]));
    expect((await planCleanup(t.db, [store, supplier], { moveProductsTo: keep })).blocks.map((b) => b.reason)).toEqual(['FILES_NOT_PURGED', 'FILES_NOT_PURGED']);
    await t.db.update(organizations).set({ filesPurgedAt: new Date() }).where(inArray(organizations.id, [store, supplier]));

    // 결제·환불 기록(법정 보존)이 있으면 막는다
    const [sub] = await t.db.select({ id: subscriptions.id }).from(subscriptions).where(eq(subscriptions.orgId, store));
    if (sub) {
      const [pay] = await t.db
        .insert(payments)
        .values({ subscriptionId: sub.id, orgId: store, orderId: `cleanup-${randomUUID()}`, amountWon: 1000, periodStart: new Date(), periodEnd: new Date(), status: 'done' })
        .returning();
      expect((await planCleanup(t.db, [store, supplier], { moveProductsTo: keep })).blocks.map((b) => b.reason)).toEqual(['PAYMENTS_RETAINED']);
      await t.db.delete(payments).where(eq(payments.id, pay!.id));
    }

    // 확인 수가 다르면 지우지 않는다
    await expect(applyCleanup(t.db, [store, supplier], 1, { moveProductsTo: keep })).rejects.toThrow('--confirm');
    // 지울 사업체로 옮길 수 없다
    await expect(planCleanup(t.db, [store, supplier], { moveProductsTo: store })).rejects.toThrow('--move-products-to');

    const done = await applyCleanup(t.db, [store, supplier], 2, { moveProductsTo: keep });
    expect(done.orgs).toHaveLength(2);
    expect(await t.db.select().from(organizations).where(inArray(organizations.id, [store, supplier]))).toHaveLength(0);
    expect(await t.db.select().from(orders).where(eq(orders.storeOrgId, store))).toHaveLength(0);
    // 검수 완료 상품은 남길 사업체로 옮기고, 검수 전 상품은 지운다
    expect((await t.db.select().from(products).where(eq(products.id, verified!.id)))[0]?.submittedByOrgId).toBe(keep);
    expect(await t.db.select().from(products).where(eq(products.id, pending!.id))).toHaveLength(0);
    // 계정·운영자·남길 사업체는 그대로
    expect(await t.db.select().from(user).where(eq(user.id, owner.userId))).toHaveLength(1);
    expect(await t.db.select().from(platformAdmins).where(eq(platformAdmins.userId, admin.userId))).toHaveLength(1);
    expect(await t.db.select().from(organizations).where(eq(organizations.id, keep))).toHaveLength(1);
  });

  it('없는 사업체·잘못된 ID', async () => {
    expect((await planCleanup(t.db, [randomUUID()])).blocks[0]?.reason).toBe('NOT_FOUND');
    await expect(planCleanup(t.db, ['x'])).rejects.toThrow('형식');
  });
});
