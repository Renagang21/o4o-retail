import { eq } from 'drizzle-orm';
import { createDb } from '../db/client.js';
import { platformAdmins, user } from '../db/schema/index.js';

/** 사용법: pnpm admin:grant <email>  — 이미 가입한 계정에 플랫폼 운영자 권한을 준다. */
const email = process.argv[2]?.toLowerCase();
const url = process.env.DATABASE_URL;
if (!email || !url) {
  console.error('사용법: DATABASE_URL=... pnpm admin:grant <email>');
  process.exit(1);
}
const { db, pool } = createDb(url);
try {
  const found = await db.query.user.findFirst({ where: eq(user.email, email) });
  if (!found) throw new Error('가입된 계정이 없습니다. 먼저 회원가입하세요.');
  await db.insert(platformAdmins).values({ userId: found.id }).onConflictDoNothing();
  console.log('platform admin granted');
} finally {
  await pool.end();
}
