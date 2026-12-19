import {
  consentPolicyKinds,
  participationAudiences,
  policyChangeTypeLabel,
  policyKindLabel,
  policyNoticeDays,
  signupPolicyKinds,
  type PolicyAudience,
  type PolicyKind,
  type PolicyPhase,
  type PolicyResponseState,
} from '@o4o-retail/shared';
import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type { DbOrTx } from './db/client.js';
import { creatorProfiles, mailOutbox, memberships, organizations, policyAcceptances, policyDocuments, policyNotices, user } from './db/schema/index.js';
import { badRequest, conflict, notFound } from './http/errors.js';
import { appLink, hint, mailEnabled } from './mail/outbox.js';
import { policyNoticeMail, policyWithdrawnMail } from './mail/templates.js';

/*
 * 약관 판 수명주기 (국내 표준약관·약관규제법 기준).
 * - 초안: 고치고 지울 수 있다. 게시하면 원문이 잠긴다(DB 트리거).
 * - 게시 = 공지 시작. 시행일 전까지 '시행 예정', 시행일부터 '시행 중', 다음 판 시행 전날까지 적용.
 * - 개정은 일반 7일·중대 30일 이상 앞서 게시해야 하고, 개정 사유가 있어야 한다.
 * - 개정 게시 때 적용 대상 회원마다 통지 기록을 남기고 메일을 보낸다(수신 설정과 무관).
 * - 회원은 동의·거절할 수 있고, 시행일까지 거절하지 않으면 동의한 것으로 본다. 접근은 막지 않는다.
 * - 처음 가입한 회원(동의 기록이 없는 회원)에게만 작업공간 전에 동의를 받는다.
 */

export type PolicyDoc = typeof policyDocuments.$inferSelect;

export const contentHash = (s: string) => createHash('sha256').update(s).digest('hex');

/** 한국 시간 오늘(YYYY-MM-DD) */
import { kstToday } from './time.js';
export { kstToday };
export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function phaseOf(doc: Pick<PolicyDoc, 'status' | 'effectiveDate' | 'effectiveTo'>, today = kstToday()): PolicyPhase {
  if (doc.status === 'draft') return 'draft';
  if (doc.status === 'withdrawn') return 'withdrawn';
  if (doc.effectiveDate > today) return 'scheduled';
  if (doc.effectiveTo && doc.effectiveTo < today) return 'ended';
  return 'current';
}

const LIVE = ['published', 'archived'] as const;
const scopeOf = (kind: PolicyKind, audience: PolicyAudience) => and(eq(policyDocuments.kind, kind), eq(policyDocuments.audience, audience));
const lockScope = (db: DbOrTx, kind: string, audience: string) => db.execute(sql`select pg_advisory_xact_lock(hashtext(${`policy:${kind}:${audience}`}))`);

/** 게시된(공지 중·시행 중·종료) 판. 최신 판부터 */
export async function livePolicies(db: DbOrTx, where?: { kind?: PolicyKind; audience?: PolicyAudience; kinds?: readonly PolicyKind[]; audiences?: readonly PolicyAudience[] }) {
  return db
    .select()
    .from(policyDocuments)
    .where(
      and(
        inArray(policyDocuments.status, [...LIVE]),
        where?.kind ? eq(policyDocuments.kind, where.kind) : undefined,
        where?.audience ? eq(policyDocuments.audience, where.audience) : undefined,
        where?.kinds ? inArray(policyDocuments.kind, [...where.kinds]) : undefined,
        where?.audiences ? inArray(policyDocuments.audience, [...where.audiences]) : undefined,
      ),
    )
    .orderBy(policyDocuments.kind, policyDocuments.audience, desc(policyDocuments.version));
}

/** 범위마다 지금 시행 중인 판과 시행 예정 판 */
export function currentAndScheduled(docs: PolicyDoc[], today = kstToday()) {
  return docs.filter((d) => ['current', 'scheduled'].includes(phaseOf(d, today)));
}

/** 이 회원에게 적용되는 대상: 전체 + 경영자인 사업체 유형 + 크리에이터 */
export async function userAudiences(db: DbOrTx, userId: string) {
  const owned = await db
    .select({ orgId: organizations.id, kind: organizations.kind })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(memberships.userId, userId), eq(memberships.role, 'owner'), eq(memberships.status, 'active'), ne(organizations.status, 'closed')));
  const creator = await db.query.creatorProfiles.findFirst({ where: eq(creatorProfiles.userId, userId), columns: { userId: true } });
  const set = new Set<PolicyAudience>(['all', ...owned.map((o) => o.kind as PolicyAudience)]);
  if (creator) set.add('creator');
  return { audiences: [...set], owned };
}

