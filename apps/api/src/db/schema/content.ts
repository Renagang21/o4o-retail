import { contentOrigins, contentStatuses, qrTargetTypes } from '@o4o-retail/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations, products } from './business.js';

/*
 * 콘텐츠 자료함과 공개 채널.
 * - 사본은 원본을 외래키로 묶지 않는다(sourceContentId 는 기록일 뿐). 원본을 지워도 사본은 남는다.
 * - 공개 여부는 채널마다 따로 둔다: 홈페이지(onHomepage), QR(qr_codes.active), 화면(screens.enabled).
 */

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

export const contentOrigin = pgEnum('content_origin', contentOrigins);
export const contentStatus = pgEnum('content_status', contentStatuses);
export const qrTargetType = pgEnum('qr_target_type', qrTargetTypes);

export const contentItems = pgTable(
  'content_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    origin: contentOrigin('origin').notNull(),
    status: contentStatus('status').notNull().default('draft'),
    version: integer('version').notNull().default(1),
    title: text('title').notNull(),
    summary: text('summary'),
    /** 정제된 HTML */
    body: text('body').notNull(),
    /** 공개 주소용 추측하기 어려운 키 */
    publicKey: text('public_key').notNull().unique(),
    onHomepage: boolean('on_homepage').notNull().default(false),
    // 사본이 어디서 왔는지 (기록용, 외래키 아님)
    sourceContentId: uuid('source_content_id'),
    sourceOrgId: uuid('source_org_id'),
    sourceOrgName: text('source_org_name'),
    sourceVersion: integer('source_version'),
    /**
     * 이용 권리(원본을 만든 공급자·협업체가 정한다. 사본은 가져올 때 이어받는다).
     * commercialUse=false 면 매장이 홍보용 사본으로 가져갈 수 없다. attributionRequired 면 공개 화면에 출처를 함께 보인다.
     */
    commercialUse: boolean('commercial_use').notNull().default(true),
    attributionRequired: boolean('attribution_required').notNull().default(false),
    attributionText: text('attribution_text'),
    /** 처음 만든 경로: web, mcp:{클라이언트} */
    channel: text('channel').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('content_items_org_idx').on(t.orgId, t.status, t.updatedAt),
    index('content_items_shared_idx').on(t.origin, t.status),
  ],
);

/** 콘텐츠 ↔ 공통 상품. 상품 자체는 바꾸지 않는다. */
export const contentProducts = pgTable(
  'content_products',
  {
    contentId: uuid('content_id')
      .notNull()
      .references(() => contentItems.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
  },
  (t) => [primaryKey({ columns: [t.contentId, t.productId] }), index('content_products_product_idx').on(t.productId)],
);

/** 본문 이미지. 사업체별로 소유하고, 사본을 만들 때 함께 복사한다. */
export const contentAssets = pgTable(
  'content_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
    /** 파일 저장소(GCS)를 쓰지 않는 개발 환경, 또는 옮기기 전의 기존 행에만 있다 */
    bytes: bytea('bytes'),
    /** 공개 콘텐츠 버킷의 저장 키 */
    storageKey: text('storage_key'),
    /** 사용 권리 확인·동의(공급자 필수): 누가·언제·어느 문안 판에 동의했는지. 매장 사본은 원본의 기록을 이어받는다 */
    rightsConfirmedBy: text('rights_confirmed_by').references(() => user.id),
    rightsConfirmedAt: timestamp('rights_confirmed_at', { withTimezone: true }),
    rightsTermsVersion: text('rights_terms_version'),
    /** 매장 사본이면 원본 이미지 ID(원본이 지워져도 남기는 기록이라 참조키를 두지 않는다) */
    copiedFromAssetId: uuid('copied_from_asset_id'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('content_assets_org_idx').on(t.orgId),
    check('content_assets_file_ck', sql`${t.bytes} is not null or ${t.storageKey} is not null`),
  ],
);

/** QR: 주소(code)는 바뀌지 않는다. 끄면 410. 대상은 콘텐츠·상품·외부 링크 */
export const qrCodes = pgTable(
  'qr_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    code: text('code').notNull().unique(),
    label: text('label').notNull(),
    targetType: qrTargetType('target_type').notNull(),
    contentId: uuid('content_id').references(() => contentItems.id, { onDelete: 'set null' }),
    productId: uuid('product_id').references(() => products.id),
    url: text('url'),
    active: boolean('active').notNull().default(true),
    /** 운영자가 신고 등으로 막은 QR. 매장이 다시 켤 수 없다 */
    blockedAt: timestamp('blocked_at', { withTimezone: true }),
    blockedReason: text('blocked_reason'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // 콘텐츠 공개 여부 확인(/pub/c 마다)에서 content_id 로 찾는다
  (t) => [index('qr_codes_org_idx').on(t.orgId), index('qr_codes_content_idx').on(t.contentId)],
);

/** @deprecated 2026-12-09 기능 제거. 이번 배포에서는 이전 판 코드와 함께 돌도록 남겨 두고 쓰지 않는다. 다음 배포 마이그레이션(0029)에서 삭제 — docs/operations/DB-CLEANUP-PLAN-V1.md */
export const qrScanDaily = pgTable(
  'qr_scan_daily',
  {
    qrId: uuid('qr_id')
      .notNull()
      .references(() => qrCodes.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.qrId, t.day] })],
);


