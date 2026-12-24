import { and, eq, isNotNull, lt, sql } from 'drizzle-orm';
import { audit } from './audit.js';
import type { Db, DbOrTx } from './db/client.js';
import { memberships, organizations } from './db/schema/index.js';
import { AppError, conflict, forbidden } from './http/errors.js';
import type { Permission } from './http/permissions.js';
import { deleteSandboxOrgs, planSandboxOrgs } from './purge.js';

/*
 * 체험 매장 (o4o-management #36, 2026-12-24 대표자 승인 · 최소 후보).
 *
 * 누구나 본인 계정(로그인)으로 서비스마다 체험 매장 하나를 만들어 상품 취급·콘텐츠 초안을 서버에 저장하고,
 * 다시 로그인해 이어서 본다. 공용 계정이나 탭 안에서만 남는 체험은 만들지 않는다.
 *
 * - 격리: 기존 시험·심사용 격리(organizations.sandbox)를 그대로 쓴다. 공용 목록·공개 화면에서 실제 회원 쪽과 섞이지 않는다.
 *   사업체 자료는 기존 구성원 확인(resolveOrgScope)으로 그 사업체 구성원만 읽고 쓴다. 체험 매장에는 다른 사람을 들일 수 없다.
 *   체험 매장 구성원이라는 이유로 그 사람의 개인 단위 화면(커뮤니티 등)이 시험 쪽으로 바뀌지는 않는다(db/sandbox.ts).
 * - 차단: 실청구(결제수단·구독), 실발주, 외부 발송(초대 메일·고객 답장·공개 채널), 매장 PC 연결·제어,
 *   공통 상품 등록 요청(운영자 검수 대기열), 공용 협력(모집·런칭·조합 가입), 파일 저장(사진·이미지)을 서버에서 막는다.
 *   화면과 외부 AI(MCP)가 같은 resolveOrgScope 를 지나므로 둘 다 막힌다.
 * - 정리: 만든 날부터 TRIAL_DAYS 가 지나면 매일 정리 작업이 그 체험 매장과 딸린 자료만 지운다.
 *   본인이 언제든 '체험 초기화'로 지우고 새로 시작할 수 있다. 회원 탈퇴 때도 함께 지운다.
 *   지울 때는 시험·심사용 사업체 삭제(purge.ts)와 같은 함수와 같은 막힘 확인을 쓴다.
 */

export const TRIAL_DAYS = 14;
export const TRIAL_STORE_NAME = '체험 매장';

/** 체험 매장에서 서버가 막는 권한 */
export const TRIAL_BLOCKED: ReadonlySet<Permission> = new Set<Permission>([
  // 실청구·계약
  'billing.manage',
  'contract.manage',
  'org.transfer',
  // 실발주(초안도 공급자가 끼므로 체험 매장에서는 만들지 않는다)
  'orders.write',
  'orders.submit',
  // 외부 발송·다른 사람 들이기·공개
  'members.invite',
  'members.approve',
  'messages.write',
  'channels.manage',
  // 매장 PC 연결·제어
  'pc.use',
  'pc.manage',
  // 운영자 검수 대기열·공용 협력(다른 시험·심사용 사업체와 섞이지 않게)
  'products.submit',
  'products.info.submit',
  'recruitments.apply',
  'fundings.join',
  'cooperatives.apply',
  // 파일 저장(사진 거래장·공급자 자료 사본은 저장소 파일을 만든다)
  'ledger.write',
  'content.import',
]);

export const trialBlocked = () =>
  new AppError(
    403,
    'TRIAL_BLOCKED','체험 매장에서는 할 수 없는 작업입니다.', '체험 매장은 상품 취급·콘텐츠 초안 저장만 됩니다. 실제 결제·발주·발송·PC 연결은 정식 매장에서 하세요.',
  );

/** 체험 매장이면 파일(이미지) 저장을 막는다. 권한 하나로 가르기 어려운 곳(콘텐츠 이미지 올리기)에서 부른다 */
export function assertNotTrialUpload(org: { trial?: boolean }) {
  if (org.trial) throw trialBlocked();
}

/** 이 사람이 이 서비스에서 만든(구성원인) 체험 매장 */
export async function myTrialStore(db: DbOrTx, userId: string) {
  const [row] = await db
    .select({ id: organizations.id, name: organizations.name, trialExpiresAt: organizations.trialExpiresAt, createdAt: organizations.createdAt })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, 'active'), isNotNull(organizations.trialExpiresAt)))
    .limit(1);
  return row ?? null;
}

const view = (row: { id: string; name: string; trialExpiresAt: Date | null }) => ({
  orgId: row.id,
  name: row.name,
  expiresAt: row.trialExpiresAt?.toISOString() ?? null,
  blocked: [...TRIAL_BLOCKED],
});

