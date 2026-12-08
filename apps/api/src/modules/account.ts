import { adminUserQuery, adminWithdrawInput, withdrawAccountInput } from '@o4o-retail/shared';
import { and, desc, eq, ilike, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { findWithdrawn, withdrawAccount } from '../account.js';
import { memberships, platformAdmins, user } from '../db/schema/index.js';
import { requireActor, requirePlatformAdmin, type RequestContext } from '../http/context.js';

/** 회원 탈퇴(본인·운영자), 운영자 회원 목록·탈퇴 보존 정보 조회 */
export function accountRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;
  const now = () => ctx.now?.() ?? new Date();

  app.post('/api/me/withdraw', async (request) => {
    const actor = await requireActor(ctx, request);
    const input = withdrawAccountInput.parse(request.body);
    return withdrawAccount(db, actor.userId, { reason: input.reason, processedBy: 'self', actorUserId: actor.userId }, now());
  });

  app.get('/api/admin/users', async (request) => {
    await requirePlatformAdmin(ctx, request);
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
        isAdmin: sql<boolean>`exists (select 1 from ${platformAdmins} p where p.user_id = "auth_user"."id")`,
        orgs: sql<number>`(select count(*)::int from ${memberships} m where m.user_id = "auth_user"."id" and m.status = 'active')`,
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
    const admin = await requirePlatformAdmin(ctx, request);
    const { id } = z.object({ id: z.string().min(1).max(100) }).parse(request.params);
    const input = adminWithdrawInput.parse(request.body);
    return withdrawAccount(db, id, { reason: input.reason, processedBy: `admin:${admin.userId}`, actorUserId: admin.userId }, now());
  });

  app.get('/api/admin/withdrawn-accounts', async (request) => {
    const admin = await requirePlatformAdmin(ctx, request);
    const { email } = z.object({ email: z.string().trim().min(3).max(120) }).parse(request.query);
    return findWithdrawn(db, admin.userId, email);
  });
}
