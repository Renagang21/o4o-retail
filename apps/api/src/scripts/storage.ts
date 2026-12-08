import { createDb } from '../db/client.js';
import { loadEnv } from '../env.js';
import { createGcsStore } from '../storage.js';
import { runRetention } from '../retention.js';
import { census, migrate, orphans, purgeClosed, purgeReplacedPhotos, verify } from '../storage-tasks.js';

/*
 * 사용법 (운영 DB·버킷에서는 병합·배포 세션과 협의 후 실행):
 *   pnpm storage census
 *   pnpm storage migrate [--purge-db-bytes] [--limit 500]
 *   pnpm storage verify
 *   pnpm storage orphans [--delete]
 *   pnpm storage purge-closed [--dry-run]   해지 7일 지난 사업체 파일 + 바뀐 지 30일 지난 거래장 사진
 *                                           + 보존기간 정리(RETENTION_PURGE_ENABLED=true 일 때만 실제 삭제, 아니면 건수 보고)
 *   pnpm storage retention                  보존기간 정리만
 *   (버킷이 설정되지 않았으면 바뀐 사진 중 DB 에만 있는 것만 지운다. 매일 한 번 실행을 권장)
 * 결과는 JSON 으로 출력한다 (파일 내용·비밀값은 출력하지 않는다).
 */
const [cmd, ...args] = process.argv.slice(2);
const has = (f: string) => args.includes(f);
const limitArg = args.indexOf('--limit');
const limit = limitArg >= 0 ? Number(args[limitArg + 1]) : undefined;

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
try {
  const hasBuckets = !!(env.GCS_PRIVATE_BUCKET && env.GCS_PUBLIC_BUCKET);
  const retention = () => runRetention(db, { purge: env.RETENTION_PURGE_ENABLED === 'true' && !has('--dry-run') });
  if (cmd === 'retention') {
    console.log(JSON.stringify(await retention(), null, 2));
  } else if (cmd === 'census') {
    console.log(JSON.stringify(await census(db), null, 2));
  } else if (cmd === 'purge-closed' && !hasBuckets) {
    console.log(JSON.stringify({ closed: '버킷 미설정: 건너뜀', replacedPhotos: await purgeReplacedPhotos(db, null, { dryRun: has('--dry-run') }), retention: await retention() }, null, 2));
  } else {
    if (!env.GCS_PRIVATE_BUCKET || !env.GCS_PUBLIC_BUCKET) throw new Error('GCS_PRIVATE_BUCKET·GCS_PUBLIC_BUCKET 이 설정되지 않았습니다.');
    const files = createGcsStore({ private: env.GCS_PRIVATE_BUCKET, public: env.GCS_PUBLIC_BUCKET });
    const out =
      cmd === 'migrate'
        ? await migrate(db, files, { purgeDbBytes: has('--purge-db-bytes'), ...(limit ? { limit } : {}) })
        : cmd === 'verify'
          ? await verify(db, files)
          : cmd === 'orphans'
            ? await orphans(db, files, { delete: has('--delete') })
            : cmd === 'purge-closed'
              ? { closed: await purgeClosed(db, files, { dryRun: has('--dry-run') }), replacedPhotos: await purgeReplacedPhotos(db, files, { dryRun: has('--dry-run') }), retention: await retention() }
              : null;
    if (!out) throw new Error('알 수 없는 명령입니다. census | migrate | verify | orphans | purge-closed');
    console.log(JSON.stringify(out, null, 2));
  }
} finally {
  await pool.end();
}
