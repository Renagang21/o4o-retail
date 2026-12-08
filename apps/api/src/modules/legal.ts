import { acceptPoliciesInput, consentPolicyKinds, legalProfileInput, policyKinds, savePolicyInput } from '@o4o-retail/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Db } from '../db/client.js';
import { legalProfile, policyAcceptances, policyDocuments } from '../db/schema/index.js';
import { requireActor, requirePlatformAdmin, type RequestContext } from '../http/context.js';
import { AppError, notFound } from '../http/errors.js';

/*
 * 이용약관·개인정보처리방침과 하단 사업자 정보 (약국 O4O service_policy_documents · user_policy_acceptances 계승).
 * - 운영자가 판을 만들고 게시한다. 게시한 판은 고치지 않는다.
 * - 동의는 판 ID·판 번호·내용 해시와 함께 남긴다.
 * - 처음 가입한 사용자이거나 "다시 동의" 판이 게시되면 작업공간 전에 동의를 받는다.
 * - 사업자 정보는 코드에 두지 않고 운영자가 입력한 값만 보인다.
 */

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const kindParam = z.object({ kind: z.enum(policyKinds) });

export async function publishedPolicies(db: Db) {
  return db.select().from(policyDocuments).where(eq(policyDocuments.status, 'published'));
}

/** 동의를 받는 게시 판(이용약관·개인정보처리방침). 해지·환불 정책은 안내 문서라 빠진다. */
async function consentPolicies(db: Db) {
  return (await publishedPolicies(db)).filter((d) => consentPolicyKinds.includes(d.kind));
}

/** 이 사용자가 동의해야 할 게시 판 */
export async function pendingPolicies(db: Db, userId: string) {
  const docs = await consentPolicies(db);
  if (!docs.length) return [];
  const accepted = await db
    .select({ documentId: policyAcceptances.documentId, kind: policyAcceptances.kind })
    .from(policyAcceptances)
    .where(eq(policyAcceptances.userId, userId));
  return docs
    .filter((d) => {
      if (accepted.some((a) => a.documentId === d.id)) return false;
      // 같은 종류에 동의한 적이 있으면, 다시 동의가 필요한 판일 때만
      const everAccepted = accepted.some((a) => a.kind === d.kind);
      return !everAccepted || d.requiresReacceptance;
    })
    .map((d) => ({ id: d.id, kind: d.kind, version: d.version, title: d.title, effectiveDate: d.effectiveDate, changeReason: d.changeReason }));
}

