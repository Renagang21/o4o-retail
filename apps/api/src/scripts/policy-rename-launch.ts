import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { audit } from '../audit.js';
import type { DbOrTx } from '../db/client.js';
import { mailOutbox, notifications, policyDocuments, user } from '../db/schema/index.js';
import { addDays, contentHash, publishPolicy } from '../policy.js';

/*
 * 명칭 통일 '펀딩' → '상품 런칭'(대표자 지시 2026-12-16)에 맞춰, 게시 중인 약관·방침의 낱말만 바꾼 일반 개정판을 게시한다.
 * - 사업 절차·참여 조건·권리·의무는 그대로라 회원에게 불리하지 않은 '일반 개정'(시행 7일 전 공지, 개별 통지·메일).
 *   다시 동의를 받지 않는다: 시행일까지 거절하지 않으면 동의로 본다(관리자 화면 게시와 같은 규칙).
 * - 지금 시행 중인 판에 '펀딩'이 있을 때만 새 판을 만든다. 시행 예정 판이 이미 있으면 그 종류는 건너뛴다.
 * - o4o-retail·retailtok 두 서비스에서 같은 명령으로 실행한다(각 서비스의 DB).
 * - 이미 저장된 알림·보내기 전 메일의 옛 이름 앞머리도 같은 명령에서 바꾼다(renameStoredMessages).
 * 실행: node dist/scripts/policy-rename-launch.js --by <운영자 이메일> [--apply]  (없으면 미리보기)
 */
export const LAUNCH_TERMS: readonly (readonly [string, string])[] = [
  ['펀딩 및 공동사업', '매장 참여형 상품 런칭 및 공동사업'],
  ['펀딩 입금', '상품 런칭 참여금액 입금'],
  ['유통참여형 펀딩', '매장 참여형 상품 런칭'],
  ['펀딩', '상품 런칭'],
];
export const renameLaunch = (text: string) => LAUNCH_TERMS.reduce((s, [a, b]) => s.split(a).join(b), text);
export const LAUNCH_REASON = "명칭 변경: '펀딩'을 '상품 런칭'(공식 사업 명칭 '매장 참여형 상품 런칭')으로 바꿉니다. 사업 절차·참여 조건·권리와 의무는 바뀌지 않습니다.";

export async function renamePolicies(db: DbOrTx, actorUserId: string, today: string, apply: boolean) {
  const live = await db
    .select()
    .from(policyDocuments)
    .where(and(eq(policyDocuments.status, 'published'), sql`${policyDocuments.effectiveDate} <= ${today}`, or(isNull(policyDocuments.effectiveTo), sql`${policyDocuments.effectiveTo} >= ${today}`)));
  const out: { kind: string; audience: string; version: number; result: 'unchanged' | 'scheduled-exists' | 'would-publish' | 'published'; changes?: number; noticed?: number }[] = [];
  for (const doc of live) {
    const changes = doc.content.split('펀딩').length - 1 + (doc.title.includes('펀딩') ? 1 : 0);
    if (!changes) {
      out.push({ kind: doc.kind, audience: doc.audience, version: doc.version, result: 'unchanged' });
      continue;
    }
    const scheduled = await db.query.policyDocuments.findFirst({
      where: and(eq(policyDocuments.kind, doc.kind), eq(policyDocuments.audience, doc.audience), eq(policyDocuments.status, 'published'), sql`${policyDocuments.effectiveDate} > ${today}`),
    });
    if (scheduled) {
      out.push({ kind: doc.kind, audience: doc.audience, version: doc.version, result: 'scheduled-exists', changes });
      continue;
    }
    if (!apply) {
      out.push({ kind: doc.kind, audience: doc.audience, version: doc.version, result: 'would-publish', changes });
      continue;
    }
    const content = renameLaunch(doc.content);
    const effectiveDate = addDays(today, 7);
    const res = await db.transaction(async (tx) => {
      const [{ v }] = (await tx
        .select({ v: sql<number>`coalesce(max(${policyDocuments.version}), 0)::int` })
        .from(policyDocuments)
        .where(and(eq(policyDocuments.kind, doc.kind), eq(policyDocuments.audience, doc.audience)))) as [{ v: number }];
      const [row] = await tx
        .insert(policyDocuments)
        .values({ kind: doc.kind, audience: doc.audience, version: v + 1, title: renameLaunch(doc.title), content, contentHash: contentHash(content), effectiveDate, changeType: 'minor', changeReason: LAUNCH_REASON, createdBy: actorUserId })
        .returning();
      const r = await publishPolicy(tx, row!.id, actorUserId, today);
      await audit(tx, { actorUserId, action: 'policy.publish', targetType: 'policy_document', targetId: row!.id, detail: { kind: doc.kind, audience: doc.audience, version: v + 1, changeType: 'minor', effectiveDate, previousVersion: doc.version, noticed: r.noticed } });
      return { version: v + 1, noticed: r.noticed };
    });
    out.push({ kind: doc.kind, audience: doc.audience, version: res.version, result: 'published', changes, noticed: res.noticed });
  }
  return out;
}

