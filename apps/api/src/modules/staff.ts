import { adminDutyLabel, adminDuties, adminRoleLabel, adminRoles, normalizeDuties, type AdminDuty, type AdminRole } from '@o4o-retail/shared';
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Db, DbOrTx } from '../db/client.js';
import { account, platformAdmins, platformInvitations, user } from '../db/schema/index.js';
import { requireActor, requireAdminWork, type RequestContext } from '../http/context.js';
import { AppError, conflict, notFound } from '../http/errors.js';
import { appLink, sendDirect } from '../mail/outbox.js';
import { staffChangeMail, staffInviteMail } from '../mail/templates.js';

/*
 * 관리자·운영자 지정 (IR-O4O-RETAIL-ADMIN-OPERATOR 4-4·12-1, 대표자 결정 D3·D4·D5).
 * - 전체 관리자만 초대·담당 변경·해제한다(업무 key admin.staff). 운영자는 다시 맡길 수 없다.
 * - 초대 → 본인 수락(초대 이메일과 같은 계정, Google 연결 필수, 7일).
 * - 운영자 담당 업무는 고르지 않으면 초대할 수 없다(기본 미선택).
 * - 마지막 전체 관리자는 해제·강등할 수 없고, 자기 역할은 바꾸거나 해제하지 못한다.
 * - 지정·변경·해제는 감사 기록을 남기고, 전체 관리자에 관한 변경은 다른 전체 관리자 모두에게 메일로 알린다.
 * - 변경은 다음 요청부터 바로 반영된다(requireAdminWork 가 요청마다 원장을 읽는다).
 */

export const STAFF_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const dutiesSchema = z.array(z.enum(adminDuties)).max(adminDuties.length);
const inviteSchema = z
  .object({ email: z.email().max(254), role: z.enum(adminRoles), duties: dutiesSchema.default([]) })
  .refine((v) => v.role === 'admin' || v.duties.length > 0, { message: '업무 운영자는 담당 업무를 하나 이상 골라야 합니다.', path: ['duties'] });
const updateSchema = z.object({ role: z.enum(adminRoles).optional(), duties: dutiesSchema.optional() });

const dutyNames = (duties: readonly AdminDuty[]) => duties.map((d) => adminDutyLabel[d]);

async function activeAdminCount(db: DbOrTx, exceptUserId?: string) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(platformAdmins)
    .innerJoin(user, eq(user.id, platformAdmins.userId))
    .where(
      and(
        eq(platformAdmins.role, 'admin'),
        isNull(platformAdmins.revokedAt),
        isNull(user.withdrawnAt),
        ...(exceptUserId ? [ne(platformAdmins.userId, exceptUserId)] : []),
      ),
    );
  return row?.n ?? 0;
}

/** 전체 관리자 모두에게 알린다(바꾼 사람 포함: 본인이 한 일인지 확인할 수 있게). 메일이 없으면 건너뛴다 */
async function notifyAdmins(ctx: RequestContext, message: string, adminUrl: string) {
  if (!ctx.mailer) return 0;
  const admins = await ctx.db
    .select({ id: user.id, email: user.email })
    .from(platformAdmins)
    .innerJoin(user, eq(user.id, platformAdmins.userId))
    .where(and(eq(platformAdmins.role, 'admin'), isNull(platformAdmins.revokedAt), isNull(user.withdrawnAt)));
  let sent = 0;
  for (const a of admins) if (await sendDirect(ctx.db, ctx.mailer, 'staff.change', staffChangeMail(a.email, message, adminUrl), { userId: a.id })) sent++;
  return sent;
}

