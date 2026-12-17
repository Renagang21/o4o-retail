import {
  applicationStatuses,
  campaignFulfillments,
  campaignStatuses,
  campaignTypes,
  creatorChannelKinds,
  fundingEntryKinds,
  fundingStatuses,
  participationStatuses,
  recruitmentStatuses,
} from '@o4o-retail/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, date, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations, products } from './business.js';

/*
 * 협력 업무: 판매 매장 모집 · 매장 참여형 상품 런칭 · 크리에이터 캠페인.
 * 돈이 오가는 기능은 없다. 상품 런칭 참여금액 입금·환불은 운영자가 오프라인 확인 후 기록만 한다.
 */

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

export const recruitmentStatus = pgEnum('recruitment_status', recruitmentStatuses);
export const applicationStatus = pgEnum('application_status', applicationStatuses);

export const recruitments = pgTable(
  'recruitments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    supplierOrgId: uuid('supplier_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    supplyPriceWon: integer('supply_price_won').notNull(),
    consumerPriceWon: integer('consumer_price_won'),
    conditions: text('conditions').notNull().default(''),
    status: recruitmentStatus('status').notNull().default('recruiting'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // 공급자·상품마다 모집 하나 (닫았다가 다시 열 수 있다)
    uniqueIndex('recruitments_supplier_product_uq').on(t.supplierOrgId, t.productId),
    index('recruitments_status_idx').on(t.status, t.updatedAt),
  ],
);

