import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { and, eq, isNull } from 'drizzle-orm';
import { audit } from './audit.js';
import type { Db } from './db/client.js';
import * as schema from './db/schema/index.js';
import type { Env } from './env.js';
import { CLIENT_IP_HEADER } from './http/web.js';

/**
 * 관리자 세션 만료 정책(대표자 지시 2026-12-12: 쓰는 동안 불필요한 재로그인이 없어야 한다)
 * - 유휴 만료: 마지막 사용 뒤 12시간. 쓰는 동안 서버 세션과 브라우저 쿠키를 함께 뒤로 민다(5분마다).
 * - 절대 만료: 로그인 뒤 24시간. 계속 써도 하루에 한 번은 Google 로 다시 로그인한다.
 */
export const ADMIN_IDLE_SECONDS = 12 * 60 * 60;
export const ADMIN_ABSOLUTE_SECONDS = 24 * 60 * 60;
/** @deprecated 유휴 만료와 같다(ADMIN_IDLE_SECONDS) */
export const ADMIN_SESSION_SECONDS = ADMIN_IDLE_SECONDS;
/** 세션·쿠키를 뒤로 미는 간격 */
export const ADMIN_REFRESH_SECONDS = 5 * 60;
export const ADMIN_AUTH_BASE_PATH = '/api/admin-auth';

/** 시험에서 Google 확인을 대신하는 값(운영에서는 쓰지 않는다) */
export interface GoogleOverride {
  verifyIdToken: (token: string, nonce?: string) => Promise<boolean>;
  getUserInfo: (token: { idToken?: string }) => Promise<{
    user: { id: string; email: string; name: string; emailVerified: boolean };
    data: Record<string, unknown>;
  } | null>;
}

/**
 * 관리자 전용 인증 (admin. 주소).
 * - Google 로그인만 둔다. 이메일·비밀번호·카카오·비밀번호 재설정 경로는 없다(404).
 * - 새 가입은 받지 않는다. 일반 계정에 Google 을 먼저 연결해 둔 플랫폼 운영자만 들어온다.
 * - 운영자 여부는 세션을 만들기 전에 서버가 platform_admins 로 확인한다.
 * - 쿠키는 admin. 주소에만 붙는다(호스트 한정). 일반 회원 세션(7일)과 섞이지 않는다.
 */
export function createAdminAuth(db: Db, env: Env, adminOrigin: string, google?: GoogleOverride) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw new Error('관리자 Google 로그인 설정이 없습니다.');
  return betterAuth({
    appName: 'O4O Retail 운영',
    secret: env.BETTER_AUTH_SECRET,
    baseURL: adminOrigin,
    basePath: ADMIN_AUTH_BASE_PATH,
    trustedOrigins: [adminOrigin],
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
    }),
    emailAndPassword: { enabled: false },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        prompt: 'select_account',
        disableSignUp: true,
        disableImplicitSignUp: true,
        mapProfileToUser: () => ({ image: undefined }),
        ...((google ?? {}) as object),
      },
    },
    account: {
      accountLinking: { enabled: false, disableImplicitLinking: true, updateUserInfoOnLink: false },
    },
    databaseHooks: {
      account: {
        update: {
          before: async (data) => ({ data: { ...data, accessToken: null, refreshToken: null, idToken: null } }),
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [row] = await db
              .select({ admin: schema.platformAdmins.userId, withdrawnAt: schema.user.withdrawnAt })
              .from(schema.user)
              .leftJoin(schema.platformAdmins, and(eq(schema.platformAdmins.userId, schema.user.id), isNull(schema.platformAdmins.revokedAt)))
              .where(eq(schema.user.id, session.userId));
            if (!row?.admin || row.withdrawnAt) {
              await audit(db, { actorUserId: session.userId, action: 'admin.login_denied', targetType: 'user', targetId: session.userId });
              throw new APIError('FORBIDDEN', { code: 'NOT_PLATFORM_ADMIN', message: '플랫폼 운영자로 등록된 계정이 아닙니다.' });
            }
            return { data: session };
          },
          after: async (session) => {
            await audit(db, { actorUserId: session.userId, action: 'admin.login', targetType: 'user', targetId: session.userId });
          },
        },
      },
    },
    onAPIError: { errorURL: `${adminOrigin}/` },
    session: {
      expiresIn: ADMIN_IDLE_SECONDS,
      // 5분마다 만료 시각을 다시 12시간 뒤로 민다. 새 쿠키는 adminActor 가 응답에 실어 보낸다(context.ts)
      updateAge: ADMIN_REFRESH_SECONDS,
    },
    telemetry: { enabled: false },
    advanced: {
      cookiePrefix: 'o4o-admin',
      database: { generateId: () => crypto.randomUUID() },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
  });
}

export type AdminAuth = ReturnType<typeof createAdminAuth>;
