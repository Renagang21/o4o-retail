import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { audit } from '../audit.js';
import type { DbOrTx } from '../db/client.js';
import { mailOutbox, policyAcceptances, policyDocuments, policyNotices, user } from '../db/schema/index.js';
import { RETAILTOK_PRIVACY } from '../legal/retailtok-policies.js';
import { contentHash } from '../policy.js';
import { renameLaunch } from './policy-rename-launch.js';

/*
 * 서비스 시작 전 정리(대표자 지시 2026-12-17): 약관·방침의 모든 판(게시·예정·초안·취소)을 지우고, 최신 글로 새 제1판을 오늘 시행으로 게시한다.
 * 범위(종류·대상)마다:
 * - 새 제1판 본문은 가장 최근에 쓴 글: 초안이 있으면 그 초안(예: 개인정보처리방침 제2판 초안), 없으면 마지막 게시 판.
 *   명칭 통일('펀딩' → '상품 런칭')을 함께 적용한다.
 * - 옛 판과 그 동의·통지 기록을 모두 지운다(아직 실제 이용자가 없다). 보내기 전 개정 안내 메일도 지운다.
 *   게시 판 삭제를 막는 트리거(policy_documents_guard)는 이 처리(트랜잭션) 안에서만 끄고 다시 켠다.
 * - 본문에 채우지 않은 자리(〔…〕·{{…}})가 있으면 그 범위는 건드리지 않는다.
 * - --retailtok-privacy: retailtok 개인정보처리방침은 초안 대신 저장소 원문(legal/retailtok-policies.ts)으로 새 제1판을 만든다
 *   (게시 전 빈칸을 개발이 채웠다, 대표자 지시 2026-12-18). retailtok DB 에서만 쓴다.
 * o4o-retail·retailtok 각 서비스 DB 에서 실행한다.
 * 실행: node dist/scripts/policy-reset-v1.js --by <운영자 이메일> [--retailtok-privacy] [--apply]  (없으면 미리보기)
 */
export type ResetRow = {
  kind: string;
  audience: string;
  result: 'unchanged' | 'would-reset' | 'reset' | 'blocked-placeholder';
  source: string;
  removed: number[];
  launchLeft: number;
};

/** 채우지 않은 자리: 〔…〕·{{…}}·[게시 전 …] */
const PLACEHOLDER = /〔|\{\{|\[게시 전/;

export type SourceOverride = Record<string, { title: string; content: string }>;

export async function resetPolicies(db: DbOrTx, actorUserId: string, today: string, apply: boolean, overrides: SourceOverride = {}) {
  const all = await db.select().from(policyDocuments).orderBy(asc(policyDocuments.kind), asc(policyDocuments.audience), asc(policyDocuments.version));
  const groups = new Map<string, typeof all>();
  for (const d of all) groups.set(`${d.kind}:${d.audience}`, [...(groups.get(`${d.kind}:${d.audience}`) ?? []), d]);

  const rows: ResetRow[] = [];
  for (const docs of groups.values()) {
    const { kind, audience } = docs[0]!;
    const latest = docs.filter((d) => d.status === 'draft').at(-1) ?? docs.filter((d) => d.status === 'published').at(-1);
    const override = overrides[`${kind}:${audience}`];
    const source = override ? { ...override, label: 'repo' } : latest && { title: latest.title, content: latest.content, label: `v${latest.version}(${latest.status})` };
    if (!source) continue;
    const content = renameLaunch(source.content);
    const title = renameLaunch(source.title);
    const row = { kind, audience, source: source.label, removed: docs.map((d) => d.version), launchLeft: content.split('펀딩').length - 1 };
    if (PLACEHOLDER.test(content)) {
      rows.push({ ...row, result: 'blocked-placeholder' });
      continue;
    }
    const only = docs.length === 1 ? docs[0]! : null;
    if (only && only.version === 1 && only.status === 'published' && only.changeType === 'initial' && only.effectiveTo === null && only.content === content && only.title === title) {
      rows.push({ ...row, removed: [], result: 'unchanged' });
      continue;
    }
    if (!apply) {
      rows.push({ ...row, result: 'would-reset' });
      continue;
    }
    const ids = docs.map((d) => d.id);
    // 게시한 판은 DB 트리거가 지우지 못하게 막는다(원문 보존). 서비스 전 정리라 이 처리 안에서만 끄고 바로 켠다
    await db.execute(sql`alter table policy_documents disable trigger policy_documents_guard`);
    await db.delete(policyNotices).where(inArray(policyNotices.documentId, ids));
    await db.delete(policyAcceptances).where(inArray(policyAcceptances.documentId, ids));
    await db.delete(policyDocuments).where(inArray(policyDocuments.id, ids));
    await db.execute(sql`alter table policy_documents enable trigger policy_documents_guard`);
    const [created] = await db
      .insert(policyDocuments)
      .values({ kind, audience, version: 1, title, content, contentHash: contentHash(content), effectiveDate: today, changeType: 'initial', status: 'published', publishedAt: new Date(), publishedBy: actorUserId, createdBy: actorUserId })
      .returning({ id: policyDocuments.id });
    await audit(db, { actorUserId, action: 'policy.reset_v1', targetType: 'policy_document', targetId: created!.id, detail: { kind, audience, source: row.source, removed: row.removed } });
    rows.push({ ...row, result: 'reset' });
  }

  const pending = and(eq(mailOutbox.kind, 'policy:notice'), eq(mailOutbox.status, 'pending'));
  const pendingNoticeMails = apply
    ? (await db.delete(mailOutbox).where(pending).returning({ id: mailOutbox.id })).length
    : (await db.select({ id: mailOutbox.id }).from(mailOutbox).where(pending)).length;
  return { policies: rows, pendingNoticeMails, applied: apply };
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--by');
  const email = i >= 0 ? args[i + 1]?.toLowerCase() : undefined;
  if (!email) {
    console.error('사용법: node dist/scripts/policy-reset-v1.js --by <운영자 이메일> [--retailtok-privacy] [--apply]');
    process.exit(1);
  }
  const { loadEnv } = await import('../env.js');
  const env = loadEnv(process.env);
  const { createDb } = await import('../db/client.js');
  const { db, pool } = createDb(env.DATABASE_URL);
  try {
    const actor = await db.query.user.findFirst({ where: eq(user.email, email), columns: { id: true } });
    const admin = actor && (await db.query.platformAdmins.findFirst({ where: (t, { eq: e }) => e(t.userId, actor.id) }));
    if (!actor || !admin) throw new Error('운영자로 지정된 계정이 아닙니다(grant-admin 으로 먼저 지정하세요).');
    const apply = args.includes('--apply');
    if (args.includes('--retailtok-privacy') && env.APP_SERVICE !== 'retailtok') throw new Error('--retailtok-privacy 는 retailtok 서비스 DB 에서만 씁니다.');
    const overrides: SourceOverride = args.includes('--retailtok-privacy') ? { 'privacy:all': { title: '개인정보처리방침', content: RETAILTOK_PRIVACY } } : {};
    const { kstToday } = await import('../time.js');
    const result = await db.transaction((tx) => resetPolicies(tx, actor.id, kstToday(), apply, overrides));
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.match(/policy-reset-v1\.(js|ts)$/)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
