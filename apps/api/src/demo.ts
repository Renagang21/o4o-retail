import { and, eq, inArray, ne } from 'drizzle-orm';
import type { Db, DbOrTx } from './db/client.js';
import { verifyPassword } from 'better-auth/crypto';
import { account, legalProfile, memberships, organizations, platformAdmins, user } from './db/schema/index.js';
import { audit } from './audit.js';
import { AppError } from './http/errors.js';
import type { Permission } from './http/permissions.js';

/*
 * 공용 Demo 보호 (o4o-management #36 8023211100 1번, 2026-12-24 대표자 승인 · 후보).
 *
 * 여러 사람이 함께 쓰는 Demo 경영자·소비자 계정과 Demo 매장을 서버에서 보호한다.
 * - 기본 꺼짐(DEMO_PROTECT=off). 꺼져 있으면 아무 조회도 하지 않고 지금 동작과 같다.
 * - 켜져 있을 때 운영자가 명시적으로 지정한 계정(auth_user.demo)·매장(organizations.demo)에만 적용한다.
 *   지정은 scripts/demo-designate.ts 로만 한다(Demo 매장은 시험·심사용 sandbox 사업체여야 한다).
 * - 판정 조회에 실패하면 보호 대상으로 본다(권한을 열지 않는다).
 * - 막는 것: 계정(비밀번호·메일·복구·소셜 연결·탈퇴·이름·다른 기기 로그아웃), 매장(소유권·초대·구성원·계약·결제·
 *   실제 발주 보내기·공개 채널·매장 PC·공용 협력 신청·파일·엑셀 자료 올리기), Demo 가 아닌 수신자에게 가는 메일.
 * - 허용: 상품 등록·가격 변경·비공개 글·발주 초안, Demo 계정끼리의 문의·답변.
 * - 운영자 복구(관리자 화면의 회원 관리 등)는 관리자 권한 경로라 막지 않는다.
 * 화면·API·외부 AI(MCP)는 같은 resolveOrgScope 와 같은 메일 대기열을 지나므로 한곳에서 함께 막힌다.
 */

/** 프로세스 하나에 서비스 하나라 메일 설정(configureMail)처럼 한 값으로 둔다. app.ts 가 시작할 때 정한다 */
const config: { on: boolean; mailAllow: ReadonlySet<string> } = { on: false, mailAllow: new Set() };

export function configureDemo(c: { on: boolean; mailAllow?: string[] }) {
  config.on = c.on;
  config.mailAllow = new Set((c.mailAllow ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean));
}
export const demoEnabled = () => config.on;

export const demoProtected = () =>
  new AppError(403, 'DEMO_PROTECTED', '공용 체험(Demo) 계정에서는 할 수 없는 작업입니다.', '여러 사람이 함께 쓰는 체험 계정이라 계정·결제·발송·PC 같은 작업은 막혀 있습니다. 실제 이용은 본인 계정으로 하세요.');

/** Demo 매장·계정에서 서버가 막는 사업체 권한 */
export const DEMO_BLOCKED: ReadonlySet<Permission> = new Set<Permission>([
  // 소유권·구성원·매장 이름(여러 사람이 함께 보는 매장 정보)
  'org.transfer',
  'org.profile',
  'members.invite',
  'members.approve',
  // 계약·결제
  'contract.manage',
  'billing.manage',
  // 실제 발주 보내기(초안 만들기 orders.write 는 허용)
  'orders.submit',
  // 외부 공개·발송
  'channels.manage',
  // 매장 PC 연결·제어
  'pc.use',
  'pc.manage',
  // 다른 매장·공급자와 엮이는 신청
  'recruitments.apply',
  'fundings.join',
  'cooperatives.apply',
  // 파일·실제 자료 올리기(실제 개인정보가 공용 계정에 남지 않게)
  'ledger.write',
  'content.import',
  'sales.write',
  'sales.settings',
]);

/** better-auth 경로 가운데 Demo 계정이 쓸 수 없는 것(계정 자체를 바꾸는 일) */
export const DEMO_AUTH_BLOCKED: ReadonlySet<string> = new Set([
  '/change-password',
  '/set-password',
  '/change-email',
  '/update-user',
  '/link-social',
  '/unlink-account',
  '/delete-user',
  '/revoke-sessions',
  '/revoke-other-sessions',
  '/revoke-session',
]);

/** 이 사람이 지정된 Demo 계정인가. 꺼져 있으면 false. 조회에 실패하면 true(보호) */
export async function isDemoUser(db: DbOrTx, userId: string): Promise<boolean> {
  if (!demoEnabled()) return false;
  try {
    const [row] = await db.select({ demo: user.demo }).from(user).where(eq(user.id, userId)).limit(1);
    return row?.demo === true;
  } catch {
    return true;
  }
}

