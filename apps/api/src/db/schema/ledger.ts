import { tradeDocumentStates, tradeDocumentTypes, type TradeDocument } from '@o4o-retail/shared';
import { sql } from 'drizzle-orm';
import { type AnyPgColumn, boolean, check, customType, date, index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations } from './business.js';

/*
 * 사진 거래장 (거래명세서·납품서). 매장 내부 기록이며 실제 발주·결제·재고와 분리된다.
 * 원본 사진은 이 매장만 본다. 외부 AI 에 사진 바이트를 돌려주지 않는다.
 */

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

export const tradeDocumentState = pgEnum('trade_document_state', tradeDocumentStates);
export const tradeDocumentType = pgEnum('trade_document_type', tradeDocumentTypes);

export interface TradeLinks {
  /** 확정 시 줄별로 연결(또는 등록 요청)한 공통 상품 */
  [rowId: string]: string;
}

export const tradeDocuments = pgTable(
  'trade_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    state: tradeDocumentState('state').notNull().default('draft'),
    version: integer('version').notNull().default(1),
    /** sha256(document, 사진 해시). 확정 요청이 본 판과 같은지 확인한다 */
    revision: text('revision').notNull(),
    document: jsonb('document').$type<TradeDocument>().notNull(),
    // 목록·통계용으로 문서에서 뽑아 둔 값
    documentType: tradeDocumentType('document_type').notNull(),
    sellerName: text('seller_name'),
    issuedOn: date('issued_on'),
    /** 모든 줄 금액을 알 때만 값이 있다 */
    lineTotal: numeric('line_total', { precision: 20, scale: 6 }),
    // 중복 확인 지문 (확정된 기록끼리 비교)
    documentFingerprint: text('document_fingerprint'),
    contentFingerprint: text('content_fingerprint').notNull(),
    links: jsonb('links').$type<TradeLinks>(),
    /** 원본(확정 기록)이 정정되면: 대체한 정정본 / 같은 거래로 본 기록이면: 앞서 확정된 기록 */
    duplicateOfId: uuid('duplicate_of_id'),
    duplicateReason: text('duplicate_reason'),
    /** 정정본이 고치는 원본(정정 초안 때부터 들고, 확정 뒤에도 남는다). 연쇄 정정에서도 각 기록의 원본을 잃지 않는다 */
    correctsId: uuid('corrects_id').references((): AnyPgColumn => tradeDocuments.id, { onDelete: 'set null' }),
    /** 정정본에만: 원본을 왜 고쳤는지(정정 확정 때 서버가 검증해 적음). 감사 기록 정리(730일)와 무관하게 기록과 함께 남는다 */
    correctionReason: text('correction_reason'),
    missingOriginalAcknowledged: boolean('missing_original_acknowledged').notNull().default(false),
    /** 처음 만든 경로: web, mcp:{클라이언트} */
    channel: text('channel').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => user.id),
    confirmedBy: text('confirmed_by').references(() => user.id),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('trade_documents_org_idx').on(t.orgId, t.state, t.issuedOn),
    index('trade_documents_doc_fp_idx').on(t.orgId, t.documentFingerprint),
    index('trade_documents_content_fp_idx').on(t.orgId, t.contentFingerprint),
    index('trade_documents_corrects_idx').on(t.correctsId),
  ],
);

/** 고칠 때마다 전체 사본을 남긴다 */
export const tradeDocumentRevisions = pgTable(
  'trade_document_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => tradeDocuments.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    revision: text('revision').notNull(),
    document: jsonb('document').$type<TradeDocument>().notNull(),
    photoHashes: jsonb('photo_hashes').$type<string[]>().notNull(),
    channel: text('channel').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('trade_document_revisions_uq').on(t.documentId, t.version)],
);

/** 원본 사진. 바꾼 사진도 지우지 않고 남긴다(replacedAt). */
export const tradeDocumentPhotos = pgTable(
  'trade_document_photos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => tradeDocuments.id, { onDelete: 'cascade' }),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    page: integer('page').notNull(),
    sha256: text('sha256').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    /** 파일 저장소(GCS)를 쓰지 않는 개발 환경, 또는 옮기기 전의 기존 행에만 있다 */
    bytes: bytea('bytes'),
    /** 비공개 버킷의 저장 키 */
    storageKey: text('storage_key'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    replacedAt: timestamp('replaced_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('trade_document_photos_page_uq').on(t.documentId, t.page).where(sql`${t.replacedAt} is null`),
    index('trade_document_photos_hash_idx').on(t.orgId, t.sha256),
    check('trade_document_photos_page_ck', sql`${t.page} between 1 and 8`),
    check('trade_document_photos_file_ck', sql`${t.bytes} is not null or ${t.storageKey} is not null`),
  ],
);
