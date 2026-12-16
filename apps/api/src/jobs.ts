import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import type { Db } from './db/client.js';
import { jobRuns, requestLimits } from './db/schema/index.js';

/**
 * 정기 작업 이름과 기대 주기. 마지막 성공이 이 시간보다 오래되면 운영자 화면에 ‘늦음’으로 표시한다.
 * 주기는 deploy.yml·DEPLOY 문서의 Cloud Scheduler 설정과 맞춘다.
 */
export const JOBS = {
  'billing-renew': { label: '자동결제·계약 처리(하루 1번)', staleHours: 26 },
  'storage-purge': { label: '파일 정리·보존기간 정리(하루 1번)', staleHours: 26 },
  'mail-dispatch': { label: '알림 메일 발송(10분마다)', staleHours: 1 },
  reminders: { label: '마감 하루 전 알림(하루 1번, 자동결제 작업과 함께)', staleHours: 26 },
  'ops-alerts': { label: '운영자 알림 판단·발송(10분마다, 메일 발송 작업과 함께)', staleHours: 1 },
  'pc-leases': { label: 'PC 업무 응답 없음 정리(10분마다, 메일 발송 작업과 함께)', staleHours: 1 },
} as const;
export type JobName = keyof typeof JOBS;
const ALL_JOBS = Object.keys(JOBS) as JobName[];

/** 구독을 운영하는 서비스에만 있는 작업(retailtok 에는 자동결제 스케줄러가 없다) */
const SUBSCRIPTION_JOBS: readonly JobName[] = ['billing-renew', 'reminders'];

/**
 * 이 서비스가 실제로 돌리는 작업(운영자 화면·알림이 점검할 것). 서버와 메일 발송 작업이 같은 규칙을 쓴다.
 * - 구독이 없는 서비스(retailtok): 자동결제·마감 알림 작업 없음.
 * - 메일(SMTP) 미설정: 메일 발송 작업은 기록 없이 건너뛰므로 점검하지 않는다(메일 꺼짐은 시스템 상태 '연동 설정'에 보인다).
 */
export const expectedJobs = (o: { subscription: boolean; mail: boolean }): readonly JobName[] =>
  ALL_JOBS.filter((j) => (o.subscription || !SUBSCRIPTION_JOBS.includes(j)) && (o.mail || j !== 'mail-dispatch'));

const MAX_DETAIL = 4000;

/** 작업 하나를 실행하며 시작·끝·결과(건수 요약)·실패를 남긴다. 실패는 기록한 뒤 다시 던진다 */
export async function recordJobRun<T>(db: Db, job: JobName, run: () => Promise<T>): Promise<T> {
  const [row] = await db.insert(jobRuns).values({ job }).returning({ id: jobRuns.id });
  try {
    const result = await run();
    const text = JSON.stringify(result ?? null);
    await db
      .update(jobRuns)
      .set({ status: 'ok', finishedAt: new Date(), detail: text.length <= MAX_DETAIL ? (result as object) : { truncated: true } })
      .where(eq(jobRuns.id, row!.id));
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db
      .update(jobRuns)
      .set({ status: 'failed', finishedAt: new Date(), error: message.slice(0, 1000) })
      .where(eq(jobRuns.id, row!.id))
      .catch(() => undefined);
    throw err;
  }
}

/** 운영자 화면: 작업별 마지막 실행·마지막 성공·최근 7일 실패 수·늦음 여부, 최근 실행 30건 */
export async function jobStatus(db: Db, now = new Date(), checked: readonly JobName[] = ALL_JOBS) {
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const jobs = await Promise.all(
    checked.map(async (job) => {
      const [last] = await db.select().from(jobRuns).where(eq(jobRuns.job, job)).orderBy(desc(jobRuns.startedAt)).limit(1);
      const [lastOk] = await db
        .select({ finishedAt: jobRuns.finishedAt })
        .from(jobRuns)
        .where(and(eq(jobRuns.job, job), eq(jobRuns.status, 'ok')))
        .orderBy(desc(jobRuns.startedAt))
        .limit(1);
      const [failed] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(jobRuns)
        .where(and(eq(jobRuns.job, job), eq(jobRuns.status, 'failed'), gte(jobRuns.startedAt, weekAgo)));
      const okAt = lastOk?.finishedAt ?? null;
      const stale = !okAt || now.getTime() - okAt.getTime() > JOBS[job].staleHours * 3_600_000;
      return {
        job,
        label: JOBS[job].label,
        lastStatus: last?.status ?? null,
        lastStartedAt: last?.startedAt ?? null,
        lastError: last?.status === 'failed' ? last.error : null,
        lastOkAt: okAt,
        failures7d: failed?.n ?? 0,
        stale,
      };
    }),
  );
  const recent = await db.select().from(jobRuns).orderBy(desc(jobRuns.startedAt)).limit(30);
  return { jobs, recent };
}

/** 운영 기록 정리(개인정보 아님): 요청 제한 계수 1일, 작업 기록 90일 */
export async function purgeOpsRecords(db: Db, now = new Date()) {
  const limits = await db.delete(requestLimits).where(lt(requestLimits.windowStart, new Date(now.getTime() - 86_400_000))).returning({ k: requestLimits.key });
  const runs = await db.delete(jobRuns).where(lt(jobRuns.startedAt, new Date(now.getTime() - 90 * 86_400_000))).returning({ id: jobRuns.id });
  return { requestLimits: limits.length, jobRuns: runs.length };
}
