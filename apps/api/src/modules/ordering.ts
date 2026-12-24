import { assertProductAllowed } from '../product-policy.js';
import {
  cancelOrderInput,
  orderStatusLabel,
  stockState,
  STOCK_LOW_THRESHOLD,
  supplierSettingsInput,
  submitOrderInput,
  supplierOrderActionInput,
  supplierOrderBulkInput,
  storeOrderQuery,
  supplierOrderQuery,
  supplyOfferQuery,
  updateOffersInput,
  updateOrderDraftInput,
  type OrderStatus,
  type StoreOrderQuery,
  type SubmitOrderInput,
  type SupplierOrderActionInput,
  type SupplierOrderBulkInput,
  type SupplierOrderQuery,
  type SupplyOfferQuery,
  type UpdateOffersInput,
  type UpdateOrderDraftInput,
} from '@o4o-retail/shared';
import { and, desc, eq, gte, ilike, inArray, isNotNull, lt, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { FastifyInstance } from 'fastify';
import { csvRows, kstText, sendCsv } from '../http/csv.js';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import { sameSandboxOrg, verifiedProductFor } from '../db/sandbox.js';
import { demoEnabled, demoProtected } from '../demo.js';
import {
  coopSupplyProposalItems,
  coopSupplyProposals,
  orderItems,
  orders,
  organizations,
  products,
  storeListings,
  supplierOffers,
} from '../db/schema/index.js';
import { requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { AppError, badRequest, conflict, notFound } from '../http/errors.js';
import { isMemberCoop } from '../http/coop-access.js';
import { listNotifications, markNotificationsSeen, notify } from '../notify.js';
import { activeCoopTerms, checkEventLimits } from './coop.js';
import { kstDate } from '../time.js';
import { priorRequest, recordRequest, requestFingerprint } from '../http/idempotency.js';
import { guardDemoBase } from '../demo-data.js';

/*
 * 매장 → 공급자 발주 (약국 O4O 공급 상품·발주 작업대·주문·공급자 처리 계승).
 * - 매장: 공급 상품 보기 → 초안(공급자별) → 보내기(경영자·관리자) → 취소(접수 전) → 받음 확인
 * - 공급자: 받은 발주 → 접수(재고 차감) / 거절 → 출고(택배사·송장) → 배송 완료 / 접수 후 취소(재고 되돌림)
 * - 대금은 O4O 밖에서 당사자끼리. 보낼 때 공급가를 고정해 기록만 남긴다.
 * 상태 변경은 모두 "현재 상태 조건부 UPDATE" 라 동시에 눌러도 한 번만 처리된다.
 */

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const kstStart = (d: string) => sql`((${d})::date)::timestamp at time zone 'Asia/Seoul'`;
const kstEnd = (d: string) => sql`((${d})::date + 1)::timestamp at time zone 'Asia/Seoul'`;
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

const storeOrg = alias(organizations, 'store_org');
const supplierOrg = alias(organizations, 'supplier_org');

export function orderingRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  // ── 알림 ──
  app.get('/api/org/notifications', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.read');
    return listNotifications(db, scope);
  });
  app.post('/api/org/notifications/seen', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.read');
    const { upTo } = z.object({ upTo: z.coerce.date().optional() }).parse(request.body ?? {});
    return markNotificationsSeen(db, scope, upTo);
  });

  // ── 매장 ──
  app.get('/api/org/supply-offers', async (request) => {
    const scope = await requireOrg(ctx, request, 'orders.read');
    return searchSupplyOffers(db, scope, supplyOfferQuery.parse(request.query));
  });
  app.post('/api/org/orders/:id/items', async (request) => {
    const scope = await requireOrg(ctx, request, 'orders.write');
    return updateOrderDraft(db, scope, idParam(request.params), updateOrderDraftInput.parse(request.body));
  });
  app.post('/api/org/orders/:id/submit', async (request) => {
    const scope = await requireOrg(ctx, request, 'orders.submit');
    return submitOrder(db, scope, idParam(request.params), submitOrderInput.parse(request.body ?? {}));
  });
  app.post('/api/org/orders/:id/cancel', async (request) => {
    const scope = await requireOrg(ctx, request, 'orders.submit');
    return cancelOrder(db, scope, idParam(request.params), cancelOrderInput.parse(request.body ?? {}).reason);
  });
  app.post('/api/org/orders/:id/received', async (request) => {
    const scope = await requireOrg(ctx, request, 'orders.submit');
    return markReceived(db, scope, idParam(request.params));
  });
  app.get('/api/org/orders/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'orders.read');
    const q = supplierOrderQuery.parse(request.query);
    return sendCsv(reply, `orders-${q.from ?? 'all'}.csv`, await orderLines(db, { storeOrgId: scope.org.id }, q));
  });

  // ── 공급자 ──
  app.get('/api/org/supplier-orders', async (request) => {
    const scope = await requireOrg(ctx, request, 'supplier_orders.read');
    return listSupplierOrders(db, scope, supplierOrderQuery.parse(request.query));
  });
  app.get('/api/org/supplier-orders/summary', async (request) => {
    const scope = await requireOrg(ctx, request, 'supplier_orders.read');
    return supplierSummary(db, scope);
  });
  app.get('/api/org/orders/analysis', async (request) => {
    const scope = await requireOrg(ctx, request, 'orders.read');
    return orderAnalysis(db, { storeOrgId: scope.org.id }, analysisQuery.parse(request.query), ctx.now?.() ?? new Date());
  });
  app.get('/api/org/supplier-orders/analysis', async (request) => {
    const scope = await requireOrg(ctx, request, 'supplier_orders.read');
    return orderAnalysis(db, { supplierOrgId: scope.org.id }, analysisQuery.parse(request.query), ctx.now?.() ?? new Date());
  });
  app.get('/api/org/supplier-orders/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'supplier_orders.read');
    const q = supplierOrderQuery.parse(request.query);
    return sendCsv(reply, `supplier-orders-${q.from ?? 'all'}.csv`, await orderLines(db, { supplierOrgId: scope.org.id }, q));
  });
  app.post('/api/org/supplier-settings', async (request) => {
    const scope = await requireOrg(ctx, request, 'offers.write');
    return updateSupplierSettings(db, scope, supplierSettingsInput.parse(request.body));
  });
  app.post('/api/org/supplier-orders/bulk', async (request) => {
    const scope = await requireOrg(ctx, request, 'supplier_orders.manage');
    return supplierOrderBulk(db, scope, supplierOrderBulkInput.parse(request.body));
  });
  app.get('/api/org/supplier-orders/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'supplier_orders.read');
    return loadSupplierOrder(db, scope, idParam(request.params));
  });
  app.post('/api/org/supplier-orders/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'supplier_orders.manage');
    return supplierOrderAction(db, scope, idParam(request.params), supplierOrderActionInput.parse(request.body));
  });
  app.post('/api/org/offers/bulk', async (request) => {
    const scope = await requireOrg(ctx, request, 'offers.write');
    return updateOffers(db, scope, updateOffersInput.parse(request.body));
  });
}