/** 회원의 판별 마지막 응답과 통지 기록 */
async function responseIndex(db: DbOrTx, userId: string, documentIds: string[]) {
  if (!documentIds.length) return { last: new Map<string, { decision: string; at: Date; method: string }>(), noticed: new Map<string, Date>() };
  const rows = await db
    .select({ documentId: policyAcceptances.documentId, decision: policyAcceptances.decision, method: policyAcceptances.method, at: policyAcceptances.acceptedAt })
    .from(policyAcceptances)
    .where(and(eq(policyAcceptances.userId, userId), inArray(policyAcceptances.documentId, documentIds)))
    .orderBy(asc(policyAcceptances.acceptedAt), asc(policyAcceptances.id));
  const last = new Map<string, { decision: string; at: Date; method: string }>();
  for (const r of rows) last.set(r.documentId, { decision: r.decision, at: r.at, method: r.method });
  const notes = await db
    .select({ documentId: policyNotices.documentId, at: policyNotices.createdAt })
    .from(policyNotices)
    .where(and(eq(policyNotices.userId, userId), inArray(policyNotices.documentId, documentIds)));
  return { last, noticed: new Map(notes.map((n) => [n.documentId, n.at])) };
}

function stateOf(doc: PolicyDoc, last: { decision: string } | undefined, noticed: boolean, today: string): PolicyResponseState {
  if (last) return last.decision === 'rejected' ? 'rejected' : 'accepted';
  // 개별 통지를 받았고 시행일까지 거절하지 않았으면 동의로 본다
  if (noticed && doc.changeType !== 'initial' && doc.effectiveDate <= today) return 'deemed';
  return 'none';
}

const brief = (d: PolicyDoc, today: string) => ({
  id: d.id,
  kind: d.kind,
  audience: d.audience,
  version: d.version,
  title: d.title,
  effectiveDate: d.effectiveDate,
  effectiveTo: d.effectiveTo,
  changeType: d.changeType,
  changeReason: d.changeReason,
  publishedAt: d.publishedAt,
  phase: phaseOf(d, today),
});

/**
 * 회원의 약관 상태.
 * - required: 처음 가입한 회원이 아직 한 번도 동의하지 않은 가입 약관(작업공간 전에 동의를 받는다)
 * - changes: 응답하지 않은 개정(공지 중이거나 시행 30일 이내). 화면 위 안내 띠로만 보여 주고 막지 않는다.
 * - applied: 적용 대상 판 전체(이력 포함)와 응답 상태
 */
export async function memberPolicyState(db: DbOrTx, userId: string, today = kstToday()) {
  const { audiences } = await userAudiences(db, userId);
  const docs = await livePolicies(db, { kinds: consentPolicyKinds, audiences });
  const { last, noticed } = await responseIndex(db, userId, docs.map((d) => d.id));
  const everAccepted = new Set(
    (
      await db
        .selectDistinct({ kind: policyAcceptances.kind, audience: policyAcceptances.audience })
        .from(policyAcceptances)
        .where(and(eq(policyAcceptances.userId, userId), eq(policyAcceptances.decision, 'accepted')))
    ).map((r) => `${r.kind}:${r.audience}`),
  );

  const applied = docs.map((d) => ({
    ...brief(d, today),
    state: stateOf(d, last.get(d.id), noticed.has(d.id), today),
    respondedAt: last.get(d.id)?.at ?? null,
    method: last.get(d.id)?.method ?? null,
    noticedAt: noticed.get(d.id) ?? null,
  }));
  const live = currentAndScheduled(docs, today);
  const required = live
    .filter((d) => d.audience === 'all' && signupPolicyKinds.includes(d.kind) && !everAccepted.has(`${d.kind}:all`) && !last.has(d.id))
    .map((d) => brief(d, today));
  const requiredIds = new Set(required.map((d) => d.id));
  const changes = live
    .filter((d) => d.changeType !== 'initial' && !last.has(d.id) && !requiredIds.has(d.id))
    .filter((d) => d.effectiveDate > today || d.effectiveDate >= addDays(today, -30))
    .map((d) => ({ ...brief(d, today), state: stateOf(d, undefined, noticed.has(d.id), today) }));
  const [me] = await db.select({ ageConfirmedAt: user.ageConfirmedAt }).from(user).where(eq(user.id, userId));
  /** 만 14세 이상 확인을 아직 하지 않았다(가입 화면을 거치지 않은 소셜 가입, 이 기능 전 가입자) */
  const ageConfirmRequired = !me?.ageConfirmedAt;
  return { required, changes, applied, ageConfirmRequired };
}

