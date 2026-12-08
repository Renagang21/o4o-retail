/**
 * 웹 화면 자동 시험용 서버: 빈 시험 DB 에 마이그레이션 → 실제 API + 빌드한 웹(apps/web/dist)을 한 출처로 낸다.
 * 외부 서비스(결제·메일·AI·파일 저장)는 끈다. 모든 값은 시험용 가짜 값이다.
 * 실행: playwright.config.ts 의 webServer 가 api 패키지의 tsx 로 띄운다.
 */
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../../api/src/app.js';
import { createDb } from '../../api/src/db/client.js';
import { runMigrations } from '../../api/src/db/migrate.js';
import { platformAdmins } from '../../api/src/db/schema/index.js';
import { loadEnv } from '../../api/src/env.js';
import { createMemoryStore } from '../../api/src/storage.js';

const port = Number(process.env.E2E_PORT ?? 4173);
const origin = `http://127.0.0.1:${port}`;
const dbUrl = process.env.E2E_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
if (!dbUrl) throw new Error('E2E_DATABASE_URL 또는 TEST_DATABASE_URL 이 필요합니다(빈 시험 DB, 실행 때 비움).');

const reset = createDb(dbUrl);
await reset.pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
await reset.pool.end();
await runMigrations(dbUrl);

const env = loadEnv({
  NODE_ENV: 'test',
  PORT: String(port),
  DATABASE_URL: dbUrl,
  BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
  BETTER_AUTH_URL: origin,
  WEB_ORIGINS: origin,
  WEB_DIST_DIR: fileURLToPath(new URL('../dist', import.meta.url)),
});
const { app, db } = await buildApp(env, { files: createMemoryStore(), gemini: null, voice: null, mailer: null });
await app.listen({ port, host: '127.0.0.1' });

// 시험용 운영자 계정(가짜 이메일·비밀번호)
const ADMIN = { email: 'e2e-admin@example.test', password: 'e2e-admin-password-1', name: '시험 운영자' };
const res = await app.inject({ method: 'POST', url: '/api/auth/sign-up/email', headers: { origin }, payload: ADMIN });
if (res.statusCode !== 200) throw new Error(`admin sign-up failed ${res.body}`);
const adminId = (JSON.parse(res.body) as { user: { id: string } }).user.id;
await db.insert(platformAdmins).values({ userId: adminId }).onConflictDoNothing();
console.log(`e2e server ready ${origin}`);
