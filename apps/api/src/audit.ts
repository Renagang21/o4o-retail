import type { DbOrTx } from './db/client.js';
import { auditLogs } from './db/schema/index.js';

export async function audit(
  db: DbOrTx,
  entry: {
    /** 갱신 작업처럼 사람이 아닌 실행은 null */
    actorUserId: string | null;
    orgId?: string | null;
    action: string;
    targetType: string;
    targetId: string;
    detail?: Record<string, unknown>;
  },
) {
  await db.insert(auditLogs).values({
    actorUserId: entry.actorUserId,
    orgId: entry.orgId ?? null,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    detail: entry.detail ?? null,
  });
}
