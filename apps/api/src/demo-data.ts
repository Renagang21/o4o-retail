import { and, eq, gt, inArray, lte, ne, sql, type AnyColumn } from 'drizzle-orm';
import type { Db, DbOrTx } from './db/client.js';
import { adminTaskMarks, contentItems, importRequests, orders, productGuides, products, storeListings, storeMessages } from './db/schema/index.js';
import { AppError } from './http/errors.js';
import { demoEnabled } from './demo.js';

/*
 * 공용 Demo 자료 보존(o4o-management #36 12/24 2번, 대표자 승인. 기본 OFF, 실제 전환은 심사 결과 뒤 별도 결정).
 * - 지정한 Demo 매장 하나의 자료를 '기본 시연 자료'와 '추가 합성 자료'로 나눈다. 기준 시각(baseUntil) 이전에 만든 것이 기본, 뒤가 추가다.
 *   DB 칸을 더하지 않는다. 기준 시각은 전환 때 기본 자료를 갖춘 직후로 정한다(설정값).
 * - 기본 자료는 Demo 이용자가 고치거나 지울 수 없다(상품 판매가·취급 해제, 글 고치기·상태·삭제, 문의 답변·이어 쓰기·처리 완료, 발주 고치기).
 *   추가 자료는 Demo 이용자끼리 함께 보고 고칠 수 있다(공용 계정이므로 다른 체험자의 사례도 보인다).
 * - 초기화·기간별 정리는 추가 자료만 지운다. 기본 자료·다른 매장·실제 회원 자료는 건드리지 않는다.
 *   보존기간은 정하지 않았다(인자로 받는다). 예약 실행은 없다. 미리보기가 기본이다.
 * - Demo 판정과 계정·발송·결제·PC 차단은 서버 보호 기능(개발 1, demo.ts·organizations.demo)이 맡는다.
 *   이 모듈은 보호 스위치(DEMO_PROTECT, demoEnabled)·사업체 demo 표시(scope.org.demo)·기준 시각(DEMO_BASE_UNTIL, 기본 없음)이 모두 있을 때만 막는다.
 *   업무 함수(웹·외부 AI 공통)가 고치기·지우기 전에 guardDemoBase 를 부른다.
 */

/** 프로세스 하나에 서비스 하나라 한 값으로 둔다. app.ts 가 시작할 때 정한다(비우면 꺼짐) */
const config: { baseUntil: Date | null } = { baseUntil: null };
export function configureDemoData(c: { baseUntil?: Date | null }) {
  config.baseUntil = c.baseUntil ?? null;
}

/** 이 사업체 범위가 보호 대상 Demo 매장이면 그 매장과 기준 시각. 아니면 null(아무것도 막지 않음) */
export function demoStoreOf(scope: { org: { id: string; kind?: string; demo?: boolean } }): DemoStore | null {
  if (!demoEnabled() || !config.baseUntil || scope.org.demo !== true || (scope.org.kind && scope.org.kind !== 'store')) return null;
  return { storeOrgId: scope.org.id, baseUntil: config.baseUntil };
}

/** 업무 함수에서 고치기·지우기 전에 부른다(Demo 매장이 아니거나 기준 시각이 없으면 조회하지 않음) */
export async function guardDemoBase(db: DbOrTx, scope: { org: { id: string; kind?: string; demo?: boolean } }, kind: DemoItemKind, id: string) {
  const demo = demoStoreOf(scope);
  if (demo) await assertDemoEditable(db, demo, kind, id);
}

/** 보호 대상 Demo 매장과 기준 시각. 서버 보호 기능의 판정 결과로 받는다 */
export interface DemoStore {
  storeOrgId: string;
  /** 이 시각까지 만든 자료가 기본 시연 자료 */
  baseUntil: Date;
}

/** guide: 상품 안내(id 는 상품 id). 그 상품을 기본 자료로 취급 중이면 기본 */
export type DemoItemKind = 'listing' | 'guide' | 'content' | 'message' | 'order';

/** 기본 자료를 고치거나 지우려 할 때의 거절. 서버 보호(demo.ts)와 같은 코드라 화면 안내가 하나다. 추가 자료로 체험하도록 안내한다 */
export const demoBaseProtected = () =>
  new AppError(403, 'DEMO_PROTECTED', '기본 시연 자료는 고치거나 지울 수 없습니다.', '새 상품·글·문의를 만들어 체험해 보세요. 새로 만든 자료는 정리 때 지워집니다.');