const idParam = (params: unknown) => z.object({ id: z.uuid() }).parse(params).id;

// ── 공급 상품 (매장이 보는 목록) ──

/** 승인된 공급자의 판매 중인 공급 상품. 검수된 상품만, 재고는 숫자 대신 상태로 */
export async function searchSupplyOffers(db: DbOrTx, scope: OrgScope, q: SupplyOfferQuery) {
  const filters = [
    eq(supplierOffers.active, true),
    eq(products.status, 'verified'),
    eq(organizations.status, 'active'),
    eq(organizations.kind, 'supplier'),
    sameSandboxOrg(scope.org.sandbox),
    verifiedProductFor(scope.org.sandbox),
  ];
  if (q.supplierOrgId) filters.push(eq(supplierOffers.supplierOrgId, q.supplierOrgId));
  if (q.category) filters.push(eq(products.category, q.category));
  if (q.q) {
    const like = `%${escapeLike(q.q)}%`;
    filters.push(or(ilike(products.name, like), ilike(products.brand, like), eq(products.barcode, q.q))!);
  }
  const rows = await db
    .select({
      offerId: supplierOffers.id,
      supplyPriceWon: supplierOffers.supplyPriceWon,
      stock: supplierOffers.stock,
      threshold: organizations.lowStockThreshold,
      supplier: { id: organizations.id, name: organizations.name, minOrderWon: organizations.minOrderWon, orderNote: organizations.orderNote },
      product: { id: products.id, name: products.name, barcode: products.barcode, brand: products.brand, category: products.category, spec: products.spec, taxType: products.taxType },
      listed: sql<boolean>`exists (select 1 from ${storeListings} where ${storeListings.storeOrgId} = ${scope.org.id} and ${storeListings.productId} = ${products.id})`,
      /** 내가 회원인 조합의 적용 중 공급가(가입하지 않은 조합의 조건은 보이지 않는다) */
      coopPrices: sql<
        { cooperativeOrgId: string; name: string; unitPriceWon: number; proposalId: string; kind: 'regular' | 'event'; eventEndsOn: string | null }[]
      >`coalesce((
        select json_agg(json_build_object('cooperativeOrgId', p.cooperative_org_id, 'name', co.name, 'unitPriceWon', pi.unit_price_won,
          'proposalId', p.id, 'kind', p.kind, 'eventEndsOn', p.event_ends_on) order by co.name, p.kind desc)
        from ${coopSupplyProposalItems} pi
        join ${coopSupplyProposals} p on p.id = pi.proposal_id and p.status = 'approved'
          and (p.kind = 'regular' or (now() at time zone 'Asia/Seoul')::date between p.event_starts_on and p.event_ends_on)
        join ${organizations} co on co.id = p.cooperative_org_id
        where pi.offer_id = ${supplierOffers.id} and ${isMemberCoop(sql`p.cooperative_org_id`, scope.org.id)}), '[]'::json)`,
    })
    .from(supplierOffers)
    .innerJoin(products, eq(products.id, supplierOffers.productId))
    .innerJoin(organizations, eq(organizations.id, supplierOffers.supplierOrgId))
    .where(and(...filters))
    .orderBy(products.name, organizations.name, supplierOffers.id)
    .limit(q.limit)
    .offset(q.offset ?? 0);
  return rows.map(({ stock, threshold, ...r }) => ({ ...r, stockState: stockState(stock, threshold) }));
}

// ── 매장 발주 ──

type OrderRow = typeof orders.$inferSelect;

async function lockStoreOrder(tx: DbOrTx, scope: OrgScope, id: string) {
  const [row] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.storeOrgId, scope.org.id)))
    .for('update');
  if (!row) throw notFound('발주');
  return row;
}

const invalidState = (row: Pick<OrderRow, 'status'>, need: string) =>
  conflict('ORDER_STATE', `지금 상태(${orderStatusLabel[row.status as OrderStatus]})에서는 할 수 없습니다.`, need);

/** 초안 품목: 취급상품이거나, 초안의 공급자가 파는 상품이어야 한다 */
export async function checkDraftItems(tx: DbOrTx, scope: OrgScope, supplierOrgId: string | null, productIds: string[]) {
  if (new Set(productIds).size !== productIds.length) {
    throw badRequest('DUPLICATE_ITEM', '같은 상품이 두 번 담겼습니다.', '수량을 합쳐 한 줄로 보내세요.');
  }
  const rows = await tx
    .select({ id: products.id, name: products.name, brand: products.brand, spec: products.spec, status: products.status })
    .from(products)
    .where(
      and(
        inArray(products.id, productIds),
        or(
          sql`exists (select 1 from ${storeListings} where ${storeListings.storeOrgId} = ${scope.org.id} and ${storeListings.productId} = ${products.id})`,
          supplierOrgId
            ? sql`exists (select 1 from ${supplierOffers} where ${supplierOffers.supplierOrgId} = ${supplierOrgId} and ${supplierOffers.productId} = ${products.id} and ${supplierOffers.active})`
            : sql`false`,
        ),
      ),
    );
  if (rows.length !== productIds.length) {
    throw badRequest(
      'NOT_LISTED',
      '매장 취급상품도, 고른 공급자의 공급 상품도 아닌 상품이 있습니다.',
      '공급 상품 목록에서 고르거나 먼저 취급상품으로 등록하세요.',
    );
  }
  // 플랫폼 취급 제외 상품(담배·니코틴·의약품)은 예전에 등록된 상품이라도 발주에 담지 않는다
  for (const r of rows) assertProductAllowed(r);
  const rejected = rows.filter((r) => r.status === 'rejected');
  if (rejected.length) {
    throw badRequest(
      'PRODUCT_REJECTED',
      `검수에서 반려된 상품이 있습니다: ${rejected.map((r) => r.name).join(', ')}`,
      '반려된 상품을 빼고 다시 작성하세요. 같은 상품이면 검수된 상품을 찾아 취급상품으로 등록하세요.',
    );
  }
}

