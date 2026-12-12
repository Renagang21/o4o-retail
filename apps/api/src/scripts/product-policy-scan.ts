import { createDb } from '../db/client.js';
import { scanExcludedProducts } from '../product-scan.js';

/*
 * 플랫폼 취급 제외 상품(담배·니코틴·의약품) 기존 자료 조사 — 읽기 전용(대표자 결정 2026-12-12).
 *   DATABASE_URL=... pnpm products:policy-scan
 * 걸린 상품의 ID·이름(60자)·규칙·딸린 취급상품/공급 상품/발주 초안 수를 JSON 으로 출력한다. 아무것도 고치지 않는다.
 * 운영 DB 실행은 병합·배포 세션이 하고, 결과는 대표자에게 따로 보고한다(정리 여부는 대표자 결정).
 *   --summary: 상품 이름 없이 건수·규칙별 수·상품 ID 만(공개 저장소의 GitHub Actions 로그로 볼 때, review-env 의 policy-scan 모드)
 */
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL 이 필요합니다.');
  process.exit(1);
}
const { db, pool } = createDb(url, { max: 2 });
try {
  const out = await scanExcludedProducts(db);
  if (process.argv.includes('--summary')) {
    const { items, ...head } = out;
    console.log(JSON.stringify({ ...head, items: items.map(({ name: _name, ...rest }) => rest) }, null, 2));
  } else {
    console.log(JSON.stringify(out, null, 2));
  }
} finally {
  await pool.end();
}
