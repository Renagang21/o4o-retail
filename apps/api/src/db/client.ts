import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.js';

/**
 * Cloud SQL 은 Cloud Run 의 유닉스 소켓으로 붙는다:
 *   postgres://사용자:비밀번호@/DB이름?host=/cloudsql/프로젝트:지역:인스턴스
 */
export function createDb(databaseUrl: string, opts: { max?: number } = {}) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: opts.max ?? 10, idleTimeoutMillis: 30_000 });
  const db = drizzle(pool, { schema });
  return { db, pool };
}

export type Db = ReturnType<typeof createDb>['db'];
/** 트랜잭션 안에서도 같은 업무 함수를 쓰기 위한 타입 */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbOrTx = Db | Tx;
