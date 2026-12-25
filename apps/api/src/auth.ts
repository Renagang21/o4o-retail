import { oauthProvider } from '@better-auth/oauth-provider';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { jwt } from 'better-auth/plugins';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { and, eq } from 'drizzle-orm';
import { audit } from './audit.js';
import { DEMO_AUTH_BLOCKED, demoEnabled, isDemoUser } from './demo.js';
import { unlinkKakaoUser } from './kakao-api.js';
import type { Db } from './db/client.js';
import * as schema from './db/schema/index.js';
import { webOrigin, type Env } from './env.js';
import { CLIENT_IP_HEADER } from './http/web.js';
import { appOrigins } from './http/spaces.js';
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
    trustedOrigins: appOrigins(env),
    // 로그인·가입 시도 제한(Better Auth 기본: 운영에서 켜짐, 가입·로그인 10초에 3번).
    // RATE_LIMITS=off 로 띄운 앱(심사 환경 만들기처럼 서버 안에서 여러 계정을 만드는 작업)만 끈다. 운영 서비스는 그대로 켜져 있다.
    ...(env.RATE_LIMITS === 'off' ? { rateLimit: { enabled: false } } : {}),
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
      // 이메일 가입은 메일 인증을 마쳐야 가입이 끝난다(인증 전에는 로그인·세션이 없다)
      requireEmailVerification: true,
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
      // 비밀번호는 이 경로(등록 이메일 링크)로만 바뀐다. 바꾼 값은 남기지 않는다
      onPasswordReset: async ({ user }) => {
        await audit(db, { actorUserId: user.id, action: 'account.password_changed', targetType: 'user', targetId: user.id, detail: { via: 'email_link' } });
      },
    },
    ...(mailer
      ? {
          emailVerification: {
            sendOnSignUp: true,
            // 인증 전에 로그인하려 하면 인증 메일을 다시 보낸다(다시 보내기)
            sendOnSignIn: true,
            autoSignInAfterVerification: true,
            expiresIn: 60 * 60,
            sendVerificationEmail: async ({ user, url }) => {
              await sendDirect(db, mailer, 'auth.verify', verifyEmailMail(user.email, user.name, url), { userId: user.id });
            },
          },
        }
      : {}),
    socialProviders: socialProviders(env),
    account: {
      accountLinking: {
        enabled: true,
        // 이메일이 같다는 이유만으로 기존 회원에 자동으로 붙이지 않는다. 로그인한 회원이 직접 연결한다.
        disableImplicitLinking: true,
        // 연결은 로그인한 본인이 소셜 계정 인증까지 마쳐야 되므로, 소셜 쪽 이메일이 달라도 연결할 수 있다.
        allowDifferentEmails: true,
        trustedProviders: [...SOCIAL_PROVIDERS],
        // 마지막 로그인 수단은 해제하지 못한다(FAILED_TO_UNLINK_LAST_ACCOUNT).
        allowUnlinkingAll: false,
        // 연결할 때 회원 이름·사진을 소셜 정보로 바꾸지 않는다.
        updateUserInfoOnLink: false,
      },
    },
    user: {
      // 소셜로 새로 가입할 때는 제공자가 확인한 이메일이 있어야 한다(다른 사람 이메일 선점 방지).
      validateUserInfo: ({ user, source }) => {
        if (source.action !== 'create-user' || source.method !== 'oauth') return;
        if (!user.email) return { error: 'email_not_found', errorDescription: '소셜 계정에 이메일이 없습니다.' };
        if (!user.emailVerified) return { error: 'email_not_verified', errorDescription: '소셜 계정의 이메일이 인증되지 않았습니다.' };
      },
    },
    databaseHooks: {
      // 회원 세션에는 접속 IP·브라우저를 남기지 않는다(쓰는 기능이 없음). 로그인 시도 제한은 요청의 IP 로 따로 센다
      // 이메일 인증을 마치지 않은 회원에게는 세션을 만들지 않는다(어느 로그인 수단이든). 그래서 회원 업무·외부 AI 연결도 못 한다
      session: {
        create: {
          before: async (data) => {
            const u = await db.query.user.findFirst({ where: eq(schema.user.id, data.userId), columns: { emailVerified: true } });
            if (!u?.emailVerified) return false;
            return { data: { ...data, ipAddress: null, userAgent: null } };
          },
        },
      },
      account: {
        // 소셜 제공자의 토큰은 쓰지 않으므로 저장하지 않는다(로그인 확인에만 쓰고 버림).
        create: {
          before: async (data) => ({ data: data.providerId === 'credential' ? data : { ...data, ...NO_PROVIDER_TOKENS } }),
          after: async (row) => {
            if (row.providerId === 'credential') return;
            await audit(db, { actorUserId: row.userId, action: 'auth.social_linked', targetType: 'auth_account', targetId: row.id, detail: { provider: row.providerId } });
          },
        },
        update: {
          before: async (data) => {
            if (!('accessToken' in data || 'refreshToken' in data || 'idToken' in data)) return;
            return { data: { ...data, ...NO_PROVIDER_TOKENS } };
          },
        },
        delete: {
          after: async (row) => {
            if (row.providerId === 'credential') return;
            await audit(db, { actorUserId: row.userId, action: 'auth.social_unlinked', targetType: 'auth_account', targetId: row.id, detail: { provider: row.providerId } });
            // 내 계정에서 카카오를 해제하면 카카오 쪽 앱 연결도 끊는다(어드민 키가 있을 때만)
            if (row.providerId === 'kakao') await unlinkKakaoUser(db, env.KAKAO_ADMIN_KEY, { kakaoUserId: row.accountId, userId: row.userId, reason: 'self_unlink' });
          },
        },
      },
    },
    hooks: {
      // 소셜 계정 연결·해제는 최근에 다시 로그인한 세션에서만(본인 확인).
      before: createAuthMiddleware(async (ctx) => {
        // 공용 체험(Demo) 계정은 계정 자체(비밀번호·메일·이름·소셜 연결·탈퇴·다른 기기 로그아웃)를 바꿀 수 없다(demo.ts).
        // 비밀번호 찾기는 받은 사람을 알리지 않도록 같은 응답을 주고, 재설정 메일은 메일 대기열에서 보내지 않는다.
        if (demoEnabled() && DEMO_AUTH_BLOCKED.has(ctx.path)) {
          const current = await getSessionFromCtx(ctx);
          if (current && (await isDemoUser(db, current.user.id))) {
            throw new APIError('FORBIDDEN', { code: 'DEMO_PROTECTED', message: '공용 체험(Demo) 계정에서는 계정 정보를 바꿀 수 없습니다.' });
          }
        }
        // 비밀번호 변경은 등록 이메일 링크(비밀번호 찾기와 같은 경로)로만 한다(o4o-management #45 8055624947 A).
        // 로그인 세션만 가진 사람이 메일함 없이 바꾸지 못하게 하고, 바꾸면 항상 모든 기기 로그인을 끊는다(revokeSessionsOnPasswordReset).
        // 소셜 전용 계정도 같은 링크로 비밀번호를 만든다. 공용 Demo 는 위에서 먼저 막히고, 링크 메일도 나가지 않는다(outbox).
        if (ctx.path === '/change-password') {
          throw new APIError('FORBIDDEN', { code: 'PASSWORD_CHANGE_BY_EMAIL', message: '비밀번호는 등록 이메일로 받은 링크에서 바꿀 수 있습니다.' });
        }
        // 회원 정보 고치기는 이름만(1~50자). 이메일은 따로, 그 밖의 칸은 받지 않는다.
        if (ctx.path === '/update-user') {
          const body = (ctx.body ?? {}) as Record<string, unknown>;
          const name = typeof body.name === 'string' ? body.name.trim() : '';
          if (Object.keys(body).some((k) => k !== 'name') || name.length < 1 || name.length > 50) {
            throw new APIError('BAD_REQUEST', { code: 'INVALID_NAME', message: '이름은 1~50자로 적어 주세요.' });
          }
          return { context: { body: { name } } };
        }
        // 메일을 보낼 수 없으면 이메일 가입을 받지 않는다(인증할 수 없는 가입을 만들지 않음)
        if (ctx.path === '/sign-up/email' && !mailer) {
          throw new APIError('SERVICE_UNAVAILABLE', { code: 'MAIL_UNAVAILABLE', message: '지금은 이메일 가입을 받을 수 없습니다. 소셜 로그인으로 가입하거나 잠시 뒤 다시 시도하세요.' });
        }
        // 외부 AI 등록: 콜백 주소 허용 목록(OAUTH_REDIRECT_ALLOWLIST)이 있으면 그 밖의 주소는 등록하지 않는다
        if (ctx.path === '/oauth2/register') {
          const allow = redirectAllowlist(env);
          const uris = ((ctx.body ?? {}) as { redirect_uris?: unknown }).redirect_uris;
          if (allow.length && Array.isArray(uris) && uris.some((u) => typeof u !== 'string' || !redirectAllowed(allow, u))) {
            throw new APIError('BAD_REQUEST', { error: 'invalid_redirect_uri', error_description: '허용되지 않은 콜백 주소입니다.' });
          }
          return;
        }
        // AI 연결 해제: 동의를 지우기 전에 그 AI(클라이언트)에 발급한 갱신·접근 토큰을 폐기한다(해제 뒤 갱신으로 되살리지 못하게)
        if (ctx.path === '/oauth2/delete-consent') {
          const current = await getSessionFromCtx(ctx);
          const id = ((ctx.body ?? {}) as { id?: unknown }).id;
          if (current && typeof id === 'string') await revokeConsentTokens(db, current.user.id, id);
          return;
        }
        if (ctx.path !== '/link-social' && ctx.path !== '/unlink-account') return;
        const current = await getSessionFromCtx(ctx);
        if (!current) return;
        if (Date.now() - new Date(current.session.createdAt).getTime() > REAUTH_WINDOW_MS) {
          throw new APIError('FORBIDDEN', { code: 'REAUTH_REQUIRED', message: '본인 확인을 위해 다시 로그인한 뒤 진행하세요.' });
        }
      }),
      // 이름을 바꾸면 감사 기록(바꾼 값은 남기지 않는다). 비밀번호는 onPasswordReset 에서 남긴다
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/update-user') return;
        if (ctx.context.returned instanceof APIError) return;
        const current = ctx.context.newSession ?? (await getSessionFromCtx(ctx));
        if (!current) return;
        await audit(db, {
          actorUserId: current.user.id,
          action: 'account.name_changed',
          targetType: 'user',
          targetId: current.user.id,
        });
      }),
    },
    onAPIError: { errorURL: `${webOrigin(env)}/login` },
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
        /*
         * retailtok(PlayMCP)는 접근 토큰 1년. PlayMCP 는 토큰이 끝나도 갱신 토큰으로 새로 받지 않고 재인증도 띄우지 않아 회원 도구가 401 로 끊겼다
         * (운영 비공개 시험 2026-12-17, /oauth2/token 갱신 요청 없음). 며칠·몇 주 쓰지 않은 사용자도 끊기지 않게 길게 둔다.
         * 연결 해제·탈퇴·클라이언트 정지는 /mcp 가 호출마다 동의를 다시 보므로 바로 끊긴다(시험 oauth-client-auth).
         * o4o-retail(ChatGPT)은 1시간 그대로(계약 보류).
         */
        resources: [{ identifier: mcpResource(env), name: env.APP_SERVICE === 'retailtok' ? 'retailtok MCP' : 'O4O Retail MCP', accessTokenTtl: env.APP_SERVICE === 'retailtok' ? RETAILTOK_ACCESS_TOKEN_TTL : 60 * 60 }],
        clientRegistrationDefaultResources: [mcpResource(env)],
        // resource 없이 받는 토큰(PlayMCP)은 JWT 가 아닌 불투명 토큰이라 위 resource 수명이 아니라 이 값을 쓴다
        ...(env.APP_SERVICE === 'retailtok' ? { accessTokenExpiresIn: RETAILTOK_ACCESS_TOKEN_TTL } : {}),
        /*
         * 갱신 토큰 회전 직후 같은 갱신 토큰이 다시 오면(동시 갱신·응답을 못 받은 재시도) 30초 안에는 같은 응답을 돌려준다.
         * 0 이면 재사용으로 보아 그 연결의 토큰을 모두 끊어, ChatGPT 가 응답 유실 한 번으로 연결이 풀린다(R1-10).
         * 30초가 지난 재사용·다른 범위 요청은 그대로 재사용 공격으로 막는다.
         */
        refreshTokenReuseInterval: 30,
        /*
         * 이 플러그인의 한도는 인스턴스 메모리·IP 기준이다. ChatGPT 등은 많은 사용자의 토큰 교환·연결 등록을 소수의 같은 서버 IP 로
         * 보내므로 기본값(토큰 20/분, 등록 5/분)이면 한 IP 뒤 모든 사용자가 함께 막힌다. 한도를 없애지 않고 IP 한도는 넉넉히 두고,
         * 클라이언트마다의 한도와 여러 인스턴스 공용 IP 한도는 우리 요청 제한(DB, http/rate-limit.ts 의 oauth-*)이 맡는다.
         */
        rateLimit: OAUTH_PROVIDER_RATE_LIMIT,
      }),
    ],
    advanced: {
      database: { generateId: () => crypto.randomUUID() },
      // 로그인 시도 제한용 접속자 IP (toWebRequest 가 신뢰할 수 있는 값만 넣는다). 세션에는 저장하지 않는다(위 session 훅)
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      // 주소 공간이 켜져 있으면 한 번 로그인으로 대표 주소와 store.·supplier.·coop. 등 모든 공간을 쓴다.
      // 관리자(admin.)는 따로 로그인한다(admin-auth.ts, 이 쿠키를 읽지 않는다).
      ...(env.SPACES_ENABLED === 'true'
        ? { crossSubDomainCookies: { enabled: true, domain: new URL(webOrigin(env)).hostname } }
        : {}),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** retailtok(PlayMCP) 접근 토큰 수명(초) — createAuth 주석 참고 */
export const RETAILTOK_ACCESS_TOKEN_TTL = 365 * 24 * 60 * 60;

/** OAuth 제공자 플러그인의 인스턴스·IP 기준 한도(운영에서 켜짐). 기본값(토큰 20/분·등록 5/분)보다 넉넉히 — createAuth 주석 참고 */
export const OAUTH_PROVIDER_RATE_LIMIT = {
  token: { window: 60, max: 600 },
  authorize: { window: 60, max: 120 },
  register: { window: 60, max: 60 },
  revoke: { window: 60, max: 120 },
};

/** 콜백 주소 허용 목록(쉼표·공백 구분). 끝이 * 이면 그 앞부분으로 시작하는 주소. 비어 있으면 제한하지 않는다 */
export const redirectAllowlist = (env: Pick<Env, 'OAUTH_REDIRECT_ALLOWLIST'>) =>
  (env.OAUTH_REDIRECT_ALLOWLIST ?? '').split(/[\s,]+/).filter(Boolean);
export const redirectAllowed = (allow: string[], uri: string) =>
  allow.some((a) => (a.endsWith('*') ? uri.startsWith(a.slice(0, -1)) : uri === a));

/** 그 사용자의 동의 하나에 딸린 AI 연결 토큰(갱신·접근)과 호출 상태를 지운다. 다른 AI 연결에는 영향이 없다 */
export async function revokeConsentTokens(db: Db, userId: string, consentId: string) {
  const [c] = await db
    .select({ clientId: schema.oauthConsent.clientId })
    .from(schema.oauthConsent)
    .where(and(eq(schema.oauthConsent.id, consentId), eq(schema.oauthConsent.userId, userId)));
  if (!c) return;
  await db.delete(schema.oauthRefreshToken).where(and(eq(schema.oauthRefreshToken.clientId, c.clientId), eq(schema.oauthRefreshToken.userId, userId)));
  await db.delete(schema.oauthAccessToken).where(and(eq(schema.oauthAccessToken.clientId, c.clientId), eq(schema.oauthAccessToken.userId, userId)));
  // 연결을 끊으면 그 연결의 최근 호출 상태도 쓸 곳이 없다(화면·집계 모두 연결이 있는 것만 본다)
  await db.delete(schema.aiConnectionUsage).where(and(eq(schema.aiConnectionUsage.clientId, c.clientId), eq(schema.aiConnectionUsage.userId, userId)));
  await audit(db, { actorUserId: userId, action: 'ai.connection_revoked', targetType: 'oauth_client', targetId: c.clientId });
}

export const SOCIAL_PROVIDERS = ['kakao', 'google'] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];
/** 소셜 계정 연결·해제 전에 다시 로그인해야 하는 시간 */
export const REAUTH_WINDOW_MS = 10 * 60 * 1000;
const NO_PROVIDER_TOKENS = { accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null };

