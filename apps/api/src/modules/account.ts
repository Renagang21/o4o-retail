import { adminUserQuery, adminWithdrawInput, withdrawAccountInput } from '@o4o-retail/shared';
import { and, desc, eq, ilike, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { findWithdrawn, withdrawAccount } from '../account.js';
import { account, auditLogs, memberships, platformAdmins, user } from '../db/schema/index.js';
import { requireActor, requireAdminWork, type RequestContext } from '../http/context.js';

/** 운영자 화면에 보이는 로그인 연결 기록 */
const AUTH_EVENTS = ['auth.social_linked', 'auth.social_unlinked', 'auth.kakao_unlinked', 'auth.kakao_unlink_api'];

/** 회원 탈퇴(본인·운영자), 운영자 회원 목록·탈퇴 보존 정보 조회 */
export function accountRoutes(app: FastifyInstance, ctx: RequestContext, opts: { kakaoAdminKey?: string | null } = {}) {
  const { db } = ctx;
  const now = () => ctx.now?.() ?? new Date();

  app.post('/api/me/withdraw', async (request) => {
    const actor = await requireActor(ctx, request);
    const input = withdrawAccountInput.parse(request.body);
    return withdrawAccount(db, actor.userId, { reason: input.reason, processedBy: 'self', actorUserId: actor.userId, kakaoAdminKey: opts.kakaoAdminKey }, now());
  });

  app.get('/api/admin/users', async (request) => {
    await requireAdminWork(ctx, request, 'members.users.read');
    const q = adminUserQuery.parse(request.query);
    const like = `%${q.q}%`;
    return db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        createdAt: user.createdAt,
        withdrawnAt: user.withdrawnAt,
        isAdmin: sql<boolean>`exists (select 1 from ${platformAdmins} p where p.user_id = "auth_user"."id" and p.revoked_at is null)`,
        orgs: sql<number>`(select count(*)::int from ${memberships} m where m.user_id = "auth_user"."id" and m.status = 'active')`,
        // 로그인 수단(제공자 이름만): credential·kakao·google
        logins: sql<string[]>`coalesce((select array_agg(a.provider_id order by a.provider_id) from ${account} a where a.user_id = "auth_user"."id"), '{}')`,
      })
      .from(user)
      .where(
        and(
          q.q ? or(ilike(user.email, like), ilike(user.name, like)) : undefined,
          q.withdrawn === 'only' ? isNotNull(user.withdrawnAt) : q.withdrawn === 'exclude' ? isNull(user.withdrawnAt) : undefined,
        ),
      )
      .orderBy(desc(user.createdAt))
      .limit(100);
  });

  app.post('/api/admin/users/:id/withdraw', async (request) => {
    const admin = await requireAdminWork(ctx, request, 'admin.users.withdraw');
    const { id } = z.object({ id: z.string().min(1).max(100) }).parse(request.params);
    const input = adminWithdrawInput.parse(request.body);
    return withdrawAccount(db, id, { reason: input.reason, processedBy: `admin:${admin.userId}`, actorUserId: admin.userId, kakaoAdminKey: opts.kakaoAdminKey }, now());
  });

  /**
   * 운영자: 최근 로그인 연결 기록(소셜 연결·해제, 카카오 연결 해제 웹훅 수신, 카카오 연결 끊기 API 결과).
   * 카카오 웹훅이 실제로 들어왔는지 운영 화면에서 확인하는 용도. 제공자·경로·결과만 있고 토큰·회원번호는 없다.
   */
  app.get('/api/admin/auth-events', async (request) => {
    await requireAdminWork(ctx, request, 'admin.security');
    return db
      .select({
        id: auditLogs.id,
        at: auditLogs.createdAt,
        action: auditLogs.action,
        detail: auditLogs.detail,
        userId: user.id,
        name: user.name,
        email: user.email,
      })
      .from(auditLogs)
      .innerJoin(user, sql`${user.id} = case when ${auditLogs.targetType} = 'user' then ${auditLogs.targetId} else ${auditLogs.actorUserId} end`)
      .where(inArray(auditLogs.action, AUTH_EVENTS))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);
  });

  app.get('/api/admin/withdrawn-accounts', async (request) => {
    const admin = await requireAdminWork(ctx, request, 'admin.users.withdrawn');
    const { email } = z.object({ email: z.string().trim().min(3).max(120) }).parse(request.query);
    return findWithdrawn(db, admin.userId, email);
  });
}
