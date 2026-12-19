import { and, eq, isNull } from 'drizzle-orm';
import { participationAudiences } from '@o4o-retail/shared';
import { audit } from '../audit.js';
import type { DbOrTx } from '../db/client.js';
import { policyDocuments, user } from '../db/schema/index.js';
import { addDays, contentHash } from '../policy.js';

/*
 * 사업 참여 약관 적용 대상 바로잡기(대표자 지시 2026-12-19, 서비스 전).
 * '전체 회원' 대상으로 게시된 사업 참여 약관은 매장·공급자·협업체·크리에이터 신청 화면이 찾지 못한다(유형별로 찾음).
 * - 그 본문을 그대로(제목·본문·해시 같음) 매장·공급자·협업체·크리에이터 대상 제1판(최초 제정, 오늘 시행)으로 게시한다.
 *   이미 시행 중이거나 시행 예정인 판이 있는 대상은 건드리지 않는다.
 * - '전체 회원' 판은 지우지 않고 어제로 적용을 끝낸다(원문·동의 기록 보존. DB 가 허용하는 변경은 적용 종료일뿐).
 * - 최초 제정이라 개별 통지·메일·다시 동의는 없다. 동의는 다음 사업 참여 신청 때 받는다.
 * 여러 번 실행해도 결과가 같다. o4o-retail·retailtok 각 서비스 DB 에서 실행한다(대상 판이 없으면 아무것도 하지 않음).
 * 실행: node dist/scripts/policy-participation-audience.js --by <운영자 이메일> [--apply]  (없으면 미리보기)
 */
export type AudienceFixResult = {
  source: { id: string; version: number; effectiveDate: string } | null;
  created: { audience: string; result: 'would-create' | 'created' | 'exists' }[];
  endSource: 'would-end' | 'ended' | 'none';
  applied: boolean;
};

export async function fixParticipationAudience(db: DbOrTx, actorUserId: string, today: string, apply: boolean): Promise<AudienceFixResult> {
  const [source] = await db
    .select()
    .from(policyDocuments)
    .where(and(eq(policyDocuments.kind, 'participation'), eq(policyDocuments.audience, 'all'), eq(policyDocuments.status, 'published'), isNull(policyDocuments.effectiveTo)));
  if (!source) return { source: null, created: [], endSource: 'none', applied: apply };
  const yesterday = addDays(today, -1);
  if (source.effectiveDate > yesterday) throw new Error(`전체 회원 판의 시행일(${source.effectiveDate})이 오늘 이후라 끝낼 수 없습니다. 시행일 다음 날 다시 실행하세요.`);

  const created: AudienceFixResult['created'] = [];
  for (const audience of participationAudiences) {
    const open = await db.query.policyDocuments.findFirst({
      where: and(eq(policyDocuments.kind, 'participation'), eq(policyDocuments.audience, audience), eq(policyDocuments.status, 'published'), isNull(policyDocuments.effectiveTo)),
      columns: { id: true },
    });
    if (open) {
      created.push({ audience, result: 'exists' });
      continue;
    }
    if (!apply) {
      created.push({ audience, result: 'would-create' });
      continue;
    }
    // 같은 대상에 초안·취소 판이 있으면 그다음 판 번호를 쓴다
    const versions = await db.select({ v: policyDocuments.version }).from(policyDocuments).where(and(eq(policyDocuments.kind, 'participation'), eq(policyDocuments.audience, audience)));
    const version = Math.max(0, ...versions.map((r) => r.v)) + 1;
    const [row] = await db
      .insert(policyDocuments)
      .values({
        kind: 'participation',
        audience,
        version,
        title: source.title,
        content: source.content,
        contentHash: contentHash(source.content),
        effectiveDate: today,
        changeType: 'initial',
        status: 'published',
        publishedAt: new Date(),
        publishedBy: actorUserId,
        createdBy: actorUserId,
      })
      .returning({ id: policyDocuments.id });
    await audit(db, { actorUserId, action: 'policy.participation_audience', targetType: 'policy_document', targetId: row!.id, detail: { audience, version, copiedFrom: source.id } });
    created.push({ audience, result: 'created' });
  }
  if (!apply) return { source: { id: source.id, version: source.version, effectiveDate: source.effectiveDate }, created, endSource: 'would-end', applied: false };
  await db.update(policyDocuments).set({ effectiveTo: yesterday, updatedAt: new Date() }).where(eq(policyDocuments.id, source.id));
  await audit(db, { actorUserId, action: 'policy.participation_audience', targetType: 'policy_document', targetId: source.id, detail: { endedOn: yesterday, reason: '사업 참여 약관은 유형별 대상으로 옮김' } });
  return { source: { id: source.id, version: source.version, effectiveDate: source.effectiveDate }, created, endSource: 'ended', applied: true };
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--by');
  const email = i >= 0 ? args[i + 1]?.toLowerCase() : undefined;
  if (!email) {
    console.error('사용법: node dist/scripts/policy-participation-audience.js --by <운영자 이메일> [--apply]');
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
    const { kstToday } = await import('../time.js');
    const result = await db.transaction((tx) => fixParticipationAudience(tx, actor.id, kstToday(), args.includes('--apply')));
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.match(/policy-participation-audience\.(js|ts)$/)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