/** expectedUpdatedAt: 확인한 때의 updatedAt. 주면 잠금 안에서 비교해 그사이 바뀌었으면 고치지 않는다(외부 AI 는 필수) */
export async function updateOrderDraft(db: Db, scope: OrgScope, id: string, input: UpdateOrderDraftInput, expectedUpdatedAt?: string) {
  await guardDemoBase(db, scope, 'order', id);
  await db.transaction(async (tx) => {
    const row = await lockStoreOrder(tx, scope, id);
    if (row.status !== 'draft') throw invalidState(row, '보낸 발주는 고칠 수 없습니다. 취소하고 새로 작성하세요.');
    if (expectedUpdatedAt !== undefined && row.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime()) {
      throw conflict('ORDER_CHANGED', '그사이 발주 초안이 바뀌었습니다.', 'get_order 로 지금 품목을 다시 보고 사용자와 확인한 뒤 다시 보내세요.');
    }
    await checkDraftItems(tx, scope, row.supplierOrgId, input.items.map((i) => i.productId));
    await tx.delete(orderItems).where(eq(orderItems.orderId, id));
    await tx.insert(orderItems).values(input.items.map((i) => ({ orderId: id, ...i })));
    await tx
      .update(orders)
      .set({ memo: input.memo ?? row.memo, updatedAt: new Date() })
      .where(eq(orders.id, id));
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: 'order.draft_update',
      targetType: 'order',
      targetId: id,
      detail: { itemCount: input.items.length },
    });
  });
  return loadStoreOrder(db, scope.org.id, id);
}

/**
 * 공급자에게 보내기. 모든 품목이 그 공급자의 판매 중인 공급 상품이어야 하고,
 * 재고를 표시한 상품은 재고 안에서만. 이때 공급가를 고정한다.
 */
export async function submitOrder(db: Db, scope: OrgScope, id: string, input: SubmitOrderInput) {
  await db.transaction(async (tx) => {
    const row = await lockStoreOrder(tx, scope, id);
    if (row.status !== 'draft') throw invalidState(row, '이미 보낸 발주입니다. 발주 목록에서 상태를 확인하세요.');
    if (row.supplierOrgId && input.supplierOrgId && row.supplierOrgId !== input.supplierOrgId) {
      throw conflict('ORDER_SUPPLIER', '이 초안은 다른 공급자 앞으로 작성되었습니다.', '공급자를 바꾸려면 새 초안을 작성하세요.');
    }
    const supplierOrgId = row.supplierOrgId ?? input.supplierOrgId;
    if (!supplierOrgId) throw badRequest('ORDER_SUPPLIER', '받을 공급자를 정하지 않았습니다.', '공급 상품 목록에서 공급자를 고른 뒤 보내세요.');
    const [supplier] = await tx
      .select({ id: organizations.id, name: organizations.name, demo: organizations.demo })
      .from(organizations)
      .where(
        and(eq(organizations.id, supplierOrgId), eq(organizations.kind, 'supplier'), eq(organizations.status, 'active'), sameSandboxOrg(scope.org.sandbox)),
      );
    if (!supplier) throw notFound('공급자');
    // 공용 체험(Demo) 공급자(공개 시범 공급자)에는 실제 발주를 보내지 않는다(받아 처리할 사람이 없다)
    if (supplier.demo && demoEnabled()) throw demoProtected();
    // 조합 공급 조건: 회원 자격과 적용 중 조건을 지금 다시 확인한다
    // supplyProposalId 를 주면 그 조건(이벤트 공급 포함), 없으면 상시 조합가
    const coop = input.cooperativeOrgId
      ? await activeCoopTerms(tx, scope.org.id, input.cooperativeOrgId, supplierOrgId, input.supplyProposalId)
      : null;
    const coopPrice = new Map((coop?.items ?? []).map((i) => [i.productId, i.unitPriceWon]));

    if (input.expected) {
      const now = await tx.select({ productId: orderItems.productId, quantity: orderItems.quantity }).from(orderItems).where(eq(orderItems.orderId, id));
      const key = (rows: { productId: string; quantity: number }[]) =>
        rows
          .map((r) => `${r.productId}:${r.quantity}`)
          .sort()
          .join(',');
      if (key(now) !== key(input.expected)) {
        throw conflict('CART_CHANGED', '보고 계신 뒤에 발주 품목·수량이 바뀌었습니다.', '발주를 다시 열어 바뀐 내용을 확인한 뒤 보내세요.');
      }
    }

    const items = await tx
      .select({
        productId: orderItems.productId,
        quantity: orderItems.quantity,
        name: products.name,
        brand: products.brand,
        spec: products.spec,
        productStatus: products.status,
        offerPrice: supplierOffers.supplyPriceWon,
        offerStock: supplierOffers.stock,
        offerActive: supplierOffers.active,
      })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .leftJoin(
        supplierOffers,
        and(eq(supplierOffers.productId, orderItems.productId), eq(supplierOffers.supplierOrgId, supplierOrgId)),
      )
      .where(eq(orderItems.orderId, id));
    // 예전에 만든 초안에 취급 제외 상품이 남아 있어도 보내지 않는다
    for (const i of items) assertProductAllowed(i);
    const missing = items.filter((i) => !i.offerPrice || !i.offerActive || i.productStatus !== 'verified');
    if (missing.length) {
      throw conflict(
        'NOT_OFFERED',
        `${supplier.name}에서 지금 팔지 않는 상품이 있습니다: ${missing.map((m) => m.name).join(', ')}`,
        '그 상품을 빼거나, 파는 다른 공급자 앞으로 따로 초안을 만드세요.',
      );
    }
    const short = items.filter((i) => i.offerStock !== null && i.quantity > i.offerStock!);
    if (short.length) {
      throw conflict(
        'OUT_OF_STOCK',
        `재고보다 많이 담은 상품이 있습니다: ${short.map((s) => s.name).join(', ')}`,
        '수량을 줄이거나 공급자에게 재고를 문의하세요.',
      );
    }
    // 이벤트 공급: 기간(위 activeCoopTerms)과 수량 한도를 확인한다
    if (coop?.kind === 'event') {
      const inEvent = items.filter((i) => coopPrice.has(i.productId));
      if (!inEvent.length) {
        throw conflict('EVENT_NO_ITEMS', '이 이벤트 공급 상품이 발주에 없습니다.', '이벤트 상품을 담거나 상시 조합가·일반 공급가로 보내세요.');
      }
      await checkEventLimits(tx, coop.proposalId, scope.org.id, id, inEvent);
    }
    // 조합 조건에 있는 상품은 조합 공급가, 나머지는 일반 공급가
    const total = items.reduce((sum, i) => sum + (coopPrice.get(i.productId) ?? i.offerPrice!) * i.quantity, 0);
    if (total > 2_000_000_000) throw badRequest('ORDER_TOO_LARGE', '발주 금액이 너무 큽니다.', '여러 발주로 나누세요.');
    if (coop && total < coop.minOrderWon) {
      throw conflict('BELOW_MIN_ORDER', `${coop.cooperative.name} 조건의 최소 주문 금액(${won(coop.minOrderWon)})보다 적습니다.`, `${won(coop.minOrderWon - total)} 더 담거나 일반 공급가로 보내세요.`);
    }
    const shippingFeeWon = coop ? (coop.freeShippingOverWon != null && total >= coop.freeShippingOverWon ? 0 : coop.shippingFeeWon) : null;
    // 보낼 때 공급가를 품목에 고정한다(품목 수만큼 따로 쓰지 않고 한 번에)
    await tx.execute(sql`
      update ${orderItems} set unit_price_won = coalesce(
        (select pi.unit_price_won from ${coopSupplyProposalItems} pi where pi.proposal_id = ${coop?.proposalId ?? null}::uuid and pi.offer_id = o.id),
        o.supply_price_won)
      from ${supplierOffers} o
      where ${orderItems.orderId} = ${id} and o.supplier_org_id = ${supplierOrgId} and o.product_id = ${orderItems.productId}`);
    const now = new Date();
    await tx
      .update(orders)
      .set({
        status: 'submitted',
        supplierOrgId,
        totalWon: total,
        cooperativeOrgId: coop?.cooperative.id ?? null,
        supplyProposalId: coop?.proposalId ?? null,
        shippingFeeWon,
        shipTo: await shipToOf(tx, scope.org.id),
        submittedBy: scope.actor.userId,
        submittedAt: now,
        updatedAt: now,
      })
      .where(and(eq(orders.id, id), eq(orders.status, 'draft')));
    await notify(tx, {
      orgId: supplierOrgId,
      kind: 'order.submitted',
      message: `${scope.org.name}에서 발주가 왔습니다 (${items.length}개 품목, ${won(total)}${coop ? `, ${coop.cooperative.name} 조합 조건, 배송비 ${won(shippingFeeWon ?? 0)}` : ''}).`,
      targetType: 'order',
      targetId: id,
    });
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: 'order.submit',
      targetType: 'order',
      targetId: id,
      detail: { supplierOrgId, itemCount: items.length, totalWon: total, cooperativeOrgId: coop?.cooperative.id, supplyProposalId: coop?.proposalId, shippingFeeWon },
    });
  });
  return loadStoreOrder(db, scope.org.id, id);
}

