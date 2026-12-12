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

export { applyCleanup, planCleanup, type CleanupBlock, type CleanupOptions, type CleanupPlan } from '../purge.js';
import { applyCleanup, planCleanup } from '../purge.js';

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
