import { adminScreen, canDoAdminWork, normalizeDuties, type AdminGrant, type AdminWorkKey } from '@o4o-retail/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { opsAlertState, operatorKakaoConnections, platformAdmins, user } from '../db/schema/index.js';
import { jobStatus, type JobName } from '../jobs.js';
import type { Mailer } from '../mail/mailer.js';
import { sendDirect } from '../mail/outbox.js';
import { opsAlertMail } from '../mail/templates.js';
import { adminOverview, overviewWork } from './support.js';
import { KakaoGatewayError, memoText, type GrantBox, type KakaoGateway } from '../ops-kakao.js';
import { kstDate, kstHour } from '../time.js';
import { serviceName } from '../service-name.js';

/*
 * 운영자 알림(대표자 결정 2026-12-09: 관리자 대시보드 · 이메일 · 운영자 카카오톡).
 * - 급한 알림: 정기 작업 실패·늦음. 내용이 바뀔 때마다(같은 내용은 6시간에 한 번) 보낸다.
 * - 하루 요약: 처리 대기(사업체 승인·상품 검수·문의·탈퇴 요청 등). 한국 시각 9시 이후 하루 한 번.
 * 메일 발송 작업(10분마다)에서 함께 돈다. 이메일·카카오톡이 꺼져 있어도 관리자 화면에는 항상 보인다.
 */

export interface OpsAlert {
  key: string;
  level: 'urgent' | 'pending';
  message: string;
  count?: number;
  /** 관리자 화면에서 열 곳(화면 등록부 주소) */
  path: string;
  /** 이 일을 처리하는 업무: 담당자에게만 보이고 보낸다 */
  work: AdminWorkKey;
}

/**
 * 알림 목록. grant 를 주면 그 사람이 처리할 수 있는 일만 남긴다(운영자는 담당 업무만, 정기 작업 오류는 전체 관리자만).
 */
export async function operatorAlerts(db: Db, now = new Date(), grant?: AdminGrant, checked?: readonly JobName[]): Promise<OpsAlert[]> {
  const out: OpsAlert[] = [];
  // 정기 작업 실패·지연은 시스템 상태 화면에서 확인한다
  const system = adminScreen('admin.system').path;
  const { jobs } = await jobStatus(db, now, checked);
  for (const j of jobs) {
    if (j.lastStatus === 'failed') out.push({ key: `job-failed:${j.job}`, level: 'urgent', message: `정기 작업 실패: ${j.label}`, path: system, work: 'admin.system' });
    else if (j.stale) out.push({ key: `job-stale:${j.job}`, level: 'urgent', message: `정기 작업 지연(마지막 성공이 오래됨): ${j.label}`, path: system, work: 'admin.system' });
  }
  const o = await adminOverview(db, now);
  for (const k of Object.keys(overviewWork) as (keyof typeof o)[]) {
    const { label, screen, work } = overviewWork[k];
    if (o[k] > 0) out.push({ key: `pending:${k}`, level: 'pending', message: `${label} ${o[k]}건`, count: o[k], path: adminScreen(screen).path, work });
  }
  return grant ? out.filter((a) => canDoAdminWork(grant, a.work)) : out;
}

/**
 * 알림 링크가 열 화면: 모두 같은 화면에서 처리하면 그 화면(대기 목록·시스템 상태),
 * 여러 화면에 걸친 요약이면 운영 홈의 '오늘 할 일'(종류별 대기 건수와 각 목록 링크).
 */
export function alertPath(items: Pick<OpsAlert, 'path'>[]): string {
  const paths = new Set(items.map((i) => i.path));
  return paths.size === 1 ? [...paths][0]! : adminScreen('ops.home').path;
}

export interface OpsAlertDeps {
  mailer: Mailer | null;
  kakao: KakaoGateway | null;
  box: GrantBox | null;
  appOrigin: string;
  kakaoDailyLimit: number;
  now?: Date;
  /** 점검할 정기 작업(expectedJobs). 없으면 전부 */
  jobs?: readonly JobName[];
}

const kstDay = kstDate;

