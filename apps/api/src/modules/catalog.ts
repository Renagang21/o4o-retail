import {
  createListingInput,
  createOrderDraftInput,
  createProductInput,
  normalizeGtin,
  reviewProductInput,
  type CreateListingInput,
  type CreateOrderDraftInput,
} from '@o4o-retail/shared';
import { and, desc, eq, ilike, inArray, ne, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { orderItems, orders, organizations, products, storeListings } from '../db/schema/index.js';
import type { Db } from '../db/client.js';
import { requireOrg, requirePlatformAdmin, type OrgScope, type RequestContext } from '../http/context.js';
import { badRequest, conflict, notFound } from '../http/errors.js';

const productColumns = {
  id: products.id,
  name: products.name,
  barcode: products.barcode,
  brand: products.brand,
  status: products.status,
};

/** LIKE 특수문자를 글자 그대로 검색하도록 처리 */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export function catalogRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  /**
   * 공통 상품 DB 검색. 검수된 상품과, 내 사업체가 등록한 미검수 상품만 보인다.
   * 바코드는 정확히 일치, 상품명은 부분 일치 후보로만 돌려준다(자동 연결하지 않음).
   */
  app.get('/api/products', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.read');
    return searchProducts(db, scope, productQuery.parse(request.query));
  });

  /** 미확인 상품 등록 요청. 운영자 검수 전까지 unverified 상태로 등록한 사업체만 쓸 수 있다. */
  app.post('/api/org/products', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'products.submit');
    const input = createProductInput.parse(request.body);
    if (input.barcode) {
      const existing = await db.query.products.findFirst({
        where: and(eq(products.barcode, input.barcode), eq(products.status, 'verified')),
        columns: { id: true, name: true },
      });
      if (existing) {
        throw conflict(
          'PRODUCT_EXISTS',
          `같은 바코드의 상품이 이미 있습니다: ${existing.name}`,
          `기존 상품(${existing.id})을 선택해 취급상품으로 등록하세요.`,
        );
      }
    }
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(products)
        .values({
          name: input.name,
          barcode: input.barcode ?? null,
          brand: input.brand ?? null,
          submittedByOrgId: scope.org.id,
          submittedBy: scope.actor.userId,
        })
        .returning(productColumns);
      if (!row) throw new Error('product insert failed');
      await audit(tx, {
        actorUserId: scope.actor.userId,
        orgId: scope.org.id,
        action: 'product.submit',
        targetType: 'product',
        targetId: row.id,
      });
      return row;
    });
    return reply.status(201).send(created);
  });

  /** 운영자 검수 대기 목록 */
  app.get('/api/admin/products', async (request) => {
    await requirePlatformAdmin(ctx, request);
    const { status, q } = z
      .object({
        status: z.enum(['unverified', 'verified', 'rejected']).default('unverified'),
        /** 상품명 일부 또는 바코드 (AI 자료 반영 대상 찾기) */
        q: z.string().trim().min(1).max(100).optional(),
      })
      .parse(request.query);
    const barcode = q ? normalizeGtin(q) : null;
    return db
      .select({ ...productColumns, submittedByOrgId: products.submittedByOrgId, createdAt: products.createdAt })
      .from(products)
      .where(
        and(
          eq(products.status, status),
          q ? (barcode ? eq(products.barcode, barcode) : ilike(products.name, `%${escapeLike(q)}%`)) : undefined,
        ),
      )
      .orderBy(desc(products.createdAt))
      .limit(200);
  });

  app.post('/api/admin/products/:id/review', async (request) => {
    const actor = await requirePlatformAdmin(ctx, request);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const { decision } = reviewProductInput.parse(request.body);
    return db.transaction(async (tx) => {
      const product = await tx.query.products.findFirst({ where: eq(products.id, id) });
      if (!product) throw notFound('상품');
      if (product.status !== 'unverified') throw conflict('INVALID_STATE', '검수 대기 상품이 아닙니다.');
      if (decision === 'verified' && product.barcode) {
        const dup = await tx.query.products.findFirst({
          where: and(eq(products.barcode, product.barcode), eq(products.status, 'verified')),
          columns: { id: true },
        });
        if (dup) {
          throw conflict('PRODUCT_EXISTS', '같은 바코드의 검수 상품이 이미 있습니다.', '중복 등록이면 반려하세요.');
        }
      }
      const [updated] = await tx
        .update(products)
        .set({ status: decision, reviewedBy: actor.userId, reviewedAt: new Date(), updatedAt: new Date() })
        .where(eq(products.id, id))
        .returning(productColumns);
      await audit(tx, {
        actorUserId: actor.userId,
        orgId: product.submittedByOrgId,
        action: `product.${decision}`,
        targetType: 'product',
        targetId: id,
      });
      return updated;
    });
  });

  /** 매장 취급상품 */
  app.get('/api/org/listings', async (request) => {
    const scope = await requireOrg(ctx, request, 'listings.read');
    return listListings(db, scope);
  });

  app.post('/api/org/listings', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'listings.write');
    return reply.status(201).send(await createListing(db, scope, createListingInput.parse(request.body)));
  });

  /** 주문 초안 목록·상세 */
  app.get('/api/org/orders', async (request) => {
    const scope = await requireOrg(ctx, request, 'orders.read');
    return listOrders(db, scope);
  });

  app.get('/api/org/orders/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'orders.read');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return loadOrder(db, scope.org.id, id);
  });

  app.post('/api/org/orders', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'orders.write');
    const { order, created } = await createOrderDraft(db, scope, createOrderDraftInput.parse(request.body));
    return reply.status(created ? 201 : 200).send(order);
  });
}