/** 항목의 만든 시각(그 Demo 매장 자료일 때만). 없으면 null */
async function createdAtOf(db: DbOrTx, demo: DemoStore, kind: DemoItemKind, id: string): Promise<Date | null> {
  const one = async (rows: { createdAt: Date }[]) => rows[0]?.createdAt ?? null;
  switch (kind) {
    case 'listing':
      return one(await db.select({ createdAt: storeListings.createdAt }).from(storeListings).where(and(eq(storeListings.id, id), eq(storeListings.storeOrgId, demo.storeOrgId))));
    case 'guide':
      return one(await db.select({ createdAt: storeListings.createdAt }).from(storeListings).where(and(eq(storeListings.productId, id), eq(storeListings.storeOrgId, demo.storeOrgId))));
    case 'content':
      return one(await db.select({ createdAt: contentItems.createdAt }).from(contentItems).where(and(eq(contentItems.id, id), eq(contentItems.orgId, demo.storeOrgId))));
    case 'message':
      return one(await db.select({ createdAt: storeMessages.createdAt }).from(storeMessages).where(and(eq(storeMessages.id, id), eq(storeMessages.orgId, demo.storeOrgId))));
    case 'order':
      return one(await db.select({ createdAt: orders.createdAt }).from(orders).where(and(eq(orders.id, id), eq(orders.storeOrgId, demo.storeOrgId))));
  }
}

/** 이 항목이 Demo 매장의 기본 시연 자료인지 */
export async function isDemoBase(db: DbOrTx, demo: DemoStore | null, kind: DemoItemKind, id: string) {
  if (!demo) return false;
  const at = await createdAtOf(db, demo, kind, id);
  return at !== null && at.getTime() <= demo.baseUntil.getTime();
}

/**
 * 고치기·지우기 전에 부른다. Demo 이용자가 기본 시연 자료를 건드리면 거절한다.
 * demo 가 null(Demo 아님·기능 꺼짐)이면 그대로 지나간다. 다른 매장 자료는 여기서 판단하지 않는다(기존 권한 확인이 막는다).
 */
export async function assertDemoEditable(db: DbOrTx, demo: DemoStore | null, kind: DemoItemKind, id: string) {
  if (await isDemoBase(db, demo, kind, id)) throw demoBaseProtected();
}

export interface DemoCleanupPlan {
  listings: number;
  guides: number;
  contents: number;
  messages: number;
  orders: number;
  /** 체험자가 등록 요청한 상품(검수 전·반려). 검수 대기열에서도 빠진다 */
  products: number;
  /** 가상 PC 체험 결과(#45 B안, import_requests 의 virtualPc 표시 행) */
  pcResults: number;
  /** 지우지 않고 남긴 것: 초안이 아닌 추가 발주(서버 차단이 맞다면 0), 다른 자료가 쓰고 있어 못 지운 등록 요청 상품 */
  kept: { sentOrders: number; products: number };
}

/**
 * 추가 합성 자료 정리(초기화·기간별). 기본은 미리보기(apply 없음)이며 건수만 돌려준다.
 * - olderThan 이 없으면 추가 자료 전부(초기화), 있으면 그보다 오래된 추가 자료만(기간별 정리. 보존기간은 부르는 쪽이 정한다).
 * - 상품 취급(추가분)과 그 상품 안내, 체험자가 등록 요청한 검수 전 상품, 가상 PC 체험 결과, 글(연결 상품·자료는 함께 지워짐), 문의 대화방(글 묶음 함께), 발주 초안.
 * - 기본 자료·보낸 발주·다른 매장 자료는 지우지 않는다.
 */
