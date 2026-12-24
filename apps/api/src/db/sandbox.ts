import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { DbOrTx } from './client.js';
import { memberships, organizations, products, user } from './schema/index.js';

/*
 * 시험·심사용(sandbox) 사업체 격리.
 *
 * 사업체 하나의 설정(organizations.sandbox)으로 실제 회원 쪽과 시험·심사용 쪽을 나눈다.
 * 다른 사업체·비회원에게 보이는 공용 목록(공통 상품, 공급 상품, 협업체 찾기, 모집·상품 런칭·캠페인,
 * 공개 화면 등)은 보는 쪽과 같은 쪽 사업체의 자료만 보여 준다. 양쪽 모두 서로를 보지 못한다.
 * 운영자가 만든 자료(사업체 없음)는 실제 쪽이다.
 */

/** 보는 사업체가 시험·심사용인지. 비회원·운영자 공개 화면은 실제 쪽(false) */
export type SandboxView = boolean | undefined;

/** organizations 를 직접 조인한 조회에서: 그 사업체가 보는 쪽과 같은 쪽인가 */
export function sameSandboxOrg(view: SandboxView, column: AnyPgColumn = organizations.sandbox): SQL {
  return eq(column, view === true);
}

/**
 * 사업체 ID 열(빈 값 가능)이 가리키는 사업체가 보는 쪽과 같은 쪽인가.
 * 빈 값(운영자가 만든 자료)은 실제 쪽으로 본다.
 */
export function sameSandboxOrgId(view: SandboxView, orgIdColumn: AnyPgColumn | SQL): SQL {
  const isSandbox = sql`exists (select 1 from ${organizations} sbx where sbx.id = ${orgIdColumn} and sbx.sandbox)`;
  return view === true ? isSandbox : sql`not ${isSandbox}`;
}

/** 사업체 하나가 시험·심사용인지(쓰기 시 상대 사업체가 같은 쪽인지 확인할 때) */
export async function orgSandbox(db: DbOrTx, orgId: string): Promise<boolean | null> {
  const [row] = await db.select({ sandbox: organizations.sandbox }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
  return row ? row.sandbox : null;
}

/** 보는 쪽에 보이는 검수된 공통 상품(같은 쪽 사업체가 등록했거나 운영자가 만든 상품) */
export function verifiedProductFor(view: SandboxView): SQL {
  return and(eq(products.status, 'verified'), sameSandboxOrgId(view, products.submittedByOrgId))!;
}

/** 사용자 ID 열의 사람이 시험·심사용 쪽인가: 시험용 계정이거나 시험·심사용 사업체에 속해 있다(작성자·참여자가 사람 단위인 목록용) */
export function userInSandbox(userIdColumn: AnyPgColumn | SQL): SQL {
  return sql`(exists (select 1 from ${user} sbu where sbu.id = ${userIdColumn} and sbu.sandbox)
    or exists (select 1 from ${memberships} sbm join ${organizations} sbo on sbo.id = sbm.org_id
    where sbm.user_id = ${userIdColumn} and sbm.status = 'active' and sbo.sandbox and sbo.trial_expires_at is null))`;
}

/** 사람 단위 목록에서 작성자가 보는 쪽과 같은 쪽인가 */
export function sameSandboxUser(view: SandboxView, userIdColumn: AnyPgColumn | SQL): SQL {
  return view === true ? userInSandbox(userIdColumn) : sql`not ${userInSandbox(userIdColumn)}`;
}

/** 사람(로그인 사용자)이 시험·심사용 쪽인가: 시험용 계정이거나 시험·심사용 사업체에 속해 있으면 그 쪽.
 * 체험 매장(trial.ts) 구성원인 것만으로는 바뀌지 않는다(실제 회원이 체험을 해 봐도 커뮤니티 등은 그대로) */
export async function viewerSandbox(db: DbOrTx, userId: string): Promise<boolean> {
  const [me] = await db.select({ sandbox: user.sandbox }).from(user).where(eq(user.id, userId)).limit(1);
  if (me?.sandbox) return true;
  const [row] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, 'active'), eq(organizations.sandbox, true), isNull(organizations.trialExpiresAt)))
    .limit(1);
  return Boolean(row);
}

/*
 * 보는 사업체 ID만 아는 곳(사업체 ID를 받는 내부 함수)에서 쓰는 같은 판정.
 * 보는 사업체의 sandbox 값을 하위 조회로 읽는다.
 */
const viewerSide = (viewerOrgId: string) => sql`coalesce((select sbv.sandbox from ${organizations} sbv where sbv.id = ${viewerOrgId}), false)`;

/** organizations 를 직접 조인한 조회에서: 보는 사업체(ID)와 같은 쪽인가 */
export function sameSandboxAsOrg(viewerOrgId: string, column: AnyPgColumn = organizations.sandbox): SQL {
  return sql`${column} = ${viewerSide(viewerOrgId)}`;
}

/** 보는 사업체(ID) 쪽에 보이는 검수된 공통 상품 */
export function verifiedProductForOrg(viewerOrgId: string): SQL {
  return and(
    eq(products.status, 'verified'),
    sql`coalesce((select sbp.sandbox from ${organizations} sbp where sbp.id = ${products.submittedByOrgId}), false) = ${viewerSide(viewerOrgId)}`,
  )!;
}