/*
 * 업무 처리 본체. 화면 API와 외부 AI(MCP)가 같은 함수를 쓴다.
 * 호출 전에 resolveOrgScope 로 사업체 범위·권한을 검증해야 한다.
 */

export const productQuery = z.object({
  q: z.string().trim().max(100).optional(),
  barcode: z.string().trim().max(14).optional(),
});

/**
 * 공통 상품 DB 검색. 검수된 상품과, 내 사업체가 등록한 미검수 상품만 보인다.
 * 바코드는 정확히 일치, 상품명은 부분 일치 후보로만 돌려준다(자동 연결하지 않음).
 */
export async function searchProducts(db: Db, scope: OrgScope, q: z.infer<typeof productQuery>) {
  const visible = or(
    eq(products.status, 'verified'),
    and(eq(products.submittedByOrgId, scope.org.id), ne(products.status, 'rejected')),
  );
  const filters = [visible];
  if (q.barcode) filters.push(eq(products.barcode, q.barcode));
  if (q.q) filters.push(ilike(products.name, `%${escapeLike(q.q)}%`));
  return db
    .select(productColumns)
    .from(products)
    .where(and(...filters))
    .orderBy(products.name)
    .limit(50);
}

/** 매장 취급상품 */
export async function listListings(db: Db, scope: OrgScope) {
  return db
    .select({
      id: storeListings.id,
      priceWon: storeListings.priceWon,
      product: productColumns,
    })
    .from(storeListings)
    .innerJoin(products, eq(products.id, storeListings.productId))
    .where(eq(storeListings.storeOrgId, scope.org.id))
    .orderBy(products.name);
}

export async function createListing(db: Db, scope: OrgScope, input: CreateListingInput, channel?: string) {
  const product = await db.query.products.findFirst({ where: eq(products.id, input.productId) });
  const usable =
    product &&
    (product.status === 'verified' || (product.status === 'unverified' && product.submittedByOrgId === scope.org.id));
  if (!usable) throw notFound('상품');
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(storeListings)
      .values({
        storeOrgId: scope.org.id,
        productId: input.productId,
        priceWon: input.priceWon ?? null,
        createdBy: scope.actor.userId,
      })
      .onConflictDoNothing()
      .returning({ id: storeListings.id });
    if (!row) throw conflict('ALREADY_LISTED', '이미 취급상품으로 등록되어 있습니다.');
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: 'listing.create',
      targetType: 'store_listing',
      targetId: row.id,
      detail: channel ? { channel } : undefined,
    });
    return row;
  });
}