/** 매장 취소: 초안이거나 공급자가 접수하기 전까지만 */
export async function cancelOrder(db: Db, scope: OrgScope, id: string, reason?: string) {
  await guardDemoBase(db, scope, 'order', id);
  await db.transaction(async (tx) => {
    const row = await lockStoreOrder(tx, scope, id);
    if (row.status !== 'draft' && row.status !== 'submitted') {
      throw invalidState(row, '공급자가 접수한 뒤에는 공급자에게 취소를 요청하세요.');
    }
    const now = new Date();
    await tx
      .update(orders)
      .set({ status: 'cancelled', closedAt: now, closedBy: scope.actor.userId, closeReason: reason ?? null, updatedAt: now })
      .where(and(eq(orders.id, id), eq(orders.status, row.status)));
    if (row.status === 'submitted' && row.supplierOrgId) {
      await notify(tx, {
        orgId: row.supplierOrgId,
        kind: 'order.cancelled',
        message: `${scope.org.name}이(가) 보낸 발주를 취소했습니다${reason ? `: ${reason}` : '.'}`,
        targetType: 'order',
        targetId: id,
      });
    }
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: 'order.cancel',
      targetType: 'order',
      targetId: id,
      detail: { from: row.status },
    });
  });
  return loadStoreOrder(db, scope.org.id, id);
}

/** 매장이 물건을 받았다고 확인 (출고된 발주) */
export async function markReceived(db: Db, scope: OrgScope, id: string) {
  await db.transaction(async (tx) => {
    const row = await lockStoreOrder(tx, scope, id);
    if (row.status !== 'shipped') throw invalidState(row, '출고된 발주만 받음으로 표시할 수 있습니다.');
    const now = new Date();
    await tx.update(orders).set({ status: 'delivered', deliveredAt: now, updatedAt: now }).where(and(eq(orders.id, id), eq(orders.status, 'shipped')));
    await notify(tx, {
      orgId: row.supplierOrgId!,
      kind: 'order.delivered',
      message: `${scope.org.name}이(가) 발주 물건을 받았다고 확인했습니다.`,
      targetType: 'order',
      targetId: id,
    });
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'order.received', targetType: 'order', targetId: id });
  });
  return loadStoreOrder(db, scope.org.id, id);
}

const orderView = {
  id: orders.id,
  status: orders.status,
  memo: orders.memo,
  totalWon: orders.totalWon,
  submittedAt: orders.submittedAt,
  acceptedAt: orders.acceptedAt,
  shippedAt: orders.shippedAt,
  carrier: orders.carrier,
  trackingNumber: orders.trackingNumber,
  shipTo: orders.shipTo,
  deliveredAt: orders.deliveredAt,
  closedAt: orders.closedAt,
  closeReason: orders.closeReason,
  /** 조합 공급 조건으로 보낸 발주: 그 조합과 보낼 때의 배송비 */
  cooperativeOrgId: orders.cooperativeOrgId,
  cooperativeName: sql<string | null>`(select name from ${organizations} c where c.id = ${orders.cooperativeOrgId})`,
  shippingFeeWon: orders.shippingFeeWon,
  createdAt: orders.createdAt,
  updatedAt: orders.updatedAt,
};

