import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { Db } from './db/client.js';
import * as schema from './db/schema/index.js';
import type { Env } from './env.js';

/**
 * Better Auth 설정 (ADR-0001 확정).
 * 사업체·역할은 Better Auth organization 플러그인을 쓰지 않고 business.ts 원장으로 관리한다 (ARCH 2.2).
 * OAuth/MCP Provider는 외부 AI 연결 작업에서 추가한다.
 */
export function createAuth(db: Db, env: Env) {
  return betterAuth({
    appName: 'O4O Retail',
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: '/api/auth',
    trustedOrigins: env.WEB_ORIGINS.split(',').map((s) => s.trim()),
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      // 메일 발송 수단이 정해지기 전까지 인증 메일을 요구하지 않는다.
      requireEmailVerification: false,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    telemetry: { enabled: false },
    advanced: {
      database: { generateId: () => crypto.randomUUID() },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