/**
 * 이미 저장된 알림·보내기 전 메일의 옛 이름. 서버가 만든 앞머리('펀딩 「', '참여한 펀딩 「', '매장이 펀딩 「')만 바꾸고
 * 「」 안 제목(사용자가 쓴 글)은 건드리지 않는다. 지우지 않고 낱말만 바꾼다. 보낸 메일은 그대로 둔다.
 */
const STORED_PREFIX = '(^|참여한 |매장이 )펀딩 「';
const renameStored = (col: unknown) => sql`regexp_replace(${col}, ${STORED_PREFIX}, '\\1상품 런칭 「')`;
const hasStored = (col: unknown) => sql`${col} ~ ${STORED_PREFIX}`;

export async function renameStoredMessages(db: DbOrTx, apply: boolean) {
  const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const pendingMail = and(eq(mailOutbox.status, 'pending'), or(hasStored(mailOutbox.subject), hasStored(mailOutbox.bodyText), hasStored(mailOutbox.bodyHtml)));
  if (!apply) {
    return {
      notifications: await n(db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(hasStored(notifications.message))),
      pendingMails: await n(db.select({ n: sql<number>`count(*)::int` }).from(mailOutbox).where(pendingMail)),
      applied: false,
    };
  }
  const a = await db.update(notifications).set({ message: renameStored(notifications.message) }).where(hasStored(notifications.message)).returning({ id: notifications.id });
  const b = await db
    .update(mailOutbox)
    .set({ subject: renameStored(mailOutbox.subject), bodyText: renameStored(mailOutbox.bodyText), bodyHtml: renameStored(mailOutbox.bodyHtml) })
    .where(pendingMail)
    .returning({ id: mailOutbox.id });
  return { notifications: a.length, pendingMails: b.length, applied: true };
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--by');
  const email = i >= 0 ? args[i + 1]?.toLowerCase() : undefined;
  if (!email) {
    console.error('사용법: node dist/scripts/policy-rename-launch.js --by <운영자 이메일> [--apply]');
    process.exit(1);
  }
  const { loadEnv } = await import('../env.js');
  const env = loadEnv(process.env);
  // 관리자 화면 게시와 같게: 메일이 켜진 서비스면 개정 안내 메일을 대기열에 넣는다(보내기는 메일 발송 작업)
  const { configureMail } = await import('../mail/outbox.js');
  const { createSmtpMailer } = await import('../mail/mailer.js');
  const { webOrigin } = await import('../env.js');
  configureMail({ enabled: Boolean(createSmtpMailer(env)), appOrigin: webOrigin(env) });
  const { createDb } = await import('../db/client.js');
  const { kstToday } = await import('../time.js');
  const { db, pool } = createDb(env.DATABASE_URL);
  try {
    const actor = await db.query.user.findFirst({ where: eq(user.email, email), columns: { id: true } });
    const admin = actor && (await db.query.platformAdmins.findFirst({ where: (t, { eq: e }) => e(t.userId, actor.id) }));
    if (!actor || !admin) throw new Error('운영자로 지정된 계정이 아닙니다(grant-admin 으로 먼저 지정하세요).');
    const apply = args.includes('--apply');
    console.log(JSON.stringify({ policies: await renamePolicies(db, actor.id, kstToday(), apply), stored: await renameStoredMessages(db, apply) }, null, 2));
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.match(/policy-rename-launch\.(js|ts)$/)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