/** 사업체 권한을 쓸 때: Demo 매장이거나 Demo 계정이면 막는 권한을 거절한다 */
export async function assertDemoAllowed(db: Db, p: { orgDemo: boolean; userId: string; permission: Permission }) {
  if (!demoEnabled() || !DEMO_BLOCKED.has(p.permission)) return;
  if (p.orgDemo || (await isDemoUser(db, p.userId))) throw demoProtected();
}

/**
 * 가상 처리 갈래(o4o-management #45 8050460257 B안): 보호가 켜져 있고, 막는 권한이며, 매장과 계정이 둘 다 Demo 일 때만 true.
 * 막힌 권한을 여는 것이 아니라 그 도구의 가상 처리기로 보내는 판정이다(실제 기기·작업 큐로 가지 않음).
 * 조회가 실패하면 false: 가상으로 보내지 않고, 이어지는 assertDemoAllowed 가 막는다(닫힘).
 */
export async function demoVirtualMatch(db: DbOrTx, p: { orgDemo: boolean; userId: string; permission: Permission }): Promise<boolean> {
  if (!demoEnabled() || !DEMO_BLOCKED.has(p.permission) || !p.orgDemo) return false;
  try {
    const [row] = await db.select({ demo: user.demo }).from(user).where(eq(user.id, p.userId)).limit(1);
    return row?.demo === true;
  } catch {
    return false;
  }
}

/** 계정 작업(탈퇴 등 화면 API)에서: Demo 계정이면 막는다 */
export async function assertNotDemoAccount(db: Db, userId: string) {
  if (await isDemoUser(db, userId)) throw demoProtected();
}

/** 파일 올리기처럼 권한 하나로 가르기 어려운 곳에서: Demo 매장·계정이면 막는다 */
export async function assertNotDemoUpload(db: Db, scope: { org: { demo?: boolean }; actor: { userId: string } }) {
  if (!demoEnabled()) return;
  if (scope.org.demo || (await isDemoUser(db, scope.actor.userId))) throw demoProtected();
}