export async function cleanupDemoAdded(db: Db, demo: DemoStore, opts: { olderThan?: Date; apply?: boolean } = {}): Promise<DemoCleanupPlan> {
  const after = demo.baseUntil;
  const until = opts.olderThan;
  const window = (col: AnyColumn) => (until ? and(gt(col, after), lte(col, until)) : gt(col, after));

  return db.transaction(async (tx) => {
    const listingRows = await tx
      .select({ id: storeListings.id, productId: storeListings.productId })
      .from(storeListings)
      .where(and(eq(storeListings.storeOrgId, demo.storeOrgId), window(storeListings.createdAt)));
    const contentRows = await tx.select({ id: contentItems.id }).from(contentItems).where(and(eq(contentItems.orgId, demo.storeOrgId), window(contentItems.createdAt)));
    const messageRows = await tx.select({ id: storeMessages.id }).from(storeMessages).where(and(eq(storeMessages.orgId, demo.storeOrgId), window(storeMessages.createdAt)));
    const orderRows = await tx
      .select({ id: orders.id, status: orders.status })
      .from(orders)
      .where(and(eq(orders.storeOrgId, demo.storeOrgId), window(orders.createdAt)));
    const drafts = orderRows.filter((o) => o.status === 'draft').map((o) => o.id);
    // 체험자가 등록 요청한 상품(운영자가 검수 완료한 것은 공통 상품이 되었으므로 남긴다)
    const pcRows = await tx
      .select({ id: importRequests.id })
      .from(importRequests)
      .where(and(eq(importRequests.orgId, demo.storeOrgId), sql`${importRequests.result}->>'virtualPc' = 'true'`, window(importRequests.createdAt)));
    const productRows = await tx
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.submittedByOrgId, demo.storeOrgId), ne(products.status, 'verified'), window(products.createdAt)));
    // 기본 자료로 취급 중인 상품의 안내는 남긴다(추가 취급분 상품의 안내만)
    const addedProducts = listingRows.map((l) => l.productId);
    const guideRows = addedProducts.length
      ? await tx
          .select({ productId: productGuides.productId })
          .from(productGuides)
          .where(and(eq(productGuides.storeOrgId, demo.storeOrgId), inArray(productGuides.productId, addedProducts)))
      : [];

    const plan: DemoCleanupPlan = {
      listings: listingRows.length,
      guides: guideRows.length,
      contents: contentRows.length,
      messages: messageRows.length,
      orders: drafts.length,
      products: productRows.length,
      pcResults: pcRows.length,
      kept: { sentOrders: orderRows.length - drafts.length, products: 0 },
    };
    if (!opts.apply) return plan;

    if (addedProducts.length) await tx.delete(productGuides).where(and(eq(productGuides.storeOrgId, demo.storeOrgId), inArray(productGuides.productId, addedProducts)));
    if (listingRows.length) await tx.delete(storeListings).where(inArray(storeListings.id, listingRows.map((l) => l.id)));
    if (contentRows.length) await tx.delete(contentItems).where(inArray(contentItems.id, contentRows.map((c) => c.id)));
    if (messageRows.length) await tx.delete(storeMessages).where(inArray(storeMessages.id, messageRows.map((m) => m.id)));
    if (pcRows.length) await tx.delete(importRequests).where(inArray(importRequests.id, pcRows.map((r) => r.id)));
    if (drafts.length) await tx.delete(orders).where(and(inArray(orders.id, drafts), eq(orders.status, 'draft')));
    // 등록 요청 상품: 다른 자료(보낸 발주·다른 사업체 등)가 아직 쓰면 지우지 않고 남긴다(외래키 위반은 그 상품만 되돌림)
    for (const { id } of productRows) {
      try {
        await tx.transaction(async (sp) => {
          await sp.delete(adminTaskMarks).where(and(eq(adminTaskMarks.kind, 'product'), eq(adminTaskMarks.targetId, id)));
          await sp.delete(products).where(and(eq(products.id, id), ne(products.status, 'verified')));
        });
      } catch {
        plan.products--;
        plan.kept.products++;
      }
    }
    return plan;
  });
}

/** 기본 자료 건수(정리 뒤에도 그대로인지 확인용) */
export async function demoBaseCounts(db: Db, demo: DemoStore) {
  const n = async (q: Promise<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);
  const until = demo.baseUntil;
  return {
    listings: await n(db.select({ n: sql<number>`count(*)::int` }).from(storeListings).where(and(eq(storeListings.storeOrgId, demo.storeOrgId), lte(storeListings.createdAt, until)))),
    contents: await n(db.select({ n: sql<number>`count(*)::int` }).from(contentItems).where(and(eq(contentItems.orgId, demo.storeOrgId), lte(contentItems.createdAt, until)))),
    messages: await n(db.select({ n: sql<number>`count(*)::int` }).from(storeMessages).where(and(eq(storeMessages.orgId, demo.storeOrgId), lte(storeMessages.createdAt, until)))),
    orders: await n(db.select({ n: sql<number>`count(*)::int` }).from(orders).where(and(eq(orders.storeOrgId, demo.storeOrgId), lte(orders.createdAt, until)))),
  };
}
