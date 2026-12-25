import { mailedNotificationKinds, notificationKindLabel, requiredNoticeKinds, type NotificationKind } from '@o4o-retail/shared';
import { demoBlockedEmails } from '../demo.js';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Db, DbOrTx } from '../db/client.js';
import { mailOutbox, memberships, organizations, user, userMailPrefs } from '../db/schema/index.js';
import { safeMailError, type Mailer, type MailMessage } from './mailer.js';
import { noticeMail, userNoticeMail } from './templates.js';

/*
 * 메일 대기열.
 * - 업무 알림: notify() 와 같은 트랜잭션에서 수신자별로 'pending' 행을 쌓는다(처리가 취소되면 메일도 없음).
 *   요청 직후 한 번, 그리고 정기 작업(o4o-retail-mail)이 보낸다. 실패하면 늦춰 가며 5번까지 다시 보낸다.
 * - 수신자: 해당 사업체의 활성 구성원 중 이메일 인증을 마치고 알림 메일을 끄지 않은 사람.
 *   관리자용 알림(audience=managers)은 경영자·관리자에게만.
 */
export const MAX_ATTEMPTS = 5;
/** 발송이 끝나면(보냄·포기·건너뜀) 본문을 지운다. 기록에는 종류·주소·제목·결과만 남는다 */
const NO_BODY = { bodyText: null, bodyHtml: null };

/** 이 프로세스의 메일 설정(buildApp·작업 스크립트가 정한다). 메일이 꺼져 있으면 대기열에 쌓지 않는다 */
const config = { enabled: false, appOrigin: 'http://localhost:5173' };
export function configureMail(c: { enabled: boolean; appOrigin: string }) {
  config.enabled = c.enabled;
  config.appOrigin = c.appOrigin.replace(/\/$/, '');
}
export const mailEnabled = () => config.enabled;
export const appLink = (path: string) => `${config.appOrigin}${path}`;

export async function queueNoticeMails(
  db: DbOrTx,
  n: { orgId: string; kind: NotificationKind; message: string; audience: 'all' | 'managers' },
) {
  if (!config.enabled || !mailedNotificationKinds.includes(n.kind)) return 0;
  const required = requiredNoticeKinds.includes(n.kind);
  const roles = n.audience === 'managers' ? (['owner', 'manager'] as const) : (['owner', 'manager', 'staff'] as const);
  const recipients = await db
    .select({ userId: user.id, email: user.email, orgName: organizations.name })
    .from(memberships)
    .innerJoin(user, eq(user.id, memberships.userId))
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .leftJoin(userMailPrefs, eq(userMailPrefs.userId, user.id))
    .where(
      and(
        eq(memberships.orgId, n.orgId),
        eq(memberships.status, 'active'),
        inArray(memberships.role, [...roles]),
        // 법적 고지(자동결제·이용료 변경·계약 해지)는 수신 설정·인증 여부와 관계없이 보낸다.
        required ? undefined : eq(user.emailVerified, true),
        required ? undefined : sql`coalesce(${userMailPrefs.notifyEmail}, true)`,
      ),
    );
  if (!recipients.length) return 0;
  const url = appLink(`/?org=${encodeURIComponent(n.orgId)}`);
  await db.insert(mailOutbox).values(
    recipients.map((r) => {
      const m = noticeMail(r.email, r.orgName, notificationKindLabel[n.kind], n.message, url, required);
      return { kind: `notice:${n.kind}`, toEmail: r.email, userId: r.userId, orgId: n.orgId, subject: m.subject, bodyText: m.text, bodyHtml: m.html };
    }),
  );
  hint.pending = true;
  return recipients.length;
}

/**
 * 한 사람에게 가는 알림 메일(내 알림·크리에이터 알림). 사업체 알림과 같은 대기열·수신 설정을 따른다.
 * 이메일 인증을 마치고 알림 메일을 끄지 않은 사람에게만.
 */