/** 매장 발주 목록 (초안 포함) */
export async function listStoreOrders(db: DbOrTx, scope: OrgScope, raw: StoreOrderQuery = {}) {
  const q = storeOrderQuery.parse(raw);
  const rows = await db
    .select({
      ...orderView,
      supplierOrgId: orders.supplierOrgId,
      supplierName: supplierOrg.name,
      itemCount: sql<number>`(select count(*)::int from ${orderItems} where ${orderItems.orderId} = ${orders.id})`,
    })
    .from(orders)
    .leftJoin(supplierOrg, eq(supplierOrg.id, orders.supplierOrgId))
    .where(
      and(
        eq(orders.storeOrgId, scope.org.id),
        q.status ? eq(orders.status, q.status) : undefined,
        // 기간은 보낸 날 기준(초안은 만든 날). 발주 CSV 와 같은 기준
        q.from ? gte(sql`coalesce(${orders.submittedAt}, ${orders.createdAt})`, kstStart(q.from)) : undefined,
        q.to ? lt(sql`coalesce(${orders.submittedAt}, ${orders.createdAt})`, kstEnd(q.to)) : undefined,
        q.before ? lt(orders.createdAt, new Date(q.before)) : undefined,
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(q.limit);
  return rows;
}

async function orderItemsView(db: DbOrTx, id: string, withSupplierCode?: string) {
  return db
    .select({
      productId: orderItems.productId,
      name: products.name,
      barcode: products.barcode,
      quantity: orderItems.quantity,
      unitPriceWon: orderItems.unitPriceWon,
      ...(withSupplierCode ? { supplierCode: supplierOffers.supplierCode, stock: supplierOffers.stock } : {}),
    })
    .from(orderItems)
    .innerJoin(products, eq(products.id, orderItems.productId))
    .leftJoin(
      supplierOffers,
      withSupplierCode
        ? and(eq(supplierOffers.productId, orderItems.productId), eq(supplierOffers.supplierOrgId, withSupplierCode))
        : sql`false`,
    )
    .where(eq(orderItems.orderId, id))
    .orderBy(products.name);
}

export async function loadStoreOrder(db: DbOrTx, storeOrgId: string, id: string) {
  const [row] = await db
    .select({
      ...orderView,
      supplierOrgId: orders.supplierOrgId,
      supplierName: supplierOrg.name,
      supplierMinOrderWon: supplierOrg.minOrderWon,
      supplierOrderNote: supplierOrg.orderNote,
      supplierPhone: supplierOrg.phone,
      supplierAddress: supplierOrg.address,
    })
    .from(orders)
    .leftJoin(supplierOrg, eq(supplierOrg.id, orders.supplierOrgId))
    .where(and(eq(orders.id, id), eq(orders.storeOrgId, storeOrgId)));
  if (!row) throw notFound('발주');
  const { supplierMinOrderWon, supplierOrderNote, supplierPhone, supplierAddress, ...base } = row;
  // 연락처는 실제로 보낸 발주에서만(거래 상대에게만) 보인다
  const rest = { ...base, supplierContact: base.status === 'draft' ? null : { phone: supplierPhone, address: supplierAddress } };
  const items = await orderItemsView(db, id);
  let supplierTerms = null;
  if (rest.supplierOrgId && (supplierMinOrderWon != null || supplierOrderNote)) {
    // 초안은 아직 공급가가 고정되지 않았으므로 지금 공급가로 계산한다
    const current = await db
      .select({ productId: supplierOffers.productId, price: supplierOffers.supplyPriceWon })
      .from(supplierOffers)
      .where(and(eq(supplierOffers.supplierOrgId, rest.supplierOrgId), inArray(supplierOffers.productId, items.length ? items.map((i) => i.productId) : [rest.id])));
    const price = new Map(current.map((c) => [c.productId, c.price]));
    supplierTerms = orderTerms(supplierMinOrderWon, supplierOrderNote, items.map((i) => ({ quantity: i.quantity, supplyPriceWon: i.unitPriceWon ?? price.get(i.productId) ?? null })));
  }
  return { ...rest, items, supplierTerms };
}

/** 공급자 발주 조건과, 지금 초안의 공급가 합계로 본 부족 금액(안내용) */
function orderTerms(minOrderWon: number | null, orderNote: string | null, items: { supplyPriceWon: number | null; quantity: number }[]) {
  const known = items.every((i) => i.supplyPriceWon != null);
  const sum = items.reduce((a, i) => a + (i.supplyPriceWon ?? 0) * i.quantity, 0);
  return { minOrderWon, orderNote, supplyTotalWon: known ? sum : null, shortWon: minOrderWon != null && known ? Math.max(0, minOrderWon - sum) : null };
}

// ── 공급자 ──

export async function listSupplierOrders(db: DbOrTx, scope: OrgScope, raw: SupplierOrderQuery) {
  const q = supplierOrderQuery.parse(raw);
  return db
    .select({
      ...orderView,
      storeOrgId: orders.storeOrgId,
      storeName: storeOrg.name,
      itemCount: sql<number>`(select count(*)::int from ${orderItems} where ${orderItems.orderId} = ${orders.id})`,
    })
    .from(orders)
    .innerJoin(storeOrg, eq(storeOrg.id, orders.storeOrgId))
    .where(
      and(
        eq(orders.supplierOrgId, scope.org.id),
        ne(orders.status, 'draft'),
        q.status ? eq(orders.status, q.status) : undefined,
        q.from ? gte(orders.submittedAt, kstStart(q.from)) : undefined,
        q.to ? lt(orders.submittedAt, kstEnd(q.to)) : undefined,
        q.before ? lt(orders.submittedAt, new Date(q.before)) : undefined,
      ),
    )
    .orderBy(desc(orders.submittedAt))
    .limit(q.limit);
}

export async function loadSupplierOrder(db: DbOrTx, scope: OrgScope, id: string) {
  const [row] = await db
    .select({ ...orderView, storeOrgId: orders.storeOrgId, storeName: storeOrg.name })
    .from(orders)
    .innerJoin(storeOrg, eq(storeOrg.id, orders.storeOrgId))
    .where(and(eq(orders.id, id), eq(orders.supplierOrgId, scope.org.id), ne(orders.status, 'draft')));
  if (!row) throw notFound('발주');
  return { ...row, items: await orderItemsView(db, id, scope.org.id) };
}

const transitions: Record<SupplierOrderActionInput['action'], { from: OrderStatus; to: OrderStatus; kind: 'order.accepted' | 'order.rejected' | 'order.shipped' | 'order.delivered' | 'order.cancelled'; need: string }> = {
  accept: { from: 'submitted', to: 'accepted', kind: 'order.accepted', need: '보낸(확인 전) 발주만 접수할 수 있습니다.' },
  reject: { from: 'submitted', to: 'rejected', kind: 'order.rejected', need: '접수 전 발주만 거절할 수 있습니다. 접수한 발주는 취소하세요.' },
  ship: { from: 'accepted', to: 'shipped', kind: 'order.shipped', need: '접수한 발주만 출고할 수 있습니다.' },
  deliver: { from: 'shipped', to: 'delivered', kind: 'order.delivered', need: '출고한 발주만 배송 완료로 표시할 수 있습니다.' },
  cancel: { from: 'accepted', to: 'cancelled', kind: 'order.cancelled', need: '접수 후 출고 전 발주만 취소할 수 있습니다. 접수 전이면 거절하세요.' },
};

/** 여러 건 처리: 건마다 같은 상태 전이·재고·알림 규칙을 따른다 */
export async function supplierOrderBulk(db: Db, scope: OrgScope, input: SupplierOrderBulkInput) {
  if (input.action === 'ship' && !input.carrier) throw badRequest('CARRIER_REQUIRED', '택배사를 입력하세요.', '출고는 택배사가 필요합니다.');
  const ids = new Set<string>();
  const results: { orderId: string; ok: boolean; status?: OrderStatus; error?: { code: string; message: string } }[] = [];
  for (const item of input.items) {
    if (ids.has(item.orderId)) continue;
    ids.add(item.orderId);
    const action: SupplierOrderActionInput =
      input.action === 'ship'
        ? { action: 'ship', carrier: input.carrier!, ...(item.trackingNumber ? { trackingNumber: item.trackingNumber } : {}) }
        : { action: input.action };
    try {
      const r = await supplierOrderAction(db, scope, item.orderId, action);
      results.push({ orderId: item.orderId, ok: true, status: r.status });
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      results.push({ orderId: item.orderId, ok: false, error: { code: err.code, message: err.message } });
    }
  }
  return { done: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
}

export async function supplierOrderAction(db: Db, scope: OrgScope, id: string, input: SupplierOrderActionInput) {
  const t = transitions[input.action];
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.supplierOrgId, scope.org.id), ne(orders.status, 'draft')))
      .for('update');
    if (!row) throw notFound('발주');
    if (row.status !== t.from) throw invalidState(row, t.need);
    const items = await tx
      .select({ productId: orderItems.productId, quantity: orderItems.quantity, stockTaken: orderItems.stockTaken, unitPriceWon: orderItems.unitPriceWon, name: products.name })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .where(eq(orderItems.orderId, id));

    // 접수하면 재고를 표시한 상품의 재고를 줄이고, 접수 후 취소하면 되돌린다.
    if (input.action === 'accept') {
      const short: string[] = [];
      // 품목의 공급 상품을 한 번에 같은 순서로 잠근다(여러 발주를 동시에 접수해도 교착 없이)
      const offers = items.length
        ? await tx
            .select({ id: supplierOffers.id, productId: supplierOffers.productId, stock: supplierOffers.stock })
            .from(supplierOffers)
            .where(and(eq(supplierOffers.supplierOrgId, scope.org.id), inArray(supplierOffers.productId, items.map((i) => i.productId))))
            .orderBy(supplierOffers.id)
            .for('update')
        : [];
      const byProduct = new Map(offers.map((o) => [o.productId, o]));
      const take: { id: string; quantity: number }[] = [];
      const takenBy: { productId: string; quantity: number }[] = [];
      for (const i of items) {
        const offer = byProduct.get(i.productId);
        if (!offer || offer.stock === null) continue;
        if (offer.stock < i.quantity) short.push(i.name);
        else {
          take.push({ id: offer.id, quantity: i.quantity });
          takenBy.push({ productId: i.productId, quantity: i.quantity });
        }
      }
      if (!short.length && take.length) {
        await tx.execute(sql`
          update ${supplierOffers} set stock = stock - v.q, updated_at = now()
          from (values ${sql.join(take.map((t) => sql`(${t.id}::uuid, ${t.quantity}::int)`), sql`, `)}) as v(id, q)
          where ${supplierOffers.id} = v.id`);
        // 실제로 뺀 수량을 줄에 남긴다(접수 뒤 취소 때 이만큼만 되돌림)
        await tx.execute(sql`
          update ${orderItems} set stock_taken = v.q
          from (values ${sql.join(takenBy.map((t) => sql`(${t.productId}::uuid, ${t.quantity}::int)`), sql`, `)}) as v(pid, q)
          where ${orderItems.orderId} = ${id} and ${orderItems.productId} = v.pid`);
      }
      if (short.length) {
        throw conflict(
          'OUT_OF_STOCK',
          `재고가 모자란 상품이 있습니다: ${short.join(', ')}`,
          '재고를 고친 뒤 접수하거나, 사유를 적어 거절하세요.',
        );
      }
    }
    if (input.action === 'cancel') {
      // 접수 때 실제로 뺀 수량만 되돌린다(그때 재고를 표시하지 않아 빼지 않았으면 그대로)
      for (const i of items) {
        if (!i.stockTaken) continue;
        await tx
          .update(supplierOffers)
          .set({ stock: sql`${supplierOffers.stock} + ${i.stockTaken}`, updatedAt: new Date() })
          .where(
            and(eq(supplierOffers.supplierOrgId, scope.org.id), eq(supplierOffers.productId, i.productId), isNotNull(supplierOffers.stock)),
          );
      }
    }

    const now = new Date();
    const set: Partial<typeof orders.$inferInsert> = { status: t.to, updatedAt: now };
    if (input.action === 'accept') set.acceptedAt = now;
    if (input.action === 'ship') Object.assign(set, { shippedAt: now, carrier: input.carrier, trackingNumber: input.trackingNumber ?? null });
    if (input.action === 'deliver') set.deliveredAt = now;
    if (input.action === 'reject' || input.action === 'cancel') Object.assign(set, { closedAt: now, closedBy: scope.actor.userId, closeReason: input.reason });
    await tx.update(orders).set(set).where(and(eq(orders.id, id), eq(orders.status, t.from)));

    const message = {
      accept: `${scope.org.name}이(가) 발주를 접수했습니다.`,
      reject: `${scope.org.name}이(가) 발주를 거절했습니다: ${'reason' in input ? input.reason : ''}`,
      ship: `${scope.org.name}이(가) 발주 물건을 보냈습니다 (${'carrier' in input ? input.carrier : ''}${'trackingNumber' in input && input.trackingNumber ? ` ${input.trackingNumber}` : ''}).`,
      deliver: `${scope.org.name}이(가) 배송 완료로 표시했습니다.`,
      cancel: `${scope.org.name}이(가) 접수한 발주를 취소했습니다: ${'reason' in input ? input.reason : ''}`,
    }[input.action];
    await notify(tx, { orgId: row.storeOrgId, kind: t.kind, message, targetType: 'order', targetId: id });
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: `supplier_order.${input.action}`,
      targetType: 'order',
      targetId: id,
      detail: { storeOrgId: row.storeOrgId },
    });
  });
  return loadSupplierOrder(db, scope, id);
}

