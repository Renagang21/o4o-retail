import { supplyProposalStatusLabel, type SupplyProposalStatus, type TradeDocument } from '@o4o-retail/shared';
import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import type { DbOrTx } from '../db/client.js';
import {
  campaigns,
  contentItems,
  coopSupplyProposals,
  cooperativeMemberships,
  cooperativeNotices,
  fundingParticipants,
  fundings,
  organizations,
  payments,
  products,
  recruitmentApplications,
  recruitments,
  storeListings,
  supplierOffers,
  tradeDocuments,
} from '../db/schema/index.js';
import type { OrgScope } from '../http/context.js';
import { csvRows, kstText } from '../http/csv.js';

/*
 * 사업체 자료 CSV 만들기. 내려받기 경로(exports/routes.ts)와 자료 묶음 ZIP(exports/data-bundle.ts)이 같이 쓴다.
 * 업무 규칙이 없는 단순 조회만 여기 둔다. 업무 규칙이 있는 CSV(발주·판매 자료·협업체 발주 집계)는 각 모듈에 있다.
 */

export const dateRange = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() });

export async function offersCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({ name: products.name, barcode: products.barcode, brand: products.brand, code: supplierOffers.supplierCode, price: supplierOffers.supplyPriceWon, stock: supplierOffers.stock, active: supplierOffers.active })
    .from(supplierOffers)
    .innerJoin(products, eq(products.id, supplierOffers.productId))
    .where(eq(supplierOffers.supplierOrgId, scope.org.id))
    .orderBy(products.name)
    .limit(50_000);
  return csvRows(
    ['상품명', '바코드', '브랜드', '공급자 상품코드', '공급가', '재고', '판매'],
    rows.map((r) => [r.name, r.barcode, r.brand, r.code, r.price, r.stock, r.active ? '판매 중' : '중지']),
  );
}

/** 콘텐츠 본문(정제된 HTML)까지 담는다. 사진 파일은 고객센터 요청(4-3) */
export async function contentsCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({ title: contentItems.title, origin: contentItems.origin, status: contentItems.status, summary: contentItems.summary, body: contentItems.body, sourceOrgName: contentItems.sourceOrgName, createdAt: contentItems.createdAt })
    .from(contentItems)
    .where(eq(contentItems.orgId, scope.org.id))
    .orderBy(desc(contentItems.createdAt))
    .limit(10_000);
  return csvRows(
    ['제목', '종류', '상태', '요약', '본문(HTML)', '원본 사업체', '만든 시각'],
    rows.map((r) => [r.title, r.origin, r.status, r.summary, r.body, r.sourceOrgName, kstText(r.createdAt)]),
  );
}

export async function coopMembersCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({ name: organizations.name, status: cooperativeMemberships.status, createdAt: cooperativeMemberships.createdAt, decidedAt: cooperativeMemberships.decidedAt })
    .from(cooperativeMemberships)
    .innerJoin(organizations, eq(organizations.id, cooperativeMemberships.storeOrgId))
    .where(eq(cooperativeMemberships.cooperativeOrgId, scope.org.id))
    .orderBy(organizations.name)
    .limit(50_000);
  const label: Record<string, string> = { applied: '신청', approved: '참여', rejected: '거절', left: '탈퇴', removed: '제명' };
  return csvRows(
    ['매장', '상태', '신청 시각', '결정 시각'],
    rows.map((r) => [r.name, label[r.status] ?? r.status, kstText(r.createdAt), r.decidedAt ? kstText(r.decidedAt) : '']),
  );
}

export async function coopNoticesCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({
      title: cooperativeNotices.title,
      body: cooperativeNotices.body,
      createdAt: cooperativeNotices.createdAt,
      archivedAt: cooperativeNotices.archivedAt,
    })
    .from(cooperativeNotices)
    .where(eq(cooperativeNotices.cooperativeOrgId, scope.org.id))
    .orderBy(desc(cooperativeNotices.createdAt))
    .limit(10_000);
  return csvRows(
    ['제목', '내용', '보낸 시각', '보관 시각'],
    rows.map((r) => [r.title, r.body, kstText(r.createdAt), r.archivedAt ? kstText(r.archivedAt) : '']),
  );
}



export async function listingsCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({ name: products.name, barcode: products.barcode, brand: products.brand, status: products.status, priceWon: storeListings.priceWon, createdAt: storeListings.createdAt })
    .from(storeListings)
    .innerJoin(products, eq(products.id, storeListings.productId))
    .where(eq(storeListings.storeOrgId, scope.org.id))
    .orderBy(products.name)
    .limit(50_000);
  const statusText = { verified: '검수 완료', unverified: '검수 전', rejected: '반려' } as const;
  return csvRows(
    ['상품명', '바코드', '브랜드', '검수', '판매가', '등록 시각'],
    rows.map((r) => [r.name, r.barcode, r.brand, statusText[r.status], r.priceWon, kstText(r.createdAt)]),
  );
}