export interface ScreenItem {
  /** 콘텐츠 칸 */
  contentId?: string;
  /** 외부 영상 칸(유튜브·비메오) */
  videoUrl?: string;
  title?: string;
  seconds: number;
  /** 보일 요일(0=일 … 6=토)·시간대(한국 시간). 없으면 늘 */
  days?: number[];
  from?: string;
  to?: string;
}

/** TV·태블릿 화면: 콘텐츠를 차례로 보여 준다 */
export const screens = pgTable(
  'screens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    key: text('key').notNull().unique(),
    name: text('name').notNull(),
    items: jsonb('items').$type<ScreenItem[]>().notNull(),
    enabled: boolean('enabled').notNull().default(false),
    /** 화면 아래 직원 호출 버튼 */
    consultEnabled: boolean('consult_enabled').notNull().default(false),
    /** 화면 기기가 마지막으로 화면을 불러온 때(연결 확인용, 1분 단위로만 기록) */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('screens_org_idx').on(t.orgId)],
);

/**
 * 공개 페이지 익명 방문 수(하루 합계). 방문자 정보(IP·쿠키·기기)는 남기지 않는다. 검색 로봇은 세지 않는다.
 * target: site = 홈페이지(targetKey 는 페이지 주소, 첫 페이지는 ''), content = 콘텐츠 공개 페이지(targetKey 는 콘텐츠 ID)
 */
export const publicViewsDaily = pgTable(
  'public_views_daily',
  {
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    targetType: text('target_type').notNull(),
    targetKey: text('target_key').notNull(),
    day: date('day').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.targetType, t.targetKey, t.day] }),
    check('public_views_daily_type_ck', sql`${t.targetType} in ('site', 'content')`),
  ],
);

export interface SiteDoc {
  css: string;
  pages: { path: string; title: string; description: string; inNav: boolean; html: string }[];
}

/** 매장 홈페이지 (매장당 하나) */
export const storeSites = pgTable(
  'store_sites',
  {
    orgId: uuid('org_id')
      .primaryKey()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    intro: text('intro').notNull().default(''),
    enabled: boolean('enabled').notNull().default(false),
    /** 디자인 초안·게시본·직전 게시본 (정제된 HTML·CSS). 매장 정보는 자리표시로만 들어 있다 */
    draft: jsonb('draft').$type<SiteDoc>(),
    draftVersion: integer('draft_version').notNull().default(0),
    draftUpdatedAt: timestamp('draft_updated_at', { withTimezone: true }),
    published: jsonb('published').$type<SiteDoc>(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedBy: text('published_by').references(() => user.id),
    previous: jsonb('previous').$type<SiteDoc>(),
    previousPublishedAt: timestamp('previous_published_at', { withTimezone: true }),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => user.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('store_sites_slug_uq').on(t.slug),
    check('store_sites_slug_ck', sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'`),
  ],
);

/** 매장 상품 안내(언어별). 공개 QR 상품 페이지에 언어를 골라 보인다 */
export const productGuides = pgTable(
  'product_guides',
  {
    storeOrgId: uuid('store_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    lang: text('lang').notNull(),
    body: text('body').notNull(),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => user.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.storeOrgId, t.productId, t.lang] }),
    check('product_guides_lang_ck', sql`${t.lang} in ('ko', 'en', 'zh', 'ja', 'vi')`),
  ],
);

/** 태블릿 화면의 직원 호출. 손님 정보는 남기지 않는다 */
export const consultRequests = pgTable(
  'consult_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    screenId: uuid('screen_id').references(() => screens.id, { onDelete: 'set null' }),
    topic: text('topic').notNull(),
    status: text('status').notNull().default('open'),
    doneBy: text('done_by').references(() => user.id),
    doneAt: timestamp('done_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('consult_requests_org_status_idx').on(t.orgId, t.status, t.createdAt),
    check('consult_requests_topic_ck', sql`${t.topic} in ('find', 'ask', 'checkout', 'other')`),
    check('consult_requests_status_ck', sql`${t.status} in ('open', 'done')`),
  ],
);