/** 만 14세 이상 확인 기록(처음 한 번). 이미 있으면 그대로 둔다 */
export async function confirmAge(db: DbOrTx, userId: string, at = new Date()) {
  await db.update(user).set({ ageConfirmedAt: at }).where(and(eq(user.id, userId), isNull(user.ageConfirmedAt)));
}

/** 응답 기록 (쌓기만 한다) */
export async function recordResponses(
  db: DbOrTx,
  input: { userId: string; docs: PolicyDoc[]; decision: 'accepted' | 'rejected'; method: 'signup' | 'notice' | 'participation'; orgId?: string | null },
) {
  if (!input.docs.length) return;
  await db.insert(policyAcceptances).values(
    input.docs.map((d) => ({
      userId: input.userId,
      documentId: d.id,
      kind: d.kind,
      audience: d.audience,
      version: d.version,
      contentHash: d.contentHash,
      decision: input.decision,
      method: input.method,
      orgId: input.orgId ?? null,
    })),
  );
}

/**
 * 사업 참여 신청·크리에이터 등록 때 받는 동의. 그 대상의 시행 중·예정 사업 참여 약관이 있으면
 * 화면이 보낸 판 ID 가 정확히 그 판들이어야 한다(그 사이 바뀌면 409).
 */
export async function participationDocs(db: DbOrTx, audience: PolicyAudience, today = kstToday()) {
  return currentAndScheduled(await livePolicies(db, { kind: 'participation', audience }), today);
}
export async function requireParticipationConsent(db: DbOrTx, audience: PolicyAudience, documentIds: string[] | undefined, today = kstToday()) {
  const docs = await participationDocs(db, audience, today);
  const given = new Set(documentIds ?? []);
  if (docs.length && (docs.length !== given.size || docs.some((d) => !given.has(d.id)))) {
    throw conflict('POLICY_CONSENT_REQUIRED', '사업 참여 약관에 동의해야 신청할 수 있습니다.', '화면을 새로 불러와 최신 약관을 확인하고 동의하세요.');
  }
  return docs;
}

/** 개정 게시 때 통지 대상 회원 */
async function noticeRecipients(db: DbOrTx, audience: PolicyAudience) {
  // 이메일 인증을 마친 회원만(인증 전 가입 신청은 회원이 아니다)
  if (audience === 'all') return db.select({ id: user.id, email: user.email }).from(user).where(eq(user.emailVerified, true));
  if (audience === 'creator') {
    return db.select({ id: user.id, email: user.email }).from(creatorProfiles).innerJoin(user, eq(user.id, creatorProfiles.userId));
  }
  return db
    .selectDistinct({ id: user.id, email: user.email })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .innerJoin(user, eq(user.id, memberships.userId))
    .where(and(eq(organizations.kind, audience), ne(organizations.status, 'closed'), eq(memberships.role, 'owner'), eq(memberships.status, 'active')));
}