export async function queueUserMail(db: DbOrTx, n: { userId: string; kind: string; label: string; message: string; context: string; path?: string }) {
  if (!config.enabled) return 0;
  const [r] = await db
    .select({ email: user.email })
    .from(user)
    .leftJoin(userMailPrefs, eq(userMailPrefs.userId, user.id))
    .where(and(eq(user.id, n.userId), eq(user.emailVerified, true), sql`${user.withdrawnAt} is null`, sql`coalesce(${userMailPrefs.notifyEmail}, true)`));
  if (!r) return 0;
  const m = userNoticeMail(r.email, n.context, n.label, n.message, appLink(n.path ?? '/'));
  await db.insert(mailOutbox).values({ kind: `user:${n.kind}`, toEmail: r.email, userId: n.userId, orgId: null, subject: m.subject, bodyText: m.text, bodyHtml: m.html });
  hint.pending = true;
  return 1;
}

/** 본인이 요청한 인증 메일 종류(auth.ts). 시험용 계정에도 보내고 Demo 에는 보내지 않는다 */
export const SELF_AUTH_MAIL: ReadonlySet<string> = new Set(['auth.reset', 'auth.verify']);

/** 주소 가운데 시험용 계정(auth_user.sandbox)의 주소 */
async function testAccountEmails(db: DbOrTx, emails: string[]) {
  if (!emails.length) return new Set<string>();
  const rows = await db.select({ email: user.email }).from(user).where(and(inArray(user.email, [...new Set(emails.map((e) => e.toLowerCase()))]), eq(user.sandbox, true)));
  // 공용 체험(Demo) 계정 주소도 보내지 않는다. 지정 운영자 주소(DEMO_MAIL_ALLOW)만 예외(demo.ts, 꺼져 있으면 빈 집합)
  const demo = await demoBlockedEmails(db, emails);
  return new Set([...rows.map((r) => r.email.toLowerCase()), ...demo]);
}