/** 알림을 판단해 보낸다. 결과는 건수만(주소·내용 없음) */
export async function runOpsAlerts(db: Db, deps: OpsAlertDeps) {
  const now = deps.now ?? new Date();
  const alerts = await operatorAlerts(db, now, undefined, deps.jobs);
  const urgent = alerts.filter((a) => a.level === 'urgent');
  const pending = alerts.filter((a) => a.level === 'pending');
  const result = { urgent: urgent.length, pending: pending.length, urgentSent: false, digestSent: false, emails: 0, kakao: 0, kakaoFailed: 0 };

  // 급한 알림: 묶음 내용(signature)이 바뀌었거나, 같은 내용이 6시간 넘게 이어지면 다시
  const signature = urgent.map((a) => a.key).sort().join('|');
  const [state] = await db.select().from(opsAlertState).where(eq(opsAlertState.key, 'urgent'));
  const repeatDue = state && state.signature === signature && now.getTime() - state.sentAt.getTime() > 6 * 3600_000;
  if (signature && (!state || state.signature !== signature || repeatDue)) {
    const r = await deliver(db, deps, now, `운영 확인 필요 ${urgent.length}건`, urgent);
    Object.assign(result, { urgentSent: true, emails: result.emails + r.emails, kakao: result.kakao + r.kakao, kakaoFailed: result.kakaoFailed + r.kakaoFailed });
  }
  if (!state || state.signature !== signature || repeatDue) {
    await db
      .insert(opsAlertState)
      .values({ key: 'urgent', signature, sentAt: now })
      .onConflictDoUpdate({ target: opsAlertState.key, set: { signature, sentAt: now } });
  }

  // 하루 요약: 한국 시각 9시 이후 하루 한 번(처리 대기가 있을 때만)
  const digestKey = `digest:${kstDay(now)}`;
  if (pending.length && kstHour(now) >= 9) {
    const claimed = await db.insert(opsAlertState).values({ key: digestKey, signature: pending.map((a) => a.key).join('|'), sentAt: now }).onConflictDoNothing().returning();
    if (claimed.length) {
      const r = await deliver(db, deps, now, `오늘 처리 대기 ${pending.reduce((n, a) => n + (a.count ?? 0), 0)}건`, pending);
      Object.assign(result, { digestSent: true, emails: result.emails + r.emails, kakao: result.kakao + r.kakao, kakaoFailed: result.kakaoFailed + r.kakaoFailed });
    }
  }
  // 오래된 하루 요약 기록 정리(30일)
  await db.delete(opsAlertState).where(and(sql`${opsAlertState.key} like 'digest:%'`, sql`${opsAlertState.sentAt} < ${new Date(now.getTime() - 30 * 86_400_000)}`));
  return result;
}

async function deliver(db: Db, deps: OpsAlertDeps, now: Date, title: string, items: OpsAlert[]) {
  const admins = await db
    .select({ id: user.id, email: user.email, role: platformAdmins.role, duties: platformAdmins.duties })
    .from(platformAdmins)
    .innerJoin(user, eq(user.id, platformAdmins.userId))
    .where(and(isNull(platformAdmins.revokedAt), isNull(user.withdrawnAt)));
  let emails = 0;
  let kakao = 0;
  let kakaoFailed = 0;
  for (const a of admins) {
    // 받는 사람마다 자기 담당 일만(없으면 보내지 않는다)
    const grant: AdminGrant = { role: a.role === 'admin' ? 'admin' : 'operator', duties: normalizeDuties(a.duties) };
    const mine = items.filter((i) => canDoAdminWork(grant, i.work));
    if (!mine.length) continue;
    const url = `${deps.appOrigin}${alertPath(mine)}`;
    const heading = mine.length === items.length ? title : `${title.replace(/ \d+건$/, '')} ${mine.reduce((n, i) => n + (i.count ?? 1), 0)}건`;
    if (deps.mailer && (await sendDirect(db, deps.mailer, 'ops.alert', opsAlertMail(a.email, heading, mine.map((i) => i.message), url), { userId: a.id }))) emails++;
    if (deps.kakao && deps.box) {
      const text = memoText(`[${serviceName()} 운영] ${heading}: ${mine.map((i) => i.message).join(', ')}`, url);
      const r = await sendOperatorKakao(db, deps, a.id, text, now);
      if (r === 'sent') kakao++;
      else if (r === 'failed') kakaoFailed++;
    }
  }
  return { emails, kakao, kakaoFailed };
}

/**
 * 운영자 한 사람에게 카카오톡 한 건. 연결이 없거나 하루 한도를 넘으면 건너뛴다.
 * 토큰이 1분 안에 끝나면 먼저 갱신하고, 갱신이 실패하면 '다시 연결 필요'로 표시한다(관리자 화면에 보임).
 */