export async function getTrialStore(db: Db, userId: string) {
  const row = await myTrialStore(db, userId);
  return { trial: row ? view(row) : null, days: TRIAL_DAYS };
}

/** 체험 매장 만들기. 이미 있으면 그대로 돌려준다(다시 접속해 이어서 쓰기) */
export async function startTrialStore(db: Db, userId: string, now = new Date()) {
  return db.transaction(async (tx) => {
    // 같은 사람이 동시에 두 번 눌러도 하나만 생기게 사람 단위로 잠근다
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'trial:' + userId}))`);
    const existing = await myTrialStore(tx, userId);
    if (existing) return { created: false, trial: view(existing) };
    const expires = new Date(now.getTime() + TRIAL_DAYS * 86400_000);
    const [org] = await tx
      .insert(organizations)
      .values({ kind: 'store', name: TRIAL_STORE_NAME, status: 'active', sandbox: true, trialExpiresAt: expires, createdBy: userId })
      .returning();
    if (!org) throw new Error('trial insert failed');
    await tx.insert(memberships).values({ orgId: org.id, userId, role: 'owner', status: 'active', approvedBy: userId, approvedAt: now });
    await audit(tx, { actorUserId: userId, orgId: org.id, action: 'organization.trial_started', targetType: 'organization', targetId: org.id, detail: { expiresAt: expires.toISOString() } });
    return { created: true, trial: view(org) };
  });
}

/** 체험 매장 묶음을 지운다(막는 사정이 있는 것은 남기고 알려 준다). 정리 작업·초기화·탈퇴가 같이 쓴다 */
async function deleteTrialOrgs(db: Db, ids: string[], actorUserId: string | null, reason: string) {
  const deleted: string[] = [];
  const kept: { orgId: string; reasons: string[] }[] = [];
  for (const id of ids) {
    // 체험 매장은 결제·파일·공유 발주·공유 상품이 생기지 않게 막혀 있으므로 보통 막히지 않는다. 그래도 같은 확인을 거친다
    const plan = await planSandboxOrgs(db, [id]);
    if (plan.blocks.length) {
      kept.push({ orgId: id, reasons: plan.blocks.map((b) => b.reason) });
      continue;
    }
    await db.transaction(async (tx) => {
      const [still] = await tx.select({ id: organizations.id }).from(organizations).where(and(eq(organizations.id, id), isNotNull(organizations.trialExpiresAt))).for('update');
      if (!still) return;
      await deleteSandboxOrgs(tx, [id]);
      await audit(tx, { actorUserId, action: 'organization.trial_deleted', targetType: 'organization', targetId: id, detail: { reason, rows: plan.rows } });
    });
    deleted.push(id);
  }
  return { deleted, kept };
}

/** 본인 체험 매장 초기화(지우기). 다시 만들면 새 체험 매장으로 시작한다 */
export async function resetTrialStore(db: Db, userId: string) {
  const row = await myTrialStore(db, userId);
  if (!row) return { deleted: false };
  // 경영자 본인만(체험 매장에는 다른 구성원이 없지만, 역할을 다시 확인한다)
  const [m] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.orgId, row.id), eq(memberships.userId, userId), eq(memberships.status, 'active')))
    .limit(1);
  if (m?.role !== 'owner') throw forbidden('체험 매장을 만든 사람만 초기화할 수 있습니다.');
  const r = await deleteTrialOrgs(db, [row.id], userId, 'reset');
  if (r.kept.length) throw conflict('TRIAL_RESET_BLOCKED', '체험 자료 가운데 바로 지울 수 없는 기록이 있어 초기화하지 못했습니다.', '운영자에게 문의하세요.');
  return { deleted: true };
}

/** 탈퇴하는 회원이 만든 체험 매장 */
export async function deleteTrialStoresOf(db: Db, userId: string) {
  const ids = (
    await db
      .select({ id: organizations.id })
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.orgId))
      .where(and(eq(memberships.userId, userId), eq(memberships.role, 'owner'), isNotNull(organizations.trialExpiresAt)))
  ).map((r) => r.id);
  return deleteTrialOrgs(db, ids, userId, 'withdraw');
}

/** 기간이 지난 체험 매장 정리(매일 기록 정리 작업에서) */
export async function purgeExpiredTrials(db: Db, opts: { now?: Date; dryRun?: boolean } = {}) {
  const now = opts.now ?? new Date();
  const ids = (
    await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(and(isNotNull(organizations.trialExpiresAt), lt(organizations.trialExpiresAt, now)))
      .limit(500)
  ).map((r) => r.id);
  if (opts.dryRun) return { expired: ids.length, deleted: 0, kept: 0 };
  const r = await deleteTrialOrgs(db, ids, null, 'expired');
  return { expired: ids.length, deleted: r.deleted.length, kept: r.kept.length };
}
