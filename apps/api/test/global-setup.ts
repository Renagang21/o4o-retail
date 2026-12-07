import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { runMigrations } from '../src/db/migrate.js';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://retail:retail@localhost:5432/retail_test';

/** 빈 DB에 전체 마이그레이션을 적용한다 (ADR-0002 2.4: 빈 DB 마이그레이션 검증). */
export default async function setup() {
  // 시험 파일들이 한 DB(JWKS 포함)를 함께 쓰므로 실행마다 하나의 무작위 비밀값을 공유한다.
  process.env.TEST_AUTH_SECRET ??= randomBytes(32).toString('hex');
  const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  await client.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
  await client.end();
  await runMigrations(TEST_DATABASE_URL);
}
