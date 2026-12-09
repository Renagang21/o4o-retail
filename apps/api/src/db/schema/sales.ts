import { sql } from 'drizzle-orm';
import { bigint, boolean, check, date, index, integer, numeric, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations, products } from './business.js';
import { pcJobs } from './pc.js';

/*
 * 매장 판매·재고 수집 기록 (대표자 결정 12 A). POS 가 원본이고 여기는 분석용 날짜별 사본이다.
 * 고객 정보는 두지 않는다. 같은 기간을 다시 가져오면 그 기간 줄을 지우고 새로 넣는다.
 */

/** 경영자가 켜는 수집 설정 */
export const storeDataSettings = pgTable('store_data_settings', {
  orgId: uuid('org_id')
    .primaryKey()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(false),
  collectAmount: boolean('collect_amount').notNull().default(false),
  updatedBy: text('updated_by')
    .notNull()
    .references(() => user.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const storeDataImports = pgTable(
  'store_data_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    /** excel(화면에서 연 파일) | pc(매장 PC 에서 읽은 표) */
    source: text('source').notNull(),
    fileName: text('file_name').notNull(),
    pcJobId: uuid('pc_job_id').references(() => pcJobs.id, { onDelete: 'set null' }),
    fromDay: date('from_day').notNull(),
    toDay: date('to_day').notNull(),
    rowCount: integer('row_count').notNull(),
    itemCount: integer('item_count').notNull(),
    matchedCount: integer('matched_count').notNull(),
    /** 이 가져오기로 바뀐(지워진) 기존 줄 수 */
    replacedCount: integer('replaced_count').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('store_data_imports_org_idx').on(t.orgId, t.createdAt),
    check('store_data_imports_kind_ck', sql`${t.kind} in ('sales', 'stock')`),
    check('store_data_imports_source_ck', sql`${t.source} in ('excel', 'pc')`),
  ],
);

const itemColumns = () => ({
  orgId: uuid('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  day: date('day').notNull(),
  /** g:표준바코드 | c:매장코드 | n:상품명 (shared storeItemKey) */
  itemKey: text('item_key').notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
  barcode: text('barcode'),
  name: text('name'),
  qty: numeric('qty', { precision: 14, scale: 3, mode: 'number' }).notNull(),
  importId: uuid('import_id')
    .notNull()
    .references(() => storeDataImports.id, { onDelete: 'cascade' }),
});

/** 상품별 하루 판매 합계 */
export const storeSalesDaily = pgTable(
  'store_sales_daily',
  { ...itemColumns(), amountWon: bigint('amount_won', { mode: 'number' }) },
  (t) => [primaryKey({ columns: [t.orgId, t.day, t.itemKey] }), index('store_sales_daily_product_idx').on(t.orgId, t.productId)],
);

/** 그날 기준 재고 */
export const storeStockSnapshots = pgTable('store_stock_snapshots', itemColumns(), (t) => [primaryKey({ columns: [t.orgId, t.day, t.itemKey] })]);
