import type { Mailer } from '../mail/mailer.js';
import type { JobName } from '../jobs.js';
import { adminDutyLabel, adminWorks, canDoAdminWork, normalizeDuties, ORG_HEADER, type AdminGrant, type AdminWork, type AdminWorkKey, type MemberRole, type OrgKind } from '@o4o-retail/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { fromNodeHeaders } from 'better-auth/node';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Auth } from '../auth.js';
import type { Db } from '../db/client.js';
import type { FileStore } from '../storage.js';
import { memberships, organizations, platformAdmins, session as sessionTable, user as userTable } from '../db/schema/index.js';
import { AppError, forbidden, unauthorized } from './errors.js';
import { permissions, type Permission } from './permissions.js';
import { allowedWhenLimited, storeServiceLimited, subscriptionRequired } from './service-gate.js';
import { assertDemoAllowed, demoEnabled, demoVirtualMatch } from '../demo.js';
import { pcVirtualOnly, realPcBlocked, reviewVirtualMatch } from '../review-virtual-pc.js';
import { ADMIN_ABSOLUTE_SECONDS, type AdminAuth } from '../admin-auth.js';

export interface Actor {
  userId: string;
  email: string;
  name: string;
}

export interface OrgScope {
  actor: Actor;
  /** sandbox: 시험·심사용 사업체(공용 목록은 같은 쪽 사업체 자료만 보인다) */
  /** demo: 공용 체험 매장(demo.ts). DEMO_PROTECT 가 켜져 있을 때만 true(스위치 하나로 모든 Demo 보호가 함께 켜지고 꺼진다) */
  org: { id: string; kind: OrgKind; name: string; sandbox?: boolean; demo?: boolean };
  role: MemberRole;
  /** 매장 구독이 없거나 끝나 업무가 제한된 상태(조회·내보내기·재구독·해지·양도만 된다) */
  serviceLimited?: boolean;
  /** 공용 체험 가상 처리(demoVirtualMatch). 이 범위로는 그 도구의 가상 처리기만 부른다(실제 업무 함수 금지) */
  demoVirtual?: true;
  /** 가상 처리기가 읽을 자료: 공용 Demo(demo-pc-data) 또는 심사용 지정 쌍(review-pc-data, review-virtual-pc.ts) */
  virtualPc?: 'demo' | 'review';
}

export interface RequestContext {
  db: Db;
  auth: Auth;
  /** 파일 저장소. 없으면 파일을 DB 에 둔다(개발용) */
  files: FileStore | null;
  /** 메일 발송. 없으면 메일 기능이 꺼진다 */
  mailer: Mailer | null;
  /** 시험용 시계(없으면 실제 시각). 날짜 계산(약관 시행일·계약 종료일)에 쓴다 */
  now?: () => Date;
  /** 관리자 전용 인증(admin. 주소). 주소 공간이 꺼져 있으면 없고, 일반 로그인 + platform_admins 로 확인한다 */
  adminAuth?: AdminAuth | null;
  /** 이 서비스가 돌리는 정기 작업(운영자 화면·알림 점검 대상). 없으면 전부 */
  jobs?: readonly JobName[];
}

const actorCache = new WeakMap<FastifyRequest, Actor | null>();

/** 세션 쿠키로 로그인 사용자를 확인한다. 요청마다 한 번만 조회한다. */
export async function getActor(ctx: RequestContext, request: FastifyRequest): Promise<Actor | null> {
  if (actorCache.has(request)) return actorCache.get(request) ?? null;
  const session = await ctx.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  const actor = session ? { userId: session.user.id, email: session.user.email, name: session.user.name } : null;
  actorCache.set(request, actor);
  return actor;
}

export async function requireActor(ctx: RequestContext, request: FastifyRequest): Promise<Actor> {
  const actor = await getActor(ctx, request);
  if (!actor) throw unauthorized();
  return actor;
}

/** 관리자·운영자 원장에서 지금 유효한 권한(해제된 행은 없음으로 본다). 캐시하지 않는다: 변경·해제가 다음 요청에 바로 반영된다 */
export async function loadAdminGrant(db: Db, userId: string): Promise<AdminGrant | null> {
  // 탈퇴한 계정은 원장에 남아 있어도 권한이 없다(요청마다 확인)
  const [row] = await db
    .select({ role: platformAdmins.role, duties: platformAdmins.duties })
    .from(platformAdmins)
    .innerJoin(userTable, eq(userTable.id, platformAdmins.userId))
    .where(and(eq(platformAdmins.userId, userId), isNull(platformAdmins.revokedAt), isNull(userTable.withdrawnAt)));
  if (!row) return null;
  return { role: row.role === 'admin' ? 'admin' : 'operator', duties: normalizeDuties(row.duties) };
}

