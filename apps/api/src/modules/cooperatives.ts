import { coopApplicationInput } from '@o4o-retail/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notify } from '../notify.js';
import { audit } from '../audit.js';
import { cooperativeMemberships, cooperativeProfiles, organizations } from '../db/schema/index.js';
import type { DbOrTx } from '../db/client.js';
import { sameSandboxOrg, viewerSandbox } from '../db/sandbox.js';
import { requireActor, requireOrg, type RequestContext } from '../http/context.js';
import { badRequest, conflict, notFound } from '../http/errors.js';

/**
 * 매장 ↔ 협동조합 참여.
 * 한 매장은 여러 협동조합에 참여할 수 있고, 매장의 업무공간과 Retail 구독은 하나로 유지된다.
 * 협동조합 운영자는 자기 협동조합의 참여 신청만 결정할 수 있다.
 */
export function cooperativeRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  /** 참여 가능한 협동조합 목록 (참여 승인된 협동조합만) */
  app.get('/api/cooperatives', async (request) => {
    const actor = await requireActor(ctx, request);
    const sandbox = await viewerSandbox(db, actor.userId);
    return db
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: cooperativeProfiles.slug,
        industry: cooperativeProfiles.industry,
        region: cooperativeProfiles.region,
        version: cooperativeProfiles.version,
      })
      .from(organizations)
      .leftJoin(cooperativeProfiles, eq(cooperativeProfiles.orgId, organizations.id))
      .where(and(eq(organizations.kind, 'cooperative'), eq(organizations.status, 'active'), sameSandboxOrg(sandbox)))
      .orderBy(organizations.name);
  });

  /** 내 매장의 협동조합 참여 현황 */
  app.get('/api/org/cooperatives', async (request) => {
    const scope = await requireOrg(ctx, request, 'listings.read');
    return myCooperatives(db, scope.org.id);
  });

  app.post('/api/org/cooperatives', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'cooperatives.apply');
    const input = coopApplicationInput.parse(request.body);
    const { cooperativeOrgId } = input;
    const coop = await db.query.organizations.findFirst({
      where: and(
        eq(organizations.id, cooperativeOrgId),
        eq(organizations.kind, 'cooperative'),
        eq(organizations.status, 'active'),
        sameSandboxOrg(scope.org.sandbox),
      ),
    });
    if (!coop) throw notFound('협동조합');
    const profile = await db.query.cooperativeProfiles.findFirst({ where: eq(cooperativeProfiles.orgId, cooperativeOrgId) });
    // 조합이 가입기준·운영 규칙을 올렸으면, 지금 판에 동의해야 신청할 수 있다
    if (profile && input.agreedVersion !== profile.version) {
      throw conflict('AGREEMENT_REQUIRED', '협동조합의 가입기준·운영 규칙을 확인하고 동의해 주세요.', `지금 판(${profile.version}판)을 읽고 동의한 뒤 다시 신청하세요.`);
    }
    const agreement = {
      applicationAnswer: input.answer || null,
      agreedVersion: profile ? profile.version : null,
      agreedAt: profile ? new Date() : null,
    };
    let reagreed = false;
    const row = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(cooperativeMemberships)
        .where(and(eq(cooperativeMemberships.cooperativeOrgId, cooperativeOrgId), eq(cooperativeMemberships.storeOrgId, scope.org.id)))
        .for('update');
      if (existing?.status === 'applied' && profile && existing.agreedVersion !== profile.version) {
        // 결정 전에 가입기준이 바뀌었다: 새 판 동의만 고쳐 남긴다
        reagreed = true;
        const [saved] = await tx
          .update(cooperativeMemberships)
          .set({ ...agreement, updatedAt: new Date() })
          .where(and(eq(cooperativeMemberships.cooperativeOrgId, cooperativeOrgId), eq(cooperativeMemberships.storeOrgId, scope.org.id)))
          .returning();
        await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'cooperative.reagree', targetType: 'organization', targetId: cooperativeOrgId, detail: { version: profile.version } });
        return saved;
      }
      if (existing && (existing.status === 'applied' || existing.status === 'approved')) {
        throw conflict('ALREADY_APPLIED', '이미 신청했거나 참여 중인 협동조합입니다.');
      }
      const values = { status: 'applied' as const, ...agreement, decidedBy: null, decidedAt: null, updatedAt: new Date() };
      const [saved] = existing
        ? await tx
            .update(cooperativeMemberships)
            .set(values)
            .where(
              and(
                eq(cooperativeMemberships.cooperativeOrgId, cooperativeOrgId),
                eq(cooperativeMemberships.storeOrgId, scope.org.id),
              ),
            )
            .returning()
        : await tx
            .insert(cooperativeMemberships)
            .values({ ...values, cooperativeOrgId, storeOrgId: scope.org.id })
            .returning();
      await audit(tx, {
        actorUserId: scope.actor.userId,
        orgId: scope.org.id,
        action: 'cooperative.apply',
        targetType: 'organization',
        targetId: cooperativeOrgId,
        detail: { agreedVersion: agreement.agreedVersion },
      });
      await notify(tx, { orgId: cooperativeOrgId, kind: 'cooperative.applied', audience: 'managers', message: `${scope.org.name}이(가) 협동조합 참여를 신청했습니다.`, targetType: 'organization', targetId: scope.org.id });
      return saved;
    });
    if (reagreed) return reply.status(200).send(row);
    return reply.status(201).send(row);
  });

  /** 매장: 협동조합 탈퇴(참여 중) 또는 신청 철회(결정 전). 매장 자료·구독은 그대로다 */
  app.post('/api/org/cooperatives/:cooperativeOrgId/leave', async (request) => {
    const scope = await requireOrg(ctx, request, 'cooperatives.apply');
    const { cooperativeOrgId } = z.object({ cooperativeOrgId: z.uuid() }).parse(request.params);
    return db.transaction(async (tx) => {
      const where = and(eq(cooperativeMemberships.cooperativeOrgId, cooperativeOrgId), eq(cooperativeMemberships.storeOrgId, scope.org.id));
      // 탈퇴와 승인·제명이 동시에 와도 한쪽이 다른 쪽을 덮지 않게 행을 잠근다
      const [existing] = await tx.select().from(cooperativeMemberships).where(where).for('update');
      if (!existing) throw notFound('협동조합 참여');
      if (existing.status !== 'approved' && existing.status !== 'applied') throw conflict('INVALID_STATE', '참여 중이거나 신청한 협동조합이 아닙니다.');
      const [left] = await tx.update(cooperativeMemberships).set({ status: 'left', updatedAt: new Date() }).where(where).returning();
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: existing.status === 'approved' ? 'cooperative.leave' : 'cooperative.withdraw', targetType: 'organization', targetId: cooperativeOrgId });
      await notify(tx, {
        orgId: cooperativeOrgId,
        kind: 'cooperative.applied',
        audience: 'managers',
        message: existing.status === 'approved' ? `${scope.org.name}이(가) 협동조합에서 탈퇴했습니다.` : `${scope.org.name}이(가) 참여 신청을 철회했습니다.`,
        targetType: 'organization',
        targetId: scope.org.id,
      });
      return left;
    });
  });

  /** 협동조합 운영자: 참여 신청 매장 목록 */
  app.get('/api/org/cooperative-members', async (request) => {
    const scope = await requireOrg(ctx, request, 'cooperatives.decide');
    return coopMembers(db, scope.org.id);
  });

  app.post('/api/org/cooperative-members/:storeOrgId/:decision', async (request) => {
    const scope = await requireOrg(ctx, request, 'cooperatives.decide');
    const { storeOrgId, decision } = z
      .object({ storeOrgId: z.uuid(), decision: z.enum(['approve', 'reject', 'remove']) })
      .parse(request.params);
    const { reason } = z.object({ reason: z.string().trim().min(2).max(300).optional() }).parse(request.body ?? {});
    if (decision === 'remove' && !reason) throw badRequest('REASON_REQUIRED', '제명 사유를 적어 주세요.', '매장에 사유가 함께 안내됩니다.');
    return db.transaction(async (tx) => {
      const where = and(
        eq(cooperativeMemberships.cooperativeOrgId, scope.org.id),
        eq(cooperativeMemberships.storeOrgId, storeOrgId),
      );
      // 탈퇴와 승인·제명이 동시에 와도 한쪽이 다른 쪽을 덮지 않게 행을 잠근다
      const [existing] = await tx.select().from(cooperativeMemberships).where(where).for('update');
      if (!existing) throw notFound('참여 신청');
      if (decision === 'remove') {
        if (existing.status !== 'approved') throw conflict('INVALID_STATE', '참여 중인 매장만 제명할 수 있습니다.');
        const [removed] = await tx
          .update(cooperativeMemberships)
          .set({ status: 'removed', decidedBy: scope.actor.userId, decidedAt: new Date(), updatedAt: new Date() })
          .where(where)
          .returning();
        await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'cooperative.remove', targetType: 'organization', targetId: storeOrgId, detail: { reason } });
        await notify(tx, { orgId: storeOrgId, kind: 'cooperative.decided', audience: 'managers', message: `${scope.org.name} 협동조합에서 제명되었습니다. 사유: ${reason}`, targetType: 'organization', targetId: scope.org.id });
        return removed;
      }
      if (existing.status !== 'applied') throw conflict('INVALID_STATE', '결정 대기 중인 신청이 아닙니다.');
      if (decision === 'approve') {
        const [profile] = await tx.select({ version: cooperativeProfiles.version }).from(cooperativeProfiles).where(eq(cooperativeProfiles.orgId, scope.org.id));
        if (profile && existing.agreedVersion !== profile.version) {
          throw conflict('AGREEMENT_OUTDATED', '매장이 동의한 가입기준이 지금 판과 다릅니다.', '기준을 고칠 때 신청 매장에 다시 동의하라고 알렸습니다. 매장이 동의하면 승인할 수 있습니다.');
        }
      }
      const [updated] = await tx
        .update(cooperativeMemberships)
        .set({
          status: decision === 'approve' ? 'approved' : 'rejected',
          decidedBy: scope.actor.userId,
          decidedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(where)
        .returning();
      await audit(tx, {
        actorUserId: scope.actor.userId,
        orgId: scope.org.id,
        action: `cooperative.${decision}`,
        targetType: 'organization',
        targetId: storeOrgId,
      });
      await notify(tx, { orgId: storeOrgId, kind: 'cooperative.decided', audience: 'managers', message: `${scope.org.name} 협동조합 참여 신청이 ${decision === 'approve' ? '승인' : '반려'}되었습니다.`, targetType: 'organization', targetId: scope.org.id });
      return updated;
    });
  });
}