/** 공급자 업무 요약: 처리할 발주 수, 재고 적음·품절 공급 상품 수 */
export async function supplierSummary(db: DbOrTx, scope: OrgScope) {
  const byStatus = await db
    .select({ status: orders.status, count: sql<number>`count(*)::int` })
    .from(orders)
    .where(and(eq(orders.supplierOrgId, scope.org.id), inArray(orders.status, ['submitted', 'accepted', 'shipped'])))
    .groupBy(orders.status);
  const [org] = await db
    .select({ threshold: organizations.lowStockThreshold, minOrderWon: organizations.minOrderWon, orderNote: organizations.orderNote })
    .from(organizations)
    .where(eq(organizations.id, scope.org.id));
  const threshold = org?.threshold ?? STOCK_LOW_THRESHOLD;
  const [stock] = (await db
    .select({
      low: sql<number>`count(*) filter (where ${supplierOffers.stock} > 0 and ${supplierOffers.stock} <= ${threshold})::int`,
      out: sql<number>`count(*) filter (where ${supplierOffers.stock} = 0)::int`,
    })
    .from(supplierOffers)
    .where(and(eq(supplierOffers.supplierOrgId, scope.org.id), eq(supplierOffers.active, true)))) as [{ low: number; out: number }];
  const count = (s: OrderStatus) => byStatus.find((b) => b.status === s)?.count ?? 0;
  return { toAccept: count('submitted'), toShip: count('accepted'), inTransit: count('shipped'), lowStock: stock.low, outOfStock: stock.out, lowStockThreshold: threshold, customThreshold: org?.threshold ?? null, minOrderWon: org?.minOrderWon ?? null, orderNote: org?.orderNote ?? null };
}