export interface AdminWorker extends Actor {
  grant: AdminGrant;
}

/**
 * 관리자 업무 판정(Core: 관리자 권한). 모든 /api/admin/* 경로가 자기 업무 key 로 부른다(빠지면 reference.test 가 막는다).
 * - admin. 주소에서는 관리자 전용 세션(Google)만, 한 주소 방식(개발·시험)에서는 일반 로그인.
 * - 업무 등록부(packages/shared admin-work.ts)로 판정한다: 전체 관리자 전부, 업무 운영자는 담당 묶음만.
 */
export async function requireAdminWork(ctx: RequestContext, request: FastifyRequest, key: AdminWorkKey): Promise<AdminWorker> {
  const actor = ctx.adminAuth ? await adminActor(ctx, request) : await requireActor(ctx, request);
  const grant = await loadAdminGrant(ctx.db, actor.userId);
  if (!grant) throw forbidden('플랫폼 관리자·운영자만 할 수 있는 작업입니다.');
  if (!canDoAdminWork(grant, key)) {
    const work = adminWorks[key] as AdminWork;
    throw work.level === 'admin'
      ? new AppError(403, 'ADMIN_ONLY', '전체 관리자만 할 수 있는 작업입니다.')
      : new AppError(403, 'NOT_YOUR_DUTY', `담당 업무(${work.duty ? adminDutyLabel[work.duty] : ''})가 아닙니다.`, '전체 관리자에게 담당 업무 추가를 요청하세요.');
  }
  return { ...actor, grant };
}

/** 관리자 세션을 뒤로 밀며 새로 만든 쿠키(응답에 실어 보낸다, app.ts onSend) */
export const adminRefreshCookies = new WeakMap<FastifyRequest, string[]>();

/**
 * admin. 주소의 관리자 세션. 일반 회원 세션은 받지 않는다.
 * - 유휴 12시간: Better Auth 가 5분마다 서버 세션을 뒤로 밀며 만드는 새 쿠키를 응답에 싣는다.
 *   (예전에는 이 쿠키를 버려 서버 세션은 늘어나도 브라우저 쿠키는 로그인 뒤 12시간에 끝났다)
 * - 절대 24시간: 로그인 시각에서 하루가 지나면 세션을 지우고 다시 로그인하게 한다.
 * - 거절 사유는 운영 로그에 남긴다(토큰·이메일은 남기지 않는다).
 */
export async function adminActor(ctx: RequestContext, request: FastifyRequest): Promise<Actor> {
  if (actorCache.has(request)) {
    const cached = actorCache.get(request);
    if (!cached) throw adminUnauthorized();
    return cached;
  }
  const hasCookie = /(^|;\s*)(__Secure-)?o4o-admin\.session_token=/.test(request.headers.cookie ?? '');
  const { headers, response: session } = await ctx.adminAuth!.api.getSession({ headers: fromNodeHeaders(request.headers), returnHeaders: true });
  const refreshed = headers.getSetCookie();
  if (refreshed.length) adminRefreshCookies.set(request, refreshed);
  let actor: Actor | null = session ? { userId: session.user.id, email: session.user.email, name: session.user.name } : null;
  if (session && Date.now() - new Date(session.session.createdAt).getTime() > ADMIN_ABSOLUTE_SECONDS * 1000) {
    await ctx.db.delete(sessionTable).where(eq(sessionTable.id, session.session.id));
    request.log.info({ adminAuth: 'absolute_expired' }, '관리자 세션 절대 만료');
    actorCache.set(request, null);
    throw adminUnauthorized('ADMIN_SESSION_EXPIRED', '로그인한 지 24시간이 지났습니다. 다시 로그인하세요.');
  }
  if (!actor) request.log.info({ adminAuth: hasCookie ? 'session_not_found_or_idle_expired' : 'no_cookie' }, '관리자 세션 없음');
  actorCache.set(request, actor);
  if (!actor) throw adminUnauthorized();
  return actor;
}

const adminUnauthorized = (code = 'UNAUTHENTICATED', message = '로그인이 필요합니다.') =>
  new AppError(401, code, message, 'Google 계정으로 다시 로그인하세요.');

const orgIdSchema = z.uuid();

/**
 * 활성 사업체 범위를 매 요청 서버에서 검증한다 (ARCH 2.5).
 * - 요청 헤더의 사업체에 이 사용자가 active 구성원인지
 * - 사업체가 참여 승인(active) 상태인지
 * - 사업체 종류와 역할이 이 권한에 허용되는지
 * 화면·내장 AI·외부 AI 모두 이 함수를 거친다.
 */