/** 주문 초안 목록 */
export async function listOrders(db: Db, scope: OrgScope) {
  return db
    .select({
      id: orders.id,
      status: orders.status,
      supplierOrgId: orders.supplierOrgId,
      memo: orders.memo,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(eq(orders.storeOrgId, scope.org.id))
    .orderBy(desc(orders.createdAt))
    .limit(100);
}

export async function loadOrder(db: Db, storeOrgId: string, id: string) {
  const order = await db.query.orders.findFirst({
    where: and(eq(orders.id, id), eq(orders.storeOrgId, storeOrgId)),
  });
  if (!order) throw notFound('주문 초안');
  const items = await db
    .select({ productId: orderItems.productId, quantity: orderItems.quantity, name: products.name })
    .from(orderItems)
    .innerJoin(products, eq(products.id, orderItems.productId))
    .where(eq(orderItems.orderId, id))
    .orderBy(products.name);
  return { ...order, items };
}

/**
 * 주문 초안 작성. 실제 발주·결제는 하지 않는다.
 * - 매장 취급상품만 담을 수 있다.
 * - 같은 requestId 재전송은 같은 초안을 돌려준다(created=false). 내용이 다르면 거부한다.
 */
export async function createOrderDraft(db: Db, scope: OrgScope, input: CreateOrderDraftInput, channel?: string) {
  const productIds = input.items.map((i) => i.productId);
  if (new Set(productIds).size !== productIds.length) {
    throw badRequest('DUPLICATE_ITEM', '같은 상품이 두 번 담겼습니다.', '수량을 합쳐 한 줄로 보내세요.');
  }

  if (input.supplierOrgId) {
    const supplier = await db.query.organizations.findFirst({
      where: and(
        eq(organizations.id, input.supplierOrgId),
        eq(organizations.kind, 'supplier'),
        eq(organizations.status, 'active'),
      ),
      columns: { id: true },
    });
    if (!supplier) throw notFound('공급자');
  }

  const listed = await db
    .select({ productId: storeListings.productId, name: products.name, status: products.status })
    .from(storeListings)
    .innerJoin(products, eq(products.id, storeListings.productId))
    .where(and(eq(storeListings.storeOrgId, scope.org.id), inArray(storeListings.productId, productIds)));
  if (listed.length !== productIds.length) {
    throw badRequest(
      'NOT_LISTED',
      '매장 취급상품이 아닌 상품이 있습니다.',
      '먼저 취급상품으로 등록한 뒤 주문 초안에 담으세요.',
    );
  }
  // 운영자가 반려한 상품은 취급상품에 남아 있어도 주문할 수 없다.
  const rejected = listed.filter((l) => l.status === 'rejected');
  if (rejected.length) {
    throw badRequest(
      'PRODUCT_REJECTED',
      `검수에서 반려된 상품이 있습니다: ${rejected.map((r) => r.name).join(', ')}`,
      '반려된 상품을 빼고 다시 작성하세요. 같은 상품이면 검수된 상품을 찾아 취급상품으로 등록하세요.',
    );
  }

  const result = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(orders)
      .values({
        storeOrgId: scope.org.id,
        supplierOrgId: input.supplierOrgId ?? null,
        requestId: input.requestId,
        memo: input.memo ?? null,
        createdBy: scope.actor.userId,
      })
      .onConflictDoNothing({ target: [orders.storeOrgId, orders.requestId] })
      .returning({ id: orders.id });
    if (!created) return null;
    await tx.insert(orderItems).values(input.items.map((i) => ({ orderId: created.id, ...i })));
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: 'order.draft',
      targetType: 'order',
      targetId: created.id,
      detail: { itemCount: input.items.length, ...(channel ? { channel } : {}) },
    });
    return created.id;
  });

  if (result) return { created: true, order: await loadOrder(db, scope.org.id, result) };

  const existing = await db.query.orders.findFirst({
    where: and(eq(orders.storeOrgId, scope.org.id), eq(orders.requestId, input.requestId)),
    columns: { id: true },
  });
  if (!existing) throw new Error('order replay lookup failed');
  const order = await loadOrder(db, scope.org.id, existing.id);
  const same =
    (order.supplierOrgId ?? undefined) === input.supplierOrgId &&
    order.items.length === input.items.length &&
    input.items.every((i) => order.items.some((o) => o.productId === i.productId && o.quantity === i.quantity));
  if (!same) {
    throw conflict(
      'REQUEST_ID_REUSED',
      '같은 요청 ID로 다른 내용의 주문 초안이 이미 있습니다.',
      '새 주문이면 새 requestId를 사용하세요.',
    );
  }
  return { created: false, order };
}
