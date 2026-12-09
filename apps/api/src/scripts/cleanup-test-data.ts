import { sql } from 'drizzle-orm';
import { createDb, type Db } from '../db/client.js';

/*
 * 시험 사업체 정리 (docs/operations/DB-CLEANUP-PLAN-V1.md).
 *
 * 사용법(병합·배포 세션이 백업 뒤에 실행):
 *   DATABASE_URL=... pnpm db:cleanup --org <uuid> [--org <uuid> ...]            # 미리 보기(기본, 아무것도 지우지 않음)
 *   DATABASE_URL=... pnpm db:cleanup --org <uuid> ... --apply --confirm <사업체 수>  # 실제 삭제(한 트랜잭션)
 *
 * 지우는 것: 지정한 사업체와 그 사업체에 딸린 업무 자료(외래키 CASCADE), 지정 사업체가 낀 발주.
 * 남기는 것: 운영자·계정·로그인 연결(회원은 탈퇴 처리로 익명화), 약관·동의 증빙, 사업자 정보, 운영 설정, 요금표,
 *           검수 완료 공통 상품(--move-products-to 사업체로 옮긴다), 감사 기록(사업체 칸만 비워짐), 결제 기록.
 * 막는 것: 해지·파일 정리가 끝나지 않은 사업체(먼저 관리자 화면에서 해지 → 7일 뒤 파일 정리),
 *          완료·취소된 결제가 있는 사업체(거래 기록 법정 보존 — 대표자 확인 없이 지우지 않는다).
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

function args(argv: string[]) {
  const orgs: string[] = [];
  let apply = false;
  let confirm = -1;
  let moveProductsTo: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--org') orgs.push(argv[++i] ?? '');
    else if (argv[i] === '--apply') apply = true;
    else if (argv[i] === '--confirm') confirm = Number(argv[++i]);
    else if (argv[i] === '--move-products-to') moveProductsTo = argv[++i];
  }
  return { orgs, apply, confirm, opts: { moveProductsTo } };
}

const isMain = process.argv[1] && /cleanup-test-data\.(ts|js)$/.test(process.argv[1]);
if (isMain) {
  const { orgs, apply, confirm, opts } = args(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!url || !orgs.length) {
    console.error('사용법: DATABASE_URL=... pnpm db:cleanup --org <uuid> [...] [--move-products-to <uuid>] [--apply --confirm <사업체 수>]');
    process.exit(1);
  }
  const { db, pool } = createDb(url, { max: 2 });
  try {
    const plan = apply ? await applyCleanup(db, orgs, confirm, opts) : await planCleanup(db, orgs, opts);
    // 사업체 이름·건수만 출력한다(개인정보·비밀값 없음)
    console.log(JSON.stringify({ mode: apply ? 'applied' : 'dry-run', ...plan }, null, 2));
    if (!apply && plan.blocks.length) process.exitCode = 2;
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