/** 매장 발주 상태별 개수(목록 제한 없이 SQL 로 센다) */
export async function storeOrderCounts(db: DbOrTx, scope: OrgScope) {
  const byStatus = await db
    .select({ status: orders.status, count: sql<number>`count(*)::int` })
    .from(orders)
    .where(and(eq(orders.storeOrgId, scope.org.id), inArray(orders.status, ['draft', 'submitted', 'accepted', 'shipped'])))
    .groupBy(orders.status);
  const count = (s: OrderStatus) => byStatus.find((b) => b.status === s)?.count ?? 0;
  return { drafts: count('draft'), waitingSupplier: count('submitted'), inTransit: count('accepted') + count('shipped') };
}

/** 공급자 설정: ‘재고 적음’ 기준 */
export async function updateSupplierSettings(db: Db, scope: OrgScope, input: z.infer<typeof supplierSettingsInput>) {
  const set: Partial<typeof organizations.$inferInsert> = { updatedAt: new Date() };
  if (input.lowStockThreshold !== undefined) set.lowStockThreshold = input.lowStockThreshold;
  if (input.minOrderWon !== undefined) set.minOrderWon = input.minOrderWon;
  if (input.orderNote !== undefined) set.orderNote = input.orderNote || null;
  await db.update(organizations).set(set).where(eq(organizations.id, scope.org.id));
  await audit(db, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'supplier.settings', targetType: 'organization', targetId: scope.org.id, detail: { changed: Object.keys(input) } });
  return supplierSummary(db, scope);
}

/**
 * 공급가·재고·판매 여부 여러 줄 수정. 같은 requestId 재전송은 저장된 결과,
 * 내용이 다르면 409. 찾지 못한 줄은 건너뛰고 결과에 알린다.
 */
