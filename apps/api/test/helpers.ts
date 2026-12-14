import { ORG_HEADER } from '@o4o-retail/shared';
import { randomBytes, randomUUID } from 'node:crypto';
import { buildApp } from '../src/app.js';
import type { TossClient } from '../src/billing/toss.js';
import { ensureVerifiedEmailUser } from '../src/account.js';
import { platformAdmins } from '../src/db/schema/index.js';
import { loadEnv } from '../src/env.js';
import type { FileStore } from '../src/storage.js';
import type { GeminiClient } from '../src/ai/gemini.js';
import type { VoiceClient } from '../src/ai/voice.js';
import type { Mailer } from '../src/mail/mailer.js';

export async function createTestApp(
  opts: { toss?: TossClient; now?: () => Date; files?: FileStore | null; gemini?: GeminiClient | null; voice?: VoiceClient | null; mailer?: Mailer | null; kakao?: import('../src/ops-kakao.js').KakaoGateway | null; env?: Record<string, string>; adminGoogle?: import('../src/admin-auth.js').GoogleOverride } = {},
) {
  const { env: extraEnv, ...appOpts } = opts;
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://retail:retail@localhost:5432/retail_test',
    // 테스트 실행마다 새로 만드는 값. 저장소에 비밀값을 두지 않는다.
    BETTER_AUTH_SECRET: process.env.TEST_AUTH_SECRET ?? randomBytes(32).toString('hex'),
    BETTER_AUTH_URL: 'http://localhost:3000',
    WEB_ORIGINS: 'http://localhost:5173',
    ...(opts.toss
      ? { TOSS_SECRET_KEY: 'fake-secret-for-tests', TOSS_CLIENT_KEY: 'fake-client-key', BILLING_ENCRYPTION_KEY: randomBytes(32).toString('hex') }
      : {}),
    ...extraEnv,
  });
  const built = await buildApp(env, { logger: !!process.env.TEST_LOG, ...appOpts });
  await built.app.ready();
  return built;
}

type App = Awaited<ReturnType<typeof createTestApp>>;

export interface Client {
  userId: string;
  email: string;
  /** 세션 쿠키 (OAuth 동의 흐름 시험용) */
  cookies: string;
  request: (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    opts?: { body?: unknown; org?: string },
  ) => Promise<{ status: number; body: any }>;
}

/**
 * 이메일 인증을 마친 회원(시험용 계정 만들기와 같은 경로)으로 로그인한 클라이언트.
 * 메일 인증을 거치는 실제 가입 흐름은 mail.test.ts 가 시험한다.
 */
export async function signUp(t: App, label: string): Promise<Client> {
  const email = `${label}-${randomUUID().slice(0, 8)}@example.test`;
  const { userId } = await ensureVerifiedEmailUser(t.db, { email, password: 'correct-horse-battery', name: label });
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: { origin: 'http://localhost:5173' },
    payload: { email, password: 'correct-horse-battery' },
  });
  if (res.statusCode !== 200) throw new Error(`sign-in failed ${res.statusCode} ${res.body}`);
  const setCookie = res.headers['set-cookie'];
  const cookies = (Array.isArray(setCookie) ? setCookie : [setCookie ?? '']).map((c) => c.split(';')[0]).join('; ');
  return {
    userId,
    email,
    cookies,
    async request(method, url, opts = {}) {
      const r = await t.app.inject({
        method,
        url,
        headers: { cookie: cookies, ...(opts.org ? { [ORG_HEADER]: opts.org } : {}) },
        ...(opts.body !== undefined ? { payload: opts.body as object } : {}),
      });
      return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
    },
  };
}

export async function makeAdmin(t: App, c: Client) {
  await t.db.insert(platformAdmins).values({ userId: c.userId }).onConflictDoNothing();
}

/** 사업체 신청 → 운영자 승인까지 마친 사업체 ID */
export async function activeOrg(admin: Client, owner: Client, kind: 'store' | 'supplier' | 'cooperative', name: string) {
  const created = await owner.request('POST', '/api/organizations', { body: { kind, name } });
  if (created.status !== 201) throw new Error(`org create failed ${JSON.stringify(created.body)}`);
  const approved = await admin.request('POST', `/api/admin/organizations/${created.body.id}/approve`);
  if (approved.status !== 200) throw new Error(`org approve failed ${JSON.stringify(approved.body)}`);
  return created.body.id as string;
}
