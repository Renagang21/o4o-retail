import { and, eq, inArray, isNull, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { audit } from './audit.js';
import type { Db } from './db/client.js';
import { purgeExpiredTrials } from './trial.js';
import {
  aiActionLogs,
  aiConnectionUsage,
  aiPendingActions,
  aiUsageLogs,
  auditLogs,
  importRequests,
  inquiries,
  mailOutbox,
  notifications,
  oauthAccessToken,
  oauthRefreshToken,
  pcJobs,
  pcPairingCodes,
  pcProcedureRuns,
  publicInquiries,
  session,
  storeMessages,
  user,
  userNotices,
  verification,
} from './db/schema/index.js';

/*
 * 기록 정리 (개인정보처리방침 보유기간 표와 같은 값). 매일 storage-purge 작업이 실행하고 실제로 지운다.
 * 원칙: 쓸 곳이 끝난 기록은 지운다. 법정 보존 기록(결제·환불·발주·거래·약관 동의)은 여기서 지우지 않는다.
 * 건수만 보려면 `storage retention --dry-run`.
 */
export const RETENTION_DAYS = {
  /** 이메일 인증을 마치지 않은 가입 신청(인증 메일은 1시간 유효, 로그인을 시도하면 다시 보낸다) */
  unverifiedSignups: 7,
  /** 만료된 로그인 세션 */
  expiredSessions: 1,
  /** 만료된 인증 코드(메일 확인·비밀번호 재설정·OAuth 인가 코드) */
  expiredVerifications: 1,
  /** 폐기·만료된 외부 AI 갱신·접근 토큰(연결 화면은 연결마다 최신 토큰만 본다) */
  oauthTokens: 1,
  /** 메일 발송 기록(종류·주소·제목·결과. 본문은 발송 즉시 지운다) */
  mailOutbox: 30,
  /** 같은 요청 다시 보내기(requestId)용 결과 기록 */
  requestReplay: 7,
  /** 외부 AI 화면 확인 요청: 만료 뒤 */
  aiPending: 7,
  /** 끝난 매장 PC 업무·절차 실행과 그 결과(파일 목록·엑셀 표·창 이름). 저장한 절차 자체는 남는다 */
  pcResults: 30,
  /** 사업체 알림·개인 알림(화면은 최근 것만 보여 준다) */
  notices: 90,
  /** 로그인 전 공개 문의(이름·연락처): 접수 후 1년 */
  publicInquiries: 365,
  /** 회원 문의·개선 요청: 처리 끝난 뒤 1년 */
  inquiries: 365,
  /** 고객 문의(모두의 AI 매장 서비스): 답변 뒤(미답변이면 작성 뒤) */
  storeMessages: 180,
  /** 내장 AI 이용량(토큰 수만) */
  aiUsage: 365,
  /** 업무 감사·보안 기록 */
  auditLogs: 730,
} as const;

const daysAgo = (now: Date, d: number) => new Date(now.getTime() - d * 86400_000);

export async function runRetention(db: Db, opts: { now?: Date; dryRun?: boolean } = {}) {
  const now = opts.now ?? new Date();
  const ago = (d: number) => daysAgo(now, d);
  const D = RETENTION_DAYS;
  const tokenDone = (t: typeof oauthRefreshToken | typeof oauthAccessToken) =>
    or(lt(t.revoked, ago(D.oauthTokens)), lt(t.expiresAt, ago(D.oauthTokens)));
  const targets: Record<string, { table: PgTable; where: SQL | undefined }> = {
    expiredSessions: { table: session, where: lt(session.expiresAt, ago(D.expiredSessions)) },
    expiredVerifications: { table: verification, where: lt(verification.expiresAt, ago(D.expiredVerifications)) },
    oauthAccessTokens: { table: oauthAccessToken, where: tokenDone(oauthAccessToken) },
    oauthRefreshTokens: { table: oauthRefreshToken, where: tokenDone(oauthRefreshToken) },
    // 연결(동의)이 없는 호출 상태: 해제·탈퇴 때 바로 지우지만 다른 길로 연결이 없어진 것도 정리한다
    aiConnectionUsage: {
      table: aiConnectionUsage,
      where: sql`not exists (select 1 from oauth_consent c where c.user_id = ${aiConnectionUsage.userId} and c.client_id = ${aiConnectionUsage.clientId})`,
    },
    mailOutbox: { table: mailOutbox, where: and(ne(mailOutbox.status, 'pending'), lt(mailOutbox.createdAt, ago(D.mailOutbox))) },
    importRequests: { table: importRequests, where: lt(importRequests.createdAt, ago(D.requestReplay)) },
    aiActionLogs: { table: aiActionLogs, where: lt(aiActionLogs.createdAt, ago(D.requestReplay)) },
    aiPending: { table: aiPendingActions, where: lt(aiPendingActions.expiresAt, ago(D.aiPending)) },
    // 절차 실행을 지우면 그 단계 업무도 함께 지워진다(run_id cascade)
    pcRuns: { table: pcProcedureRuns, where: and(inArray(pcProcedureRuns.status, ['completed', 'failed', 'cancelled', 'needs_review']), lt(pcProcedureRuns.createdAt, ago(D.pcResults))) },
    // 매장 PC 일회용 연결 코드(해시만, 2분 유효): 만료 뒤
    pcPairingCodes: { table: pcPairingCodes, where: lt(pcPairingCodes.expiresAt, ago(D.expiredVerifications)) },
    pcJobs: { table: pcJobs, where: and(isNull(pcJobs.runId), inArray(pcJobs.status, ['completed', 'failed', 'cancelled', 'needs_review']), lt(pcJobs.createdAt, ago(D.pcResults))) },
    notifications: { table: notifications, where: lt(notifications.createdAt, ago(D.notices)) },
    userNotices: { table: userNotices, where: lt(userNotices.createdAt, ago(D.notices)) },
    publicInquiries: { table: publicInquiries, where: lt(publicInquiries.createdAt, ago(D.publicInquiries)) },
    inquiries: { table: inquiries, where: and(ne(inquiries.status, 'open'), lt(inquiries.createdAt, ago(D.inquiries))) },
    storeMessages: { table: storeMessages, where: lt(storeMessages.lastAt, ago(D.storeMessages)) },
    aiUsage: { table: aiUsageLogs, where: lt(aiUsageLogs.createdAt, ago(D.aiUsage)) },
    auditLogs: { table: auditLogs, where: lt(auditLogs.createdAt, ago(D.auditLogs)) },
  };
  const counts: Record<string, number> = {};
  for (const [key, t] of Object.entries(targets)) {
    if (opts.dryRun) {
      const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(t.table).where(t.where);
      counts[key] = row?.n ?? 0;
    } else {
      const res = await db.delete(t.table).where(t.where);
      counts[key] = res.rowCount ?? 0;
    }
  }
  counts.unverifiedSignups = await purgeUnverifiedSignups(db, ago(D.unverifiedSignups), !!opts.dryRun);
  // 기간이 지난 체험 매장과 그 자료(trial.ts, 만든 날부터 TRIAL_DAYS)
  const trials = await purgeExpiredTrials(db, { now, dryRun: opts.dryRun });
  counts.expiredTrialStores = opts.dryRun ? trials.expired : trials.deleted;
  if (!opts.dryRun && Object.values(counts).some((n) => n > 0)) {
    await audit(db, { actorUserId: null, action: 'retention.purged', targetType: 'system', targetId: now.toISOString().slice(0, 10), detail: counts });
  }
  return { purged: !opts.dryRun, counts, days: RETENTION_DAYS };
}

/**
 * 이메일 인증을 마치지 않은 가입 신청(회원이 아님)을 지운다. 대상: 인증 안 됨·탈퇴 아님·기간 지남·
 * 사업체 구성원·운영자·소셜 로그인 연결이 없음. 업무 기록이 남아 있는 예전 계정은 외래키가 막으므로 건너뛴다.
 */
async function purgeUnverifiedSignups(db: Db, before: Date, dryRun: boolean) {
  const ids = (
    await db.execute<{ id: string }>(sql`
      select u.id from auth_user u
      where not u.email_verified and u.withdrawn_at is null and u.created_at < ${before}
        and not exists (select 1 from memberships m where m.user_id = u.id)
        and not exists (select 1 from platform_admins p where p.user_id = u.id)
        and not exists (select 1 from auth_account a where a.user_id = u.id and a.provider_id <> 'credential')
      limit 1000`)
  ).rows.map((r) => r.id);
  if (dryRun) return ids.length;
  let n = 0;
  for (const id of ids) {
    try {
      await db.transaction((tx) => tx.delete(user).where(eq(user.id, id)));
      n++;
    } catch {
      /* 업무 기록이 가리키는 계정: 남긴다 */
    }
  }
  return n;
}
