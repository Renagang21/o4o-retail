import {
  cooperativeMembershipStatuses,
  invitationStatuses,
  memberRoles,
  memberStatuses,
  orderStatuses,
  orgKinds,
  orgStatuses,
  productStatuses,
} from '@o4o-retail/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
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

/** 승인된 상품 AI 자료. 매장·외부 AI 조사 자료는 근거 없는 항목을 저장하지 않는다. 공급자 자기 상품 정보는 근거 주소 없이 basis 'supplier' 로 둔다. */
export interface ProductInfo {
  summary?: string;
  /** 'evidence': 근거 주소로 확인한 조사 자료, 'supplier': 공급자가 직접 제공한 자기 상품 정보 */
  basis?: 'evidence' | 'supplier';
  sections: { title: string; kind: string; text: string; referenceUrls: string[] }[];
  evidence: { url: string; publisher?: string; checkedOn: string }[];
  /** 승인한 제출 건 */
  submissionId: string;
}

export const orgKind = pgEnum('org_kind', orgKinds);
export const orgStatus = pgEnum('org_status', orgStatuses);
export const memberRole = pgEnum('member_role', memberRoles);
export const memberStatus = pgEnum('member_status', memberStatuses);
export const invitationStatus = pgEnum('invitation_status', invitationStatuses);
export const coopMembershipStatus = pgEnum('coop_membership_status', cooperativeMembershipStatuses);
export const productStatus = pgEnum('product_status', productStatuses);
export const orderStatus = pgEnum('order_status', orderStatuses);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

/**
 * 플랫폼 관리자·운영자 원장(IR-O4O-RETAIL-ADMIN-OPERATOR 4-2). 한 사람에 한 행.
 * - role: admin(전체 관리자) | operator(업무 운영자). 기존 행은 admin.
 * - duties: 운영자 담당 묶음(packages/shared admin-work.ts). admin 은 비워 둔다(전부).
 * - 해제하면 행을 남기고 revoked_at 을 채운다(판정에서 빠진다). 다시 지정하면 같은 행을 되살린다.
 * 첫 전체 관리자만 admin:grant 스크립트로 만들고, 이후는 관리자 화면(초대 → 본인 수락)으로 한다.
 */
export const platformAdmins = pgTable(
  'platform_admins',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    grantedAt: createdAt(),
    role: text('role').notNull().default('admin'),
    duties: text('duties').array().notNull().default(sql`'{}'::text[]`),
    grantedBy: text('granted_by').references(() => user.id, { onDelete: 'set null' }),
    updatedAt: updatedAt(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedBy: text('revoked_by').references(() => user.id, { onDelete: 'set null' }),
  },
  (t) => [check('platform_admins_role_ck', sql`${t.role} in ('admin','operator')`)],
);

/** 관리자·운영자 초대(이메일 → 본인 수락, Google 연결 필수, 7일). 토큰은 해시만 둔다 */
export const platformInvitations = pgTable(
  'platform_invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    role: text('role').notNull(),
    duties: text('duties').array().notNull().default(sql`'{}'::text[]`),
    tokenHash: text('token_hash').notNull(),
    status: text('status').notNull().default('pending'),
    invitedBy: text('invited_by').references(() => user.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedBy: text('accepted_by').references(() => user.id, { onDelete: 'set null' }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('platform_invitations_token_uq').on(t.tokenHash),
    index('platform_invitations_email_idx').on(t.email, t.status),
    check('platform_invitations_role_ck', sql`${t.role} in ('admin','operator')`),
    check('platform_invitations_status_ck', sql`${t.status} in ('pending','accepted','revoked')`),
  ],
);

/**
 * 처리 업무 표시(IR 12-3). 대기 중인 신청·요청에 '확인 중(담당자)·보류(사유)·보완 요청 중(사유)'을 단다.
 * 대상 자체의 상태는 각 업무 표가 가지며, 실제 처리(승인·반려 등)가 끝나면 이 행을 지운다(이력은 audit_logs).
 * kind 는 packages/shared admin-work.ts 의 adminTaskKinds(= 감사 기록 target_type).
 */
export const adminTaskMarks = pgTable(
  'admin_task_marks',
  {
    kind: text('kind').notNull(),
    targetId: text('target_id').notNull(),
    state: text('state').notNull(),
    /** 확인 중인 사람(보류·보완 요청은 마지막으로 정한 사람) */
    assigneeUserId: text('assignee_user_id').references(() => user.id, { onDelete: 'set null' }),
    reason: text('reason'),
    /** 보완 요청을 받은 사업체(신청자 화면에 보인다) */
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.targetId] }),
    index('admin_task_marks_org_idx').on(t.orgId, t.state),
    check('admin_task_marks_state_ck', sql`${t.state} in ('in_review','on_hold','needs_changes')`),
  ],
);