/** 공지·적용 기간 규칙 검사 후 게시 */
export async function publishPolicy(db: DbOrTx, id: string, actorUserId: string, today = kstToday()) {
  const doc = await db.query.policyDocuments.findFirst({ where: eq(policyDocuments.id, id) });
  if (!doc) throw notFound('문서');
  await lockScope(db, doc.kind, doc.audience);
  const fresh = (await db.query.policyDocuments.findFirst({ where: eq(policyDocuments.id, id) }))!;
  if (fresh.status !== 'draft') throw conflict('POLICY_NOT_DRAFT', '초안만 게시할 수 있습니다.');
  if (fresh.kind === 'participation' && !participationAudiences.includes(fresh.audience)) {
    throw badRequest('POLICY_AUDIENCE', '사업 참여 약관은 매장·공급자·협업체·크리에이터 가운데 적용 대상을 골라 새 초안으로 만들어 주세요.');
  }
  const [open] = await db
    .select()
    .from(policyDocuments)
    .where(and(scopeOf(fresh.kind, fresh.audience), eq(policyDocuments.status, 'published'), isNull(policyDocuments.effectiveTo)));

  if (open) {
    if (phaseOf(open, today) === 'scheduled') {
      throw conflict('POLICY_SCHEDULED_EXISTS', `시행 예정인 ${open.version}판이 이미 공지 중입니다.`, '그 판의 게시를 취소한 뒤 다시 게시하거나, 시행일 이후 게시해 주세요.');
    }
    if (fresh.changeType === 'initial') throw badRequest('POLICY_CHANGE_TYPE', '이미 시행 중인 판이 있어 개정(일반·중대)으로 게시해야 합니다.', '개정 종류를 고르세요.');
    if (!fresh.changeReason.trim()) throw badRequest('POLICY_REASON_REQUIRED', '개정 사유를 적어야 게시할 수 있습니다.');
    const min = addDays(today, policyNoticeDays[fresh.changeType]);
    if (fresh.effectiveDate < min) {
      throw badRequest(
        'POLICY_NOTICE_PERIOD',
        `${policyChangeTypeLabel[fresh.changeType]}은 시행일 ${policyNoticeDays[fresh.changeType]}일 전까지 공지해야 합니다. 시행일을 ${min} 이후로 정하세요.`,
      );
    }
    if (fresh.effectiveDate <= open.effectiveDate) throw badRequest('POLICY_DATE_ORDER', '시행일은 지금 판의 시행일보다 뒤여야 합니다.');
    await db.update(policyDocuments).set({ effectiveTo: addDays(fresh.effectiveDate, -1), updatedAt: new Date() }).where(eq(policyDocuments.id, open.id));
  } else {
    if (fresh.changeType !== 'initial') throw badRequest('POLICY_CHANGE_TYPE', '시행 중인 판이 없어 최초 제정으로 게시해야 합니다.', '개정 종류를 ‘최초 제정’으로 고르세요.');
    if (fresh.effectiveDate < today) throw badRequest('POLICY_DATE_PAST', '시행일을 오늘 이후로 정하세요.');
  }
  await db.update(policyDocuments).set({ status: 'published', publishedAt: new Date(), publishedBy: actorUserId, updatedAt: new Date() }).where(eq(policyDocuments.id, id));

  let noticed = 0;
  let mailed = 0;
  if (fresh.changeType !== 'initial') {
    const recipients = await noticeRecipients(db, fresh.audience);
    const sendMail = mailEnabled();
    for (let i = 0; i < recipients.length; i += 500) {
      const chunk = recipients.slice(i, i + 500);
      await db.insert(policyNotices).values(chunk.map((r) => ({ documentId: id, userId: r.id, emailQueued: sendMail }))).onConflictDoNothing();
      if (sendMail) {
        const url = appLink(`/account?policy=${encodeURIComponent(id)}`);
        await db.insert(mailOutbox).values(
          chunk.map((r) => {
            const m = policyNoticeMail(
              r.email,
              {
                title: fresh.title,
                kindLabel: policyKindLabel[fresh.kind],
                changeLabel: fresh.changeType === 'major' ? '중대하게 개정' : '개정',
                effectiveDate: fresh.effectiveDate,
                changeReason: fresh.changeReason,
              },
              url,
            );
            return { kind: 'policy:notice', toEmail: r.email, userId: r.id, subject: m.subject, bodyText: m.text, bodyHtml: m.html };
          }),
        );
        mailed += chunk.length;
      }
      noticed += chunk.length;
    }
    if (mailed) hint.pending = true;
  }
  return { doc: { ...fresh, status: 'published' as const }, previous: open ?? null, noticed, mailed };
}

