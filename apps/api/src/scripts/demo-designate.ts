import { createDb } from '../db/client.js';
import { designateDemo } from '../demo.js';

/**
 * 공용 체험(Demo) 계정·매장 지정·해제(demo.ts). 기본은 미리 보기(바꾸지 않음), --apply 를 붙여야 바꾼다.
 *   DATABASE_URL=... pnpm demo:designate --user a@example.com --org <orgId> [--off] [--apply]
 * 지정만으로는 아무것도 달라지지 않는다. 서버 DEMO_PROTECT=on 일 때 보호가 적용된다.
 * 공개 시범매장은 경영자·소비자 계정과 매장·공급자를 한 번에 지정한다(구성원이 모두 공용 계정이어야 지정된다).
 * 운영 DB 에서 실행하는 일(실제 전환)은 대표자 결정 뒤 병합·배포 세션이 한다.
 */
const args = process.argv.slice(2);
const values = (flag: string) => args.flatMap((a, i) => (a === flag && args[i + 1] ? [args[i + 1]!] : []));
const url = process.env.DATABASE_URL;
const userEmails = values('--user');
const orgIds = values('--org');
if (!url || (!userEmails.length && !orgIds.length)) {
  console.error('사용법: DATABASE_URL=... pnpm demo:designate --user <email> --org <orgId> [--off] [--apply]');
  process.exit(1);
}
const { db, pool } = createDb(url);
try {
  const apply = args.includes('--apply');
  const r = await designateDemo(db, { userEmails, orgIds, on: !args.includes('--off'), apply });
  console.log(JSON.stringify({ apply, users: r.users.map((u) => ({ id: u.id, demo: u.demo })), orgs: r.orgs.map((o) => ({ id: o.id, name: o.name, demo: o.demo })) }));
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
