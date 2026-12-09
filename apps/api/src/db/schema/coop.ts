import type { CoopFeatures } from '@o4o-retail/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, date, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations } from './business.js';
import { supplierOffers } from './product-data.js';

/**
 * 협동조합 소개·가입기준·제공 기능 (조합이 정한다).
 * slug 는 공개 주소라 한 번 정하면 바꾸지 않는다. 가입기준·운영 규칙을 바꾸면 version 이 오르고 판을 남긴다.
 */
export const cooperativeProfiles = pgTable(
  'cooperative_profiles',
  {
    orgId: uuid('org_id')
      .primaryKey()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    /** 협업체 유형(협동조합·상인회·세미프랜차이즈·기타). 표시·검색용, 권한과 무관 */
    collabType: text('collab_type').notNull().default('cooperative'),
    intro: text('intro').notNull().default(''),
    industry: text('industry').notNull(),
    region: text('region').notNull(),
    contact: text('contact').notNull().default(''),
    eligibility: text('eligibility').notNull().default(''),
    policyText: text('policy_text').notNull().default(''),
    version: integer('version').notNull().default(1),
    features: jsonb('features').$type<CoopFeatures>().notNull(),
    /** 공개 소개·공급자 검색에 보인다 */
    published: boolean('published').notNull().default(false),
    updatedBy: text('updated_by').references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('cooperative_profiles_slug_uq').on(t.slug),
    index('cooperative_profiles_search_idx').on(t.published, t.industry, t.region),
    check('cooperative_profiles_collab_type_chk', sql`${t.collabType} in ('cooperative','merchant_association','semi_franchise','other')`),
  ],
);

/** 가입기준·운영 규칙 판(신청자가 동의한 내용을 대조한다) */
export const cooperativeProfileVersions = pgTable(
  'cooperative_profile_versions',
  {
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    eligibility: text('eligibility').notNull(),
    policyText: text('policy_text').notNull(),
    createdBy: text('created_by').references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.version] })],
);

/**
 * 조합 공급 조건 제안. 공급자가 여러 조합에 한 번에 보내도 조합마다 한 행으로 따로 관리한다.
 * 같은 공급자·조합에 검토 대기·적용 중인 제안은 각각 하나뿐이다(새 제안을 승인하면 앞의 적용분은 종료).
 */
export const coopSupplyProposals = pgTable(
  'coop_supply_proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    supplierOrgId: uuid('supplier_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    cooperativeOrgId: uuid('cooperative_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** 한 번에 보낸 묶음 */
    batchId: uuid('batch_id').notNull(),
    requestKey: uuid('request_key').notNull(),
    status: text('status').notNull().default('pending'),
    /** regular: 상시 조합 공급가(공급자·조합당 적용 중 하나) · event: 기간 한정 이벤트 공급(여러 개 가능) */
    kind: text('kind').notNull().default('regular'),
    /** 이벤트 기간(한국 날짜, 양 끝 포함). 이벤트만 */
    eventStartsOn: date('event_starts_on', { mode: 'string' }),
    eventEndsOn: date('event_ends_on', { mode: 'string' }),
    minOrderWon: integer('min_order_won').notNull().default(0),
    shippingFeeWon: integer('shipping_fee_won').notNull().default(0),
    freeShippingOverWon: integer('free_shipping_over_won'),
    note: text('note').notNull().default(''),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    decidedBy: text('decided_by').references(() => user.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionNote: text('decision_note'),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('coop_supply_proposals_request_uq').on(t.supplierOrgId, t.requestKey, t.cooperativeOrgId),
    uniqueIndex('coop_supply_proposals_pending_uq').on(t.supplierOrgId, t.cooperativeOrgId).where(sql`${t.status} = 'pending' and ${t.kind} = 'regular'`),
    uniqueIndex('coop_supply_proposals_approved_uq').on(t.supplierOrgId, t.cooperativeOrgId).where(sql`${t.status} = 'approved' and ${t.kind} = 'regular'`),
    check('coop_supply_proposals_kind_chk', sql`${t.kind} in ('regular','event')`),
    check(
      'coop_supply_proposals_event_chk',
      sql`(${t.kind} = 'regular' and ${t.eventStartsOn} is null and ${t.eventEndsOn} is null) or (${t.kind} = 'event' and ${t.eventStartsOn} is not null and ${t.eventEndsOn} >= ${t.eventStartsOn})`,
    ),
    index('coop_supply_proposals_coop_idx').on(t.cooperativeOrgId, t.status),
    check('coop_supply_proposals_status_chk', sql`${t.status} in ('pending','approved','rejected','withdrawn','ended')`),
  ],
);

export const coopSupplyProposalItems = pgTable(
  'coop_supply_proposal_items',
  {
    proposalId: uuid('proposal_id')
      .notNull()
      .references(() => coopSupplyProposals.id, { onDelete: 'cascade' }),
    offerId: uuid('offer_id')
      .notNull()
      .references(() => supplierOffers.id, { onDelete: 'cascade' }),
    unitPriceWon: integer('unit_price_won').notNull(),
    /** 이벤트 수량 한도(개). 비우면 한도 없음. 발주 접수 기준이다(대금은 O4O 밖) */
    totalLimit: integer('total_limit'),
    perStoreLimit: integer('per_store_limit'),
    perOrderLimit: integer('per_order_limit'),
  },
  (t) => [
    primaryKey({ columns: [t.proposalId, t.offerId] }),
    index('coop_supply_items_offer_idx').on(t.offerId),
    check('coop_supply_items_limits_chk', sql`coalesce(${t.totalLimit}, 1) > 0 and coalesce(${t.perStoreLimit}, 1) > 0 and coalesce(${t.perOrderLimit}, 1) > 0`),
  ],
);
