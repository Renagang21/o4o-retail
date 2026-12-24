import { announceStore } from '../indexnow.js';
import {
  createListingInput,
  createOrderDraftInput,
  createProductInput,
  normalizeGtin,
  reviewProductInput,
  adminEditProductInput,
  type AdminEditProductInput,
  productCorrectionFields,
  productCorrectionInput,
  resolveProductCorrectionInput,
  type ProductCorrectionFields,
  storeOrderQuery,
  type CreateListingInput,
  updateListingInput,
  type UpdateListingInput,
  type StoreOrderQuery,
  type CreateOrderDraftInput,
  productCategoryCell,
} from '@o4o-retail/shared';
import { and, desc, eq, ilike, inArray, ne, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { finishAdminTask } from '../admin-tasks.js';
import { audit } from '../audit.js';
import { notify } from '../notify.js';
import { orderItems, orders, organizations, productCorrections, products, storeListings } from '../db/schema/index.js';
import type { Db, DbOrTx } from '../db/client.js';
import { sameSandboxOrg, verifiedProductFor } from '../db/sandbox.js';
import { requireOrg, requireAdminWork, type OrgScope, type RequestContext } from '../http/context.js';
import { badRequest, conflict, notFound } from '../http/errors.js';
import { checkDraftItems, listStoreOrders, loadStoreOrder } from './ordering.js';
import { assertProductAllowed } from '../product-policy.js';
import { guardDemoBase } from '../demo-data.js';

const productColumns = {
  id: products.id,
  name: products.name,
  barcode: products.barcode,
  brand: products.brand,
  category: products.category,
  spec: products.spec,
  taxType: products.taxType,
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
    // 플랫폼 취급 제외 상품(담배·니코틴·의약품)은 공통 상품으로 받지 않는다(분류와 무관하게 이름·브랜드로 판정)
    assertProductAllowed(input);
    if (input.barcode) {
      const existing = await db.query.products.findFirst({
        where: and(eq(products.barcode, input.barcode), verifiedProductFor(scope.org.sandbox)),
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
    await requireAdminWork(ctx, request, 'products.read');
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

  /** 운영자 공통 상품 고치기(이름·브랜드·바코드). 고친 앞뒤를 감사 기록에 남긴다 */
  app.post('/api/admin/products/:id', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.products.edit');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const input = adminEditProductInput.parse(request.body);
    return db.transaction((tx) => applyProductEdit(tx, actor.userId, id, input));
  });

  // ── 공통 상품 정보 정정 요청 (매장·공급자 → 운영자) ──

  /** 정정 요청 보내기. 검수된 상품이나 내가 등록한 상품만, 같은 상품에 검토 대기 요청은 사업체당 한 건 */
  app.post('/api/org/products/:id/corrections', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'org.read');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const input = productCorrectionInput.parse(request.body);
    const product = await db.query.products.findFirst({
      where: and(eq(products.id, id), or(verifiedProductFor(scope.org.sandbox), eq(products.submittedByOrgId, scope.org.id))),
    });
    if (!product) throw notFound('상품');
    if (input.fields.barcode && !normalizeGtin(input.fields.barcode))
      throw badRequest('INVALID_BARCODE', '바코드 형식(체크숫자)이 맞지 않습니다.', '포장에 적힌 숫자를 다시 확인하세요.');
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(productCorrections)
        .values({ productId: id, orgId: scope.org.id, requestedBy: scope.actor.userId, fields: input.fields, note: input.note })
        .onConflictDoNothing()
        .returning({ id: productCorrections.id });
      if (!row)
        throw conflict('CORRECTION_PENDING', '이 상품에 검토를 기다리는 정정 요청이 이미 있습니다.', '운영자 답변을 받은 뒤 다시 보내세요.');
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'product.correction_request', targetType: 'product', targetId: id, detail: { correctionId: row.id, fields: Object.keys(input.fields) } });
      return row;
    });
    return reply.status(201).send({ id: created.id, status: 'pending' });
  });

  /** 우리 사업체가 보낸 정정 요청과 처리 결과(최근 100건) */
  app.get('/api/org/product-corrections', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.read');
    return db
      .select({
        id: productCorrections.id,
        product: { id: products.id, name: products.name, barcode: products.barcode },
        fields: productCorrections.fields,
        note: productCorrections.note,
        status: productCorrections.status,
        appliedFields: productCorrections.appliedFields,
        resolution: productCorrections.resolution,
        createdAt: productCorrections.createdAt,
        resolvedAt: productCorrections.resolvedAt,
      })
      .from(productCorrections)
      .innerJoin(products, eq(products.id, productCorrections.productId))
      .where(eq(productCorrections.orgId, scope.org.id))
      .orderBy(desc(productCorrections.createdAt))
      .limit(100);
  });

  /** 운영자: 정정 요청 목록(기본 검토 대기, 오래된 것부터) */
  app.get('/api/admin/product-corrections', async (request) => {
    await requireAdminWork(ctx, request, 'products.corrections');
    const { status } = z.object({ status: z.enum(['pending', 'applied', 'rejected']).default('pending') }).parse(request.query);
    return db
      .select({
        id: productCorrections.id,
        product: productColumns,
        org: { id: organizations.id, name: organizations.name, kind: organizations.kind },
        fields: productCorrections.fields,
        note: productCorrections.note,
        status: productCorrections.status,
        appliedFields: productCorrections.appliedFields,
        resolution: productCorrections.resolution,
        createdAt: productCorrections.createdAt,
        resolvedAt: productCorrections.resolvedAt,
      })
      .from(productCorrections)
      .innerJoin(products, eq(products.id, productCorrections.productId))
      .innerJoin(organizations, eq(organizations.id, productCorrections.orgId))
      .where(eq(productCorrections.status, status))
      .orderBy(status === 'pending' ? productCorrections.createdAt : desc(productCorrections.resolvedAt))
      .limit(200);
  });

  /**
   * 운영자: 반영 또는 반려. 반영은 운영자 고치기와 같은 경로(바코드 검사·감사 앞뒤 기록)로 바꾸고,
   * 요청한 사업체 관리자에게 알림을 보낸다. 반려에는 답변이 필요하다.
   */
  app.post('/api/admin/product-corrections/:id/resolve', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'products.corrections');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const input = resolveProductCorrectionInput.parse(request.body);
    if (input.decision === 'reject' && !(input.resolution && input.resolution.length >= 2))
      throw badRequest('REASON_REQUIRED', '반려 이유를 적어 주세요.', '요청한 사업체에 그대로 보입니다.');
    return db.transaction(async (tx) => {
      const [row] = await tx.select().from(productCorrections).where(eq(productCorrections.id, id)).for('update');
      if (!row) throw notFound('정정 요청');
      if (row.status !== 'pending') throw conflict('CORRECTION_RESOLVED', '이미 처리한 요청입니다.');
      let applied: ProductCorrectionFields | null = null;
      let productName = '';
      if (input.decision === 'apply') {
        applied = input.fields ?? productCorrectionFields.parse(row.fields);
        if (!Object.values(applied).some((v) => v !== undefined)) throw badRequest('NOTHING_TO_APPLY', '반영할 항목이 없습니다.');
        const updated = await applyProductEdit(
          tx,
          actor.userId,
          row.productId,
          { ...applied, reason: `정정 요청 반영: ${row.note}`.slice(0, 300) },
          { correctionId: row.id, requestedByOrgId: row.orgId },
        );
        productName = updated.name;
      } else {
        const [p] = await tx.select({ name: products.name }).from(products).where(eq(products.id, row.productId));
        productName = p?.name ?? '';
      }
      const [done] = await tx
        .update(productCorrections)
        .set({
          status: input.decision === 'apply' ? 'applied' : 'rejected',
          appliedFields: applied,
          resolution: input.resolution || null,
          resolvedBy: actor.userId,
          resolvedAt: new Date(),
        })
        .where(eq(productCorrections.id, id))
        .returning();
      await audit(tx, { actorUserId: actor.userId, orgId: row.orgId, action: `product.correction_${input.decision}`, targetType: 'product', targetId: row.productId, detail: { correctionId: row.id, ...(input.resolution ? { reason: input.resolution } : {}) } });
      await finishAdminTask(tx, 'product_correction', row.id);
      await notify(tx, {
        orgId: row.orgId,
        kind: 'product.reviewed',
        audience: 'managers',
        message:
          input.decision === 'apply'
            ? `보낸 정정 요청을 반영했습니다: 「${productName}」.${input.resolution ? ` ${input.resolution}` : ''}`
            : `보낸 정정 요청을 반영하지 않았습니다: 「${productName}」. ${input.resolution}`,
        targetType: 'product',
        targetId: row.productId,
      });
      return done;
    });
  });

  /** 잘못 반려한 상품을 검수 대기로 되돌린다 */
  app.post('/api/admin/products/:id/reopen', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'products.review');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(products)
        .set({ status: 'unverified', reviewedBy: null, reviewedAt: null, updatedAt: new Date() })
        .where(and(eq(products.id, id), eq(products.status, 'rejected')))
        .returning({ ...productColumns, submittedByOrgId: products.submittedByOrgId });
      if (!updated) throw conflict('INVALID_STATE', '반려한 상품만 검수 대기로 되돌릴 수 있습니다.');
      await audit(tx, { actorUserId: actor.userId, orgId: updated.submittedByOrgId, action: 'product.reopen', targetType: 'product', targetId: id });
      return updated;
    });
  });

  app.post('/api/admin/products/:id/review', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'products.review');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const { decision, reason } = reviewProductInput.parse(request.body);
    return db.transaction(async (tx) => {
      const product = await tx.query.products.findFirst({ where: eq(products.id, id) });
      if (!product) throw notFound('상품');
      if (product.status !== 'unverified') throw conflict('INVALID_STATE', '검수 대기 상품이 아닙니다.');
      // 취급 제외 상품은 검수 승인할 수 없다(반려만)
      if (decision === 'verified') assertProductAllowed(product);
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
        detail: reason ? { reason } : undefined,
      });
      await finishAdminTask(tx, 'product', id);
      if (product.submittedByOrgId) {
        await notify(tx, {
          orgId: product.submittedByOrgId,
          kind: 'product.reviewed',
          audience: 'managers',
          message: `등록 요청한 상품 「${product.name}」 검수가 끝났습니다: ${decision === 'verified' ? '검수 완료(이제 공통 상품으로 쓸 수 있습니다)' : `반려 — ${reason ?? '같은 상품이 이미 있거나 정보가 부족합니다'}`}.`,
          targetType: 'product',
          targetId: id,
        });
      }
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

  /** 판매가 고치기·비우기 */
  app.post('/api/org/listings/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'listings.write');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return updateListing(db, scope, id, updateListingInput.parse(request.body));
  });

  /** 취급 중지(목록에서 뺌). 지난 발주·거래장·콘텐츠는 그대로 남는다 */
  app.delete('/api/org/listings/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'listings.write');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return removeListing(db, scope, id);
  });

  /** 주문 초안 목록·상세 */
  app.get('/api/org/orders', async (request) => {
    const scope = await requireOrg(ctx, request, 'orders.read');
    return listStoreOrders(db, scope, storeOrderQuery.parse(request.query));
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
  /** 분류: 코드(beauty) 또는 이름(화장품·미용) */
  category: productCategoryCell,
  /** 다음 쪽: 50개씩 건너뛴다(이름순, 같은 이름은 ID 순) */
  offset: z.coerce.number().int().min(0).max(5000).optional(),
});

