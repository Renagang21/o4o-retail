import { and, inArray, isNotNull, lt, sql, type SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { audit } from './audit.js';
import type { Db } from './db/client.js';
import { aiConnectionUsage, aiUsageLogs, auditLogs, mailOutbox, publicInquiries, session, verification, withdrawnAccounts } from './db/schema/index.js';
import { kstToday } from './policy.js';

/*
 * 보존기간 정리 (개인정보처리방침 제3조 ⑤). 매일 storage-purge 작업에서 실행한다.
 * 기본은 지울 건수만 보고한다(RETENTION_PURGE_ENABLED=true 일 때만 실제 삭제).
 * 보존기간이 정해지지 않은 기록(발주·거래·결제·약관 동의)은 여기서 지우지 않는다.
 */
export const RETENTION_DAYS = {
  /** 만료된 로그인 세션(접속 IP·브라우저 포함): 만료 후 1년(개인정보처리방침 제3조 ⑤ 접속·인증 기록) */
  expiredSessions: 365,
  /** 만료된 인증 코드(메일 확인·비밀번호 재설정) */
  expiredVerifications: 1,
  /** 메일 발송 기록 */
  mailOutbox: 365,
  /** 내장 AI 이용량 기록 */
  aiUsage: 365,
  /** 업무 감사·보안 기록 */
  auditLogs: 730,
  /** 로그인 전 공개 문의(이름·연락처): 접수 후 1년 */
  publicInquiries: 365,
  /** 외부 AI 연결의 최근 호출 상태(연결마다 한 줄): 연결(동의)을 해제한 뒤 마지막 호출로부터 90일. 연결이 있는 동안은 지우지 않는다 */
  aiConnectionUsage: 90,
} as const;

const daysAgo = (now: Date, d: number) => new Date(now.getTime() - d * 86400_000);

export async function runRetention(db: Db, opts: { now?: Date; purge?: boolean } = {}) {
  const now = opts.now ?? new Date();
  const today = kstToday(now);
  const targets: Record<string, { table: PgTable; where: SQL | undefined }> = {
    expiredSessions: { table: session, where: lt(session.expiresAt, daysAgo(now, RETENTION_DAYS.expiredSessions)) },
    expiredVerifications: { table: verification, where: lt(verification.expiresAt, daysAgo(now, RETENTION_DAYS.expiredVerifications)) },
    mailOutbox: { table: mailOutbox, where: and(inArray(mailOutbox.status, ['sent', 'failed', 'skipped']), lt(mailOutbox.createdAt, daysAgo(now, RETENTION_DAYS.mailOutbox))) },
    aiUsage: { table: aiUsageLogs, where: lt(aiUsageLogs.createdAt, daysAgo(now, RETENTION_DAYS.aiUsage)) },
    auditLogs: { table: auditLogs, where: lt(auditLogs.createdAt, daysAgo(now, RETENTION_DAYS.auditLogs)) },
    publicInquiries: { table: publicInquiries, where: lt(publicInquiries.createdAt, daysAgo(now, RETENTION_DAYS.publicInquiries)) },
    aiConnectionUsage: {
      table: aiConnectionUsage,
      where: and(
        lt(aiConnectionUsage.lastCallAt, daysAgo(now, RETENTION_DAYS.aiConnectionUsage)),
        sql`not exists (select 1 from oauth_consent c where c.user_id = ${aiConnectionUsage.userId} and c.client_id = ${aiConnectionUsage.clientId})`,
      ),
    },
    withdrawnAccounts: { table: withdrawnAccounts, where: and(isNotNull(withdrawnAccounts.retainUntil), lt(withdrawnAccounts.retainUntil, today)) },
  };
  const counts: Record<string, number> = {};
  for (const [key, t] of Object.entries(targets)) {
    if (opts.purge) {
      const res = await db.delete(t.table).where(t.where);
      counts[key] = res.rowCount ?? 0;
    } else {
      const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(t.table).where(t.where);
      counts[key] = row?.n ?? 0;
    }
  }
  if (opts.purge && Object.values(counts).some((n) => n > 0)) {
    await audit(db, { actorUserId: null, action: 'retention.purged', targetType: 'system', targetId: today, detail: counts });
  }
  return { purged: !!opts.purge, counts, days: RETENTION_DAYS };
}