export function legalRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  app.get('/api/public/policies/:kind', async (request) => {
    const { kind } = kindParam.parse(request.params);
    const doc = await db.query.policyDocuments.findFirst({ where: and(eq(policyDocuments.kind, kind), eq(policyDocuments.status, 'published')) });
    if (!doc) throw notFound('게시된 문서');
    const history = await db
      .select({ version: policyDocuments.version, effectiveDate: policyDocuments.effectiveDate, changeReason: policyDocuments.changeReason })
      .from(policyDocuments)
      .where(and(eq(policyDocuments.kind, kind), inArray(policyDocuments.status, ['published', 'archived'])))
      .orderBy(desc(policyDocuments.version));
    return { id: doc.id, kind: doc.kind, version: doc.version, title: doc.title, content: doc.content, effectiveDate: doc.effectiveDate, history };
  });

  /** 가입 화면용: 지금 게시된 판 목록 (동의 체크에 쓴다) */
  app.get('/api/public/policies', async () =>
    (await consentPolicies(db)).map((d) => ({ id: d.id, kind: d.kind, version: d.version, title: d.title, effectiveDate: d.effectiveDate })),
  );

  app.get('/api/public/legal-profile', async () => {
    const row = await db.query.legalProfile.findFirst();
    const data = row?.data ?? {};
    return Object.fromEntries(Object.entries(data).filter(([, v]) => v));
  });

  app.get('/api/me/policies', async (request) => ({ pending: await pendingPolicies(db, (await requireActor(ctx, request)).userId) }));

  app.post('/api/me/policy-acceptances', async (request) => {
    const actor = await requireActor(ctx, request);
    const { documentIds } = acceptPoliciesInput.parse(request.body);
    const docs = await db
      .select()
      .from(policyDocuments)
      .where(and(inArray(policyDocuments.id, documentIds), eq(policyDocuments.status, 'published'), inArray(policyDocuments.kind, [...consentPolicyKinds])));
    if (docs.length !== new Set(documentIds).size) {
      throw new AppError(409, 'POLICY_CHANGED', '그 사이에 약관이 바뀌었습니다.', '화면을 새로 불러와 바뀐 내용을 확인하세요.');
    }
    await db
      .insert(policyAcceptances)
      .values(docs.map((d) => ({ userId: actor.userId, documentId: d.id, kind: d.kind, version: d.version, contentHash: d.contentHash })))
      .onConflictDoNothing();
    return { accepted: docs.map((d) => ({ kind: d.kind, version: d.version })), pending: await pendingPolicies(db, actor.userId) };
  });

  // 운영자
  app.get('/api/admin/policies', async (request) => {
    await requirePlatformAdmin(ctx, request);
    return db
      .select({
        id: policyDocuments.id,
        kind: policyDocuments.kind,
        version: policyDocuments.version,
        title: policyDocuments.title,
        status: policyDocuments.status,
        effectiveDate: policyDocuments.effectiveDate,
        requiresReacceptance: policyDocuments.requiresReacceptance,
        publishedAt: policyDocuments.publishedAt,
        accepted: sql<number>`(select count(*)::int from policy_acceptances pa where pa.document_id = "policy_documents"."id")`,
      })
      .from(policyDocuments)
      .orderBy(policyDocuments.kind, desc(policyDocuments.version));
  });

  app.post('/api/admin/policies', async (request, reply) => {
    const actor = await requirePlatformAdmin(ctx, request);
    const input = savePolicyInput.parse(request.body);
    const doc = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`policy:${input.kind}`}))`);
      const [{ v }] = (await tx
        .select({ v: sql<number>`coalesce(max(${policyDocuments.version}), 0)::int` })
        .from(policyDocuments)
        .where(eq(policyDocuments.kind, input.kind))) as [{ v: number }];
      const [row] = await tx
        .insert(policyDocuments)
        .values({ ...input, version: v + 1, contentHash: hash(input.content), createdBy: actor.userId })
        .returning();
      await audit(tx, { actorUserId: actor.userId, action: 'policy.create', targetType: 'policy_document', targetId: row!.id, detail: { kind: input.kind, version: v + 1 } });
      return row!;
    });
    return reply.status(201).send({ id: doc.id, kind: doc.kind, version: doc.version, status: doc.status });
  });

  /** 게시: 같은 종류의 이전 게시 판은 보관으로 바뀐다 */
  app.post('/api/admin/policies/:id/publish', async (request) => {
    const actor = await requirePlatformAdmin(ctx, request);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return db.transaction(async (tx) => {
      const doc = await tx.query.policyDocuments.findFirst({ where: eq(policyDocuments.id, id) });
      if (!doc) throw notFound('문서');
      if (doc.status !== 'draft') throw new AppError(409, 'POLICY_NOT_DRAFT', '작성 중인 판만 게시할 수 있습니다.');
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`policy:${doc.kind}`}))`);
      await tx
        .update(policyDocuments)
        .set({ status: 'archived' })
        .where(and(eq(policyDocuments.kind, doc.kind), eq(policyDocuments.status, 'published')));
      await tx.update(policyDocuments).set({ status: 'published', publishedAt: new Date() }).where(eq(policyDocuments.id, id));
      await audit(tx, { actorUserId: actor.userId, action: 'policy.publish', targetType: 'policy_document', targetId: id, detail: { kind: doc.kind, version: doc.version, requiresReacceptance: doc.requiresReacceptance } });
      return { id, status: 'published' as const };
    });
  });

  app.get('/api/admin/legal-profile', async (request) => {
    await requirePlatformAdmin(ctx, request);
    return legalProfileInput.parse((await db.query.legalProfile.findFirst())?.data ?? {});
  });

  app.post('/api/admin/legal-profile', async (request) => {
    const actor = await requirePlatformAdmin(ctx, request);
    const data = legalProfileInput.parse(request.body);
    await db
      .insert(legalProfile)
      .values({ id: 1, data, updatedBy: actor.userId })
      .onConflictDoUpdate({ target: legalProfile.id, set: { data, updatedBy: actor.userId, updatedAt: new Date() } });
    await audit(db, { actorUserId: actor.userId, action: 'legal_profile.update', targetType: 'legal_profile', targetId: '1' });
    return data;
  });
}
