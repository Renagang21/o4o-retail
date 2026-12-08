import { oauthProvider } from '@better-auth/oauth-provider';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { jwt } from 'better-auth/plugins';
import type { Db } from './db/client.js';
import * as schema from './db/schema/index.js';
import type { Env } from './env.js';
import { CLIENT_IP_HEADER } from './http/web.js';
import type { Mailer } from './mail/mailer.js';
import { sendDirect } from './mail/outbox.js';
import { resetPasswordMail, verifyEmailMail } from './mail/templates.js';

/**
 * Better Auth 설정 (ADR-0001 확정).
 * 사업체·역할은 Better Auth organization 플러그인을 쓰지 않고 business.ts 원장으로 관리한다 (ARCH 2.2).
 */
export function createAuth(db: Db, env: Env, mailer: Mailer | null = null) {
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
        jwks: schema.jwks,
        oauthClient: schema.oauthClient,
        oauthResource: schema.oauthResource,
        oauthClientResource: schema.oauthClientResource,
        oauthRefreshToken: schema.oauthRefreshToken,
        oauthAccessToken: schema.oauthAccessToken,
        oauthConsent: schema.oauthConsent,
        oauthClientAssertion: schema.oauthClientAssertion,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      // 메일 발송이 확인된 뒤 REQUIRE_EMAIL_VERIFICATION=true 로 켠다(그전까지는 인증 없이 로그인).
      requireEmailVerification: env.REQUIRE_EMAIL_VERIFICATION === 'true',
      // 비밀번호 찾기: 메일이 꺼져 있으면 보내지 않는다(같은 응답). 바꾸면 다른 기기의 로그인을 모두 끊는다.
      ...(mailer
        ? {
            sendResetPassword: async ({ user, url }) => {
              await sendDirect(db, mailer, 'auth.reset', resetPasswordMail(user.email, user.name, url), { userId: user.id });
            },
          }
        : {}),
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
    },
    ...(mailer
      ? {
          emailVerification: {
            sendOnSignUp: true,
            sendOnSignIn: env.REQUIRE_EMAIL_VERIFICATION === 'true',
            autoSignInAfterVerification: true,
            expiresIn: 60 * 60,
            sendVerificationEmail: async ({ user, url }) => {
              await sendDirect(db, mailer, 'auth.verify', verifyEmailMail(user.email, user.name, url), { userId: user.id });
            },
          },
        }
      : {}),
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    telemetry: { enabled: false },
    plugins: [
      // 세션 조회마다 JWT를 서명하지 않는다. JWT는 OAuth 토큰 발급에만 쓴다.
      jwt({ disableSettingJwtHeader: true }),
      /**
       * 외부 AI(ChatGPT·Claude 등)가 OAuth 2.1 로 사용자 동의를 받아 /mcp 를 호출한다.
       * 외부 AI는 그 사용자 자신의 권한으로만 업무를 한다 (ARCH 3장).
       */
      oauthProvider({
        loginPage: `${webOrigin(env)}/login`,
        consentPage: `${webOrigin(env)}/consent`,
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        scopes: ['openid', 'profile', 'email', 'offline_access', ...MCP_SCOPES],
        resources: [{ identifier: mcpResource(env), name: 'O4O Retail MCP', accessTokenTtl: 60 * 60 }],
        clientRegistrationDefaultResources: [mcpResource(env)],
      }),
    ],
    advanced: {
      database: { generateId: () => crypto.randomUUID() },
      // 로그인 시도 제한·세션 기록용 접속자 IP (toWebRequest 가 신뢰할 수 있는 값만 넣는다)
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** 외부 AI에 허용하는 업무 범위 */
/** 거래장은 매장 경영자료라 별도 범위로 동의받는다 (약국 O4O 같은 방식) */
export const MCP_SCOPES = ['retail:read', 'retail:write', 'ledger:read', 'ledger:write', 'content:read', 'content:write', 'pc:use'] as const;
/** MCP 리소스 서버 식별자(토큰 audience) */
export const mcpResource = (env: Env) => `${env.BETTER_AUTH_URL.replace(/\/$/, '')}/mcp`;
export const webOrigin = (env: Env) => env.WEB_ORIGINS.split(',')[0]!.trim();