/** 사업체: 매장·공급자·협동조합. 인증 라이브러리의 조직 기능과 별개인 단일 사업 원장. */
export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: orgKind('kind').notNull(),
    name: text('name').notNull(),
    status: orgStatus('status').notNull().default('pending'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    reviewedBy: text('reviewed_by').references(() => user.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    /** 해지(closed) 시각. 7일 뒤 저장 파일을 지운다 */
    closedAt: timestamp('closed_at', { withTimezone: true }),
    /** 계약 해지: 신청 시각·사유, 계약 종료일(이날까지 이용·자료 반환), 파일 파기 예정일 */
    terminationRequestedAt: timestamp('termination_requested_at', { withTimezone: true }),
    terminationRequestedBy: text('termination_requested_by'),
    terminationReason: text('termination_reason'),
    contractEndsOn: date('contract_ends_on'),
    dataPurgeOn: date('data_purge_on'),
    terminationRemindedAt: timestamp('termination_reminded_at', { withTimezone: true }),
    /** 해지 후 저장 파일을 지운 시각 */
    filesPurgedAt: timestamp('files_purged_at', { withTimezone: true }),
    /** 공급자: 이 수량 이하면 매장에 ‘재고 적음’으로 보인다(없으면 기본 10) */
    lowStockThreshold: integer('low_stock_threshold'),
    /** 공급자 발주 조건(안내용): 최소 주문 금액·안내 문구 */
    minOrderWon: integer('min_order_won'),
    orderNote: text('order_note'),
    /** 매장이 고른 이용 목적(첫 사용 안내를 목적별로). 비어 있으면 아직 고르지 않음 */
    storePurposes: text('store_purposes').array(),
    /** 사업체 정보(운영자 승인 검토·발주 배송지·매장 홈페이지). 개인사업자는 개인정보일 수 있다 */
    bizNo: text('biz_no'),
    ceoName: text('ceo_name'),
    phone: text('phone'),
    address: text('address'),
    businessHours: text('business_hours'),
    /**
     * 시험·심사용 사업체(앱 심사 환경 등). 켜져 있으면 이 사업체와 이 사업체가 만든 공용 자료
     * (공통 상품·공급 상품·공개 화면·찾기 목록)는 다른 시험·심사용 사업체에만 보인다.
     * 운영자만 켜고 끈다.
     */
    sandbox: boolean('sandbox').notNull().default(false),
    /**
     * 체험 매장(누구나 본인 계정으로 만든다, o4o-management #36). 값이 있으면 sandbox 도 켜져 있고,
     * 이 시각이 지나면 정리 작업이 사업체와 그 자료를 지운다. 실제 거래·발송·PC·파일 업로드는 서버에서 막는다.
     */
    trialExpiresAt: timestamp('trial_expires_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('organizations_kind_status_idx').on(t.kind, t.status)],
);

/** 사업체 구성원. 한 사람이 여러 사업체에 속할 수 있고, 사업체마다 역할이 하나다. */
export const memberships = pgTable(
  'memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: memberRole('role').notNull(),
    status: memberStatus('status').notNull(),
    approvedBy: text('approved_by').references(() => user.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('memberships_org_user_uq').on(t.orgId, t.userId),
    index('memberships_user_idx').on(t.userId),
  ],
);

/** 직원 초대. 토큰 원문은 저장하지 않고 해시만 저장한다. */
export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: memberRole('role').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    status: invitationStatus('status').notNull().default('pending'),
    invitedBy: text('invited_by')
      .notNull()
      .references(() => user.id),
    acceptedBy: text('accepted_by').references(() => user.id),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('invitations_org_idx').on(t.orgId),
    check('invitations_role_not_owner', sql`${t.role} <> 'owner'`),
  ],
);

/** 매장 ↔ 협동조합 참여. 한 매장이 여러 협동조합에 참여할 수 있다. */
export const cooperativeMemberships = pgTable(
  'cooperative_memberships',
  {
    cooperativeOrgId: uuid('cooperative_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeOrgId: uuid('store_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    status: coopMembershipStatus('status').notNull().default('applied'),
    /** 신청 답변(가입 사유 등)과 동의한 가입기준·운영 규칙 판 */
    applicationAnswer: text('application_answer'),
    agreedVersion: integer('agreed_version'),
    agreedAt: timestamp('agreed_at', { withTimezone: true }),
    decidedBy: text('decided_by').references(() => user.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.cooperativeOrgId, t.storeOrgId] }),
    index('coop_memberships_store_idx').on(t.storeOrgId),
  ],
);

/**
 * 공통 상품 DB. 매장 가격·재고 같은 경영자료는 여기에 두지 않는다 (IR 3장 제약).
 * 바코드는 검수된 상품 사이에서만 유일하다: 미검수 등록은 중복 후보로 남을 수 있다.
 */
