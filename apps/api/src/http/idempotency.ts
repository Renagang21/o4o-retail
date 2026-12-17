import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { importRequests } from '../db/schema/index.js';
import { conflict } from './errors.js';

/*
 * requestId 재전송 처리(같은 요청이면 같은 결과). import_requests 표를 쓰는 일괄·저장 작업이 함께 쓴다.
 * - 지문에는 작업 이름을 넣는다. 같은 requestId·같은 입력이라도 다른 작업이면 다른 요청이다.
 * - 잠금(트랜잭션 잠금)은 각 작업이 정한다. 이 함수들은 그 트랜잭션 안에서 부른다.
 * 행 자체가 결과인 작업(발주·PC 작업·상품 런칭 기록 등)은 자기 표의 유일 키로 처리하고 이 표를 쓰지 않는다.
 */

/** 작업 이름 + 입력의 지문 */
export const requestFingerprint = (op: string, input: unknown) => createHash('sha256').update(JSON.stringify([op, input])).digest('hex');

export const requestIdReused = () => conflict('REQUEST_ID_REUSED', '같은 요청 ID로 다른 내용이 이미 처리되었습니다.', '새 요청이면 새 requestId를 쓰세요.');

/** 앞서 처리한 같은 요청의 결과. 없으면 null, 같은 requestId 로 다른 내용이면 409 */
export async function priorRequest<T>(tx: DbOrTx, orgId: string, requestId: string, fingerprint: string): Promise<T | null> {
  const [prior] = await tx
    .select()
    .from(importRequests)
    .where(and(eq(importRequests.orgId, orgId), eq(importRequests.requestId, requestId)));
  if (!prior) return null;
  if (prior.fingerprint !== fingerprint) throw requestIdReused();
  return prior.result as T;
}

/** 처리 결과를 남긴다(같은 트랜잭션) */
export async function recordRequest(tx: DbOrTx, r: { orgId: string; requestId: string; fingerprint: string; result: unknown; userId: string }) {
  await tx.insert(importRequests).values({ orgId: r.orgId, requestId: r.requestId, fingerprint: r.fingerprint, result: r.result, createdBy: r.userId });
}
