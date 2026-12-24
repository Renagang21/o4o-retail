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
import { ensureVerifiedEmailUser } from '../../api/src/account.js';
import { sendStoreMessage, type SendStoreMessage } from '../../api/src/modules/store-messages.js';
import { account, platformAdmins } from '../../api/src/db/schema/index.js';
import type { Mailer, MailMessage } from '../../api/src/mail/mailer.js';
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
  // 체험 매장 화면 시험(trial-store.spec). 운영 기본값은 꺼짐
  TRIAL_STORE: 'on',
});
// 메일은 밖으로 보내지 않고 메모리에만 둔다(가입 인증 메일 링크를 시험에서 꺼내 쓴다)
const sent: MailMessage[] = [];
const mailer: Mailer = { async send(m) { sent.push(m); } };
const { app, db } = await buildApp(env, { files: createMemoryStore(), gemini: null, voice: null, mailer });
/*
 * 시험 서버에만 있는 주소(앱에는 없다):
 * - /__e2e/mail-link?to= : 그 주소로 보낸 마지막 메일의 링크
 * - /__e2e/users : 인증을 마친 시험 계정 만들기(가입 화면 자체를 보는 시험이 아닌 곳에서 쓴다)
 * - /__e2e/visit-reservation : 이미 받아 둔 방문 구매 예약 만들기(새 예약은 화면·API 에서 받지 않으므로, 기존 예약 처리 화면 시험용)
 */
app.get('/__e2e/mail-link', async (req) => {
  const to = String((req.query as { to?: string }).to ?? '');
  const m = [...sent].reverse().find((x) => x.to === to);
  return { link: m?.text.match(/https?:\/\/\S+/)?.[0] ?? null };
});
app.post('/__e2e/users', async (req) => {
  const b = req.body as { email: string; password: string; name: string };
  return ensureVerifiedEmailUser(db, b);
});
app.post('/__e2e/visit-reservation', async (req) => {
  const b = req.body as { userId: string } & SendStoreMessage;
  return sendStoreMessage(db, b.userId, { storeSlug: b.storeSlug, kind: 'visit_purchase', items: b.items, visitDate: b.visitDate });
});
await app.listen({ port, host: '127.0.0.1' });

// 시험용 운영자 계정(가짜 이메일·비밀번호)
const ADMIN = { email: 'e2e-admin@example.test', password: 'e2e-admin-password-1', name: '시험 운영자' };
const adminId = (await ensureVerifiedEmailUser(db, ADMIN)).userId;
await db.insert(platformAdmins).values({ userId: adminId }).onConflictDoNothing();
// 담당 업무 하나씩만 맡은 업무 운영자(묶음마다 한 명, A5 화면 권한 점검용). 가짜 이메일·비밀번호
const staffIds = [adminId];
for (const duty of adminDuties) {
  const op = { email: `e2e-op-${duty}@example.test`, password: 'e2e-operator-password-1', name: `시험 ${duty} 운영자` };
  const id = (await ensureVerifiedEmailUser(db, op)).userId;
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
const e2eAdminGoogle = {
  verifyIdToken: async (token: string) => token === 'e2e-google-admin',
  getUserInfo: async (t: { idToken?: string }) =>
    t.idToken === 'e2e-google-admin'
      ? { user: { id: 'e2e-google-admin', email: ADMIN.email, name: ADMIN.name, emailVerified: true }, data: { sub: 'e2e-google-admin' } }
      : null,
};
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
  mailer,
  adminGoogle: e2eAdminGoogle,
});
await spaces.app.listen({ port: spacesPort, host: '127.0.0.1' });
/*
 * 관리자만 하위 주소로 두는 체계(retailtok, SPACES_ENABLED=admin) 시험용 세 번째 서버: 대표 주소 http://rt.test:{port+2}.
 * 업무 화면·공개 페이지는 대표 주소, 운영 관리만 admin.rt.test.
 */
const rtPort = port + 2;
const rtApex = `http://rt.test:${rtPort}`;
const rt = await buildApp(
  loadEnv({
    NODE_ENV: 'test',
    PORT: String(rtPort),
    DATABASE_URL: dbUrl,
    BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: rtApex,
    WEB_ORIGINS: rtApex,
    APP_SERVICE: 'retailtok',
    SPACES_ENABLED: 'admin',
    GOOGLE_CLIENT_ID: 'e2e-google-client-id',
    GOOGLE_CLIENT_SECRET: 'e2e-google-client-secret',
    WEB_DIST_DIR: env.WEB_DIST_DIR!,
  }),
  { files: createMemoryStore(), gemini: null, voice: null, mailer, adminGoogle: e2eAdminGoogle },
);
await rt.app.listen({ port: rtPort, host: '127.0.0.1' });
/*
 * retailtok 의 하위 주소 체계(SPACES_ENABLED=true, 상품 런칭·캠페인은 끔) 시험용 네 번째 서버: 대표 주소 http://rt.test:{port+3}.
 * O4O Retail 과 같은 store.·supplier.·coop.·community.·pub.·admin., launch.·campaign. 은 없다(대표자 결정 2026-12-17).
 */
const rtsPort = port + 3;
const rtsApex = `http://rt.test:${rtsPort}`;
const rts = await buildApp(
  loadEnv({
    NODE_ENV: 'test',
    PORT: String(rtsPort),
    DATABASE_URL: dbUrl,
    BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: rtsApex,
    WEB_ORIGINS: rtsApex,
    PUBLIC_ORIGIN: `http://pub.rt.test:${rtsPort}`,
    APP_SERVICE: 'retailtok',
    SPACES_ENABLED: 'true',
    SPACES_OFF: 'funding campaign',
    GOOGLE_CLIENT_ID: 'e2e-google-client-id',
    GOOGLE_CLIENT_SECRET: 'e2e-google-client-secret',
    WEB_DIST_DIR: env.WEB_DIST_DIR!,
  }),
  { files: createMemoryStore(), gemini: null, voice: null, mailer, adminGoogle: e2eAdminGoogle },
);
await rts.app.listen({ port: rtsPort, host: '127.0.0.1' });
// 시험 운영자 계정에 Google 연결(가짜 계정 번호)
await db.insert(account).values({ id: randomUUID(), accountId: 'e2e-google-admin', providerId: 'google', userId: adminId, createdAt: new Date(), updatedAt: new Date() });
console.log(`e2e server ready ${origin}`);
