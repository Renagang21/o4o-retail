import { productInfoStatuses } from '@o4o-retail/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations, products } from './business.js';

/*
 * 상품 자료 업무 (업무 02).
 * - 상품 AI 자료는 외부 AI 조사 결과를 제출 → 운영자 검토·승인 후에만 상품에 반영한다.
 * - 공급자 공급가·재고는 공급자 자료이며 공통 상품 DB와 분리한다.
 */

export const productInfoStatus = pgEnum('product_info_status', productInfoStatuses);

export const productInfoSubmissions = pgTable(
  'product_info_submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    submittedBy: text('submitted_by')
      .notNull()
      .references(() => user.id),
    /** web 또는 mcp:{클라이언트} */
    channel: text('channel').notNull(),
    name: text('name').notNull(),
    barcode: text('barcode'),
    /** 제출 원문 (요약·항목·근거). 허용 필드만 저장한다. */
    payload: jsonb('payload').notNull(),
    /** 같은 내용 재제출 판별용 */
    fingerprint: text('fingerprint').notNull(),
    status: productInfoStatus('status').notNull().default('pending'),
    productId: uuid('product_id').references(() => products.id),
    reviewedBy: text('reviewed_by').references(() => user.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    rejectReason: text('reject_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // 검토 대기 중인 같은 내용은 한 건만
    uniqueIndex('product_info_pending_uq').on(t.orgId, t.fingerprint).where(sql`${t.status} = 'pending'`),
    index('product_info_status_idx').on(t.status, t.createdAt),
  ],
);

/** 공통 상품 정보 정정 요청 상태: 검토 대기·반영·반려 */
export const productCorrectionStatus = pgEnum('product_correction_status', ['pending', 'applied', 'rejected']);

/**
 * 공통 상품 정보 정정 요청(5차 보완). 매장·공급자가 틀린 상품명·규격·바코드 등을 알리면 운영자가 검토해 반영한다.
 * 한 사업체가 같은 상품에 검토 대기 요청을 한 건만 둔다(같은 내용 반복 방지).
 */
export const productCorrections = pgTable(
  'product_corrections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    requestedBy: text('requested_by')
      .notNull()
      .references(() => user.id),
    /** 바꾸자는 칸만(name·brand·barcode·category·spec·taxType) */
    fields: jsonb('fields').notNull(),
    note: text('note').notNull(),
    status: productCorrectionStatus('status').notNull().default('pending'),
    /** 운영자가 실제로 반영한 칸(요청과 다를 수 있음) */
    appliedFields: jsonb('applied_fields'),
    resolution: text('resolution'),
    resolvedBy: text('resolved_by').references(() => user.id),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('product_corrections_pending_uq').on(t.orgId, t.productId).where(sql`${t.status} = 'pending'`),
    index('product_corrections_status_idx').on(t.status, t.createdAt),
    index('product_corrections_org_idx').on(t.orgId, t.createdAt),
  ],
);

/** 공급자 공급 상품: 공통 상품 + 공급자의 공급가·재고 */
export const supplierOffers = pgTable(
  'supplier_offers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    supplierOrgId: uuid('supplier_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    supplierCode: text('supplier_code'),
    supplyPriceWon: integer('supply_price_won').notNull(),
    stock: integer('stock'),
    active: boolean('active').notNull().default(true),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('supplier_offers_product_uq').on(t.supplierOrgId, t.productId),
    uniqueIndex('supplier_offers_code_uq')
      .on(t.supplierOrgId, t.supplierCode)
      .where(sql`${t.supplierCode} is not null`),
    check('supplier_offers_price_pos', sql`${t.supplyPriceWon} > 0`),
    check('supplier_offers_stock_nonneg', sql`${t.stock} is null or ${t.stock} >= 0`),
  ],
);

/** 일괄 처리 요청의 멱등성 기록: 같은 requestId 재전송은 저장된 결과를 돌려준다. */
export const importRequests = pgTable(
  'import_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    requestId: uuid('request_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    result: jsonb('result').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('import_requests_uq').on(t.orgId, t.requestId)],
);