/** 시행 전 판의 게시 취소. 앞 판의 적용 종료일을 다시 비운다 */
export async function withdrawPolicy(db: DbOrTx, id: string, today = kstToday()) {
  const doc = await db.query.policyDocuments.findFirst({ where: eq(policyDocuments.id, id) });
  if (!doc) throw notFound('문서');
  await lockScope(db, doc.kind, doc.audience);
  if (doc.status !== 'published' || phaseOf(doc, today) !== 'scheduled' || doc.effectiveTo) {
    throw conflict('POLICY_NOT_SCHEDULED', '시행 전(공지 중)인 마지막 판만 게시를 취소할 수 있습니다.', '시행된 판은 새 개정 판으로 바꾸세요.');
  }
  await db.update(policyDocuments).set({ status: 'withdrawn', withdrawnAt: new Date(), updatedAt: new Date() }).where(eq(policyDocuments.id, id));
  const prevTo = addDays(doc.effectiveDate, -1);
  const [prev] = await db
    .update(policyDocuments)
    .set({ effectiveTo: null, updatedAt: new Date() })
    .where(and(scopeOf(doc.kind, doc.audience), eq(policyDocuments.status, 'published'), eq(policyDocuments.effectiveTo, prevTo), sql`${policyDocuments.version} < ${doc.version}`))
    .returning({ id: policyDocuments.id, version: policyDocuments.version });

  // 개정 안내 메일을 받은 사람에게 취소를 알린다(메일이 꺼져 있으면 화면에서 판이 사라지는 것으로 갈음)
  let mailed = 0;
  if (mailEnabled()) {
    const got = await db
      .select({ id: user.id, email: user.email })
      .from(policyNotices)
      .innerJoin(user, eq(user.id, policyNotices.userId))
      .where(and(eq(policyNotices.documentId, id), eq(policyNotices.emailQueued, true)));
    const url = appLink('/account');
    for (let i = 0; i < got.length; i += 500) {
      const chunk = got.slice(i, i + 500);
      await db.insert(mailOutbox).values(
        chunk.map((r) => {
          const m = policyWithdrawnMail(r.email, { title: doc.title, kindLabel: policyKindLabel[doc.kind], effectiveDate: doc.effectiveDate, currentVersion: prev?.version ?? null }, url);
          return { kind: 'policy:withdrawn', toEmail: r.email, userId: r.id, subject: m.subject, bodyText: m.text, bodyHtml: m.html };
        }),
      );
      mailed += chunk.length;
    }
    if (mailed) hint.pending = true;
  }
  return { doc, previous: prev ?? null, mailed };
}

/** 같은 범위의 바로 앞 게시 판 (신구 비교 기준) */
export async function predecessorOf(db: DbOrTx, doc: PolicyDoc) {
  const [prev] = await db
    .select()
    .from(policyDocuments)
    .where(and(scopeOf(doc.kind, doc.audience), inArray(policyDocuments.status, [...LIVE]), sql`${policyDocuments.version} < ${doc.version}`))
    .orderBy(desc(policyDocuments.version))
    .limit(1);
  return prev ?? null;
}

export type DiffLine = { op: 'same' | 'add' | 'del'; text: string };

/** 줄 단위 신구 비교(LCS). 너무 길면 전체를 바뀐 것으로 본다 */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  if (a.length * b.length > 4_000_000) return [...a.map((text) => ({ op: 'del' as const, text })), ...b.map((text) => ({ op: 'add' as const, text }))];
  const n = a.length;
  const m = b.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ op: 'same', text: a[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) out.push({ op: 'del', text: a[i++]! });
    else out.push({ op: 'add', text: b[j++]! });
  }
  while (i < n) out.push({ op: 'del', text: a[i++]! });
  while (j < m) out.push({ op: 'add', text: b[j++]! });
  return out;
}

/** 판별 응답 집계(운영자) */
export async function responseCounts(db: DbOrTx, ids: string[]) {
  if (!ids.length) return new Map<string, { accepted: number; rejected: number; noticed: number }>();
  const list = sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `);
  const rows = await db.execute<{ document_id: string; accepted: number; rejected: number; noticed: number }>(sql`
    with last as (
      select distinct on (document_id, user_id) document_id, user_id, decision
      from policy_acceptances where document_id in (${list})
      order by document_id, user_id, accepted_at desc, id desc
    )
    select d.id as document_id,
      (select count(*)::int from last where last.document_id = d.id and decision = 'accepted') as accepted,
      (select count(*)::int from last where last.document_id = d.id and decision = 'rejected') as rejected,
      (select count(*)::int from policy_notices n where n.document_id = d.id) as noticed
    from policy_documents d where d.id in (${list})
  `);
  return new Map(rows.rows.map((r) => [r.document_id, { accepted: r.accepted, rejected: r.rejected, noticed: r.noticed }]));
}

export { brief as policyBrief };
