import { sql, type SQL } from 'drizzle-orm';
import type { Db, DbOrTx } from './db/client.js';

/*
 * 사업체 자료 최종 삭제의 공통 계산(IR 12-4, A4). 관리자 화면(modules/purge.ts)과 정리 스크립트
 * (scripts/cleanup-test-data.ts · scripts/review-seed.ts --cleanup)가 같은 함수를 쓴다.
 * - planCleanup/applyCleanup: 해지·파일 정리가 끝난 사업체(시험 사업체 정리와 해지 사업체 최종 삭제).
 * - planSandboxOrgs/deleteSandboxOrgs: 시험·심사용 사업체. 공유 발주·공유 상품(실제 운영 자료)·결제 기록·저장 파일이 있으면 막는다.
 * 둘 다 OAuth 연결 설정(oauth_client)과 계정·동의 증빙·감사 기록은 건드리지 않는다.
 */

export interface CleanupBlock {
  orgId: string;
  reason: 'NOT_FOUND' | 'NOT_CLOSED' | 'FILES_NOT_PURGED' | 'PAYMENTS_RETAINED' | 'SHARED_PRODUCTS';
  message: string;
}

export interface CleanupPlan {
  orgs: { id: string; name: string; kind: string; status: string }[];
  /** 지울 행 수(사업체를 가리키는 표별, 사업체 표 포함). CASCADE 로 함께 지워지는 2단계 행은 세지 않는다 */
  rows: Record<string, number>;
  /** 남기되 사업체 칸을 비우는 행 수 */
  detached: Record<string, number>;
  blocks: CleanupBlock[];
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** organizations 를 가리키는 외래키 칸과 삭제 규칙 */
async function orgReferences(db: Db) {
  const r = await db.execute<{ tbl: string; col: string; rule: string }>(sql`
    select c.conrelid::regclass::text as tbl, a.attname as col, c.confdeltype::text as rule
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'organizations'::regclass and array_length(c.conkey, 1) = 1
    order by 1, 2`);
  return r.rows;
}

export interface CleanupOptions {
  /** 지울 사업체가 제출한 검수 완료 공통 상품을 옮겨 둘 사업체(지우지 않는 active 사업체) */
  moveProductsTo?: string;
}

export async function planCleanup(db: Db, orgIds: string[], opts: CleanupOptions = {}): Promise<CleanupPlan> {
  const ids = [...new Set(orgIds)];
  for (const id of ids) if (!uuid.test(id)) throw new Error(`사업체 ID 형식이 아닙니다: ${id}`);
  const idList = sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const found = ids.length
    ? (
        await db.execute<{ id: string; name: string; kind: string; status: string; files_purged_at: Date | null; paid: number; verified: number }>(sql`
          select o.id, o.name, o.kind::text, o.status::text, o.files_purged_at,
            (select count(*)::int from payments p where p.org_id = o.id and p.status in ('done', 'partial_canceled', 'canceled')) as paid,
            (select count(*)::int from products p where p.submitted_by_org_id = o.id and p.status = 'verified') as verified
          from organizations o where o.id in (${idList})`)
      ).rows
    : [];
  const blocks: CleanupBlock[] = [];
  if (opts.moveProductsTo) {
    if (!uuid.test(opts.moveProductsTo) || ids.includes(opts.moveProductsTo)) throw new Error('--move-products-to 는 지우지 않는 사업체 ID 여야 합니다.');
    const [target] = (await db.execute<{ status: string }>(sql`select status::text from organizations where id = ${opts.moveProductsTo}::uuid`)).rows;
    if (target?.status !== 'active') throw new Error('--move-products-to 사업체가 없거나 이용 중이 아닙니다.');
  }
  for (const id of ids) {
    const o = found.find((f) => f.id === id);
    if (!o) blocks.push({ orgId: id, reason: 'NOT_FOUND', message: '없는 사업체입니다.' });
    else if (o.status !== 'closed') blocks.push({ orgId: id, reason: 'NOT_CLOSED', message: `${o.name}: 먼저 관리자 화면에서 해지하세요(지금 ${o.status}).` });
    else if (!o.files_purged_at) blocks.push({ orgId: id, reason: 'FILES_NOT_PURGED', message: `${o.name}: 해지 7일 뒤 파일 정리 작업이 끝난 뒤에 지웁니다.` });
    if (o && o.verified > 0 && !opts.moveProductsTo) {
      blocks.push({ orgId: id, reason: 'SHARED_PRODUCTS', message: `${o.name}: 이 사업체가 제출한 검수 완료 공통 상품 ${o.verified}건이 있습니다. 남길 사업체를 --move-products-to 로 정하세요.` });
    }
    if (o && o.paid > 0) blocks.push({ orgId: id, reason: 'PAYMENTS_RETAINED', message: `${o.name}: 결제·환불 기록 ${o.paid}건(법정 보존). 대표자 확인 전에는 지우지 않습니다.` });
  }

  const rows: Record<string, number> = { organizations: found.length };
  const detached: Record<string, number> = {};
  if (found.length) {
    for (const ref of await orgReferences(db)) {
      const [c] = (await db.execute<{ n: number }>(sql.raw(`select count(*)::int as n from ${ident(ref.tbl)} where ${ident(ref.col)} in (${ids.map((i) => `'${i}'`).join(', ')})`))).rows;
      const n = c?.n ?? 0;
      if (!n) continue;
      const key = `${ref.tbl}.${ref.col}`;
      if (ref.rule === 'c') rows[key] = n;
      else if (ref.rule === 'n') detached[key] = n;
      else if (ref.tbl === 'orders') rows[key] = n; // 지정 사업체가 낀 발주는 지운다
      else if (ref.tbl === 'products') detached[key] = n; // 검수 완료 공통 상품은 다른 사업체로 옮겨 남기고, 검수 전 상품은 지운다
      else rows[key] = n;
    }
  }
  return { orgs: found.map(({ id, name, kind, status }) => ({ id, name, kind, status })), rows, detached, blocks };
}

export async function applyCleanup(db: Db, orgIds: string[], confirm: number, opts: CleanupOptions = {}) {
  const plan = await planCleanup(db, orgIds, opts);
  if (plan.blocks.length) throw new Error(`지울 수 없는 사업체가 있습니다:\n${plan.blocks.map((b) => `- ${b.message}`).join('\n')}`);
  if (confirm !== plan.orgs.length) throw new Error(`--confirm 값(${confirm})이 지울 사업체 수(${plan.orgs.length})와 다릅니다.`);
  const ids = plan.orgs.map((o) => o.id);
  const idList = sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  await db.transaction(async (tx) => {
    await tx.execute(sql`delete from orders where store_org_id in (${idList}) or supplier_org_id in (${idList}) or cooperative_org_id in (${idList})`);
    if (opts.moveProductsTo) {
      await tx.execute(sql`update products set submitted_by_org_id = ${opts.moveProductsTo}::uuid where submitted_by_org_id in (${idList}) and status = 'verified'`);
    }
    await tx.execute(sql`delete from products where submitted_by_org_id in (${idList}) and status <> 'verified'`);
    await tx.execute(sql`delete from organizations where id in (${idList})`);
  });
  return plan;
}

export interface ReviewBlock {
  reason: 'PAYMENTS_RETAINED' | 'FILES_PRESENT' | 'SHARED_ORDERS' | 'SHARED_PRODUCTS';
  message: string;
}

const idList = (ids: string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
const countOf = async (db: DbOrTx, q: SQL) => Number((await db.execute<{ n: number }>(q)).rows[0]?.n ?? 0);

/** 시험·심사용 사업체 묶음을 지울 때의 영향(지울 행·남길 행·막는 사정). 아무것도 바꾸지 않는다 */
export async function planSandboxOrgs(db: Db, ids: string[]) {
  const blocks: ReviewBlock[] = [];
  let rows: Record<string, number> = {};
  let detached: Record<string, number> = {};
  let products = 0;
  if (ids.length) {
    // 사업체별 딸린 행 수는 기존 정리 스크립트의 계산을 그대로 쓴다(해지·파일 정리 막힘은 아래에서 따로 판단)
    const plan = await planCleanup(db, ids);
    rows = plan.rows;
    detached = plan.detached;
    const O = idList(ids);
    products = await countOf(db, sql`select count(*)::int as n from products where submitted_by_org_id in (${O})`);
    const paid = await countOf(db, sql`select count(*)::int as n from payments where org_id in (${O}) and status in ('done', 'partial_canceled', 'canceled')`);
    if (paid) blocks.push({ reason: 'PAYMENTS_RETAINED', message: `심사 사업체에 결제·환불 기록 ${paid}건이 있습니다(법정 보존). 대표자 확인 전에는 지우지 않습니다.` });
    const files =
      (await countOf(db, sql`select count(*)::int as n from content_assets where org_id in (${O})`)) +
      (await countOf(db, sql`select count(*)::int as n from trade_document_photos where org_id in (${O})`));
    if (files) blocks.push({ reason: 'FILES_PRESENT', message: `심사 사업체에 저장소 파일(이미지·사진) ${files}건이 있습니다. 관리자 화면 해지 → 파일 정리 뒤 db:cleanup 으로 지우세요.` });
    // 심사 사업체와 일반 사업체가 함께 낀 발주는 일반 사업체의 업무 기록이라 지우지 않는다
    const shared = await countOf(
      db,
      sql`select count(*)::int as n from orders
          where (store_org_id in (${O}) or supplier_org_id in (${O}) or cooperative_org_id in (${O}))
            and (store_org_id not in (${O}) or supplier_org_id not in (${O}) or (cooperative_org_id is not null and cooperative_org_id not in (${O})))`,
    );
    if (shared) blocks.push({ reason: 'SHARED_ORDERS', message: `심사 사업체와 일반 사업체가 함께 낀 발주 ${shared}건이 있습니다. 확인 전에는 지우지 않습니다.` });
    // 심사 상품을 일반 사업체가 쓰고 있으면(취급·발주·QR·콘텐츠 등) 상품을 지울 수 없다
    const P = sql`select id from products where submitted_by_org_id in (${O})`;
    const used = await countOf(
      db,
      sql`select (
          (select count(*) from store_listings x where x.product_id in (${P}) and x.store_org_id not in (${O}))
        + (select count(*) from supplier_offers x where x.product_id in (${P}) and x.supplier_org_id not in (${O}))
        + (select count(*) from recruitments x where x.product_id in (${P}) and x.supplier_org_id not in (${O}))
        + (select count(*) from campaigns x where x.product_id in (${P}) and x.supplier_org_id not in (${O}))
        + (select count(*) from fundings x where x.product_id in (${P}) and x.supplier_org_id not in (${O}))
        + (select count(*) from product_guides x where x.product_id in (${P}) and x.store_org_id not in (${O}))
        + (select count(*) from product_info_submissions x where x.product_id in (${P}) and x.org_id not in (${O}))
        + (select count(*) from qr_codes x where x.product_id in (${P}) and x.org_id not in (${O}))
        + (select count(*) from content_products x join content_items c on c.id = x.content_id where x.product_id in (${P}) and c.org_id not in (${O}))
        + (select count(*) from order_items x join orders o on o.id = x.order_id where x.product_id in (${P})
             and o.store_org_id not in (${O}) and o.supplier_org_id not in (${O}) and (o.cooperative_org_id is null or o.cooperative_org_id not in (${O})))
        )::int as n`,
    );
    if (used) blocks.push({ reason: 'SHARED_PRODUCTS', message: `심사 상품을 일반 사업체가 쓰는 기록 ${used}건이 있습니다(취급·발주·QR·콘텐츠 등). 확인 전에는 지우지 않습니다.` });
  }
  return { rows, detached, products, blocks };
}

/**
 * 시험·심사용 사업체 묶음 삭제(트랜잭션 안에서 부른다). 그 사업체끼리의 발주·그 사업체가 제출한 상품을 함께 지운다.
 * 막는 사정(planSandboxOrgs 의 blocks)은 부르기 전에 확인한다.
 */
export async function deleteSandboxOrgs(tx: DbOrTx, ids: string[]) {
  if (!ids.length) return;
  const O = idList(ids);
  await tx.execute(sql`delete from orders where store_org_id in (${O}) or supplier_org_id in (${O}) or cooperative_org_id in (${O})`);
  // 상품을 가리키는(지우기 막는) 심사 사업체 행을 먼저 지운다. 사업체를 지우면 어차피 함께 지워지는 행들이다
  await tx.execute(sql`delete from qr_codes where org_id in (${O})`);
  await tx.execute(sql`delete from content_items where org_id in (${O})`);
  await tx.execute(sql`delete from store_listings where store_org_id in (${O})`);
  await tx.execute(sql`delete from product_guides where store_org_id in (${O})`);
  await tx.execute(sql`delete from product_info_submissions where org_id in (${O})`);
  await tx.execute(sql`delete from recruitments where supplier_org_id in (${O})`);
  await tx.execute(sql`delete from campaigns where supplier_org_id in (${O})`);
  await tx.execute(sql`delete from fundings where supplier_org_id in (${O})`);
  await tx.execute(sql`delete from supplier_offers where supplier_org_id in (${O})`);
  await tx.execute(sql`delete from products where submitted_by_org_id in (${O})`);
  await tx.execute(sql`delete from organizations where id in (${O})`);
}
