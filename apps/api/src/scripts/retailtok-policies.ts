import { and, eq } from 'drizzle-orm';
import { audit } from '../audit.js';
import type { DbOrTx } from '../db/client.js';
import { policyDocuments, user } from '../db/schema/index.js';
import { RETAILTOK_PRIVACY, RETAILTOK_TERMS } from '../legal/retailtok-policies.js';
import { contentHash, publishPolicy } from '../policy.js';

/*
 * retailtok 이용약관·개인정보처리방침 제1판을 retailtok DB 에 게시한다(R3, 대표자 지시 2026-12-16).
 * 가입 화면은 게시된 약관에 동의를 받는데, retailtok DB 에는 게시된 약관이 없어 첫 판을 넣는다.
 * - 그 종류의 판이 하나라도 있으면 건드리지 않는다(이후 개정은 관리자 화면에서).
 * - 게시자는 운영자로 지정된 계정(이메일). 기록은 관리자 화면 게시와 같다(감사 기록 policy.publish).
 * 실행: node dist/scripts/retailtok-policies.js --by <운영자 이메일> [--apply]  (없으면 미리보기)
 */
const DOCS = [
  { kind: 'terms', title: '이용약관', content: RETAILTOK_TERMS },
  { kind: 'privacy', title: '개인정보처리방침', content: RETAILTOK_PRIVACY },
] as const;

export async function installRetailtokPolicies(db: DbOrTx, actorUserId: string, today: string, apply: boolean) {
  const out: { kind: string; result: 'exists' | 'would-publish' | 'published'; version?: number }[] = [];
  for (const d of DOCS) {
    const existing = await db.query.policyDocuments.findFirst({ where: and(eq(policyDocuments.kind, d.kind), eq(policyDocuments.audience, 'all')) });
    if (existing) {
      out.push({ kind: d.kind, result: 'exists' });
      continue;
    }
    if (!apply) {
      out.push({ kind: d.kind, result: 'would-publish' });
      continue;
    }
    await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(policyDocuments)
        .values({ kind: d.kind, audience: 'all', version: 1, title: d.title, content: d.content, contentHash: contentHash(d.content), effectiveDate: today, changeType: 'initial', createdBy: actorUserId })
        .returning();
      await publishPolicy(tx, row!.id, actorUserId, today);
      await audit(tx, { actorUserId, action: 'policy.publish', targetType: 'policy_document', targetId: row!.id, detail: { kind: d.kind, audience: 'all', version: 1, changeType: 'initial', effectiveDate: today, previousVersion: null, noticed: 0 } });
      out.push({ kind: d.kind, result: 'published', version: 1 });
    });
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--by');
  const email = i >= 0 ? args[i + 1]?.toLowerCase() : undefined;
  if (!email) {
    console.error('사용법: node dist/scripts/retailtok-policies.js --by <운영자 이메일> [--apply]');
    process.exit(1);
  }
  const { loadEnv } = await import('../env.js');
  const env = loadEnv(process.env);
  if (env.APP_SERVICE !== 'retailtok') throw new Error('retailtok 서비스(APP_SERVICE=retailtok)의 DB 에서만 실행합니다.');
  const { createDb } = await import('../db/client.js');
  const { kstToday } = await import('../time.js');
  const { db, pool } = createDb(env.DATABASE_URL);
  try {
    const actor = await db.query.user.findFirst({ where: eq(user.email, email), columns: { id: true } });
    const admin = actor && (await db.query.platformAdmins.findFirst({ where: (t, { eq: e }) => e(t.userId, actor.id) }));
    if (!actor || !admin) throw new Error('운영자로 지정된 계정이 아닙니다(grant-admin 으로 먼저 지정하세요).');
    console.log(JSON.stringify(await installRetailtokPolicies(db, actor.id, kstToday(), args.includes('--apply')), null, 2));
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.match(/retailtok-policies\.(js|ts)$/)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
