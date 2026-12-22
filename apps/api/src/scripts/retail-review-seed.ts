import { RETAIL_REVIEW, runReviewDemoCli } from './muse-seed.js';

/*
 * O4O Retail 심사 시험 자료 (O4O Retail 서비스 전용, #45 12/22 결정). Muse 시드(muse-seed.ts)와 같은 생성·정리 로직을 [Retail 심사] 이름으로 쓴다.
 * 사용법(로컬 격리 DB 또는, 대표자 승인 뒤 병합·배포 세션이 O4O Retail DB 백업 뒤 실행):
 *   RETAIL_REVIEW_SEED_PASSWORD=... node dist/scripts/retail-review-seed.js --service o4o-retail --owner <이메일> --consumer <이메일> [--apply]
 *   node dist/scripts/retail-review-seed.js --service o4o-retail --check
 *   node dist/scripts/retail-review-seed.js --service o4o-retail --cleanup --owner <이메일> --consumer <이메일> [--apply]
 * APP_SERVICE 가 o4o-retail 이 아니면 멈춘다. 출력은 ID·건수뿐이다.
 */
runReviewDemoCli(RETAIL_REVIEW, process.argv.slice(2)).catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
