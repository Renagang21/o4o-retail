import type { NotificationKind } from '@o4o-retail/shared';
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { DbOrTx } from './db/client.js';
import { notificationSeen, notifications } from './db/schema/index.js';
import type { OrgScope } from './http/context.js';
import { queueNoticeMails } from './mail/outbox.js';

/**
 * 사업체 알림 남기기. 업무 처리와 같은 트랜잭션에서 부른다(처리가 취소되면 알림도 남지 않음).
 * 메시지에는 사업체 이름·상품명 정도만 넣고 개인정보(이메일·전화)는 넣지 않는다.
 */
export async function notify(
  db: DbOrTx,
  n: {
    orgId: string;
    kind: NotificationKind;
    message: string;
    audience?: 'all' | 'managers';
    targetType?: string;
    targetId?: string;
  },
) {
  await db.insert(notifications).values({
    orgId: n.orgId,
    kind: n.kind,
    message: n.message.slice(0, 300),
    audience: n.audience ?? 'all',
    targetType: n.targetType ?? null,
    targetId: n.targetId ?? null,
  });
  // 메일이 켜져 있으면 같은 트랜잭션에서 알림 메일도 쌓는다
  await queueNoticeMails(db, { orgId: n.orgId, kind: n.kind, message: n.message.slice(0, 300), audience: n.audience ?? 'all' });
}

const audiences = (scope: OrgScope) => (scope.role === 'staff' ? ['all'] : ['all', 'managers']);

/** 최근 알림 50개와 안 읽은 수 */
export async function listNotifications(db: DbOrTx, scope: OrgScope) {
  const [seen] = await db
    .select({ seenAt: notificationSeen.seenAt })
    .from(notificationSeen)
    .where(and(eq(notificationSeen.orgId, scope.org.id), eq(notificationSeen.userId, scope.actor.userId)));
  const visible = and(eq(notifications.orgId, scope.org.id), inArray(notifications.audience, audiences(scope)));
  const items = await db
    .select({
      id: notifications.id,
      kind: notifications.kind,
      message: notifications.message,
      targetType: notifications.targetType,
      targetId: notifications.targetId,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(visible)
    .orderBy(desc(notifications.createdAt))
    .limit(50);
  const [{ unread }] = (await db
    .select({ unread: sql<number>`count(*)::int` })
    .from(notifications)
    .where(seen ? and(visible, gt(notifications.createdAt, seen.seenAt)) : visible)) as [{ unread: number }];
  const seenAt = seen?.seenAt ?? null;
  return {
    unread,
    seenAt,
    items: items.map((i) => ({ ...i, unread: !seenAt || i.createdAt > seenAt })),
  };
}

/**
 * 읽음 표시. upTo(화면에 보인 가장 최근 알림 시각)를 주면 그때까지만 읽음으로 한다(목록을 받은 뒤 온 알림은 남긴다).
 * 읽은 시점은 뒤로 가지 않는다.
 */
export async function markNotificationsSeen(db: DbOrTx, scope: OrgScope, upTo?: Date) {
  const now = new Date();
  // 화면에 온 시각은 밀리초까지라 DB(마이크로초)의 그 알림이 남지 않게 1ms 더한다
  const at = upTo && upTo.getTime() + 1 < now.getTime() ? new Date(upTo.getTime() + 1) : now;
  const [row] = await db
    .insert(notificationSeen)
    .values({ orgId: scope.org.id, userId: scope.actor.userId, seenAt: at })
    .onConflictDoUpdate({
      target: [notificationSeen.orgId, notificationSeen.userId],
      set: { seenAt: sql`greatest(${notificationSeen.seenAt}, excluded.seen_at)` },
    })
    .returning({ seenAt: notificationSeen.seenAt });
  return { seenAt: row!.seenAt };
}