/**
 * 공통 상품 DB 검색. 검수된 상품과, 내 사업체가 등록한 미검수 상품만 보인다.
 * 바코드는 정확히 일치, 상품명은 부분 일치 후보로만 돌려준다(자동 연결하지 않음).
 */
export async function searchProducts(db: Db, scope: OrgScope, q: z.infer<typeof productQuery>) {
  const visible = or(
    verifiedProductFor(scope.org.sandbox),
    and(eq(products.submittedByOrgId, scope.org.id), ne(products.status, 'rejected')),
  );
  const filters = [visible];
  // 저장된 바코드는 표준형(12자리 UPC → 0 붙인 13자리 등)이라 찾는 값도 같은 꼴로 바꿔 비교한다
  if (q.barcode) filters.push(eq(products.barcode, normalizeGtin(q.barcode) ?? q.barcode));
  if (q.q) filters.push(ilike(products.name, `%${escapeLike(q.q)}%`));
  if (q.category) filters.push(eq(products.category, q.category));
  return db
    .select(productColumns)
    .from(products)
    .where(and(...filters))
    .orderBy(products.name, products.id)
    .limit(50)
    .offset(q.offset ?? 0);
}

/** 매장 취급상품. 화면 한 번에 보일 수 있는 상한(넘으면 화면이 ‘일부만 표시’ 안내) */
export const LISTING_LIMIT = 3000;
/** 매장 취급상품. q(상품명·브랜드 부분 일치)·barcode(정확히)·offset·limit 는 외부 AI 쪽 넘김용, 웹은 인자 없이 전체(상한 LISTING_LIMIT) */
export async function listListings(db: Db, scope: OrgScope, q: { q?: string; barcode?: string; offset?: number; limit?: number } = {}) {
  const like = q.q ? `%${escapeLike(q.q)}%` : null;
  return db
    .select({
      id: storeListings.id,
      priceWon: storeListings.priceWon,
      product: productColumns,
    })
    .from(storeListings)
    .innerJoin(products, eq(products.id, storeListings.productId))
    .where(
      and(
        eq(storeListings.storeOrgId, scope.org.id),
        like ? or(ilike(products.name, like), ilike(products.brand, like)) : undefined,
        q.barcode ? eq(products.barcode, normalizeGtin(q.barcode) ?? q.barcode) : undefined,
      ),
    )
    .orderBy(products.name, products.id)
    .limit(Math.min(q.limit ?? LISTING_LIMIT, LISTING_LIMIT))
    .offset(q.offset ?? 0);
}