export async function requireOrg(
  ctx: RequestContext,
  request: FastifyRequest,
  permission: Permission,
): Promise<OrgScope> {
  const actor = await requireActor(ctx, request);
  const raw = request.headers[ORG_HEADER];
  return resolveOrgScope(ctx.db, actor, Array.isArray(raw) ? raw[0] : raw, permission);
}

/**
 * 사업체 범위 검증의 본체. 화면(세션 쿠키)과 외부 AI(OAuth 토큰)가 같은 함수를 쓴다.
 */
export async function resolveOrgScope(
  db: Db,
  actor: Actor,
  orgId: string | undefined,
  permission: Permission,
  /** demoVirtual: 가상 처리기가 있는 도구(외부 AI PC 3개). 보호 ON·Demo 매장·Demo 계정이 모두 맞으면 막지 않고 가상 범위로 돌려준다 */
  opts: { demoVirtual?: boolean } = {},
): Promise<OrgScope> {
  const parsed = orgIdSchema.safeParse(orgId);
  if (!parsed.success) {
    throw forbidden('작업할 사업체가 지정되지 않았습니다.', `${ORG_HEADER} 헤더(외부 AI는 orgId 인자)에 사업체 ID를 지정하세요.`);
  }

  const [row] = await db
    .select({
      orgId: organizations.id,
      kind: organizations.kind,
      name: organizations.name,
      sandbox: organizations.sandbox,
      demo: organizations.demo,
      orgStatus: organizations.status,
      role: memberships.role,
      memberStatus: memberships.status,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(memberships.orgId, parsed.data), eq(memberships.userId, actor.userId)))
    .limit(1);

  // 구성원이 아니면 사업체 존재 여부도 알리지 않는다.
  if (!row || row.memberStatus === 'revoked') throw forbidden('이 사업체에 접근할 수 없습니다.');
  if (row.memberStatus !== 'active') {
    throw forbidden('경영자의 최종 승인 전입니다.', '사업체 경영자에게 승인을 요청하세요.');
  }
  if (row.orgStatus !== 'active') {
    throw forbidden(
      row.orgStatus === 'pending' ? '사업 참여 승인 전입니다.' : '현재 이용할 수 없는 사업체입니다.',
      row.orgStatus === 'pending' ? '운영자 승인 후 이용할 수 있습니다.' : '운영자에게 문의하세요.',
    );
  }

  const rule = permissions[permission];
  if (!(rule.kinds as readonly OrgKind[]).includes(row.kind)) {
    throw forbidden('이 사업체 종류에서는 할 수 없는 작업입니다.');
  }
  if (!(rule.roles as readonly MemberRole[]).includes(row.role)) {
    throw forbidden('현재 역할로는 할 수 없는 작업입니다.');
  }

  // 공용 체험(Demo) 보호: 화면·외부 AI 가 함께 지나는 곳에서 막는다(꺼져 있으면 아무것도 하지 않음)
  const demoVirtual = opts.demoVirtual === true && (await demoVirtualMatch(db, { orgDemo: row.demo, userId: actor.userId, permission }));
  if (!demoVirtual) await assertDemoAllowed(db, { orgDemo: row.demo, userId: actor.userId, permission });
  // 심사용 지정 쌍 가상 PC(review-virtual-pc.ts): 맞으면 가상 처리기로, 아니면 retailtok sandbox 매장의 실제 PC 경로는 막는다
  const reviewVirtual =
    !demoVirtual && opts.demoVirtual === true && (await reviewVirtualMatch(db, { orgId: row.orgId, orgSandbox: row.sandbox, userId: actor.userId, role: row.role, permission }));
  if (!demoVirtual && !reviewVirtual && (permission === 'pc.use' || permission === 'pc.manage') && realPcBlocked(row)) throw pcVirtualOnly();
  const scope: OrgScope = { actor, org: { id: row.orgId, kind: row.kind, name: row.name, sandbox: row.sandbox, demo: row.demo && demoEnabled() }, role: row.role };
  if (demoVirtual || reviewVirtual) {
    scope.demoVirtual = true;
    scope.virtualPc = reviewVirtual ? 'review' : 'demo';
  }
  if (row.kind === 'store' && (await storeServiceLimited(db, row.orgId))) {
    scope.serviceLimited = true;
    if (!allowedWhenLimited(permission)) throw subscriptionRequired();
  }
  return scope;
}

/** 새 창·iframe 은 헤더를 못 붙이므로 ?org= 로 사업체를 받는다. 검증은 같은 함수가 한다. */
export async function orgFromQuery(ctx: RequestContext, request: FastifyRequest, permission: Permission) {
  const actor = await requireActor(ctx, request);
  const { org } = z.object({ org: z.uuid().optional() }).parse(request.query);
  return resolveOrgScope(ctx.db, actor, org, permission);
}