/** 대기 중인 알림 메일을 보낸다. 여러 인스턴스가 함께 돌아도 같은 행을 두 번 잡지 않는다 */
export async function dispatchMail(db: Db, mailer: Mailer, opts: { limit?: number; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const limit = opts.limit ?? 20;
  // 먼저 잡아 두고(다음 시도 시각을 미뤄 다른 실행이 못 잡게) 트랜잭션 밖에서 보낸다
  const claimed = await db
    .update(mailOutbox)
    .set({ attempts: sql`${mailOutbox.attempts} + 1`, nextAttemptAt: new Date(now.getTime() + 10 * 60_000) })
    .where(
      inArray(
        mailOutbox.id,
        db
          .select({ id: mailOutbox.id })
          .from(mailOutbox)
          .where(and(eq(mailOutbox.status, 'pending'), lte(mailOutbox.nextAttemptAt, now)))
          .orderBy(mailOutbox.createdAt)
          .limit(limit)
          .for('update', { skipLocked: true }),
      ),
    )
    .returning();
  let sent = 0;
  let failed = 0;
  // 시험용 계정 주소로는 보내지 않는다(직역 시험 계정은 실제 메일 주소일 수 있다)
  const testAddrs = await testAccountEmails(db, claimed.map((r) => r.toEmail));
  for (const row of claimed) {
    if (testAddrs.has(row.toEmail.toLowerCase())) {
      await db.update(mailOutbox).set({ status: 'skipped', lastError: 'test account', ...NO_BODY }).where(eq(mailOutbox.id, row.id));
      continue;
    }
    if (!row.bodyText || !row.bodyHtml) {
      await db.update(mailOutbox).set({ status: 'skipped', lastError: 'no body' }).where(eq(mailOutbox.id, row.id));
      continue;
    }
    try {
      await mailer.send({ to: row.toEmail, subject: row.subject, text: row.bodyText, html: row.bodyHtml });
      // 보낸 뒤에는 본문을 쓸 곳이 없다: 바로 비운다
      await db.update(mailOutbox).set({ status: 'sent', sentAt: new Date(), lastError: null, ...NO_BODY }).where(eq(mailOutbox.id, row.id));
      sent++;
    } catch (err) {
      failed++;
      const giveUp = row.attempts >= MAX_ATTEMPTS;
      // 1·2·4·8분 뒤 다시
      const delay = 60_000 * 2 ** Math.max(0, row.attempts - 1);
      await db
        .update(mailOutbox)
        .set({ status: giveUp ? 'failed' : 'pending', lastError: safeMailError(err), nextAttemptAt: new Date(now.getTime() + delay), ...(giveUp ? NO_BODY : {}) })
        .where(eq(mailOutbox.id, row.id));
    }
  }
  return { claimed: claimed.length, sent, failed };
}

/**
 * 인증·비밀번호 찾기·초대 메일: 바로 보내고 결과만 남긴다(본문은 저장하지 않음).
 * 실패해도 예외를 던지지 않는다. 사용자에게는 같은 응답을 준다(계정 존재 여부를 드러내지 않기 위해).
 */
export async function sendDirect(
  db: DbOrTx,
  mailer: Mailer | null,
  kind: string,
  message: MailMessage,
  ids: { userId?: string | null; orgId?: string | null } = {},
) {
  if (!mailer) return false;
  // 본인이 요청한 인증 메일(비밀번호 재설정·이메일 인증)은 시험용(sandbox) 계정에도 보낸다(그 계정의 유일한 복구 경로).
  // 업무 알림은 그대로 보내지 않고, 공용 Demo 주소는 어떤 메일도 보내지 않는다(o4o-management #45 8055624947 D1)
  const blocked = SELF_AUTH_MAIL.has(kind) ? await demoBlockedEmails(db, [message.to]) : await testAccountEmails(db, [message.to]);
  if (blocked.size) {
    await db.insert(mailOutbox).values({ kind, toEmail: message.to, userId: ids.userId ?? null, orgId: ids.orgId ?? null, subject: message.subject, status: 'skipped', lastError: 'test account' });
    return false;
  }
  const [row] = await db
    .insert(mailOutbox)
    .values({ kind, toEmail: message.to, userId: ids.userId ?? null, orgId: ids.orgId ?? null, subject: message.subject, status: 'pending', attempts: 1 })
    .returning({ id: mailOutbox.id });
  try {
    await mailer.send(message);
    await db.update(mailOutbox).set({ status: 'sent', sentAt: new Date() }).where(eq(mailOutbox.id, row!.id));
    return true;
  } catch (err) {
    await db.update(mailOutbox).set({ status: 'failed', lastError: safeMailError(err) }).where(eq(mailOutbox.id, row!.id));
    return false;
  }
}

/** 요청 처리 중 알림 메일이 쌓였는지 표시(응답 뒤 한 번 보내기용) */
export const hint = { pending: false };
let running: Promise<unknown> | null = null;
/** 응답을 보낸 뒤 대기 중인 메일을 한 번 보낸다. 동시에 한 번만 돈다. 못 보낸 것은 정기 작업이 보낸다 */
export function kickDispatch(db: Db, mailer: Mailer, log: (err: unknown) => void) {
  if (!hint.pending || running) return;
  hint.pending = false;
  running = dispatchMail(db, mailer)
    .catch(log)
    .finally(() => {
      running = null;
    });
}

/** 응답 뒤 보내기가 돌고 있으면 끝날 때까지 기다린다(시험·종료용) */
export async function mailIdle() {
  while (running) await running;
}

/** 운영자 화면: 최근 메일 기록(주소는 가린다) */
export async function recentMail(db: DbOrTx, limit = 100) {
  const rows = await db
    .select({
      id: mailOutbox.id,
      kind: mailOutbox.kind,
      toEmail: mailOutbox.toEmail,
      subject: mailOutbox.subject,
      status: mailOutbox.status,
      attempts: mailOutbox.attempts,
      lastError: mailOutbox.lastError,
      createdAt: mailOutbox.createdAt,
      sentAt: mailOutbox.sentAt,
    })
    .from(mailOutbox)
    .orderBy(sql`${mailOutbox.createdAt} desc`)
    .limit(limit);
  const [counts] = await db
    .select({
      pending: sql<number>`count(*) filter (where ${mailOutbox.status} = 'pending')::int`,
      failed: sql<number>`count(*) filter (where ${mailOutbox.status} = 'failed')::int`,
      sent24h: sql<number>`count(*) filter (where ${mailOutbox.status} = 'sent' and ${mailOutbox.sentAt} > now() - interval '24 hours')::int`,
    })
    .from(mailOutbox);
  return { items: rows.map((r) => ({ ...r, toEmail: maskEmail(r.toEmail) })), counts };
}

export function maskEmail(email: string) {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 2)}${'*'.repeat(Math.max(1, Math.min(6, local.length - 2)))}@${domain}`;
}