export function staffRoutes(app: FastifyInstance, ctx: RequestContext, opts: { adminUrl: string }) {
  const { db } = ctx;

  /** 관리자·운영자 목록(해제한 사람 포함)과 수락 전 초대 */
  app.get('/api/admin/staff', async (request) => {
    await requireAdminWork(ctx, request, 'admin.staff');
    const grantedBy = sql<string | null>`(select u2.name from auth_user u2 where u2.id = ${platformAdmins.grantedBy})`;
    const staff = await db
      .select({
        userId: platformAdmins.userId,
        name: user.name,
        email: user.email,
        role: platformAdmins.role,
        duties: platformAdmins.duties,
        grantedAt: platformAdmins.grantedAt,
        grantedBy,
        updatedAt: platformAdmins.updatedAt,
        revokedAt: platformAdmins.revokedAt,
        withdrawn: sql<boolean>`${user.withdrawnAt} is not null`,
        google: sql<boolean>`exists (select 1 from ${account} a where a.user_id = ${user.id} and a.provider_id = 'google')`,
      })
      .from(platformAdmins)
      .innerJoin(user, eq(user.id, platformAdmins.userId))
      .orderBy(sql`${platformAdmins.revokedAt} is not null`, platformAdmins.role, platformAdmins.grantedAt);
    const invitations = await db
      .select({
        id: platformInvitations.id,
        email: platformInvitations.email,
        role: platformInvitations.role,
        duties: platformInvitations.duties,
        expiresAt: platformInvitations.expiresAt,
        createdAt: platformInvitations.createdAt,
      })
      .from(platformInvitations)
      .where(eq(platformInvitations.status, 'pending'))
      .orderBy(desc(platformInvitations.createdAt));
    const now = Date.now();
    return {
      staff: staff.map((s) => ({ ...s, duties: normalizeDuties(s.duties), active: !s.revokedAt && !s.withdrawn })),
      invitations: invitations.map((i) => ({ ...i, duties: normalizeDuties(i.duties), expired: i.expiresAt.getTime() < now })),
    };
  });

  /** 초대: 이메일·역할·담당 업무. 같은 이메일의 이전 초대는 취소된다 */
  app.post('/api/admin/staff/invitations', async (request, reply) => {
    const actor = await requireAdminWork(ctx, request, 'admin.staff');
    const input = inviteSchema.parse(request.body);
    const email = input.email.trim().toLowerCase();
    const duties: AdminDuty[] = input.role === 'admin' ? [] : normalizeDuties(input.duties);
    const existing = await db
      .select({ userId: platformAdmins.userId })
      .from(platformAdmins)
      .innerJoin(user, eq(user.id, platformAdmins.userId))
      .where(and(eq(user.email, email), isNull(platformAdmins.revokedAt)));
    if (existing.length) throw conflict('ALREADY_STAFF', '이미 관리자·운영자로 지정된 계정입니다.', '목록에서 역할·담당 업무를 바꾸세요.');
    const token = randomBytes(32).toString('base64url');
    const created = await db.transaction(async (tx) => {
      await tx
        .update(platformInvitations)
        .set({ status: 'revoked' })
        .where(and(eq(platformInvitations.email, email), eq(platformInvitations.status, 'pending')));
      const [row] = await tx
        .insert(platformInvitations)
        .values({ email, role: input.role, duties, tokenHash: hashToken(token), invitedBy: actor.userId, expiresAt: new Date(Date.now() + STAFF_INVITATION_TTL_MS) })
        .returning({ id: platformInvitations.id, expiresAt: platformInvitations.expiresAt });
      await audit(tx, { actorUserId: actor.userId, action: 'staff.invited', targetType: 'platform_invitation', targetId: row!.id, detail: { role: input.role, duties } });
      return row!;
    });
    const mailed = await sendDirect(db, ctx.mailer, 'staff.invite', staffInviteMail(email, adminRoleLabel[input.role], dutyNames(duties), appLink(`/my?staffInvite=${encodeURIComponent(token)}`)));
    if (input.role === 'admin') await notifyAdmins(ctx, `${actor.name} 님이 새 전체 관리자를 초대했습니다(수락 전).`, opts.adminUrl);
    return reply.status(201).send({ ...created, token, mailed });
  });

  app.post('/api/admin/staff/invitations/:id/revoke', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.staff');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const [row] = await db
      .update(platformInvitations)
      .set({ status: 'revoked' })
      .where(and(eq(platformInvitations.id, id), eq(platformInvitations.status, 'pending')))
      .returning({ id: platformInvitations.id });
    if (!row) throw notFound('수락 전 초대');
    await audit(db, { actorUserId: actor.userId, action: 'staff.invite_revoked', targetType: 'platform_invitation', targetId: id });
    return { ok: true };
  });

  /** 역할·담당 업무 바꾸기. 본인 역할은 바꾸지 못하고, 마지막 전체 관리자는 강등하지 못한다 */
  app.patch('/api/admin/staff/:userId', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.staff');
    const { userId } = z.object({ userId: z.string().min(1) }).parse(request.params);
    const input = updateSchema.parse(request.body);
    const result = await db.transaction(async (tx) => {
      // 마지막 관리자 판정이 동시 변경에 깨지지 않게 원장을 잠근다
      await tx.execute(sql`lock table platform_admins in share row exclusive mode`);
      const [row] = await tx.select().from(platformAdmins).where(and(eq(platformAdmins.userId, userId), isNull(platformAdmins.revokedAt)));
      if (!row) throw notFound('지정된 관리자·운영자');
      const role: AdminRole = input.role ?? (row.role === 'admin' ? 'admin' : 'operator');
      if (userId === actor.userId && role !== row.role) throw conflict('SELF_ROLE', '자기 역할은 바꿀 수 없습니다.', '다른 전체 관리자에게 요청하세요.');
      if (row.role === 'admin' && role !== 'admin' && (await activeAdminCount(tx, userId)) === 0) {
        throw conflict('LAST_ADMIN', '마지막 전체 관리자는 업무 운영자로 바꿀 수 없습니다.', '다른 전체 관리자를 먼저 지정하세요.');
      }
      const duties = role === 'admin' ? [] : normalizeDuties(input.duties ?? row.duties);
      await tx.update(platformAdmins).set({ role, duties, updatedAt: new Date() }).where(eq(platformAdmins.userId, userId));
      const before = { role: row.role, duties: normalizeDuties(row.duties) };
      await audit(tx, { actorUserId: actor.userId, action: 'staff.updated', targetType: 'user', targetId: userId, detail: { before, after: { role, duties } } });
      return { before, after: { role, duties } };
    });
    if (result.before.role !== result.after.role) {
      const who = await db.query.user.findFirst({ where: eq(user.id, userId), columns: { name: true } });
      await notifyAdmins(ctx, `${actor.name} 님이 ${who?.name ?? '관리자'} 님의 역할을 ${adminRoleLabel[result.before.role as AdminRole]}에서 ${adminRoleLabel[result.after.role]}(으)로 바꿨습니다.`, opts.adminUrl);
    }
    return result.after;
  });

  /** 해제: 다음 요청부터 관리자 화면·API 를 쓸 수 없다 */
  app.post('/api/admin/staff/:userId/revoke', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.staff');
    const { userId } = z.object({ userId: z.string().min(1) }).parse(request.params);
    if (userId === actor.userId) throw conflict('SELF_REVOKE', '자기 자신은 해제할 수 없습니다.', '다른 전체 관리자에게 요청하세요.');
    const row = await db.transaction(async (tx) => {
      await tx.execute(sql`lock table platform_admins in share row exclusive mode`);
      const [found] = await tx.select().from(platformAdmins).where(and(eq(platformAdmins.userId, userId), isNull(platformAdmins.revokedAt)));
      if (!found) throw notFound('지정된 관리자·운영자');
      if (found.role === 'admin' && (await activeAdminCount(tx, userId)) === 0) {
        throw conflict('LAST_ADMIN', '마지막 전체 관리자는 해제할 수 없습니다.', '다른 전체 관리자를 먼저 지정하세요.');
      }
      await tx.update(platformAdmins).set({ revokedAt: new Date(), revokedBy: actor.userId, updatedAt: new Date() }).where(eq(platformAdmins.userId, userId));
      await audit(tx, { actorUserId: actor.userId, action: 'staff.revoked', targetType: 'user', targetId: userId, detail: { role: found.role, duties: normalizeDuties(found.duties) } });
      return found;
    });
    if (row.role === 'admin') {
      const who = await db.query.user.findFirst({ where: eq(user.id, userId), columns: { name: true } });
      await notifyAdmins(ctx, `${actor.name} 님이 ${who?.name ?? '관리자'} 님의 전체 관리자 지정을 해제했습니다.`, opts.adminUrl);
    }
    return { ok: true };
  });

  /** 초대 수락(대표 주소, 일반 로그인). 초대 이메일과 같은 계정이어야 하고 Google 이 연결돼 있어야 한다 */
  app.post('/api/staff-invitations/accept', async (request) => {
    const actor = await requireActor(ctx, request);
    const { token } = z.object({ token: z.string().min(20).max(200) }).parse(request.body);
    const result = await db.transaction(async (tx) => {
      const [inv] = await tx.select().from(platformInvitations).where(eq(platformInvitations.tokenHash, hashToken(token))).for('update');
      if (!inv || inv.status !== 'pending') throw notFound('초대');
      if (inv.expiresAt.getTime() < Date.now()) throw conflict('INVITE_EXPIRED', '초대 기간(7일)이 지났습니다.', '전체 관리자에게 다시 초대해 달라고 요청하세요.');
      if (inv.email !== actor.email.toLowerCase()) {
        throw new AppError(403, 'EMAIL_MISMATCH', '초대받은 이메일의 계정으로 로그인해야 합니다.', '초대 메일을 받은 주소의 계정으로 다시 로그인하세요.');
      }
      const google = await tx.query.account.findFirst({ where: and(eq(account.userId, actor.userId), eq(account.providerId, 'google')), columns: { id: true } });
      if (!google) {
        throw new AppError(409, 'GOOGLE_REQUIRED', '운영 관리는 Google 로그인으로만 들어갑니다. 이 계정에 Google 을 먼저 연결하세요.', 'My Home 의 ‘내 정보’에서 Google 을 연결한 뒤 다시 수락하세요.');
      }
      const role: AdminRole = inv.role === 'admin' ? 'admin' : 'operator';
      const duties = role === 'admin' ? [] : normalizeDuties(inv.duties);
      const now = new Date();
      await tx
        .insert(platformAdmins)
        .values({ userId: actor.userId, role, duties, grantedBy: inv.invitedBy, grantedAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: platformAdmins.userId,
          set: { role, duties, grantedBy: inv.invitedBy, grantedAt: now, updatedAt: now, revokedAt: null, revokedBy: null },
        });
      await tx.update(platformInvitations).set({ status: 'accepted', acceptedBy: actor.userId, acceptedAt: now }).where(eq(platformInvitations.id, inv.id));
      await audit(tx, { actorUserId: actor.userId, action: 'staff.accepted', targetType: 'platform_invitation', targetId: inv.id, detail: { role, duties } });
      return { role, duties };
    });
    if (result.role === 'admin') await notifyAdmins(ctx, `${actor.name} 님이 전체 관리자 초대를 수락했습니다.`, opts.adminUrl);
    return { ...result, adminUrl: opts.adminUrl };
  });
}

/** 첫 전체 관리자(부트스트랩). 이미 전체 관리자가 있으면 거절한다(그 뒤로는 관리자 화면에서 초대) */
export async function bootstrapAdmin(db: Db, email: string) {
  const found = await db.query.user.findFirst({ where: eq(user.email, email.toLowerCase()) });
  if (!found) throw new Error('가입된 계정이 없습니다. 먼저 회원가입하세요.');
  if ((await activeAdminCount(db)) > 0) throw new Error('이미 전체 관리자가 있습니다. 관리자 화면의 ‘관리자·운영자’에서 초대하세요.');
  const now = new Date();
  await db
    .insert(platformAdmins)
    .values({ userId: found.id, role: 'admin', duties: [], grantedAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: platformAdmins.userId, set: { role: 'admin', duties: [], grantedAt: now, updatedAt: now, revokedAt: null, revokedBy: null } });
  await audit(db, { actorUserId: null, action: 'staff.bootstrap', targetType: 'user', targetId: found.id, detail: { role: 'admin' } });
  return found.id;
}
