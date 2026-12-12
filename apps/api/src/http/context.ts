import type { Mailer } from '../mail/mailer.js';
import { ORG_HEADER, type MemberRole, type OrgKind } from '@o4o-retail/shared';
import { and, eq } from 'drizzle-orm';
import { fromNodeHeaders } from 'better-auth/node';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Auth } from '../auth.js';
import type { Db } from '../db/client.js';
import type { FileStore } from '../storage.js';
import { memberships, organizations, platformAdmins } from '../db/schema/index.js';
import { forbidden, unauthorized } from './errors.js';
import { permissions, type Permission } from './permissions.js';
import { allowedWhenLimited, storeServiceLimited, subscriptionRequired } from './service-gate.js';
import type { AdminAuth } from '../admin-auth.js';

export interface Actor {
  userId: string;
  email: string;
  name: string;
}

export interface OrgScope {
  actor: Actor;
  /** sandbox: 시험·심사용 사업체(공용 목록은 같은 쪽 사업체 자료만 보인다) */
  org: { id: string; kind: OrgKind; name: string; sandbox?: boolean };
  role: MemberRole;
  /** 매장 구독이 없거나 끝나 업무가 제한된 상태(조회·내보내기·재구독·해지·양도만 된다) */
  serviceLimited?: boolean;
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

export async function requirePlatformAdmin(ctx: RequestContext, request: FastifyRequest): Promise<Actor> {
  const actor = ctx.adminAuth ? await adminActor(ctx, request) : await requireActor(ctx, request);
  const row = await ctx.db.query.platformAdmins.findFirst({ where: eq(platformAdmins.userId, actor.userId) });
  if (!row) throw forbidden('플랫폼 운영자만 할 수 있는 작업입니다.');
  return actor;
}

/** admin. 주소의 관리자 세션(12시간). 일반 회원 세션은 받지 않는다 */
export async function adminActor(ctx: RequestContext, request: FastifyRequest): Promise<Actor> {
  if (actorCache.has(request)) {
    const cached = actorCache.get(request);
    if (!cached) throw unauthorized();
    return cached;
  }
  const session = await ctx.adminAuth!.api.getSession({ headers: fromNodeHeaders(request.headers) });
  const actor = session ? { userId: session.user.id, email: session.user.email, name: session.user.name } : null;
  actorCache.set(request, actor);
  if (!actor) throw unauthorized();
  return actor;
}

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

  const scope: OrgScope = { actor, org: { id: row.orgId, kind: row.kind, name: row.name, sandbox: row.sandbox }, role: row.role };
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
