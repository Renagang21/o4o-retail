import { adminTerminationInput, requestTerminationInput } from '@o4o-retail/shared';
import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { cancelTermination, contractView, requestTermination, scheduleTerminationByAdmin } from '../contract.js';
import { organizations } from '../db/schema/index.js';
import { requireOrg, requireAdminWork, type RequestContext } from '../http/context.js';
import { notFound } from '../http/errors.js';
import { kstToday } from '../policy.js';

/** 이용계약 보기·해지 신청·철회(경영자), 운영자 해지 지정·목록 */
export function contractRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;
  const now = () => ctx.now?.() ?? new Date();

  app.get('/api/org/contract', async (request) => {
    const scope = await requireOrg(ctx, request, 'contract.read');
    return contractView(db, scope.org.id, kstToday(now()));
  });

  app.post('/api/org/contract/termination', async (request) => {
    const scope = await requireOrg(ctx, request, 'contract.manage');
    const input = requestTerminationInput.parse(request.body);
    return db.transaction(async (tx) => {
      const org = await tx.query.organizations.findFirst({ where: eq(organizations.id, scope.org.id) });
      if (!org) throw notFound('사업체');
      await tx.execute(sql`select 1 from organizations where id = ${org.id} for update`);
      await requestTermination(tx, org, scope.actor.userId, input.reason, kstToday(now()), now());
      return contractView(tx, org.id, kstToday(now()));
    });
  });

  app.post('/api/org/contract/termination/cancel', async (request) => {
    const scope = await requireOrg(ctx, request, 'contract.manage');
    return db.transaction(async (tx) => {
      await cancelTermination(tx, scope.org.id, scope.actor.userId, kstToday(now()), now());
      return contractView(tx, scope.org.id, kstToday(now()));
    });
  });

  // 운영자
  app.get('/api/admin/contracts', async (request) => {
    await requireAdminWork(ctx, request, 'usage.contracts');
    return db
      .select({
        id: organizations.id,
        name: organizations.name,
        kind: organizations.kind,
        status: organizations.status,
        requestedAt: organizations.terminationRequestedAt,
        requestedBy: organizations.terminationRequestedBy,
        reason: organizations.terminationReason,
        endsOn: organizations.contractEndsOn,
        purgeOn: organizations.dataPurgeOn,
        filesPurgedAt: organizations.filesPurgedAt,
      })
      .from(organizations)
      .where(and(isNotNull(organizations.contractEndsOn)))
      .orderBy(desc(organizations.contractEndsOn))
      .limit(300)
      .then((rows) => rows.map(({ requestedBy, ...r }) => ({ ...r, byOperator: requestedBy?.startsWith('admin:') ?? false })));
  });

  app.post('/api/admin/organizations/:id/termination', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.orgs.termination');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const input = adminTerminationInput.parse(request.body);
    return db.transaction((tx) => scheduleTerminationByAdmin(tx, id, actor.userId, input, kstToday(now()), now()));
  });

  app.post('/api/admin/organizations/:id/termination/cancel', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.orgs.termination');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return db.transaction((tx) => cancelTermination(tx, id, actor.userId, kstToday(now()), now(), true));
  });
}