/** 사업체가 Demo 매장인가(꺼져 있으면 false, 조회 실패는 true) */
export async function isDemoOrg(db: DbOrTx, orgId: string): Promise<boolean> {
  if (!demoEnabled()) return false;
  try {
    const [row] = await db.select({ demo: organizations.demo }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
    return row?.demo === true;
  } catch {
    return true;
  }
}

/**
 * 메일을 보내지 않을 주소: 지정 운영자 주소(DEMO_MAIL_ALLOW)가 아닌 Demo 계정 주소.
 * 꺼져 있으면 빈 집합. 조회에 실패하면 받은 주소 모두(보내지 않음).
 */
export async function demoBlockedEmails(db: DbOrTx, emails: string[]): Promise<Set<string>> {
  if (!demoEnabled() || !emails.length) return new Set();
  const lower = [...new Set(emails.map((e) => e.toLowerCase()))];
  const allow = config.mailAllow;
  try {
    const rows = await db.select({ email: user.email }).from(user).where(and(inArray(user.email, lower), eq(user.demo, true)));
    return new Set(rows.map((r) => r.email.toLowerCase()).filter((e) => !allow.has(e)));
  } catch {
    return new Set(lower.filter((e) => !allow.has(e)));
  }
}

/**
 * Demo 계정·매장 지정·해제(운영 도구 scripts/demo-designate.ts 전용. 화면·MCP 에는 열지 않는다).
 * 매장은 시험·심사용(sandbox) 사업체, 또는 구성원이 모두 공용 계정인 공개 사업체(기존 공개 시범매장, 부장 지시 #36 8035862313)만 지정한다.
 * apply 가 false 면 바꾸지 않고 대상만 돌려준다.
 */
export async function designateDemo(
  db: Db,
  p: { userEmails?: string[]; orgIds?: string[]; on: boolean; apply: boolean },
): Promise<{ users: { id: string; email: string; demo: boolean }[]; orgs: { id: string; name: string; demo: boolean }[] }> {
  const emails = [...new Set((p.userEmails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const orgIds = [...new Set(p.orgIds ?? [])];
  const users = emails.length ? await db.select({ id: user.id, email: user.email, demo: user.demo }).from(user).where(inArray(user.email, emails)) : [];
  if (users.length !== emails.length) throw new AppError(404, 'USER_NOT_FOUND', `찾지 못한 계정이 있습니다(${emails.length - users.length}개).`);
  const orgs = orgIds.length
    ? await db.select({ id: organizations.id, name: organizations.name, demo: organizations.demo, sandbox: organizations.sandbox }).from(organizations).where(inArray(organizations.id, orgIds))
    : [];
  if (orgs.length !== orgIds.length) throw new AppError(404, 'ORG_NOT_FOUND', '찾지 못한 사업체가 있습니다.');
  // 공개 사업체(기존 공개 시범매장·시범 공급자)는 활성 구성원이 모두 공용 계정일 때만 지정한다:
  // Demo 계정(이번에 지정하는 계정 포함) 또는 로그인·메일을 받을 수 없는 내부 계정(.invalid). 실제 직원이 있는 매장은 지정되지 않는다
  const publicOrgs = p.on ? orgs.filter((o) => !o.sandbox) : [];
  if (publicOrgs.length) {
    const designated = new Set(users.map((u) => u.id));
    const members = await db
      .select({ userId: memberships.userId, email: user.email, demo: user.demo })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(and(inArray(memberships.orgId, publicOrgs.map((o) => o.id)), eq(memberships.status, 'active')));
    if (members.some((m) => !m.demo && !designated.has(m.userId) && !m.email.toLowerCase().endsWith('.invalid'))) {
      throw new AppError(409, 'REAL_MEMBERS', 'Demo 로 지정할 공개 사업체에 공용 계정이 아닌 구성원이 있습니다.', '구성원 계정을 함께 Demo 로 지정하거나 시험·심사용 사업체를 고르세요.');
    }
  }
  if (p.apply) {
    await db.transaction(async (tx) => {
      if (users.length) await tx.update(user).set({ demo: p.on }).where(inArray(user.id, users.map((u) => u.id)));
      if (orgs.length) await tx.update(organizations).set({ demo: p.on }).where(inArray(organizations.id, orgs.map((o) => o.id)));
      for (const u of users) await audit(tx, { actorUserId: null, action: p.on ? 'auth.demo_designated' : 'auth.demo_released', targetType: 'user', targetId: u.id });
      for (const o of orgs) await audit(tx, { actorUserId: null, orgId: o.id, action: p.on ? 'organization.demo_designated' : 'organization.demo_released', targetType: 'organization', targetId: o.id });
    });
  }
  return { users: users.map((u) => ({ ...u, demo: p.apply ? p.on : u.demo })), orgs: orgs.map(({ sandbox: _s, ...o }) => ({ ...o, demo: p.apply ? p.on : o.demo })) };
}

/**
 * 로그인 화면 '공용 체험 계정으로 둘러보기' 버튼에 줄 공개 체험 계정(o4o-management #45 8057240074).
 * 값은 운영자가 하단 사업자 정보 설정(legal_profile)의 공개 체험 계정 칸에 적은 것뿐이다(새 설정·관리 화면 없음).
 * 아래를 모두 만족할 때만 준다. 하나라도 아니면 undefined(버튼과 값 모두 숨김):
 * - 보호(DEMO_PROTECT)가 켜져 있다
 * - 그 이메일 계정이 Demo 로 지정되어 있고, 시험·심사용(sandbox) 계정이나 운영 관리자가 아니며, Demo 가 아닌 사업체에 속하지 않는다
 * - 적힌 비밀번호가 그 계정의 비밀번호와 맞다(잘못 적은 값이나 다른 계정 비밀번호를 내보내지 않게)
 * 비밀번호 확인은 느린 해시라 같은 설정·같은 해시면 5분 동안 결과를 다시 쓴다.
 */
let demoLoginCache: { key: string; at: number; value: { email: string; password: string } | undefined } | null = null;
export async function publicDemoLogin(db: Db, now = Date.now()): Promise<{ email: string; password: string } | undefined> {
  if (!demoEnabled()) return undefined;
  try {
    const row = await db.query.legalProfile.findFirst();
    const data = (row?.data ?? {}) as { demoLoginEmail?: string; demoLoginPassword?: string };
    const email = data.demoLoginEmail?.trim().toLowerCase();
    const password = data.demoLoginPassword ?? '';
    if (!email || !password) return undefined;
    const [u] = await db
      .select({ id: user.id, demo: user.demo, sandbox: user.sandbox, verified: user.emailVerified, withdrawnAt: user.withdrawnAt, hash: account.password })
      .from(user)
      .innerJoin(account, and(eq(account.userId, user.id), eq(account.providerId, 'credential')))
      .where(eq(user.email, email))
      .limit(1);
    // 이메일 인증을 마치지 않았거나 탈퇴한 계정은 공개하지 않는다(1팀 보완)
    if (!u?.hash || u.demo !== true || u.sandbox === true || u.verified !== true || u.withdrawnAt) return undefined;
    const [admin] = await db.select({ id: platformAdmins.userId }).from(platformAdmins).where(eq(platformAdmins.userId, u.id)).limit(1);
    if (admin) return undefined;
    const [realOrg] = await db
      .select({ id: memberships.orgId })
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.orgId))
      .where(and(eq(memberships.userId, u.id), ne(organizations.demo, true)))
      .limit(1);
    if (realOrg) return undefined;
    const key = `${email}\u0000${password}\u0000${u.hash}`;
    if (demoLoginCache && demoLoginCache.key === key && now - demoLoginCache.at < 5 * 60_000) return demoLoginCache.value;
    const value = (await verifyPassword({ hash: u.hash, password })) ? { email, password } : undefined;
    demoLoginCache = { key, at: now, value };
    return value;
  } catch {
    return undefined;
  }
}