export async function createListing(db: Db, scope: OrgScope, input: CreateListingInput, channel?: string) {
  const product = await db.query.products.findFirst({
    where: and(
      eq(products.id, input.productId),
      or(verifiedProductFor(scope.org.sandbox), and(eq(products.status, 'unverified'), eq(products.submittedByOrgId, scope.org.id))),
    ),
  });
  const usable = Boolean(product);
  if (!usable) throw notFound('상품');
  assertProductAllowed(product!);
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
    announceStore(scope.org.id);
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

export async function updateListing(db: Db, scope: OrgScope, id: string, input: UpdateListingInput, channel?: string) {
  await guardDemoBase(db, scope, 'listing', id);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(storeListings)
      .set({ priceWon: input.priceWon, updatedAt: new Date() })
      .where(and(eq(storeListings.id, id), eq(storeListings.storeOrgId, scope.org.id)))
      .returning({ id: storeListings.id, priceWon: storeListings.priceWon });
    if (!row) throw notFound('취급상품');
    announceStore(scope.org.id);
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: 'listing.update',
      targetType: 'store_listing',
      targetId: id,
      detail: { priceWon: input.priceWon, ...(channel ? { channel } : {}) },
    });
    return row;
  });
}

export async function removeListing(db: Db, scope: OrgScope, id: string) {
  await guardDemoBase(db, scope, 'listing', id);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .delete(storeListings)
      .where(and(eq(storeListings.id, id), eq(storeListings.storeOrgId, scope.org.id)))
      .returning({ id: storeListings.id, productId: storeListings.productId });
    if (!row) throw notFound('취급상품');
    announceStore(scope.org.id);
    await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'listing.stop', targetType: 'store_listing', targetId: id, detail: { productId: row.productId } });
    return { removed: true };
  });
}

