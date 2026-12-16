import { announceStore } from '../indexnow.js';
import {
  bulkListingsInput,
  bulkProductRequestsInput,
  matchProductsInput,
  nameKey,
  normalizeGtin,
  productInfoBatchInput,
  productInfoMissingEvidence,
  reviewProductInfoInput,
  supplierImportCheckInput,
  supplierImportSubmitInput,
  supplierProductFields,
  supplierProductRow,
  updateOfferInput,
  type BulkListingsInput,
  type BulkProductRequestsInput,
  type MatchProductsInput,
  type ProductInfoItem,
  type SupplierProductRow,
  platformExcludedRule,
  PLATFORM_EXCLUDED_MESSAGE,
} from '@o4o-retail/shared';
import { and, desc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { finishAdminTask } from '../admin-tasks.js';
import { audit } from '../audit.js';
import { notify } from '../notify.js';
import type { Db, DbOrTx } from '../db/client.js';
import { verifiedProductFor } from '../db/sandbox.js';
import { assertProductAllowed } from '../product-policy.js';
import {
  productInfoSubmissions,
  products,
  storeListings,
  supplierOffers,
  type ProductInfo,
} from '../db/schema/index.js';
import { requireOrg, requireAdminWork, type OrgScope, type RequestContext } from '../http/context.js';
import { badRequest, conflict, notFound } from '../http/errors.js';
import { priorRequest, recordRequest, requestFingerprint } from '../http/idempotency.js';

/*
 * 상품 자료 업무 (업무 02, IR 3·4장).
 * 약국 O4O 규칙 계승:
 * - 바코드 우선, 상품명은 대소문자·공백 무시 "정확 일치" 후보로만. 자동 연결·자동 생성 없음.
 * - 잘못된 바코드는 상품명으로 우회 대조하지 않는다.
 * - 엑셀 원본·매장 가격·POS 코드·재고는 서버로 보내지 않는다 (화면에서 바코드·상품명 열만 보냄).
 * - 상품 AI 자료는 근거 주소가 있는 항목만, 운영자 승인 후에만 상품에 반영한다.
 */

const MAX_CANDIDATES = 20;
const nameKeySql = sql`regexp_replace(lower(${products.name}), '\\s+', '', 'g')`;
const fingerprint = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

/** 이 사업체가 볼 수 있는 상품: 검수 완료 + 자기 사업체가 요청한 미검수 */
const visibleTo = (org: OrgScope['org']) =>
  or(verifiedProductFor(org.sandbox), and(eq(products.submittedByOrgId, org.id), ne(products.status, 'rejected')));

// ── 매장 엑셀 대조 ───────────────────────────────

export async function matchProducts(db: DbOrTx, scope: OrgScope, rows: MatchProductsInput['rows']) {
  const prepared = rows.map((r) => {
    const rawBarcode = r.barcode?.trim() || undefined;
    const barcode = rawBarcode ? normalizeGtin(rawBarcode) : null;
    const name = r.name?.trim() || undefined;
    return { row: r.row, rawBarcode, barcode, name, key: name ? nameKey(name) : undefined };
  });

  const barcodes = [...new Set(prepared.flatMap((p) => (p.barcode ? [p.barcode] : [])))];
  const keys = [...new Set(prepared.flatMap((p) => (p.key ? [p.key] : [])))];
  const columns = {
    id: products.id,
    name: products.name,
    barcode: products.barcode,
    brand: products.brand,
    status: products.status,
    hasInfo: sql<boolean>`${products.info} is not null`,
    key: sql<string>`${nameKeySql}`,
  };
  const [byBarcode, byName] = await Promise.all([
    barcodes.length
      ? db.select(columns).from(products).where(and(visibleTo(scope.org), inArray(products.barcode, barcodes)))
      : [],
    keys.length
      ? db
          .select(columns)
          .from(products)
          .where(and(visibleTo(scope.org), sql`${nameKeySql} in ${keys}`))
          .orderBy(products.name)
      : [],
  ]);
  const ids = [...new Set([...byBarcode, ...byName].map((p) => p.id))];
  const listed = new Set(
    ids.length
      ? (
          await db
            .select({ productId: storeListings.productId })
            .from(storeListings)
            .where(and(eq(storeListings.storeOrgId, scope.org.id), inArray(storeListings.productId, ids)))
        ).map((l) => l.productId)
      : [],
  );

  return prepared.map((p) => {
    if (p.rawBarcode && !p.barcode) {
      return { row: p.row, status: 'invalid' as const, reason: '바코드 형식이나 체크숫자가 올바르지 않습니다. 상품명으로 대신 찾지 않습니다.', candidates: [] };
    }
    if (!p.barcode && !p.name) {
      return { row: p.row, status: 'invalid' as const, reason: '바코드와 상품명이 모두 비어 있습니다.', candidates: [] };
    }
    const seen = new Set<string>();
    const candidates = [
      ...byBarcode.filter((c) => p.barcode && c.barcode === p.barcode).map((c) => ({ ...c, matchedBy: 'barcode' as const })),
      ...byName.filter((c) => p.key && c.key === p.key).map((c) => ({ ...c, matchedBy: 'name' as const })),
    ]
      .filter((c) => !seen.has(c.id) && seen.add(c.id))
      .slice(0, MAX_CANDIDATES)
      .map(({ key: _key, ...c }) => ({ ...c, listed: listed.has(c.id) }));
    if (!candidates.length) return { row: p.row, status: 'not_found' as const, barcode: p.barcode, candidates };
    // 바코드로 하나만 찾았고 아직 취급하지 않으면 미리 선택해 둔다(등록은 사용자가 누른다).
    const only = candidates.length === 1 && candidates[0]!.matchedBy === 'barcode' && !candidates[0]!.listed;
    return { row: p.row, status: 'candidates' as const, barcode: p.barcode, candidates, preselect: only ? candidates[0]!.id : null };
  });
}

/** 사용자가 고른 상품을 한 번에 취급상품으로. 항목별 결과를 돌려준다(이미 취급 중이면 already). */
export async function bulkCreateListings(db: Db, scope: OrgScope, items: BulkListingsInput['items'], channel = 'web') {
  const ids = [...new Set(items.map((i) => i.productId))];
  const visible = await db
    .select({ id: products.id, name: products.name, brand: products.brand, spec: products.spec })
    .from(products)
    .where(and(inArray(products.id, ids), visibleTo(scope.org)));
  const usable = new Set(visible.map((p) => p.id));
  // 플랫폼 취급 제외 상품은 취급상품으로 만들지 않는다(줄 결과 PRODUCT_EXCLUDED)
  const excluded = new Set(visible.filter((p) => platformExcludedRule(p)).map((p) => p.id));
  return db.transaction(async (tx) => {
    const results: { productId: string; outcome: 'created' | 'already' | 'failed'; code?: string }[] = [];
    const done = new Set<string>();
    for (const item of items) {
      if (done.has(item.productId)) {
        results.push({ productId: item.productId, outcome: 'already' });
        continue;
      }
      done.add(item.productId);
      if (!usable.has(item.productId)) {
        results.push({ productId: item.productId, outcome: 'failed', code: 'PRODUCT_NOT_FOUND' });
        continue;
      }
      if (excluded.has(item.productId)) {
        results.push({ productId: item.productId, outcome: 'failed', code: 'PRODUCT_EXCLUDED' });
        continue;
      }
      const [row] = await tx
        .insert(storeListings)
        .values({ storeOrgId: scope.org.id, productId: item.productId, priceWon: item.priceWon ?? null, createdBy: scope.actor.userId })
        .onConflictDoNothing()
        .returning({ id: storeListings.id });
      results.push({ productId: item.productId, outcome: row ? 'created' : 'already' });
      if (row) announceStore(scope.org.id);
    }
    const created = results.filter((r) => r.outcome === 'created').length;
    if (created) {
      await audit(tx, {
        actorUserId: scope.actor.userId,
        orgId: scope.org.id,
        action: 'listing.bulk_create',
        targetType: 'store_listing',
        targetId: scope.org.id,
        detail: { created, channel },
      });
    }
    return results;
  });
}

/**
 * 공통 DB에 없는 상품의 등록 요청(미검수 상품 생성). 사용자가 고른 행만 온다.
 * 검수 상품과 바코드가 같거나, 이미 요청한 것과 같으면 새로 만들지 않고 그 상품을 돌려준다.
 */
export async function bulkRequestProducts(db: Db, scope: OrgScope, items: BulkProductRequestsInput['items']) {
  // 취급 제외 상품이 하나라도 있으면 아무것도 등록하지 않고 그 상품을 알린다
  for (const item of items) assertProductAllowed(item);
  return db.transaction((tx) => requestProductsInTx(tx, scope, items, 'product.bulk_submit'));
}

/** 거래장 확정 등 다른 트랜잭션 안에서도 쓴다. */
export async function requestProductsInTx(tx: DbOrTx, scope: OrgScope, items: BulkProductRequestsInput['items'], action: string) {
  {
    // 같은 사업체의 동시 요청이 중복 상품을 만들지 않도록 직렬화한다.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`product-request:${scope.org.id}`}))`);
    const results: { index: number; outcome: 'requested' | 'exists'; productId: string; status: string }[] = [];
    for (const [index, item] of items.entries()) {
      assertProductAllowed(item);
      const existing = await findExistingProduct(tx, scope.org, item.barcode, item.name);
      if (existing) {
        results.push({ index, outcome: 'exists', productId: existing.id, status: existing.status });
        continue;
      }
      const [row] = await tx
        .insert(products)
        .values({
          name: item.name,
          barcode: item.barcode ?? null,
          brand: item.brand ?? null,
          submittedByOrgId: scope.org.id,
          submittedBy: scope.actor.userId,
        })
        .returning({ id: products.id, status: products.status });
      results.push({ index, outcome: 'requested', productId: row!.id, status: row!.status });
    }
    const requested = results.filter((r) => r.outcome === 'requested').length;
    if (requested) {
      await audit(tx, {
        actorUserId: scope.actor.userId,
        orgId: scope.org.id,
        action,
        targetType: 'product',
        targetId: scope.org.id,
        detail: { requested },
      });
    }
    return results;
  }
}

/** 바코드가 있으면 바코드로(검수 상품 → 자기 요청 상품), 없으면 자기 요청 상품 중 같은 상품명 */
async function findExistingProduct(db: DbOrTx, org: OrgScope['org'], barcode: string | undefined, name: string) {
  const own = and(eq(products.submittedByOrgId, org.id), ne(products.status, 'rejected'));
  const cols = { id: products.id, status: products.status, name: products.name };
  if (barcode) {
    const [hit] = await db
      .select(cols)
      .from(products)
      .where(and(eq(products.barcode, barcode), or(verifiedProductFor(org.sandbox), own)))
      .orderBy(sql`${products.status} = 'verified' desc`)
      .limit(1);
    return hit ?? null;
  }
  const [hit] = await db
    .select(cols)
    .from(products)
    .where(and(own, sql`${nameKeySql} = ${nameKey(name)}`, sql`${products.barcode} is null`))
    .limit(1);
  return hit ?? null;
}

// ── 상품 AI 자료 ─────────────────────────────────

export async function submitProductInfo(db: Db, scope: OrgScope, items: ProductInfoItem[], channel: string) {
  return db.transaction(async (tx) => {
    const results: { index: number; id: string; outcome: 'submitted' | 'duplicate' }[] = [];
    const supplier = scope.org.kind === 'supplier';
    for (const [index, item] of items.entries()) {
      const missing = productInfoMissingEvidence(item);
      if (!supplier && missing.length) {
        throw badRequest(
          'EVIDENCE_REQUIRED',
          `${index + 1}번째 자료 「${item.name}」의 ${missing.map((i) => i + 1).join(', ')}번째 항목에 근거 주소가 없습니다.`,
          '항목마다 evidence 에 적은 https 근거 주소를 referenceUrls 로 붙이세요. 근거 없는 효능·수치는 쓰지 마세요.',
        );
      }
      const basis: 'evidence' | 'supplier' = supplier && missing.length ? 'supplier' : 'evidence';
      const payload = { summary: item.summary, basis, sections: item.sections, evidence: item.evidence };
      const fp = fingerprint({ name: item.name, barcode: item.barcode ?? null, ...payload });
      const [row] = await tx
        .insert(productInfoSubmissions)
        .values({
          orgId: scope.org.id,
          submittedBy: scope.actor.userId,
          channel,
          name: item.name,
          barcode: item.barcode ?? null,
          payload,
          fingerprint: fp,
        })
        .onConflictDoNothing()
        .returning({ id: productInfoSubmissions.id });
      if (row) {
        results.push({ index, id: row.id, outcome: 'submitted' });
        continue;
      }
      const [dup] = await tx
        .select({ id: productInfoSubmissions.id })
        .from(productInfoSubmissions)
        .where(
          and(
            eq(productInfoSubmissions.orgId, scope.org.id),
            eq(productInfoSubmissions.fingerprint, fp),
            eq(productInfoSubmissions.status, 'pending'),
          ),
        );
      results.push({ index, id: dup!.id, outcome: 'duplicate' });
    }
    const submitted = results.filter((r) => r.outcome === 'submitted').length;
    if (submitted) {
      await audit(tx, {
        actorUserId: scope.actor.userId,
        orgId: scope.org.id,
        action: 'product_info.submit',
        targetType: 'product_info_submission',
        targetId: results[0]!.id,
        detail: { submitted, channel },
      });
    }
    return results;
  });
}

// ── 공급자 일괄 등록 ─────────────────────────────

type Issue = { code: string; message: string };
const fieldLabel = (k: PropertyKey | undefined) => supplierProductFields.find((f) => f.key === k)?.label ?? String(k);
type PlannedRow = {
  row: number;
  status: 'ok' | 'error';
  action?: 'create' | 'link' | 'update';
  issues: Issue[];
  data?: SupplierProductRow;
  productId?: string;
  offerId?: string;
};

/** 행별 검사와 처리 계획. 아무것도 저장하지 않는다. */
export async function planSupplierRows(db: DbOrTx, scope: OrgScope, rawRows: Record<string, unknown>[]) {
  const planned: PlannedRow[] = rawRows.map((raw, i) => {
    const row = typeof raw._row === 'number' ? raw._row : i + 1;
    const parsed = supplierProductRow.safeParse(raw);
    if (!parsed.success) {
      return {
        row,
        status: 'error',
        issues: parsed.error.issues.map((x) => ({ code: 'INVALID_FIELD', message: `${fieldLabel(x.path[0])}: ${x.message}` })),
      };
    }
    // 플랫폼 취급 제외 상품(담배·니코틴·의약품)은 분류와 상관없이 상품명·브랜드·규격으로 막는다
    const excluded = platformExcludedRule(parsed.data);
    if (excluded) {
      return { row, status: 'error', issues: [{ code: 'PRODUCT_EXCLUDED', message: PLATFORM_EXCLUDED_MESSAGE(excluded.label) }] };
    }
    return { row, status: 'ok', issues: [], data: parsed.data };
  });

  // 같은 요청 안의 중복
  const dupCheck = (label: string, keyOf: (d: SupplierProductRow) => string | undefined) => {
    const seen = new Map<string, number>();
    for (const p of planned) {
      const k = p.data && keyOf(p.data);
      if (!k) continue;
      if (seen.has(k)) {
        p.status = 'error';
        p.issues.push({ code: 'DUPLICATE_IN_REQUEST', message: `${label}이(가) ${seen.get(k)}번째 줄과 같습니다.` });
      } else seen.set(k, p.row);
    }
  };
  dupCheck('바코드', (d) => d.barcode);
  dupCheck('공급자 상품코드', (d) => d.supplierCode);
  // 바코드가 없는 줄은 공급자 코드 유무와 관계없이 상품명으로 겹침을 본다(같은 미검수 상품이 둘 생기지 않게).
  dupCheck('상품명', (d) => (d.barcode ? undefined : nameKey(d.name)));

  const ok = planned.filter((p) => p.status === 'ok');
  const codes = ok.flatMap((p) => (p.data!.supplierCode ? [p.data!.supplierCode] : []));
  const offersByCode = new Map(
    (codes.length
      ? await db
          .select({ id: supplierOffers.id, productId: supplierOffers.productId, code: supplierOffers.supplierCode })
          .from(supplierOffers)
          .where(and(eq(supplierOffers.supplierOrgId, scope.org.id), inArray(supplierOffers.supplierCode, codes)))
      : []
    ).map((o) => [o.code!, o]),
  );

  for (const p of ok) {
    const d = p.data!;
    const byCode = d.supplierCode ? offersByCode.get(d.supplierCode) : undefined;
    const product = await findExistingProduct(db, scope.org, d.barcode, d.name);
    const linkedRule = product ? platformExcludedRule({ name: product.name }) : null;
    if (linkedRule) {
      p.status = 'error';
      p.issues.push({ code: 'PRODUCT_EXCLUDED', message: PLATFORM_EXCLUDED_MESSAGE(linkedRule.label) });
      continue;
    }
    if (byCode) {
      if (d.barcode && product && product.id !== byCode.productId) {
        p.status = 'error';
        p.issues.push({ code: 'CODE_PRODUCT_MISMATCH', message: '같은 공급자 상품코드가 다른 바코드 상품에 이미 쓰이고 있습니다.' });
        continue;
      }
      Object.assign(p, { action: 'update', productId: byCode.productId, offerId: byCode.id });
      continue;
    }
    if (product) {
      const [offer] = await db
        .select({ id: supplierOffers.id, code: supplierOffers.supplierCode })
        .from(supplierOffers)
        .where(and(eq(supplierOffers.supplierOrgId, scope.org.id), eq(supplierOffers.productId, product.id)));
      if (offer && offer.code && d.supplierCode && offer.code !== d.supplierCode) {
        p.status = 'error';
        p.issues.push({ code: 'CODE_PRODUCT_MISMATCH', message: `이 상품은 다른 공급자 상품코드(${offer.code})로 이미 등록되어 있습니다.` });
        continue;
      }
      Object.assign(p, { action: offer ? 'update' : 'link', productId: product.id, offerId: offer?.id });
      if (product.status === 'verified' && nameKey(product.name) !== nameKey(d.name)) {
        p.issues.push({ code: 'NAME_DIFFERS', message: `바코드로 공통 상품 "${product.name}"에 연결합니다. 파일의 상품명은 쓰지 않습니다.` });
      }
      continue;
    }
    p.action = 'create';
  }

  const summary = { total: planned.length, create: 0, link: 0, update: 0, error: 0 };
  for (const p of planned) summary[p.status === 'error' ? 'error' : p.action!]++;
  return { summary, rows: planned.map(({ data: _d, ...rest }) => rest) , planned };
}

/**
 * 일괄 등록 실행. 오류 줄은 건너뛰고 나머지만 반영한다.
 * - 공급자별 잠금으로 동시 실행을 직렬화해 중복 검사를 우회하지 못하게 한다.
 * - 같은 requestId 재전송은 저장된 결과를 돌려주고, 내용이 다르면 거부한다.
 */
export async function submitSupplierRows(
  db: Db,
  scope: OrgScope,
  input: { requestId: string; rows: Record<string, unknown>[] },
  channel = 'web',
) {
  const fp = requestFingerprint('supplier_products.import', input.rows);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`supplier-import:${scope.org.id}`}))`);
    const prior = await priorRequest<object>(tx, scope.org.id, input.requestId, fp);
    if (prior) return { ...prior, replayed: true };

    const { summary, planned } = await planSupplierRows(tx, scope, input.rows);
    const now = new Date();
    const rows: { row: number; outcome: 'created' | 'linked' | 'updated' | 'skipped'; productId?: string; issues: Issue[] }[] = [];
    for (const p of planned) {
      if (p.status === 'error') {
        rows.push({ row: p.row, outcome: 'skipped', issues: p.issues });
        continue;
      }
      const d = p.data!;
      let productId = p.productId;
      if (p.action === 'create') {
        const [created] = await tx
          .insert(products)
          .values({
            name: d.name,
            barcode: d.barcode ?? null,
            brand: d.brand ?? null,
            category: d.category ?? null,
            spec: d.spec ?? null,
            taxType: d.taxType ?? null,
            submittedByOrgId: scope.org.id,
            submittedBy: scope.actor.userId,
          })
          .returning({ id: products.id });
        productId = created!.id;
      } else if (d.category || d.spec || d.taxType) {
        // 이미 있는 공통 상품: 비어 있는 분류·규격·과세 구분만 채운다(운영자가 고친 값은 덮지 않음)
        await tx
          .update(products)
          .set({
            category: sql`coalesce(${products.category}, ${d.category ?? null})`,
            spec: sql`coalesce(${products.spec}, ${d.spec ?? null})`,
            taxType: sql`coalesce(${products.taxType}, ${d.taxType ?? null})`,
          })
          .where(eq(products.id, productId!));
      }
      if (p.action === 'update') {
        await tx
          .update(supplierOffers)
          .set({
            supplyPriceWon: d.supplyPriceWon,
            // 재고 칸을 비우면 기존 재고를 그대로 둔다(숨은 덮어쓰기 방지). 재고 관리를 끄려면 공급 상품 화면에서 한다
            stock: d.stock ?? sql`${supplierOffers.stock}`,
            supplierCode: d.supplierCode ?? sql`${supplierOffers.supplierCode}`,
            updatedAt: now,
          })
          .where(eq(supplierOffers.id, p.offerId!));
      } else {
        await tx.insert(supplierOffers).values({
          supplierOrgId: scope.org.id,
          productId: productId!,
          supplierCode: d.supplierCode ?? null,
          supplyPriceWon: d.supplyPriceWon,
          stock: d.stock ?? null,
          createdBy: scope.actor.userId,
        });
      }
      rows.push({
        row: p.row,
        outcome: p.action === 'create' ? 'created' : p.action === 'link' ? 'linked' : 'updated',
        productId,
        issues: p.issues,
      });
    }
    const result = { summary, rows };
    await recordRequest(tx, { orgId: scope.org.id, requestId: input.requestId, fingerprint: fp, result, userId: scope.actor.userId });
    await audit(tx, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: 'supplier.import',
      targetType: 'import_request',
      targetId: input.requestId,
      detail: { ...summary, channel },
    });
    return { ...result, replayed: false };
  });
}

export async function listOffers(db: DbOrTx, scope: OrgScope) {
  return db
    .select({
      id: supplierOffers.id,
      supplierCode: supplierOffers.supplierCode,
      supplyPriceWon: supplierOffers.supplyPriceWon,
      stock: supplierOffers.stock,
      active: supplierOffers.active,
      updatedAt: supplierOffers.updatedAt,
      product: { id: products.id, name: products.name, barcode: products.barcode, status: products.status },
    })
    .from(supplierOffers)
    .innerJoin(products, eq(products.id, supplierOffers.productId))
    .where(eq(supplierOffers.supplierOrgId, scope.org.id))
    .orderBy(products.name)
    .limit(2000);
}

// ── 라우트 ───────────────────────────────────────

export function productDataRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  app.post('/api/org/products/match', async (request) => {
    const scope = await requireOrg(ctx, request, 'listings.read');
    return matchProducts(db, scope, matchProductsInput.parse(request.body).rows);
  });

  app.post('/api/org/listings/bulk', async (request) => {
    const scope = await requireOrg(ctx, request, 'listings.write');
    return bulkCreateListings(db, scope, bulkListingsInput.parse(request.body).items);
  });

  app.post('/api/org/products/requests', async (request) => {
    const scope = await requireOrg(ctx, request, 'products.submit');
    return bulkRequestProducts(db, scope, bulkProductRequestsInput.parse(request.body).items);
  });

  /** 상품 상세 (승인된 AI 자료 포함). 볼 수 있는 상품만. */
  app.get('/api/products/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.read');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const [row] = await db
      .select({
        id: products.id,
        name: products.name,
        barcode: products.barcode,
        brand: products.brand,
        status: products.status,
        info: products.info,
        infoUpdatedAt: products.infoUpdatedAt,
      })
      .from(products)
      .where(and(eq(products.id, id), visibleTo(scope.org)));
    if (!row) throw notFound('상품');
    return row;
  });

  app.post('/api/org/product-info', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'products.info.submit');
    const input = productInfoBatchInput.parse(request.body);
    return reply.status(201).send(await submitProductInfo(db, scope, input.items, 'web'));
  });

  app.get('/api/org/product-info', async (request) => {
    const scope = await requireOrg(ctx, request, 'products.info.submit');
    return db
      .select({
        id: productInfoSubmissions.id,
        name: productInfoSubmissions.name,
        barcode: productInfoSubmissions.barcode,
        status: productInfoSubmissions.status,
        rejectReason: productInfoSubmissions.rejectReason,
        createdAt: productInfoSubmissions.createdAt,
      })
      .from(productInfoSubmissions)
      .where(eq(productInfoSubmissions.orgId, scope.org.id))
      .orderBy(desc(productInfoSubmissions.createdAt))
      .limit(200);
  });

  // ── 운영자: AI 자료 검토 ──
  app.get('/api/admin/product-info', async (request) => {
    await requireAdminWork(ctx, request, 'products.info');
    const { status } = z.object({ status: z.enum(['pending', 'approved', 'rejected']).default('pending') }).parse(request.query);
    const rows = await db
      .select()
      .from(productInfoSubmissions)
      .where(eq(productInfoSubmissions.status, status))
      .orderBy(productInfoSubmissions.createdAt)
      .limit(100);
    // 같은 바코드의 검수 상품을 반영 대상 후보로 제시한다(선택은 운영자가 한다).
    const barcodes = [...new Set(rows.flatMap((r) => (r.barcode ? [r.barcode] : [])))];
    const targets = barcodes.length
      ? await db
          .select({ id: products.id, name: products.name, barcode: products.barcode, hasInfo: sql<boolean>`${products.info} is not null` })
          .from(products)
          .where(and(eq(products.status, 'verified'), inArray(products.barcode, barcodes)))
      : [];
    return rows.map(({ fingerprint: _fp, ...r }) => ({ ...r, suggested: targets.find((p) => p.barcode === r.barcode) ?? null }));
  });

  app.post('/api/admin/product-info/:id/review', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'products.info');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const input = reviewProductInfoInput.parse(request.body);
    return db.transaction(async (tx) => {
      const [sub] = await tx.select().from(productInfoSubmissions).where(eq(productInfoSubmissions.id, id)).for('update');
      if (!sub) throw notFound('AI 자료 제출');
      if (sub.status !== 'pending') throw conflict('INVALID_STATE', '검토 대기 중인 제출이 아닙니다.');
      const now = new Date();
      if (input.decision === 'reject') {
        await tx
          .update(productInfoSubmissions)
          .set({ status: 'rejected', rejectReason: input.reason, reviewedBy: actor.userId, reviewedAt: now })
          .where(eq(productInfoSubmissions.id, id));
      } else {
        const [target] = await tx.select().from(products).where(eq(products.id, input.productId)).for('update');
        if (!target || target.status !== 'verified') throw notFound('검수 완료 상품');
        if (sub.barcode && target.barcode && sub.barcode !== target.barcode) {
          throw conflict('BARCODE_MISMATCH', '제출 자료의 바코드와 반영할 상품의 바코드가 다릅니다.', '같은 상품인지 확인하세요.');
        }
        const payload = sub.payload as Omit<ProductInfo, 'submissionId'>;
        await tx
          .update(products)
          .set({ info: { ...payload, submissionId: sub.id }, infoUpdatedAt: now, updatedAt: now })
          .where(eq(products.id, target.id));
        await tx
          .update(productInfoSubmissions)
          .set({ status: 'approved', productId: target.id, reviewedBy: actor.userId, reviewedAt: now })
          .where(eq(productInfoSubmissions.id, id));
      }
      await audit(tx, {
        actorUserId: actor.userId,
        orgId: sub.orgId,
        action: `product_info.${input.decision}`,
        targetType: 'product_info_submission',
        targetId: id,
        detail: input.decision === 'approve' ? { productId: input.productId } : { reason: input.reason },
      });
      await finishAdminTask(tx, 'product_info_submission', id);
      await notify(tx, {
        orgId: sub.orgId,
        kind: 'product.reviewed',
        audience: 'managers',
        message: `제출한 상품 AI 자료 「${sub.name}」 검토 결과: ${input.decision === 'approve' ? '반영했습니다' : `반려했습니다${'reason' in input && input.reason ? ` — ${input.reason}` : ''}`}.`,
        targetType: 'product_info_submission',
        targetId: id,
      });
      return { id, status: input.decision === 'approve' ? 'approved' : 'rejected' };
    });
  });

  // ── 공급자 ──
  app.post('/api/org/supplier-import/check', async (request) => {
    const scope = await requireOrg(ctx, request, 'offers.write');
    const { summary, rows } = await planSupplierRows(db, scope, supplierImportCheckInput.parse(request.body).rows);
    return { summary, rows };
  });

  app.post('/api/org/supplier-import/submit', async (request) => {
    const scope = await requireOrg(ctx, request, 'offers.write');
    return submitSupplierRows(db, scope, supplierImportSubmitInput.parse(request.body));
  });

  app.get('/api/org/offers', async (request) => {
    const scope = await requireOrg(ctx, request, 'offers.read');
    return listOffers(db, scope);
  });

  app.post('/api/org/offers/:id', async (request) => {
    const scope = await requireOrg(ctx, request, 'offers.write');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const input = updateOfferInput.parse(request.body);
    const [row] = await db
      .update(supplierOffers)
      .set({ ...input, updatedAt: new Date() })
      .where(and(eq(supplierOffers.id, id), eq(supplierOffers.supplierOrgId, scope.org.id)))
      .returning({ id: supplierOffers.id });
    if (!row) throw notFound('공급 상품');
    await audit(db, {
      actorUserId: scope.actor.userId,
      orgId: scope.org.id,
      action: 'offer.update',
      targetType: 'supplier_offer',
      targetId: id,
      detail: { changed: Object.keys(input) },
    });
    return row;
  });
}