export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    barcode: text('barcode'),
    brand: text('brand'),
    /** 분류·규격·과세 구분(shared productCategories·taxTypes). 공급자 엑셀이 빈 값만 채우고, 운영자가 고친다 */
    category: text('category'),
    spec: text('spec'),
    taxType: text('tax_type'),
    status: productStatus('status').notNull().default('unverified'),
    submittedByOrgId: uuid('submitted_by_org_id')
      .notNull()
      .references(() => organizations.id),
    submittedBy: text('submitted_by')
      .notNull()
      .references(() => user.id),
    reviewedBy: text('reviewed_by').references(() => user.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    /** 운영자가 승인한 상품 AI 자료 (요약·항목·근거). 승인 경로로만 바뀐다. */
    info: jsonb('info').$type<ProductInfo>(),
    infoUpdatedAt: timestamp('info_updated_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('products_verified_barcode_uq')
      .on(t.barcode)
      .where(sql`${t.status} = 'verified' and ${t.barcode} is not null`),
    index('products_barcode_idx').on(t.barcode),
    // 엑셀 상품명 대조(대소문자·공백 무시 정확 일치)
    index('products_name_key_idx').on(sql`regexp_replace(lower(${t.name}), '\\s+', '', 'g')`),
  ],
);

/** 매장 취급상품. 판매가는 매장 경영자료. */
export const storeListings = pgTable(
  'store_listings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storeOrgId: uuid('store_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    priceWon: integer('price_won'),
    /** 상품 영상 링크(허용된 영상 사이트 https) */
    videoUrl: text('video_url'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('store_listings_store_product_uq').on(t.storeOrgId, t.productId), index('store_listings_product_idx').on(t.productId)],
);

/**
 * 매장 발주. 초안은 매장 안에서만 보이고, 보내면 공급자가 처리한다.
 * 대금은 O4O 밖에서 주고받는다. requestId로 재전송을 하나로 처리한다.
 */
export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storeOrgId: uuid('store_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    supplierOrgId: uuid('supplier_org_id').references(() => organizations.id),
    requestId: uuid('request_id').notNull(),
    status: orderStatus('status').notNull().default('draft'),
    memo: text('memo'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    /** 보낼 때 고정한 공급가 합계(원) */
    totalWon: integer('total_won'),
    submittedBy: text('submitted_by').references(() => user.id),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    shippedAt: timestamp('shipped_at', { withTimezone: true }),
    carrier: text('carrier'),
    trackingNumber: text('tracking_number'),
    /** 보낼 때 매장 정보에서 고정한 배송지(상호·주소·전화). 공급자 출고용 */
    shipTo: jsonb('ship_to').$type<{ name: string; address: string | null; phone: string | null }>(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    /** 거절·취소 */
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: text('closed_by').references(() => user.id),
    closeReason: text('close_reason'),
    /** 조합 공급 조건으로 보낸 발주: 그 조합·제안과 보낼 때의 배송비 */
    cooperativeOrgId: uuid('cooperative_org_id').references(() => organizations.id),
    supplyProposalId: uuid('supply_proposal_id'),
    shippingFeeWon: integer('shipping_fee_won'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('orders_store_request_uq').on(t.storeOrgId, t.requestId),
    index('orders_supplier_status_idx').on(t.supplierOrgId, t.status, t.submittedAt),
    index('orders_store_created_idx').on(t.storeOrgId, t.createdAt),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    quantity: integer('quantity').notNull(),
    /** 보낼 때 고정한 공급가(원). 초안에서는 비어 있다 */
    unitPriceWon: integer('unit_price_won'),
    /** 접수 때 실제로 재고에서 뺀 수량(재고를 표시하지 않았으면 비어 있음). 접수 뒤 취소하면 이만큼만 되돌린다 */
    stockTaken: integer('stock_taken'),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.productId] }),
    check('order_items_quantity_positive', sql`${t.quantity} > 0`),
    index('order_items_product_idx').on(t.productId),
  ],
);

/** 감사로그. 누가 어느 사업체 범위에서 무엇을 바꿨는지 남긴다. 개인정보 원문은 넣지 않는다. */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    detail: jsonb('detail').$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_logs_org_created_idx').on(t.orgId, t.createdAt),
    // 처리 이력(대상별)·내가 처리한 일·감사 기록 조회
    index('audit_logs_target_idx').on(t.targetType, t.targetId, t.createdAt),
    index('audit_logs_actor_idx').on(t.actorUserId, t.createdAt),
    index('audit_logs_created_idx').on(t.createdAt),
  ],
);

/**
 * 사업체 알림. 받는 사람은 사업체 구성원(audience: all | managers=경영자·관리자).
 * 읽음은 사람마다 마지막으로 본 시각(notification_seen)으로 계산한다. 개인정보 원문은 넣지 않는다.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    audience: text('audience').notNull().default('all'),
    message: text('message').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    createdAt: createdAt(),
  },
  (t) => [
    index('notifications_org_created_idx').on(t.orgId, t.createdAt),
    check('notifications_audience_ck', sql`${t.audience} in ('all', 'managers')`),
  ],
);

export const notificationSeen = pgTable(
  'notification_seen',
  {
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId] })],
);

/**
 * 내 알림: 사업체 범위 밖에서 이 계정 본인에게 오는 알림(구성원 승인·해제·역할 변경, 포럼 개설 신청 결과).
 * 승인 대기·해제된 사람은 사업체 알림을 볼 수 없어 따로 둔다.
 */
export const userNotices = pgTable(
  'user_notices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    message: text('message').notNull(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'set null' }),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('user_notices_user_idx').on(t.userId, t.createdAt)],
);