/** 발주 목록 (초안 포함) */
export async function listOrders(db: Db, scope: OrgScope, q: StoreOrderQuery = {}) {
  return listStoreOrders(db, scope, q);
}

export async function loadOrder(db: Db, storeOrgId: string, id: string) {
  return loadStoreOrder(db, storeOrgId, id);
}

/**
 * 발주 초안 작성. 보내기(공급자에게 전달)는 사람이 화면에서 한다(submitOrder).
 * - 매장 취급상품이나, 고른 공급자의 공급 상품을 담을 수 있다.
 * - 같은 requestId 재전송은 같은 초안을 돌려준다(created=false). 내용이 다르면 거부한다.
 */
export async function createOrderDraft(db: Db, scope: OrgScope, input: CreateOrderDraftInput, channel?: string) {
  const productIds = input.items.map((i) => i.productId);
  if (input.supplierOrgId) {
    const supplier = await db.query.organizations.findFirst({
      where: and(
        eq(organizations.id, input.supplierOrgId),
        eq(organizations.kind, 'supplier'),
        eq(organizations.status, 'active'),
        sameSandboxOrg(scope.org.sandbox),
      ),
      columns: { id: true },
    });
    if (!supplier) throw notFound('공급자');
  }
  // 취급상품이거나, 고른 공급자의 공급 상품이어야 한다. 반려 상품은 담을 수 없다.
  await checkDraftItems(db, scope, input.supplierOrgId ?? null, productIds);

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

/**
 * 공통 상품 고치기 본체(운영자 직접 고치기·정정 요청 반영이 같이 쓴다). 호출하는 쪽의 트랜잭션 안에서 돈다.
 * 바코드는 체크숫자 검사, 검수 상품끼리 바코드가 겹치면 거절, 고친 앞뒤를 감사 기록에 남긴다.
 */
export async function applyProductEdit(tx: DbOrTx, actorUserId: string, id: string, input: AdminEditProductInput, detail: Record<string, unknown> = {}) {
  let barcode: string | null | undefined = input.barcode;
  if (barcode) {
    barcode = normalizeGtin(barcode);
    if (!barcode) throw badRequest('INVALID_BARCODE', '바코드 형식(체크숫자)이 맞지 않습니다.');
  } else if (barcode === '') barcode = null;
  const [before] = await tx.select().from(products).where(eq(products.id, id)).for('update');
  if (!before) throw notFound('상품');
  if (barcode && before.status === 'verified' && barcode !== before.barcode) {
    const dup = await tx.query.products.findFirst({
      where: and(eq(products.barcode, barcode), eq(products.status, 'verified'), ne(products.id, id)),
      columns: { id: true },
    });
    if (dup) throw conflict('PRODUCT_EXISTS', '같은 바코드의 검수 상품이 이미 있습니다.', '중복 상품이면 한쪽을 반려하세요.');
  }
  // 고친 뒤 글자가 취급 제외 상품이 되면 받지 않는다(이름 바꿔 우회 방지)
  assertProductAllowed({
    name: input.name ?? before.name,
    brand: input.brand !== undefined ? input.brand || null : before.brand,
    spec: input.spec !== undefined ? input.spec || null : before.spec,
  });
  const set: Partial<typeof products.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) set.name = input.name;
  if (input.brand !== undefined) set.brand = input.brand || null;
  if (barcode !== undefined) set.barcode = barcode;
  if (input.category !== undefined) set.category = input.category;
  if (input.spec !== undefined) set.spec = input.spec || null;
  if (input.taxType !== undefined) set.taxType = input.taxType;
  const [updated] = await tx.update(products).set(set).where(eq(products.id, id)).returning(productColumns);
  const pick = (p: typeof before | NonNullable<typeof updated>) => ({ name: p.name, brand: p.brand, barcode: p.barcode, category: p.category, spec: p.spec, taxType: p.taxType });
  await audit(tx, {
    actorUserId,
    orgId: before.submittedByOrgId,
    action: 'product.edit',
    targetType: 'product',
    targetId: id,
    detail: { reason: input.reason, before: pick(before), after: pick(updated!), ...detail },
  });
  return updated!;
}