/** 확정된 거래기록을 품목 줄 단위로 */
export async function tradeLedgerCsv(db: DbOrTx, scope: OrgScope, q: z.infer<typeof dateRange>) {
  const docs = await db
    .select({ id: tradeDocuments.id, document: tradeDocuments.document, confirmedAt: tradeDocuments.confirmedAt })
    .from(tradeDocuments)
    .where(
      and(
        eq(tradeDocuments.orgId, scope.org.id),
        eq(tradeDocuments.state, 'confirmed'),
        q.from ? gte(tradeDocuments.issuedOn, q.from) : undefined,
        q.to ? lte(tradeDocuments.issuedOn, q.to) : undefined,
      ),
    )
    .orderBy(tradeDocuments.issuedOn, tradeDocuments.createdAt)
    .limit(5_000);
  const lines: unknown[][] = [];
  for (const d of docs) {
    const doc = d.document as TradeDocument;
    for (const r of doc.rows) {
      lines.push([d.id.slice(0, 8), doc.issuedOn, doc.sellerName, doc.documentNumber, r.productName, r.barcode, r.supplierProductCode, r.packageText, r.quantity, r.unit, r.unitPrice, r.amount, r.amountAdjustment === '0' ? '' : r.amountAdjustment, r.lotNumber, r.expiresOn, kstText(d.confirmedAt), doc.documentType === 'return' ? '반품' : '매입']);
    }
  }
  return csvRows(
    ['기록번호', '거래일', '거래처', '문서번호', '상품명', '바코드', '거래처 상품코드', '규격', '수량', '단위', '단가', '금액', '금액 조정', '제조번호', '유효기한', '확정 시각', '문서 종류'], // 문서 종류는 기존 열 순서를 지키려고 맨 끝에
    lines,
  );
}

const PAYMENT_STATUS: Record<string, string> = { pending: '처리 중', done: '결제 완료', failed: '실패', canceled: '전액 환불', partial_canceled: '일부 환불', subsidized: '지원사업 부담' };

/** 이용료 결제 내역(매장) */
export async function paymentsCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db
    .select({ orderId: payments.orderId, amountWon: payments.amountWon, refundedWon: payments.refundedWon, status: payments.status, periodStart: payments.periodStart, periodEnd: payments.periodEnd, approvedAt: payments.approvedAt, receiptUrl: payments.receiptUrl, createdAt: payments.createdAt })
    .from(payments)
    .where(eq(payments.orgId, scope.org.id))
    .orderBy(desc(payments.createdAt))
    .limit(10_000);
  return csvRows(
    ['주문번호', '금액', '환불 누계', '상태', '이용 시작', '이용 끝', '승인 시각', '영수증', '만든 시각'],
    rows.map((r) => [r.orderId, r.amountWon, r.refundedWon, PAYMENT_STATUS[r.status] ?? r.status, kstText(r.periodStart), kstText(r.periodEnd), r.approvedAt ? kstText(r.approvedAt) : '', r.receiptUrl, kstText(r.createdAt)]),
  );
}

/** 협업체 공급 조건 제안(공급자는 보낸 것, 협업체는 받은 것) */
export async function supplyProposalsCsv(db: DbOrTx, scope: OrgScope) {
  const mine = scope.org.kind === 'supplier' ? coopSupplyProposals.supplierOrgId : coopSupplyProposals.cooperativeOrgId;
  const other = scope.org.kind === 'supplier' ? coopSupplyProposals.cooperativeOrgId : coopSupplyProposals.supplierOrgId;
  const rows = await db
    .select({ p: coopSupplyProposals, otherName: organizations.name })
    .from(coopSupplyProposals)
    .innerJoin(organizations, eq(organizations.id, other))
    .where(eq(mine, scope.org.id))
    .orderBy(desc(coopSupplyProposals.createdAt))
    .limit(10_000);
  return csvRows(
    [scope.org.kind === 'supplier' ? '협업체' : '공급자', '구분', '상태', '이벤트 시작', '이벤트 끝', '최소 주문', '배송비', '무료 배송 기준', '메모', '결정 메모', '보낸 시각', '결정 시각', '종료 시각'],
    rows.map(({ p, otherName }) => [
      otherName,
      p.kind === 'event' ? '이벤트' : '상시',
      supplyProposalStatusLabel[p.status as SupplyProposalStatus] ?? p.status,
      p.eventStartsOn,
      p.eventEndsOn,
      p.minOrderWon,
      p.shippingFeeWon,
      p.freeShippingOverWon,
      p.note,
      p.decisionNote,
      kstText(p.createdAt),
      p.decidedAt ? kstText(p.decidedAt) : '',
      p.endedAt ? kstText(p.endedAt) : '',
    ]),
  );
}