export async function sendOperatorKakao(db: Db, deps: Pick<OpsAlertDeps, 'kakao' | 'box' | 'kakaoDailyLimit'>, userId: string, text: string, now = new Date()) {
  if (!deps.kakao || !deps.box) return 'skipped' as const;
  const [c] = await db.select().from(operatorKakaoConnections).where(eq(operatorKakaoConnections.userId, userId));
  if (!c?.credentialCipher) return 'skipped' as const;
  const day = kstDay(now);
  const count = c.sentDay === day ? c.sentCount : 0;
  if (count >= deps.kakaoDailyLimit) return 'skipped' as const;
  try {
    let g = deps.box.open(userId, c.credentialCipher);
    if (g.expires <= now.getTime() + 60_000) {
      try {
        g = await deps.kakao.refresh(g);
      } catch (err) {
        // 갱신 요청을 보내지도 못했으면 다음에 다시, 보낸 뒤 실패면 예전 토큰을 믿을 수 없으니 다시 연결
        if (!(err instanceof KakaoGatewayError && err.code === 'REFRESH_NOT_SUBMITTED')) {
          await db.update(operatorKakaoConnections).set({ credentialCipher: null, problem: 'reconnect_required', lastError: '토큰 갱신 실패', updatedAt: now }).where(eq(operatorKakaoConnections.userId, userId));
        }
        return 'failed' as const;
      }
      await db.update(operatorKakaoConnections).set({ credentialCipher: deps.box.seal(userId, g), updatedAt: now }).where(eq(operatorKakaoConnections.userId, userId));
    }
    await deps.kakao.send(g.access, text);
    await db
      .update(operatorKakaoConnections)
      .set({ sentDay: day, sentCount: count + 1, lastSentAt: now, lastError: null, updatedAt: now })
      .where(eq(operatorKakaoConnections.userId, userId));
    return 'sent' as const;
  } catch (err) {
    const code = err instanceof KakaoGatewayError ? err.code : 'SEND_FAILED';
    const reconnect = code === 'GATEWAY_AUTH_REJECTED';
    await db
      .update(operatorKakaoConnections)
      .set({ lastError: code, ...(reconnect ? { credentialCipher: null, problem: 'reconnect_required' } : {}), updatedAt: now })
      .where(eq(operatorKakaoConnections.userId, userId));
    return 'failed' as const;
  }
}

/**
 * 회원 카카오톡 알림: 연결한 사람에게 지난번 살핀 뒤 생긴 내 알림·사업체 알림의 **건수만** 한 통으로 보낸다(내용은 O4O 에서 본다).
 * 메일 발송 작업(10분마다)에서 돈다. 보내지 못하면 다음 번에 다시 센다. 하루 한도는 운영자 알림과 같이 센다.
 */
export async function runMemberKakao(db: Db, deps: Pick<OpsAlertDeps, 'kakao' | 'box' | 'kakaoDailyLimit' | 'appOrigin'>, now = new Date()) {
  const out = { kakao: 0, kakaoFailed: 0 };
  if (!deps.kakao || !deps.box) return out;
  // 이 기능 전에 연결한 사람은 지금부터 센다
  await db.update(operatorKakaoConnections).set({ noticeCheckedAt: now }).where(and(isNull(operatorKakaoConnections.noticeCheckedAt), sql`${operatorKakaoConnections.credentialCipher} is not null`));
  const rows = (
    await db.execute<{ user_id: string; n: number }>(sql`
      select c.user_id,
        (select count(*) from user_notices u where u.user_id = c.user_id and u.created_at > c.notice_checked_at and u.created_at <= ${now})::int
        + (select count(*) from notifications n join memberships m on m.org_id = n.org_id and m.user_id = c.user_id and m.status = 'active'
            where n.created_at > c.notice_checked_at and n.created_at <= ${now} and (n.audience = 'all' or m.role in ('owner', 'manager')))::int as n
      from operator_kakao_connections c
      where c.credential_cipher is not null and c.notice_checked_at < ${now}`)
  ).rows;
  for (const r of rows) {
    if (r.n > 0) {
      const res = await sendOperatorKakao(db, deps, r.user_id, memoText(`[${serviceName()}] 새 알림 ${r.n}건이 있습니다.`, `${deps.appOrigin}/my`), now);
      if (res === 'failed') {
        out.kakaoFailed++;
        continue;
      }
      if (res === 'sent') out.kakao++;
    }
    await db.update(operatorKakaoConnections).set({ noticeCheckedAt: now }).where(eq(operatorKakaoConnections.userId, r.user_id));
  }
  return out;
}