/** 내 매장이 참여(신청)한 협업체. 매장 자기 행만 본다 */
export function myCooperatives(db: DbOrTx, storeOrgId: string) {
  return db
    .select({
      cooperativeOrgId: cooperativeMemberships.cooperativeOrgId,
      name: organizations.name,
      collabType: cooperativeProfiles.collabType,
      status: cooperativeMemberships.status,
      decidedAt: cooperativeMemberships.decidedAt,
      agreedVersion: cooperativeMemberships.agreedVersion,
      currentVersion: cooperativeProfiles.version,
    })
    .from(cooperativeMemberships)
    .innerJoin(organizations, eq(organizations.id, cooperativeMemberships.cooperativeOrgId))
    .leftJoin(cooperativeProfiles, eq(cooperativeProfiles.orgId, cooperativeMemberships.cooperativeOrgId))
    .where(eq(cooperativeMemberships.storeOrgId, storeOrgId));
}

/** 협업체 운영진: 자기 협업체의 참여 신청·회원 매장만 */
export function coopMembers(db: DbOrTx, cooperativeOrgId: string) {
  return db
    .select({
      storeOrgId: cooperativeMemberships.storeOrgId,
      name: organizations.name,
      status: cooperativeMemberships.status,
      appliedAt: cooperativeMemberships.updatedAt,
      answer: cooperativeMemberships.applicationAnswer,
      agreedVersion: cooperativeMemberships.agreedVersion,
      agreedAt: cooperativeMemberships.agreedAt,
      currentVersion: cooperativeProfiles.version,
    })
    .from(cooperativeMemberships)
    .innerJoin(organizations, eq(organizations.id, cooperativeMemberships.storeOrgId))
    .leftJoin(cooperativeProfiles, eq(cooperativeProfiles.orgId, cooperativeMemberships.cooperativeOrgId))
    .where(eq(cooperativeMemberships.cooperativeOrgId, cooperativeOrgId));
}
