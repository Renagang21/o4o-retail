import type { AdminTaskKindKey } from '@o4o-retail/shared';
import { and, eq } from 'drizzle-orm';
import type { DbOrTx } from './db/client.js';
import { adminTaskMarks } from './db/schema/index.js';

/**
 * 처리 업무가 실제로 끝났을 때(승인·반려·답변 등) 확인 중·보류·보완 요청 표시를 지운다.
 * 각 업무 모듈의 처리 함수가 같은 트랜잭션 안에서 부른다. 처리 이력은 감사 기록에 남는다.
 */
export async function finishAdminTask(db: DbOrTx, kind: AdminTaskKindKey, targetId: string) {
  await db.delete(adminTaskMarks).where(and(eq(adminTaskMarks.kind, kind), eq(adminTaskMarks.targetId, targetId)));
}