/**
 * Retail 전용 카카오 앱·Google OAuth 클라이언트. 값이 있는 것만 켠다.
 * 받는 정보는 최소로: 이메일·이름(닉네임)만 쓰고 프로필 사진은 받지 않거나 버린다.
 */
function socialProviders(env: Env): NonNullable<BetterAuthOptions['socialProviders']> {
  const out: NonNullable<BetterAuthOptions['socialProviders']> = {};
  if (env.KAKAO_CLIENT_ID && env.KAKAO_CLIENT_SECRET) {
    out.kakao = {
      clientId: env.KAKAO_CLIENT_ID,
      clientSecret: env.KAKAO_CLIENT_SECRET,
      // 기본 동의항목(프로필 사진 포함) 대신 이메일·닉네임만 요청한다.
      disableDefaultScope: true,
      scope: ['account_email', 'profile_nickname'],
      mapProfileToUser: () => ({ image: undefined }),
    };
  }
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    out.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      prompt: 'select_account',
      mapProfileToUser: () => ({ image: undefined }),
    };
  }
  return out;
}

/** 외부 AI에 허용하는 업무 범위(원본: shared mcp.ts). 거래장은 매장 경영자료라 별도 범위 */
export { MCP_SCOPES };
/** MCP 리소스 서버 식별자(토큰 audience) */
export const mcpResource = (env: Env) => `${env.BETTER_AUTH_URL.replace(/\/$/, '')}/mcp`;
export { webOrigin };
