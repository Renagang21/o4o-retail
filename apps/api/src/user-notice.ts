import { userNoticeKindLabel, type UserNoticeKind } from '@o4o-retail/shared';
import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { DbOrTx } from './db/client.js';
import { userNotices } from './db/schema/index.js';
import { queueUserMail } from './mail/outbox.js';

/**
 * 내 알림 남기기. 업무 처리와 같은 처리 단위(트랜잭션)에서 부른다.
 * 승인 대기·해제된 사람도 볼 수 있게 사업체가 아니라 사람에게 남기고, 메일 대기열에도 넣는다.
 */
export async function noticeUser(db: DbOrTx, n: { userId: string; kind: UserNoticeKind; message: string; orgId?: string | null; orgName?: string; path?: string; mail?: boolean }) {
  const message = n.message.slice(0, 300);
  await db.insert(userNotices).values({ userId: n.userId, kind: n.kind, message, orgId: n.orgId ?? null });
  // 같은 내용을 다른 경로(사업체 알림 메일)로 이미 보내면 mail: false 로 화면 알림만 남긴다
  if (n.mail === false) return;
  await queueUserMail(db, { userId: n.userId, kind: n.kind, label: userNoticeKindLabel[n.kind], message, context: n.orgName ?? '내 계정', path: n.path ?? (n.orgId ? `/?org=${encodeURIComponent(n.orgId)}` : '/') });
}

export async function listUserNotices(db: DbOrTx, userId: string) {
  const items = await db
    .select({ id: userNotices.id, kind: userNotices.kind, message: userNotices.message, orgId: userNotices.orgId, readAt: userNotices.readAt, createdAt: userNotices.createdAt })
    .from(userNotices)
    .where(eq(userNotices.userId, userId))
    .orderBy(desc(userNotices.createdAt))
    .limit(50);
  return { unread: await unreadUserNotices(db, userId), items };
}

export async function unreadUserNotices(db: DbOrTx, userId: string) {
  const [r] = await db.select({ n: count() }).from(userNotices).where(and(eq(userNotices.userId, userId), isNull(userNotices.readAt)));
  return Number(r?.n ?? 0);
}

/** 읽음: 화면에 보인 알림만(ids) */
export async function readUserNotices(db: DbOrTx, userId: string, ids: string[]) {
  if (!ids.length) return { read: 0 };
  const rows = await db
    .update(userNotices)
    .set({ readAt: new Date() })
    .where(and(eq(userNotices.userId, userId), inArray(userNotices.id, ids), isNull(userNotices.readAt)))
    .returning({ id: userNotices.id });
  return { read: rows.length };
}
