import { platformExcludedRule } from '@o4o-retail/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DbOrTx } from './db/client.js';
import { orderItems, orders, products, storeListings, supplierOffers } from './db/schema/index.js';

/**
 * 플랫폼 취급 제외 상품 기존 자료 조사(읽기 전용, 대표자 결정 2026-12-12 담배·니코틴·의약품 영구 제외).
 * 아무것도 고치거나 지우지 않는다. 걸린 상품마다 규칙과 딸린 취급상품·공급 상품·보내지 않은 발주 초안 수를 센다.
 * 정리(판매 중지·상품 반려 등)는 결과를 대표자에게 보고한 뒤 따로 정한다.
 */
export async function scanExcludedProducts(db: DbOrTx) {
  const hits: { id: string; name: string; status: string; rule: string }[] = [];
  const BATCH = 2000;
  for (let offset = 0; ; offset += BATCH) {
    const rows = await db
      .select({ id: products.id, name: products.name, brand: products.brand, spec: products.spec, status: products.status })
      .from(products)
      .orderBy(products.id)
      .limit(BATCH)
      .offset(offset);
    for (const r of rows) {
      const rule = platformExcludedRule(r);
      if (rule) hits.push({ id: r.id, name: r.name.slice(0, 60), status: r.status, rule: rule.id });
    }
    if (rows.length < BATCH) break;
  }
  const ids = hits.map((h) => h.id);
  const countBy = async (q: Promise<{ productId: string; n: number }[]>) => new Map((await q).map((r) => [r.productId, Number(r.n)]));
  const [listings, offers, drafts] = ids.length
    ? await Promise.all([
        countBy(db.select({ productId: storeListings.productId, n: sql<number>`count(*)::int` }).from(storeListings).where(inArray(storeListings.productId, ids)).groupBy(storeListings.productId)),
        countBy(
          db
            .select({ productId: supplierOffers.productId, n: sql<number>`count(*)::int` })
            .from(supplierOffers)
            .where(and(inArray(supplierOffers.productId, ids), eq(supplierOffers.active, true)))
            .groupBy(supplierOffers.productId),
        ),
        countBy(
          db
            .select({ productId: orderItems.productId, n: sql<number>`count(*)::int` })
            .from(orderItems)
            .innerJoin(orders, eq(orders.id, orderItems.orderId))
            .where(and(inArray(orderItems.productId, ids), eq(orders.status, 'draft')))
            .groupBy(orderItems.productId),
        ),
      ])
    : [new Map<string, number>(), new Map<string, number>(), new Map<string, number>()];
  const items = hits.map((h) => ({ ...h, listings: listings.get(h.id) ?? 0, activeOffers: offers.get(h.id) ?? 0, draftOrders: drafts.get(h.id) ?? 0 }));
  return {
    scannedAt: new Date().toISOString(),
    total: items.length,
    byRule: Object.fromEntries([...new Set(items.map((i) => i.rule))].map((r) => [r, items.filter((i) => i.rule === r).length])),
    items,
  };
}
