/**
 * 웹 화면 자동 시험용 서버: 빈 시험 DB 에 마이그레이션 → 실제 API + 빌드한 웹(apps/web/dist)을 한 출처로 낸다.
 * 외부 서비스(결제·메일·AI·파일 저장)는 끈다. 모든 값은 시험용 가짜 값이다.
 * 실행: playwright.config.ts 의 webServer 가 api 패키지의 tsx 로 띄운다.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../../api/src/app.js';
import { createDb } from '../../api/src/db/client.js';
import { runMigrations } from '../../api/src/db/migrate.js';
import { account, platformAdmins } from '../../api/src/db/schema/index.js';
import { loadEnv } from '../../api/src/env.js';
import { createMemoryStore } from '../../api/src/storage.js';
import { adminDuties } from '@o4o-retail/shared';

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
// 담당 업무 하나씩만 맡은 업무 운영자(묶음마다 한 명, A5 화면 권한 점검용). 가짜 이메일·비밀번호
const staffIds = [adminId];
for (const duty of adminDuties) {
  const op = { email: `e2e-op-${duty}@example.test`, password: 'e2e-operator-password-1', name: `시험 ${duty} 운영자` };
  const r = await app.inject({ method: 'POST', url: '/api/auth/sign-up/email', headers: { origin }, payload: op });
  if (r.statusCode !== 200) throw new Error(`operator sign-up failed ${r.body}`);
  const id = (JSON.parse(r.body) as { user: { id: string } }).user.id;
  await db.insert(platformAdmins).values({ userId: id, role: 'operator', duties: [duty] }).onConflictDoNothing();
  staffIds.push(id);
}
// 시험용 관리자·운영자는 만 14세 이상 확인을 마친 것으로 둔다(첫 동의 화면에 막히지 않게)
{
  const c = createDb(dbUrl);
  await c.pool.query('update auth_user set age_confirmed_at = now() where id = any($1)', [staffIds]);
  await c.pool.end();
}

/*
 * 서비스별 주소 공간(서브도메인) 시험용 두 번째 서버: 같은 DB, 대표 주소 http://retail.test:{port+1}.
 * 브라우저는 *.retail.test 를 127.0.0.1 로 보낸다(playwright.config.ts 의 spaces 프로젝트).
 * 관리자 Google 로그인은 시험용 확인 함수로 대신한다(ID 토큰 문자열 = 'e2e-google-admin').
 */
const spacesPort = port + 1;
const apex = `http://retail.test:${spacesPort}`;
const spacesEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: String(spacesPort),
  DATABASE_URL: dbUrl,
  BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
  BETTER_AUTH_URL: apex,
  WEB_ORIGINS: apex,
  PUBLIC_ORIGIN: `http://pub.retail.test:${spacesPort}`,
  SPACES_ENABLED: 'true',
  GOOGLE_CLIENT_ID: 'e2e-google-client-id',
  GOOGLE_CLIENT_SECRET: 'e2e-google-client-secret',
  WEB_DIST_DIR: env.WEB_DIST_DIR!,
});
const spaces = await buildApp(spacesEnv, {
  files: createMemoryStore(),
  gemini: null,
  voice: null,
  mailer: null,
  adminGoogle: {
    verifyIdToken: async (token) => token === 'e2e-google-admin',
    getUserInfo: async (t) =>
      t.idToken === 'e2e-google-admin'
        ? { user: { id: 'e2e-google-admin', email: ADMIN.email, name: ADMIN.name, emailVerified: true }, data: { sub: 'e2e-google-admin' } }
        : null,
  },
});
await spaces.app.listen({ port: spacesPort, host: '127.0.0.1' });
// 시험 운영자 계정에 Google 연결(가짜 계정 번호)
await db.insert(account).values({ id: randomUUID(), accountId: 'e2e-google-admin', providerId: 'google', userId: adminId, createdAt: new Date(), updatedAt: new Date() });
console.log(`e2e server ready ${origin}`);