export const recruitmentApplications = pgTable(
  'recruitment_applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recruitmentId: uuid('recruitment_id')
      .notNull()
      .references(() => recruitments.id, { onDelete: 'cascade' }),
    storeOrgId: uuid('store_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    status: applicationStatus('status').notNull().default('pending'),
    message: text('message').notNull().default(''),
    decisionReason: text('decision_reason'),
    appliedBy: text('applied_by')
      .notNull()
      .references(() => user.id),
    decidedBy: text('decided_by').references(() => user.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // 진행 중(대기·승인)인 신청은 매장마다 하나
    uniqueIndex('recruitment_applications_active_uq')
      .on(t.recruitmentId, t.storeOrgId)
      .where(sql`${t.status} in ('pending', 'approved')`),
    index('recruitment_applications_store_idx').on(t.storeOrgId),
    index('recruitment_applications_recruitment_idx').on(t.recruitmentId, t.status),
  ],
);

// ── 상품 런칭 ─────────────────────────────────────────

export const fundingStatus = pgEnum('funding_status', fundingStatuses);
export const fundingEntryKind = pgEnum('funding_entry_kind', fundingEntryKinds);

export const fundings = pgTable(
  'fundings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    supplierOrgId: uuid('supplier_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    productId: uuid('product_id').references(() => products.id),
    status: fundingStatus('status').notNull().default('draft'),
    version: integer('version').notNull().default(1),
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    description: text('description').notNull().default(''),
    targetAmountWon: integer('target_amount_won').notNull(),
    minPledgeWon: integer('min_pledge_won').notNull(),
    maxParticipants: integer('max_participants').notNull(),
    startsOn: date('starts_on').notNull(),
    endsOn: date('ends_on').notNull(),
    rewardText: text('reward_text').notNull().default(''),
    /** 운영자 검토·결과 기록 메모 */
    operatorNote: text('operator_note'),
    decidedBy: text('decided_by').references(() => user.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('fundings_status_idx').on(t.status, t.endsOn), index('fundings_supplier_idx').on(t.supplierOrgId, t.createdAt), check('fundings_dates_ck', sql`${t.endsOn} >= ${t.startsOn}`)],
);

export const fundingParticipants = pgTable(
  'funding_participants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fundingId: uuid('funding_id')
      .notNull()
      .references(() => fundings.id, { onDelete: 'cascade' }),
    storeOrgId: uuid('store_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    pledgeWon: integer('pledge_won').notNull(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    joinedBy: text('joined_by')
      .notNull()
      .references(() => user.id),
    agreedAt: timestamp('agreed_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('funding_participants_active_uq').on(t.fundingId, t.storeOrgId).where(sql`${t.withdrawnAt} is null`),
    index('funding_participants_store_idx').on(t.storeOrgId),
  ],
);

/** 운영자가 오프라인으로 확인한 입금·환불 기록. 고치지 않고 덧붙인다. */
export const fundingEntries = pgTable(
  'funding_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => fundingParticipants.id, { onDelete: 'cascade' }),
    kind: fundingEntryKind('kind').notNull(),
    amountWon: integer('amount_won').notNull(),
    note: text('note').notNull().default(''),
    requestId: uuid('request_id').notNull().unique(),
    recordedBy: text('recorded_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [index('funding_entries_participant_idx').on(t.participantId), check('funding_entries_amount_ck', sql`${t.amountWon} > 0`)],
);

// ── 크리에이터 캠페인 ────────────────────────────

export interface CreatorChannel {
  kind: (typeof creatorChannelKinds)[number];
  url: string;
}

/** 크리에이터 프로필: 따로 가입 유형을 두지 않고, 프로필을 만든 사용자가 크리에이터다. 연락처는 받지 않는다. */
export const creatorProfiles = pgTable('creator_profiles', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  displayName: text('display_name').notNull(),
  bio: text('bio').notNull().default(''),
  channels: jsonb('channels').$type<CreatorChannel[]>().notNull(),
  workLinks: jsonb('work_links').$type<string[]>().notNull(),
  selfMetrics: text('self_metrics').notNull().default(''),
  hiddenAt: timestamp('hidden_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const campaignType = pgEnum('campaign_type', campaignTypes);
export const campaignFulfillment = pgEnum('campaign_fulfillment', campaignFulfillments);
export const campaignStatus = pgEnum('campaign_status', campaignStatuses);
export const participationStatus = pgEnum('participation_status', participationStatuses);

export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    supplierOrgId: uuid('supplier_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    productId: uuid('product_id').references(() => products.id),
    status: campaignStatus('status').notNull().default('draft'),
    version: integer('version').notNull().default(1),
    title: text('title').notNull(),
    type: campaignType('type').notNull(),
    description: text('description').notNull().default(''),
    deliverable: text('deliverable').notNull(),
    headcount: integer('headcount').notNull(),
    recruitDays: integer('recruit_days').notNull(),
    deliveryDays: integer('delivery_days').notNull(),
    fulfillment: campaignFulfillment('fulfillment').notNull(),
    rewardText: text('reward_text').notNull(),
    conditions: text('conditions').notNull().default(''),
    openedAt: timestamp('opened_at', { withTimezone: true }),
    recruitEndsAt: timestamp('recruit_ends_at', { withTimezone: true }),
    extended: boolean('extended').notNull().default(false),
    hiddenAt: timestamp('hidden_at', { withTimezone: true }),
    hiddenReason: text('hidden_reason'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('campaigns_status_idx').on(t.status, t.recruitEndsAt), index('campaigns_supplier_idx').on(t.supplierOrgId)],
);

export const campaignParticipations = pgTable(
  'campaign_participations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: participationStatus('status').notNull().default('applied'),
    message: text('message').notNull().default(''),
    dueAt: timestamp('due_at', { withTimezone: true }),
    deliveryLinks: jsonb('delivery_links').$type<string[]>(),
    deliveryNote: text('delivery_note'),
    reviewNote: text('review_note'),
    importedContentId: uuid('imported_content_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('campaign_participations_uq').on(t.campaignId, t.userId), index('campaign_participations_user_idx').on(t.userId)],
);

/** 참여별 대화. 주소 등 진행에 필요한 내용은 여기서 주고받는다(별도 연락처 필드 없음). */
export const campaignMessages = pgTable(
  'campaign_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    participationId: uuid('participation_id')
      .notNull()
      .references(() => campaignParticipations.id, { onDelete: 'cascade' }),
    senderRole: text('sender_role').notNull(),
    senderUserId: text('sender_user_id').references(() => user.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('campaign_messages_participation_idx').on(t.participationId, t.createdAt), check('campaign_messages_role_ck', sql`${t.senderRole} in ('supplier', 'creator')`)],
);

// ── 상품 런칭 참여금액 입금 계좌 ───────────────────────────────

export const fundingAccountStatus = pgEnum('funding_account_status', ['pending', 'approved', 'rejected']);

/**
 * 상품 런칭별 입금 계좌. 공급자가 지정하고 운영자가 계좌·자금 수취 주체를 검토한다.
 * 고치지 않고 새 판을 덧붙인다(변경 이력). 승인된 판 가운데 가장 최근 것이 안내 계좌다.
 */
export const fundingAccounts = pgTable(
  'funding_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fundingId: uuid('funding_id')
      .notNull()
      .references(() => fundings.id, { onDelete: 'cascade' }),
    bankName: text('bank_name').notNull(),
    accountNumber: text('account_number').notNull(),
    accountHolder: text('account_holder').notNull(),
    /** 자금 수취 주체(상호·법인명). 공급자와 다르면 관계를 적는다 */
    payeeName: text('payee_name').notNull(),
    payeeBizNo: text('payee_biz_no'),
    payeeRelation: text('payee_relation').notNull().default(''),
    changeReason: text('change_reason').notNull().default(''),
    status: fundingAccountStatus('status').notNull().default('pending'),
    reviewNote: text('review_note'),
    reviewedBy: text('reviewed_by').references(() => user.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('funding_accounts_funding_idx').on(t.fundingId, t.createdAt),
    // 검토 대기 판은 상품 런칭마다 하나
    uniqueIndex('funding_accounts_pending_uq').on(t.fundingId).where(sql`${t.status} = 'pending'`),
  ],
);

/** 참여 매장 안내(계좌 변경 등). 매장별 확인 시각을 따로 둔다 */
export const fundingNotices = pgTable(
  'funding_notices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fundingId: uuid('funding_id')
      .notNull()
      .references(() => fundings.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    body: text('body').notNull(),
    accountId: uuid('account_id').references(() => fundingAccounts.id),
    createdAt: createdAt(),
  },
  (t) => [index('funding_notices_funding_idx').on(t.fundingId, t.createdAt)],
);

export const fundingNoticeAcks = pgTable(
  'funding_notice_acks',
  {
    noticeId: uuid('notice_id')
      .notNull()
      .references(() => fundingNotices.id, { onDelete: 'cascade' }),
    storeOrgId: uuid('store_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    ackedBy: text('acked_by')
      .notNull()
      .references(() => user.id),
    ackedAt: timestamp('acked_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('funding_notice_acks_uq').on(t.noticeId, t.storeOrgId)],
);

/** 크리에이터 개인 소식(캠페인 선정·수정 요청·메시지·마감). 사업체 알림과 따로 둔다 */
export const creatorNotices = pgTable(
  'creator_notices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    message: text('message').notNull(),
    participationId: uuid('participation_id').references(() => campaignParticipations.id, { onDelete: 'cascade' }),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('creator_notices_user_idx').on(t.userId, t.createdAt)],
);
