import { createDb } from '../db/client.js';
import { bootstrapAdmin } from '../modules/staff.js';

/**
 * 사용법: pnpm admin:grant <email>  — 첫 전체 관리자만 만든다(부트스트랩).
 * 이미 전체 관리자가 있으면 거절한다. 그 뒤의 지정·해제는 관리자 화면(초대 → 본인 수락)에서 하고 감사 기록이 남는다.
 */
const email = process.argv[2]?.toLowerCase();
const url = process.env.DATABASE_URL;
if (!email || !url) {
  console.error('사용법: DATABASE_URL=... pnpm admin:grant <email>');
  process.exit(1);
}
const { db, pool } = createDb(url);
try {
  await bootstrapAdmin(db, email);
  console.log('platform admin granted (bootstrap)');
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
