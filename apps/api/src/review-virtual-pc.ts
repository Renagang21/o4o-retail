import { and, eq, isNull } from 'drizzle-orm';
import type { DbOrTx } from './db/client.js';
import { user } from './db/schema/index.js';
import { AppError } from './http/errors.js';
import type { MemberRole } from '@o4o-retail/shared';
import type { Permission } from './http/permissions.js';

/*
 * 심사용 지정 쌍 가상 PC (o4o-management #45 WO-RT-MUSE-VPC-01, 대표자 승인 8094906994).
 *
 * retailtok 의 시험·심사용(sandbox) 매장은 실제 매장 PC 를 쓰지 않는다:
 * - 실기 차단: retailtok 의 sandbox 사업체는 웹·API·외부 AI 어느 쪽에서도 실제 PC 연결(연결 코드·등록)과 실제 작업을 만들 수 없다.
 *   설정이 없거나(중지), 쌍이 맞지 않거나, 조회가 실패해도 실기로 넘기지 않고 PC_VIRTUAL_ONLY 로 막는다(닫힘).
 * - 가상 처리: 서버 설정 REVIEW_VIRTUAL_PC 의 고정 "경영자 ID:매장 ID" 쌍과 정확히 같고, retailtok·매장 sandbox·계정 sandbox·
 *   활성 owner 일 때만 외부 AI PC 3개 도구를 기존 가상 처리기(pc-virtual.ts)로 보낸다. 이름·이메일 접두어로는 판정하지 않는다.
 * - 공용 Demo(demo.ts) 표시는 쓰지도 바꾸지도 않는다. o4o-retail 서비스와 sandbox 가 아닌 매장은 지금 동작 그대로다.
 * 프로세스 하나에 서비스 하나라 demo.ts 처럼 한 값으로 둔다. app.ts 가 시작할 때 정한다.
 */
type Pair = { userId: string; orgId: string };
const config: { service: string; pair: Pair | null } = { service: 'o4o-retail', pair: null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** "경영자 ID:매장 ID". 모양이 틀리면 설정 없음(가상 처리 꺼짐, 실기 차단은 그대로) */
export function parseReviewPcPair(v: string | undefined): Pair | null {
  const [userId, orgId, ...rest] = (v ?? '').trim().split(':');
  if (rest.length || !userId || !orgId || !UUID.test(userId) || !UUID.test(orgId)) return null;
  return { userId: userId.toLowerCase(), orgId: orgId.toLowerCase() };
}
export function configureReviewPc(c: { service: string; pair?: string }) {
  config.service = c.service;
  config.pair = parseReviewPcPair(c.pair);
}

/**
 * 이 사업체에서 실제 PC 경로를 막는가(retailtok 만): sandbox 사업체(설정 유무와 관계없이), 또는 설정에 지정된 매장 ID
 * (그 매장의 sandbox 표시가 꺼져도 실기로 넘기지 않는다. 가상 처리는 sandbox 가 아니면 하지 않으므로 그때는 막히기만 한다)
 */
export const realPcBlocked = (org: { id?: string; orgId?: string; sandbox?: boolean | null }) => {
  if (config.service !== 'retailtok') return false;
  const id = (org.id ?? org.orgId)?.toLowerCase();
  return org.sandbox === true || (!!config.pair && !!id && id === config.pair.orgId);
};
export const pcVirtualOnly = () =>
  new AppError(
    403,
    'PC_VIRTUAL_ONLY',
    '이 시험·심사용 매장에서는 실제 매장 PC 를 연결하거나 PC 작업을 보낼 수 없습니다.',
    '외부 AI 연결의 가상 PC 체험(지정된 경영자 계정)만 쓸 수 있습니다. 실제 매장 PC 는 정식 매장 계정에서 연결하세요.',
  );

/**
 * 가상 처리 판정. 모두 맞을 때만 true, 하나라도 다르거나 조회가 실패하면 false(이어서 realPcBlocked 가 막는다).
 * 사업체 상태(active)·구성원 상태(active)는 resolveOrgScope 가 먼저 확인한다.
 */
export async function reviewVirtualMatch(
  db: DbOrTx,
  p: { orgId: string; orgSandbox: boolean; userId: string; role: MemberRole; permission: Permission },
): Promise<boolean> {
  const pair = config.pair;
  if (config.service !== 'retailtok' || !pair) return false;
  if (p.permission !== 'pc.use' || p.role !== 'owner' || p.orgSandbox !== true) return false;
  if (p.orgId.toLowerCase() !== pair.orgId || p.userId.toLowerCase() !== pair.userId) return false;
  try {
    const [row] = await db.select({ sandbox: user.sandbox }).from(user).where(and(eq(user.id, p.userId), isNull(user.withdrawnAt))).limit(1);
    return row?.sandbox === true;
  } catch {
    return false;
  }
}
