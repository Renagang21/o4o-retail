import {
  acceptPoliciesInput,
  consentPolicyKinds,
  legalProfileInput,
  legalProfilePrivateKeys,
  policyAudienceLabel,
  policyAudiences,
  policyChangeTypeLabel,
  policyKindLabel,
  policyKinds,
  policyResponseInput,
  savePolicyInput,
  updatePolicyInput,
} from '@o4o-retail/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { legalProfile, policyDocuments, user } from '../db/schema/index.js';
import type { DbOrTx } from '../db/client.js';
import { requireActor, requireAdminWork, type RequestContext } from '../http/context.js';
import { AppError, badRequest, conflict, notFound } from '../http/errors.js';
import {
  contentHash,
  currentAndScheduled,
  kstToday,
  lineDiff,
  livePolicies,
  confirmAge,
  memberPolicyState,
  phaseOf,
  policyBrief,
  predecessorOf,
  publishPolicy,
  recordResponses,
  responseCounts,
  userAudiences,
  withdrawPolicy,
  type PolicyDoc,
} from '../policy.js';

/*
 * 약관 관리 (판 수명주기는 ../policy.ts).
 * - 공개: 지금 판·시행 예정 판·이전 판 원문, 내려받기, 신구 비교. 로그인 없이 볼 수 있다.
 * - 회원: 처음 가입 동의, 개정 안내 동의·거절, 적용 약관과 응답 이력.
 * - 운영자: 초안 등록·수정·삭제, 게시(공지 기간 검사·개별 통지), 시행 전 게시 취소, 응답 집계, 회원별 조회.
 * - 하단 사업자 정보는 코드에 두지 않고 운영자가 입력한 값만 보인다.
 */

const scopeQuery = z.object({ audience: z.enum(policyAudiences).default('all') });
const kindParam = z.object({ kind: z.enum(policyKinds) });
const versionParam = z.object({ kind: z.enum(policyKinds), version: z.coerce.number().int().positive() });
const idParam = z.object({ id: z.uuid() });


/** 공개 화면용 판(원문 포함) */
const fullDoc = (d: PolicyDoc, today: string) => ({ ...policyBrief(d, today), content: d.content, comparison: d.comparison, contentHash: d.contentHash });

/** 원문 글(BOM + 머리말 + 본문, 줄바꿈 CRLF). 내려받기와 바로 읽기가 같은 글을 쓴다 */
function policyText(doc: typeof policyDocuments.$inferSelect) {
  const period = `${doc.effectiveDate} ~ ${doc.effectiveTo ?? ''}`;
  const header = [
    doc.title,
    `${policyKindLabel[doc.kind]} · ${policyAudienceLabel[doc.audience]} · 제${doc.version}판 (${policyChangeTypeLabel[doc.changeType]})`,
    `적용 기간: ${period}`,
    ...(doc.changeReason ? [`개정 사유: ${doc.changeReason}`] : []),
    `원문 해시(SHA-256): ${doc.contentHash}`,
    '',
    '----------------------------------------',
    '',
  ].join('\r\n');
  return `\ufeff${header}${doc.content.replace(/\r?\n/g, '\r\n')}\r\n`;
}

async function findVersion(ctx: RequestContext, kind: (typeof policyKinds)[number], audience: (typeof policyAudiences)[number], version: number) {
  const [doc] = await livePolicies(ctx.db, { kind, audience }).then((rows) => rows.filter((r) => r.version === version));
  if (!doc) throw notFound('게시된 판');
  return doc;
}

async function diffOf(ctx: RequestContext, doc: PolicyDoc, today: string) {
  const prev = await predecessorOf(ctx.db, doc);
  return {
    from: prev ? policyBrief(prev, today) : null,
    to: policyBrief(doc, today),
    comparison: doc.comparison,
    lines: lineDiff(prev?.content ?? '', doc.content),
  };
}

