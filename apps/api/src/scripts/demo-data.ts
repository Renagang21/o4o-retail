import { eq } from 'drizzle-orm';
import { createDb, type Db } from '../db/client.js';
import { organizations } from '../db/schema/index.js';
import { cleanupDemoAdded, demoBaseCounts, type DemoStore } from '../demo-data.js';

/*
 * 공용 Demo 추가 자료 정리 후보(o4o-management #36 12/24 2번). 예약 실행 없음, 보존기간 미정. 실제 전환은 심사 결과 뒤 별도 결정.
 *
 * 사용법(전환이 결정된 뒤 병합·배포 세션이 백업 뒤에 실행. 그 전에는 격리 시험 DB 에서만):
 *   DATABASE_URL=... tsx src/scripts/demo-data.ts --store <uuid> --base-until <ISO 시각>                    # 미리 보기(기본)
 *   DATABASE_URL=... tsx src/scripts/demo-data.ts --store <uuid> --base-until <ISO> --older-than-days 7     # 기간별 미리 보기
 *   ... --apply                                                                                          # 실제 정리(한 트랜잭션)
 *
 * 지우는 것: 기준 시각 뒤에 만든 상품 취급(과 그 상품 안내)·글·문의 대화방·발주 초안.
 * 남기는 것: 기준 시각까지의 기본 시연 자료, 보낸 발주, 다른 매장 자료, 계정.
 * 막는 것: Demo 로 지정하지 않은 매장(organizations.demo), 기준 시각 없음·미래.
 */

export function demoArgs(argv: string[], now = new Date()) {
  let store = '';
  let baseUntil: Date | null = null;
  let olderThanDays: number | null = null;
  let apply = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--store') store = argv[++i] ?? '';
    else if (argv[i] === '--base-until') baseUntil = new Date(argv[++i] ?? '');
    else if (argv[i] === '--older-than-days') olderThanDays = Number(argv[++i]);
    else if (argv[i] === '--apply') apply = true;
  }
  if (!/^[0-9a-f-]{36}$/i.test(store)) throw new Error('--store 에 Demo 매장 id(uuid)를 적으세요.');
  // 기준 시각이 없거나 미래면 기본 자료까지 지울 수 있으므로 거절한다
  if (!baseUntil || Number.isNaN(baseUntil.getTime()) || baseUntil.getTime() > now.getTime()) throw new Error('--base-until 에 기본 자료를 갖춘 시각(과거, ISO)을 적으세요.');
  if (olderThanDays !== null && !(Number.isInteger(olderThanDays) && olderThanDays >= 1)) throw new Error('--older-than-days 는 1 이상 정수입니다.');
  const olderThan = olderThanDays === null ? undefined : new Date(now.getTime() - olderThanDays * 86_400_000);
  return { demo: { storeOrgId: store, baseUntil } satisfies DemoStore, olderThan, apply };
}

export async function runDemoCleanup(db: Db, a: ReturnType<typeof demoArgs>) {
  const [org] = await db.select({ kind: organizations.kind, name: organizations.name, demo: organizations.demo }).from(organizations).where(eq(organizations.id, a.demo.storeOrgId));
  if (!org || org.kind !== 'store') throw new Error('그 id 의 매장이 없습니다.');
  // Demo 로 지정한 매장(demo:designate)만 정리한다. 다른 매장 자료를 잘못 지우지 않게
  if (!org.demo) throw new Error('Demo 로 지정한 매장이 아닙니다(demo:designate 로 먼저 지정).');
  const plan = await cleanupDemoAdded(db, a.demo, { olderThan: a.olderThan, apply: a.apply });
  // 매장 이름·건수만 출력한다(개인정보·비밀값 없음)
  return { mode: a.apply ? 'applied' : 'dry-run', store: org.name, removed: plan, base: await demoBaseCounts(db, a.demo) };
}

const isMain = process.argv[1] && /scripts\/demo-data\.(ts|js)$/.test(process.argv[1]);
if (isMain) {
  const url = process.env.DATABASE_URL;
  let a: ReturnType<typeof demoArgs>;
  try {
    if (!url) throw new Error('DATABASE_URL 이 필요합니다.');
    a = demoArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
  const { db, pool } = createDb(url!, { max: 2 });
  try {
    console.log(JSON.stringify(await runDemoCleanup(db, a), null, 2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