export async function updateOffers(db: Db, scope: OrgScope, input: UpdateOffersInput, channel = 'web') {
  const fp = requestFingerprint('supplier_offers.update', input.rows);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`supplier-import:${scope.org.id}`}))`);
    const prior = await priorRequest<object>(tx, scope.org.id, input.requestId, fp);
    if (prior) return { ...prior, replayed: true };
    const now = new Date();
    const rows: { row: number; outcome: 'updated' | 'not_found'; offerId?: string }[] = [];
    for (const [index, r] of input.rows.entries()) {
      const set: Partial<typeof supplierOffers.$inferInsert> = { updatedAt: now };
      if (r.supplyPriceWon !== undefined) set.supplyPriceWon = r.supplyPriceWon;
      if (r.stock !== undefined) set.stock = r.stock;
      if (r.active !== undefined) set.active = r.active;
      const [hit] = await tx
        .update(supplierOffers)
        .set(set)
        .where(
          and(
            eq(supplierOffers.supplierOrgId, scope.org.id),
            r.offerId ? eq(supplierOffers.id, r.offerId) : eq(supplierOffers.supplierCode, r.supplierCode!),
          ),
        )
        .returning({ id: supplierOffers.id });
      rows.push(hit ? { row: index + 1, outcome: 'updated', offerId: hit.id } : { row: index + 1, outcome: 'not_found' });
    }
    const summary = { updated: rows.filter((r) => r.outcome === 'updated').length, notFound: rows.filter((r) => r.outcome === 'not_found').length };
    const result = { summary, rows };
    await recordRequest(tx, { orgId: scope.org.id, requestId: input.requestId, fingerprint: fp, result, userId: scope.actor.userId });
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: 'offer.bulk_update',
      targetType: 'import_request',
      targetId: input.requestId,
      detail: { ...summary, channel },
    });
    return { ...result, replayed: false };
  });
}

// ── 내려받기(CSV) ──

export async function orderLines(db: DbOrTx, by: { storeOrgId?: string; supplierOrgId?: string }, q: SupplierOrderQuery) {
  const rows = await db
    .select({
      id: orders.id,
      status: orders.status,
      submittedAt: orders.submittedAt,
      storeName: storeOrg.name,
      supplierName: supplierOrg.name,
      product: products.name,
      barcode: products.barcode,
      quantity: orderItems.quantity,
      unitPriceWon: orderItems.unitPriceWon,
      carrier: orders.carrier,
      trackingNumber: orders.trackingNumber,
      shipTo: orders.shipTo,
    })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .innerJoin(products, eq(products.id, orderItems.productId))
    .innerJoin(storeOrg, eq(storeOrg.id, orders.storeOrgId))
    .leftJoin(supplierOrg, eq(supplierOrg.id, orders.supplierOrgId))
    .where(
      and(
        by.storeOrgId ? eq(orders.storeOrgId, by.storeOrgId) : undefined,
        by.supplierOrgId ? eq(orders.supplierOrgId, by.supplierOrgId) : undefined,
        ne(orders.status, 'draft'),
        q.status ? eq(orders.status, q.status) : undefined,
        q.from ? gte(orders.submittedAt, kstStart(q.from)) : undefined,
        q.to ? lt(orders.submittedAt, kstEnd(q.to)) : undefined,
      ),
    )
    .orderBy(desc(orders.submittedAt), products.name)
    .limit(20_000);
  const head = ['발주번호', '상태', '보낸 시각', '매장', '공급자', '상품', '바코드', '수량', '공급가', '금액', '택배사', '송장번호', '배송지', '매장 전화'];
  return csvRows(
    head,
    rows.map((r) => [
      r.id.slice(0, 8),
      orderStatusLabel[r.status as OrderStatus],
      kstText(r.submittedAt),
      r.storeName,
      r.supplierName,
      r.product,
      r.barcode,
      r.quantity,
      r.unitPriceWon,
      r.unitPriceWon === null ? '' : r.unitPriceWon * r.quantity,
      r.carrier,
      r.trackingNumber,
      r.shipTo?.address ?? '',
      r.shipTo?.phone ?? '',
    ]),
  );
}

/** 보낼 때의 매장 배송지. 나중에 매장 정보를 고쳐도 보낸 발주의 배송지는 바뀌지 않는다 */
async function shipToOf(db: DbOrTx, storeOrgId: string) {
  const [o] = await db
    .select({ name: organizations.name, address: organizations.address, phone: organizations.phone })
    .from(organizations)
    .where(eq(organizations.id, storeOrgId));
  return { name: o!.name, address: o!.address, phone: o!.phone };
}

/** 발주 분석 기간: 비우면 최근 30일(한국 날짜), 최대 1년 */
const analysisQuery = z
  .object({ from: z.iso.date().optional(), to: z.iso.date().optional() })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: '시작일이 끝일보다 늦습니다.' });

const kstDay = kstDate;
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * 발주 분석(매장: 공급자·상품별 / 공급자: 매장·상품별) + 날짜별 흐름.
 * 보낸 발주 중 거절·취소를 뺀 것(접수·출고·완료·접수 대기)을 보낸 날 기준으로 센다. 금액 = 보낼 때 고정한 공급가 × 수량.
 */
export async function orderAnalysis(db: DbOrTx, by: { storeOrgId?: string; supplierOrgId?: string }, q: z.infer<typeof analysisQuery>, now: Date) {
  const to = q.to ?? kstDay(now);
  let from = q.from ?? shiftDay(to, -29);
  if (from < shiftDay(to, -365)) from = shiftDay(to, -365);
  const counter = by.storeOrgId ? supplierOrg : storeOrg;
  const where = and(
    by.storeOrgId ? eq(orders.storeOrgId, by.storeOrgId) : undefined,
    by.supplierOrgId ? eq(orders.supplierOrgId, by.supplierOrgId) : undefined,
    inArray(orders.status, ['submitted', 'accepted', 'shipped', 'delivered']),
    gte(orders.submittedAt, kstStart(from)),
    lt(orders.submittedAt, kstEnd(to)),
  );
  const amount = sql<number>`coalesce(sum(${orderItems.quantity}::bigint * ${orderItems.unitPriceWon}), 0)::bigint`;
  const qty = sql<number>`coalesce(sum(${orderItems.quantity}), 0)::bigint`;
  const orderCount = sql<number>`count(distinct ${orders.id})::int`;

  const [totals] = await db
    .select({ orders: orderCount, quantity: qty, amountWon: amount })
    .from(orders)
    .leftJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(where);
  const byCounterpart = await db
    .select({ orgId: counter.id, name: counter.name, orders: orderCount, quantity: qty, amountWon: amount })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .innerJoin(counter, eq(counter.id, by.storeOrgId ? orders.supplierOrgId : orders.storeOrgId))
    .where(where)
    .groupBy(counter.id, counter.name)
    .orderBy(desc(amount))
    .limit(50);
  const byProduct = await db
    .select({ productId: products.id, name: products.name, barcode: products.barcode, orders: orderCount, quantity: qty, amountWon: amount })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .innerJoin(products, eq(products.id, orderItems.productId))
    .where(where)
    .groupBy(products.id, products.name, products.barcode)
    .orderBy(desc(amount), products.name)
    .limit(50);
  const dayExpr = sql<string>`to_char(${orders.submittedAt} at time zone 'Asia/Seoul', 'YYYY-MM-DD')`;
  const byDay = await db
    .select({ day: dayExpr, orders: orderCount, amountWon: amount })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(where)
    .groupBy(dayExpr)
    .orderBy(dayExpr);
  const n = (v: unknown) => Number(v ?? 0);
  return {
    from,
    to,
    totals: { orders: n(totals?.orders), quantity: n(totals?.quantity), amountWon: n(totals?.amountWon) },
    byCounterpart: byCounterpart.map((r) => ({ ...r, quantity: n(r.quantity), amountWon: n(r.amountWon) })),
    byProduct: byProduct.map((r) => ({ ...r, quantity: n(r.quantity), amountWon: n(r.amountWon) })),
    byDay: byDay.map((r) => ({ ...r, amountWon: n(r.amountWon) })),
  };
}