const APPLICATION_STATUS: Record<string, string> = { pending: '대기', approved: '승인', rejected: '거절', cancelled: '취소', terminated: '종료' };

/** 판매 매장 모집과 신청(공급자: 연 모집과 받은 신청, 매장: 보낸 신청) */
export async function recruitmentsCsv(db: DbOrTx, scope: OrgScope) {
  const base = db
    .select({ r: recruitments, a: recruitmentApplications, productName: products.name, storeName: organizations.name })
    .from(recruitments)
    .innerJoin(products, eq(products.id, recruitments.productId))
    .leftJoin(recruitmentApplications, eq(recruitmentApplications.recruitmentId, recruitments.id))
    .leftJoin(organizations, eq(organizations.id, recruitmentApplications.storeOrgId));
  const rows = await base
    .where(scope.org.kind === 'supplier' ? eq(recruitments.supplierOrgId, scope.org.id) : eq(recruitmentApplications.storeOrgId, scope.org.id))
    .orderBy(desc(recruitments.createdAt))
    .limit(50_000);
  return csvRows(
    ['모집', '상품', '공급가', '모집 상태', '신청 매장', '신청 상태', '신청 내용', '결정 사유', '신청 시각', '결정 시각'],
    rows.map(({ r, a, productName, storeName }) => [
      r.title,
      productName,
      r.supplyPriceWon,
      r.status === 'recruiting' ? '모집 중' : '닫음',
      storeName,
      a ? (APPLICATION_STATUS[a.status] ?? a.status) : '',
      a?.message,
      a?.decisionReason,
      a ? kstText(a.createdAt) : '',
      a?.decidedAt ? kstText(a.decidedAt) : '',
    ]),
  );
}

/** 상품 런칭(공급자: 연 상품 런칭, 매장: 참여) */
export async function fundingsCsv(db: DbOrTx, scope: OrgScope) {
  if (scope.org.kind === 'supplier') {
    const rows = await db.select().from(fundings).where(eq(fundings.supplierOrgId, scope.org.id)).orderBy(desc(fundings.createdAt)).limit(10_000);
    return csvRows(
      ['제목', '상태', '목표 금액', '최소 참여금액', '최대 참여 매장', '시작일', '종료일', '공급 상품', '만든 시각'],
      rows.map((f) => [f.title, f.status, f.targetAmountWon, f.minPledgeWon, f.maxParticipants, f.startsOn, f.endsOn, f.rewardText, kstText(f.createdAt)]),
    );
  }
  const rows = await db
    .select({ p: fundingParticipants, title: fundings.title, supplierName: organizations.name })
    .from(fundingParticipants)
    .innerJoin(fundings, eq(fundings.id, fundingParticipants.fundingId))
    .innerJoin(organizations, eq(organizations.id, fundings.supplierOrgId))
    .where(eq(fundingParticipants.storeOrgId, scope.org.id))
    .orderBy(desc(fundingParticipants.createdAt))
    .limit(10_000);
  return csvRows(
    ['상품 런칭', '공급자', '참여금액', '동의 시각', '참여 시각', '철회 시각'],
    rows.map(({ p, title, supplierName }) => [title, supplierName, p.pledgeWon, kstText(p.agreedAt), kstText(p.createdAt), p.withdrawnAt ? kstText(p.withdrawnAt) : '']),
  );
}

/** 크리에이터 캠페인(공급자) */
export async function campaignsCsv(db: DbOrTx, scope: OrgScope) {
  const rows = await db.select().from(campaigns).where(eq(campaigns.supplierOrgId, scope.org.id)).orderBy(desc(campaigns.createdAt)).limit(10_000);
  return csvRows(
    ['제목', '상태', '유형', '결과물', '모집 인원', '보상', '조건', '연 시각', '모집 마감', '만든 시각'],
    rows.map((c) => [c.title, c.status, c.type, c.deliverable, c.headcount, c.rewardText, c.conditions, c.openedAt ? kstText(c.openedAt) : '', c.recruitEndsAt ? kstText(c.recruitEndsAt) : '', kstText(c.createdAt)]),
  );
}