export function legalRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;
  const todayKst = () => kstToday(ctx.now?.());

  // ── 공개 ─────────────────────────────────────────
  /** 가입 화면용: 전체 회원 대상 이용약관·개인정보처리방침의 시행 중·시행 예정 판 (모두 동의받는다) */
  app.get('/api/public/policies', async () => {
    const today = todayKst();
    const docs = await livePolicies(db, { audience: 'all', kinds: ['terms', 'privacy'] });
    return currentAndScheduled(docs, today).map((d) => policyBrief(d, today));
  });

  /** 사업 참여 신청·크리에이터 등록 화면용: 그 대상의 사업 참여 약관 */
  app.get('/api/public/participation-policies/:audience', async (request) => {
    const { audience } = z.object({ audience: z.enum(policyAudiences) }).parse(request.params);
    const today = todayKst();
    return currentAndScheduled(await livePolicies(db, { kind: 'participation', audience }), today).map((d) => fullDoc(d, today));
  });

  /** 문서 화면: 지금 판(없으면 시행 예정 판)과 시행 예정 판, 모든 이전 판 목록 */
  app.get('/api/public/policies/:kind', async (request) => {
    const { kind } = kindParam.parse(request.params);
    const { audience } = scopeQuery.parse(request.query);
    const today = todayKst();
    const docs = await livePolicies(db, { kind, audience });
    const current = docs.find((d) => phaseOf(d, today) === 'current');
    const upcoming = docs.find((d) => phaseOf(d, today) === 'scheduled');
    const shown = current ?? upcoming;
    if (!shown) throw notFound('게시된 문서');
    return {
      ...fullDoc(shown, today),
      upcoming: upcoming && upcoming !== shown ? policyBrief(upcoming, today) : null,
      history: docs.map((d) => policyBrief(d, today)),
    };
  });

  app.get('/api/public/policies/:kind/versions/:version', async (request) => {
    const { kind, version } = versionParam.parse(request.params);
    const { audience } = scopeQuery.parse(request.query);
    return fullDoc(await findVersion(ctx, kind, audience, version), todayKst());
  });

  /** 원문 내려받기(텍스트) */
  app.get('/api/public/policies/:kind/versions/:version/download', async (request, reply) => {
    const { kind, version } = versionParam.parse(request.params);
    const { audience } = scopeQuery.parse(request.query);
    const doc = await findVersion(ctx, kind, audience, version);
    const name = `o4o-retail-${doc.kind}-${doc.audience}-v${doc.version}-${doc.effectiveDate}.txt`;
    return reply
      .header('content-type', 'text/plain; charset=utf-8')
      .header('content-disposition', `attachment; filename="${name}"`)
      .send(policyText(doc));
  });

  /**
   * 지금 판 원문을 화면 안에서 바로 읽는 글로 (스크립트 없이 여는 도구·검사기용, 웹 index.html 의 noscript 가 가리킨다).
   * 지금 판이 없으면 시행 예정 판.
   */
  app.get('/api/public/policies/:kind/text', async (request, reply) => {
    const { kind } = kindParam.parse(request.params);
    const { audience } = scopeQuery.parse(request.query);
    const today = todayKst();
    const docs = await livePolicies(db, { kind, audience });
    const shown = docs.find((d) => phaseOf(d, today) === 'current') ?? docs.find((d) => phaseOf(d, today) === 'scheduled');
    if (!shown) throw notFound('게시된 문서');
    return reply.header('content-type', 'text/plain; charset=utf-8').header('cache-control', 'no-cache').send(policyText(shown));
  });

  /** 신구 비교: 바로 앞 판과 줄 단위 비교 + 운영자가 쓴 대조 설명 */
  app.get('/api/public/policies/:kind/versions/:version/diff', async (request) => {
    const { kind, version } = versionParam.parse(request.params);
    const { audience } = scopeQuery.parse(request.query);
    return diffOf(ctx, await findVersion(ctx, kind, audience, version), todayKst());
  });

  app.get('/api/public/legal-profile', async () => {
    const row = await db.query.legalProfile.findFirst();
    const data = row?.data ?? {};
    // 공개 체험 계정 칸은 하단 정보가 아니다(로그인 화면 버튼은 /api/public/features 가 조건을 확인한 뒤에만 준다)
    const hidden: readonly string[] = legalProfilePrivateKeys;
    return Object.fromEntries(Object.entries(data).filter(([k, v]) => v && !hidden.includes(k)));
  });

  // ── 회원 ─────────────────────────────────────────
  app.get('/api/me/policies', async (request) => memberPolicyState(db, (await requireActor(ctx, request)).userId, todayKst()));

  /** 처음 동의(가입 화면·첫 동의 화면) */
  app.post('/api/me/policy-acceptances', async (request) => {
    const actor = await requireActor(ctx, request);
    const { documentIds, ageConfirmed } = acceptPoliciesInput.parse(request.body);
    const today = todayKst();
    const { audiences } = await userAudiences(db, actor.userId);
    const live = currentAndScheduled(await livePolicies(db, { kinds: consentPolicyKinds, audiences }), today);
    const docs = live.filter((d) => documentIds.includes(d.id));
    if (docs.length !== new Set(documentIds).size) {
      throw new AppError(409, 'POLICY_CHANGED', '그 사이에 약관이 바뀌었습니다.', '화면을 새로 불러와 바뀐 내용을 확인하세요.');
    }
    const before = await memberPolicyState(db, actor.userId, today);
    // 만 14세 미만은 가입을 받지 않는다. 확인 기록이 없는 회원은 동의와 함께 나이 확인을 해야 한다
    if (before.ageConfirmRequired && !ageConfirmed) {
      throw badRequest('AGE_CONFIRM_REQUIRED', '만 14세 이상인지 확인해 주세요.', '만 14세 미만은 가입할 수 없습니다.');
    }
    if (!docs.length && !ageConfirmed) throw badRequest('NOTHING_TO_ACCEPT', '동의할 약관을 고르세요.');
    await db.transaction(async (tx) => {
      await recordResponses(tx, { userId: actor.userId, docs, decision: 'accepted', method: 'signup' });
      if (ageConfirmed) await confirmAge(tx, actor.userId);
    });
    return { accepted: docs.map((d) => ({ kind: d.kind, version: d.version })), ...(await memberPolicyState(db, actor.userId, today)) };
  });

  /** 개정 안내에 동의·거절. 거절해도 이용은 막지 않으며 계약 해지를 안내한다 */
  app.post('/api/me/policy-responses', async (request) => {
    const actor = await requireActor(ctx, request);
    const input = policyResponseInput.parse(request.body);
    const today = todayKst();
    const { audiences, owned } = await userAudiences(db, actor.userId);
    const doc = currentAndScheduled(await livePolicies(db, { kinds: consentPolicyKinds, audiences }), today).find((d) => d.id === input.documentId);
    if (!doc) throw conflict('POLICY_NOT_APPLICABLE', '응답할 수 있는 약관이 아닙니다.', '화면을 새로 불러오세요.');
    const orgId = doc.audience === 'all' || doc.audience === 'creator' ? null : (owned.find((o) => o.kind === doc.audience)?.orgId ?? null);
    await recordResponses(db, { userId: actor.userId, docs: [doc], decision: input.decision, method: 'notice', orgId });
    await audit(db, {
      actorUserId: actor.userId,
      orgId,
      action: `policy.${input.decision === 'accepted' ? 'accept' : 'reject'}`,
      targetType: 'policy_document',
      targetId: doc.id,
      detail: { kind: doc.kind, audience: doc.audience, version: doc.version },
    });
    return {
      decision: input.decision,
      ...(input.decision === 'rejected'
        ? {
            nextAction:
              '개정 약관에 동의하지 않으면 시행일 전후로 이용계약을 해지할 수 있습니다. 작업공간 ‘계약·해지’에서 자료를 내려받고 해지를 신청하세요. 해지하지 않고 계속 이용하면 시행일부터 개정 약관이 적용됩니다.',
          }
        : {}),
      ...(await memberPolicyState(db, actor.userId, today)),
    };
  });

  // ── 운영자 ───────────────────────────────────────
  app.get('/api/admin/policies', async (request) => {
    await requireAdminWork(ctx, request, 'admin.legal');
    return adminPolicyList(db, todayKst());
  });

  app.get('/api/admin/policies/:id', async (request) => {
    await requireAdminWork(ctx, request, 'admin.legal');
    const { id } = idParam.parse(request.params);
    const doc = await db.query.policyDocuments.findFirst({ where: eq(policyDocuments.id, id) });
    if (!doc) throw notFound('문서');
    const today = todayKst();
    const counts = (await responseCounts(db, [id])).get(id) ?? { accepted: 0, rejected: 0, noticed: 0 };
    return { ...fullDoc(doc, today), status: doc.status, responses: counts, diff: await diffOf(ctx, doc, today) };
  });

  /** 초안 등록. 판 번호는 범위(종류·대상)마다 하나씩 늘어난다 */
  app.post('/api/admin/policies', async (request, reply) => {
    const actor = await requireAdminWork(ctx, request, 'admin.legal');
    const input = savePolicyInput.parse(request.body);
    const doc = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`policy:${input.kind}:${input.audience}`}))`);
      const [{ v }] = (await tx
        .select({ v: sql<number>`coalesce(max(${policyDocuments.version}), 0)::int` })
        .from(policyDocuments)
        .where(and(eq(policyDocuments.kind, input.kind), eq(policyDocuments.audience, input.audience)))) as [{ v: number }];
      const [row] = await tx
        .insert(policyDocuments)
        .values({ ...input, version: v + 1, contentHash: contentHash(input.content), createdBy: actor.userId })
        .returning();
      await audit(tx, { actorUserId: actor.userId, action: 'policy.create', targetType: 'policy_document', targetId: row!.id, detail: { kind: input.kind, audience: input.audience, version: v + 1 } });
      return row!;
    });
    return reply.status(201).send({ id: doc.id, kind: doc.kind, audience: doc.audience, version: doc.version, status: doc.status });
  });

  app.patch('/api/admin/policies/:id', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.legal');
    const { id } = idParam.parse(request.params);
    const input = updatePolicyInput.parse(request.body);
    const doc = await db.query.policyDocuments.findFirst({ where: eq(policyDocuments.id, id) });
    if (!doc) throw notFound('문서');
    if (doc.status !== 'draft') throw conflict('POLICY_NOT_DRAFT', '게시한 판은 고칠 수 없습니다.', '바꿀 내용이 있으면 새 개정 초안을 만드세요.');
    const [row] = await db
      .update(policyDocuments)
      .set({ ...input, ...(input.content ? { contentHash: contentHash(input.content) } : {}), updatedAt: new Date() })
      .where(and(eq(policyDocuments.id, id), eq(policyDocuments.status, 'draft')))
      .returning();
    if (!row) throw conflict('POLICY_NOT_DRAFT', '게시한 판은 고칠 수 없습니다.');
    await audit(db, { actorUserId: actor.userId, action: 'policy.update', targetType: 'policy_document', targetId: id, detail: { fields: Object.keys(input) } });
    return { ...fullDoc(row, todayKst()), status: row.status };
  });

  app.delete('/api/admin/policies/:id', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.legal');
    const { id } = idParam.parse(request.params);
    const [row] = await db.delete(policyDocuments).where(and(eq(policyDocuments.id, id), eq(policyDocuments.status, 'draft'))).returning({ id: policyDocuments.id, kind: policyDocuments.kind, version: policyDocuments.version });
    if (!row) throw conflict('POLICY_NOT_DRAFT', '초안만 지울 수 있습니다. 게시한 판은 원문을 보존합니다.');
    await audit(db, { actorUserId: actor.userId, action: 'policy.delete', targetType: 'policy_document', targetId: id, detail: { kind: row.kind, version: row.version } });
    return { id, deleted: true };
  });

  /** 게시(공지 시작). 개정이면 적용 대상 회원에게 개별 통지한다 */
  app.post('/api/admin/policies/:id/publish', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.legal');
    const { id } = idParam.parse(request.params);
    return db.transaction(async (tx) => {
      const today = todayKst();
      const r = await publishPolicy(tx, id, actor.userId, today);
      await audit(tx, {
        actorUserId: actor.userId,
        action: 'policy.publish',
        targetType: 'policy_document',
        targetId: id,
        detail: { kind: r.doc.kind, audience: r.doc.audience, version: r.doc.version, changeType: r.doc.changeType, effectiveDate: r.doc.effectiveDate, previousVersion: r.previous?.version ?? null, noticed: r.noticed },
      });
      return { id, status: 'published' as const, phase: phaseOf(r.doc, today), noticed: r.noticed, mailed: r.mailed, previous: r.previous ? { id: r.previous.id, version: r.previous.version } : null };
    });
  });

  /** 시행 전 게시 취소 */
  app.post('/api/admin/policies/:id/withdraw', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.legal');
    const { id } = idParam.parse(request.params);
    return db.transaction(async (tx) => {
      const r = await withdrawPolicy(tx, id, todayKst());
      await audit(tx, { actorUserId: actor.userId, action: 'policy.withdraw', targetType: 'policy_document', targetId: id, detail: { kind: r.doc.kind, audience: r.doc.audience, version: r.doc.version } });
      return { id, status: 'withdrawn' as const, reopened: r.previous, mailed: r.mailed };
    });
  });

  /** 회원별 적용 약관·응답 조회 (이메일로 찾는다) */
  app.get('/api/admin/policy-members', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.legal');
    const { email } = z.object({ email: z.email() }).parse(request.query);
    const found = await db.query.user.findFirst({ where: eq(user.email, email.toLowerCase()), columns: { id: true, name: true, email: true, createdAt: true } });
    if (!found) throw notFound('회원');
    await audit(db, { actorUserId: actor.userId, action: 'policy.member_lookup', targetType: 'user', targetId: found.id });
    const { audiences } = await userAudiences(db, found.id);
    const state = await memberPolicyState(db, found.id, todayKst());
    return { user: found, audiences, applied: state.applied, required: state.required };
  });

  app.get('/api/admin/legal-profile', async (request) => {
    await requireAdminWork(ctx, request, 'admin.legal');
    return legalProfileInput.parse((await db.query.legalProfile.findFirst())?.data ?? {});
  });

  app.post('/api/admin/legal-profile', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.legal');
    const data = legalProfileInput.parse(request.body);
    await db
      .insert(legalProfile)
      .values({ id: 1, data, updatedBy: actor.userId })
      .onConflictDoUpdate({ target: legalProfile.id, set: { data, updatedBy: actor.userId, updatedAt: new Date() } });
    await audit(db, { actorUserId: actor.userId, action: 'legal_profile.update', targetType: 'legal_profile', targetId: '1' });
    return data;
  });
}

/** 운영자 약관 목록: 모든 판과 응답 수. 화면은 같은 원문(contentHash)을 묶어 현행 목록을 만든다(o4o-management #47) */
export async function adminPolicyList(db: DbOrTx, today: string) {
  const rows = await db.select().from(policyDocuments).orderBy(policyDocuments.kind, policyDocuments.audience, desc(policyDocuments.version));
  const counts = await responseCounts(db, rows.filter((r) => r.status !== 'draft').map((r) => r.id));
  return rows.map((d) => ({
    ...policyBrief(d, today),
    status: d.status,
    contentHash: d.contentHash,
    updatedAt: d.updatedAt,
    withdrawnAt: d.withdrawnAt,
    responses: counts.get(d.id) ?? { accepted: 0, rejected: 0, noticed: 0 },
  }));
}
