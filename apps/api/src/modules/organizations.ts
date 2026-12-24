import { appLink, sendDirect } from '../mail/outbox.js';
import { inviteMail } from '../mail/templates.js';
import {
  acceptInvitationInput,
  changeMemberRoleInput,
  createOrganizationInput,
  inviteMemberInput,
  orgDecisionInput,
  orgKinds,
  orgDecisions,
  updateOrgProfileInput,
} from '@o4o-retail/shared';
import { and, count, desc, eq, ilike, ne, or, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { closeNow } from '../contract.js';
import { kstToday, memberPolicyState, recordResponses, requireParticipationConsent } from '../policy.js';
import { z } from 'zod';
import { notify } from '../notify.js';
import { listUserNotices, noticeUser, readUserNotices, unreadUserNotices } from '../user-notice.js';
import { finishAdminTask } from '../admin-tasks.js';
import { audit } from '../audit.js';
import { getTrialStore, myTrialStore, resetTrialStore, startTrialStore } from '../trial.js';
import { adminTaskMarks, inquiries, invitations, memberships, organizations, payments, platformAdmins, subscriptions, user } from '../db/schema/index.js';
import type { Db } from '../db/client.js';
import { storeServiceLimited } from '../http/service-gate.js';
import { coopFeatures } from '../http/coop-access.js';
import { loadAdminGrant, requireActor, requireOrg, requireAdminWork, type RequestContext } from '../http/context.js';
import { badRequest, conflict, forbidden, notFound } from '../http/errors.js';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const idParam = z.object({ id: z.uuid() });

export function organizationRoutes(app: FastifyInstance, ctx: RequestContext, opts: { mcpUrl: string; trialStore?: boolean }) {
  const { db } = ctx;

  /** 내 정보: 소속 사업체와 역할·상태. 화면의 사업체 선택에 쓴다. */
  app.get('/api/me', async (request) => {
    const actor = await requireActor(ctx, request);
    const rows = await listMemberships(db, actor.userId);
    const admin = await loadAdminGrant(db, actor.userId);
    // 체험 매장(화면 표시용). 외부 AI 사업체 목록(mcp.ts)의 출력은 바꾸지 않는다
    const trial = await myTrialStore(db, actor.userId);
    return {
      user: actor,
      isPlatformAdmin: Boolean(admin),
      adminRole: admin?.role ?? null,
      // 매장 구독이 없거나 끝나 업무가 제한된 사업체(화면 안내용. 요청마다 서버가 다시 확인한다)
      memberships: await Promise.all(
        rows.map(async (m) =>
          trial?.id === m.orgId
            ? { ...m, trial: true, trialExpiresAt: trial.trialExpiresAt?.toISOString() ?? null }
            : m.kind === 'store' && m.orgStatus === 'active'
            ? { ...m, serviceLimited: await storeServiceLimited(db, m.orgId) }
            : // 협업체 제공 기능(끈 기능의 운영진 메뉴를 숨긴다. 요청마다 서버가 다시 확인한다)
              m.kind === 'cooperative'
              ? { ...m, coopFeatures: await coopFeatures(db, m.orgId) }
              : m,
        ),
      ),
      noticesUnread: await unreadUserNotices(db, actor.userId),
      mcpUrl: opts.mcpUrl,
      // 체험 매장 열기를 보여 줄지(TRIAL_STORE, 기본 꺼짐)
      trialStoreEnabled: Boolean(opts.trialStore),
      // 처음 가입한 회원의 동의(작업공간 전)와 응답하지 않은 개정 안내(막지 않음)
      ...(await memberPolicyState(db, actor.userId, kstToday(ctx.now?.())).then((s) => ({ pendingPolicies: s.required, policyChanges: s.changes, ageConfirmRequired: s.ageConfirmRequired }))),
    };
  });

  /*
   * 체험 매장(trial.ts, o4o-management #36): 본인 계정으로 서비스마다 하나. 운영자 승인 없이 바로 열리고
   * 상품 취급·콘텐츠 초안을 서버에 저장한다. 실거래·발송·PC·파일 저장은 막혀 있고 기간이 지나면 지워진다.
   */
  app.get('/api/trial-store', async (request) => getTrialStore(db, (await requireActor(ctx, request)).userId));
  app.post('/api/trial-store', async (request, reply) => {
    const actor = await requireActor(ctx, request);
    // 새로 열기만 스위치로 막는다(이미 있는 체험 매장 돌려주기·초기화·정리는 늘 된다)
    if (!opts.trialStore && !(await myTrialStore(db, actor.userId))) throw forbidden('지금은 체험 매장을 열 수 없습니다.');
    const r = await startTrialStore(db, actor.userId, ctx.now?.());
    reply.code(r.created ? 201 : 200);
    return r;
  });
  app.post('/api/trial-store/reset', async (request) => resetTrialStore(db, (await requireActor(ctx, request)).userId));

  /** 사업 참여 신청: 사업체는 pending으로 만들어지고 신청자는 owner가 된다. */
  app.post('/api/organizations', async (request, reply) => {
    const actor = await requireActor(ctx, request);
    const input = createOrganizationInput.parse(request.body);
    const org = await db.transaction(async (tx) => {
      // 같은 신청을 두 번 보내지 않게: 내가 낸 같은 종류·같은 이름의 신청이 승인 대기 중이면 받지 않는다(여러 매장 신청은 이름이 다르다)
      const [dup] = await tx
        .select({ id: organizations.id })
        .from(organizations)
        .where(and(eq(organizations.createdBy, actor.userId), eq(organizations.kind, input.kind), eq(organizations.name, input.name), eq(organizations.status, 'pending')))
        .limit(1);
      if (dup) throw conflict('DUPLICATE_APPLICATION', '같은 이름으로 낸 신청이 이미 승인 대기 중입니다. 운영자 검토를 기다려 주세요.');
      // 그 유형의 사업 참여 약관이 게시돼 있으면 동의해야 신청할 수 있다
      const docs = await requireParticipationConsent(tx, input.kind, input.policyDocumentIds, kstToday(ctx.now?.()));
      const [created] = await tx
        .insert(organizations)
        .values({ kind: input.kind, name: input.name, createdBy: actor.userId, ...(input.profile ?? {}) })
        .returning();
      if (!created) throw new Error('organization insert failed');
      await tx.insert(memberships).values({
        orgId: created.id,
        userId: actor.userId,
        role: 'owner',
        status: 'active',
        approvedBy: actor.userId,
        approvedAt: new Date(),
      });
      await recordResponses(tx, {
        userId: actor.userId,
        docs,
        decision: 'accepted',
        method: 'participation',
        orgId: created.id,
      });
      await audit(tx, {
        actorUserId: actor.userId,
        orgId: created.id,
        action: 'organization.apply',
        targetType: 'organization',
        targetId: created.id,
        detail: { kind: created.kind },
      });
      return created;
    });
    return reply.status(201).send(org);
  });

  /** 참여 승인 대기 사업체 목록 (플랫폼 운영자) */
  /** 사업체 목록: 상태·종류·이름/사업자번호 검색·쪽 나누기(전체 수 + 쪽). 응답 { items, total, page, size } */
  app.get('/api/admin/organizations', async (request) => {
    await requireAdminWork(ctx, request, 'members.orgs.read');
    const q = z
      .object({
        status: z.enum(['pending', 'active', 'suspended', 'closed']).default('pending'),
        kind: z.enum(orgKinds).optional(),
        q: z.string().trim().max(60).optional(),
        page: z.coerce.number().int().min(1).max(10_000).default(1),
        size: z.coerce.number().int().min(1).max(200).default(50),
      })
      .parse(request.query);
    const text = q.q ? `%${q.q.replace(/[%_\\]/g, '\\$&')}%` : null;
    const where = and(
      eq(organizations.status, q.status),
      q.kind ? eq(organizations.kind, q.kind) : undefined,
      text ? or(ilike(organizations.name, text), ilike(organizations.bizNo, text.replace(/-/g, ''))) : undefined,
    );
    const [items, [total]] = await Promise.all([
      db.select().from(organizations).where(where).orderBy(desc(organizations.createdAt), desc(organizations.id)).limit(q.size).offset((q.page - 1) * q.size),
      db.select({ n: count() }).from(organizations).where(where),
    ]);
    return { items, total: total?.n ?? 0, page: q.page, size: q.size };
  });

  /** 사업체 상세(상세 서랍): 상태·구성원·구독·최근 결제·계약(해지)·문의·처리 표시 한 번에 */
  app.get('/api/admin/organizations/:id/detail', async (request) => {
    await requireAdminWork(ctx, request, 'members.orgs.read');
    const id = z.object({ id: z.uuid() }).parse(request.params).id;
    const org = await db.query.organizations.findFirst({ where: eq(organizations.id, id) });
    if (!org) throw notFound('사업체');
    const [members, subscription, recentPayments, inquiryRows, mark] = await Promise.all([
      db
        .select({ userId: memberships.userId, name: user.name, email: user.email, role: memberships.role, status: memberships.status, approvedAt: memberships.approvedAt })
        .from(memberships)
        .innerJoin(user, eq(user.id, memberships.userId))
        .where(eq(memberships.orgId, id))
        .orderBy(memberships.createdAt)
        .limit(100),
      db.query.subscriptions.findFirst({
        where: eq(subscriptions.orgId, id),
        columns: { status: true, currentPeriodStart: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, cardSummary: true, failedAttempts: true, agreedAmountWon: true },
      }),
      db
        .select({ id: payments.id, amountWon: payments.amountWon, status: payments.status, refundedWon: payments.refundedWon, approvedAt: payments.approvedAt, createdAt: payments.createdAt })
        .from(payments)
        .where(eq(payments.orgId, id))
        .orderBy(desc(payments.createdAt))
        .limit(5),
      db
        .select({ status: inquiries.status, n: count() })
        .from(inquiries)
        .where(eq(inquiries.orgId, id))
        .groupBy(inquiries.status),
      db.query.adminTaskMarks.findFirst({ where: and(eq(adminTaskMarks.kind, 'organization'), eq(adminTaskMarks.targetId, id)) }),
    ]);
    return {
      org,
      members,
      subscription: subscription ?? null,
      recentPayments,
      inquiries: Object.fromEntries(inquiryRows.map((r) => [r.status, r.n])),
      contract: {
        terminationRequestedAt: org.terminationRequestedAt,
        terminationReason: org.terminationReason,
        contractEndsOn: org.contractEndsOn,
        dataPurgeOn: org.dataPurgeOn,
        closedAt: org.closedAt,
        filesPurgedAt: org.filesPurgedAt,
      },
      mark: mark ? { state: mark.state, reason: mark.reason, assigneeUserId: mark.assigneeUserId, updatedAt: mark.updatedAt } : null,
    };
  });

  /**
   * 시험·심사용(sandbox) 지정. 승인 전(pending) 사업체만 바꿀 수 있다:
   * 승인 뒤 실제 거래가 생긴 사업체를 숨기거나, 시험 자료를 실제 회원 쪽에 드러내지 않게 하려는 것.
   */
  app.post('/api/admin/organizations/:id/sandbox', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'admin.orgs.sandbox');
    const id = z.object({ id: z.uuid() }).parse(request.params).id;
    const { sandbox } = z.object({ sandbox: z.boolean() }).parse(request.body);
    return db.transaction(async (tx) => {
      const [org] = await tx.select().from(organizations).where(eq(organizations.id, id)).for('update');
      if (!org) throw notFound('사업체');
      if (org.status !== 'pending') {
        throw conflict('INVALID_STATE', '시험·심사용 지정은 승인 전 사업체에서만 바꿀 수 있습니다.');
      }
      const [updated] = await tx.update(organizations).set({ sandbox, updatedAt: new Date() }).where(eq(organizations.id, id)).returning();
      await audit(tx, {
        actorUserId: actor.userId,
        orgId: id,
        action: 'organization.sandbox',
        targetType: 'organization',
        targetId: id,
        detail: { sandbox },
      });
      return updated;
    });
  });

  /**
   * 사업 참여 승인·반려·정지·재개·즉시 해지.
   * - 반려(승인 전 신청을 받지 않음)·즉시 해지는 사유 필수(D6). 반려는 사업체를 해지 상태로 닫는다(승인 전이라 자료가 없다).
   * - 즉시 해지(close)는 전체 관리자만(admin.orgs.termination). 보통은 종료일을 정하는 해지 지정을 쓴다.
   * - 실제 처리이므로 확인 중·보류·보완 요청 표시를 지운다.
   */
  app.post('/api/admin/organizations/:id/:decision', async (request) => {
    const actor = await requireAdminWork(ctx, request, (request.params as { decision?: string }).decision === 'close' ? 'admin.orgs.termination' : 'members.orgs.review');
    const { id, decision } = z.object({ id: z.uuid(), decision: z.enum(orgDecisions) }).parse(request.params);
    const reason = orgDecisionInput.parse(request.body ?? {}).reason || undefined;
    if ((decision === 'reject' || decision === 'close') && (reason?.length ?? 0) < 2) {
      throw badRequest('REASON_REQUIRED', decision === 'reject' ? '반려 사유를 2자 이상 적어 주세요.' : '즉시 해지 사유를 2자 이상 적어 주세요.');
    }
    // 해지(close)·반려는 되돌리지 않는다. 7일 뒤 저장 파일을 지운다 (scripts/storage.ts purge-closed).
    const next = { approve: 'active', reject: 'closed', suspend: 'suspended', reactivate: 'active', close: 'closed' } as const;
    const allowedFrom = { approve: ['pending'], reject: ['pending'], suspend: ['active'], reactivate: ['suspended'], close: ['pending', 'active', 'suspended'] } as const;
    return db.transaction(async (tx) => {
      // 해지·정지를 동시에 눌러도 상태 확인과 변경 사이에 다른 결정이 끼지 않게 잠근다
      const [org] = await tx.select().from(organizations).where(eq(organizations.id, id)).for('update');
      if (!org) throw notFound('사업체');
      if (!(allowedFrom[decision] as readonly string[]).includes(org.status)) {
        throw conflict('INVALID_STATE', `현재 상태(${org.status})에서는 ${decision} 할 수 없습니다.`);
      }
      const closing = decision === 'close' || decision === 'reject';
      const [updated] = await tx
        .update(organizations)
        .set({ status: next[decision], reviewedBy: actor.userId, reviewedAt: new Date(), updatedAt: new Date(), ...(closing ? { closedAt: new Date() } : {}) })
        .where(eq(organizations.id, id))
        .returning();
      // 즉시 종료: 파기 예정일(7일 뒤)을 정하고 자동결제를 끝낸다
      if (closing) await closeNow(tx, id, new Date());
      await audit(tx, {
        actorUserId: actor.userId,
        orgId: id,
        action: `organization.${decision}`,
        targetType: 'organization',
        targetId: id,
        detail: reason ? { reason } : undefined,
      });
      await finishAdminTask(tx, 'organization', id);
      const statusText = {
        approve: '사업 참여가 승인되었습니다. 이제 작업공간을 쓸 수 있습니다.',
        reject: `사업 참여 신청이 반려되었습니다 — ${reason}. 다시 신청하려면 새로 등록해 주세요.`,
        suspend: `운영자가 이용을 정지했습니다.${reason ? ` 사유: ${reason}.` : ''} 문의함으로 확인해 주세요.`,
        reactivate: '이용 정지가 풀렸습니다.',
        close: `이용계약이 해지되었습니다(사유: ${reason}). 7일 안에 ‘계약·해지’ 메뉴에서 자료를 내려받으세요.`,
      }[decision];
      await notify(tx, { orgId: id, kind: 'org.status', audience: 'managers', message: `${org.name}: ${statusText}`, targetType: 'organization', targetId: id });
      // 반려된(닫힌) 사업체의 알림은 신청자가 읽을 수 없다(업무 공간이 닫힘). 사유를 My Home '내 알림'에도 남긴다(메일은 위 알림으로 이미 감)
      if (decision === 'reject') {
        const managers = await tx
          .select({ userId: memberships.userId })
          .from(memberships)
          .where(and(eq(memberships.orgId, id), eq(memberships.status, 'active'), or(eq(memberships.role, 'owner'), eq(memberships.role, 'manager'))));
        for (const m of managers) {
          await noticeUser(tx, { userId: m.userId, kind: 'org.rejected', message: `${org.name}: ${statusText}`, orgId: id, orgName: org.name, mail: false });
        }
      }
      return updated;
    });
  });

  /** 구성원 목록 */
  app.get('/api/org/members', async (request) => {
    const scope = await requireOrg(ctx, request, 'members.read');
    const members = await db
      .select({
        id: memberships.id,
        userId: memberships.userId,
        name: user.name,
        email: user.email,
        role: memberships.role,
        status: memberships.status,
        approvedAt: memberships.approvedAt,
      })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(eq(memberships.orgId, scope.org.id))
      .orderBy(memberships.createdAt);
    const pendingInvitations = await db
      .select({
        id: invitations.id,
        email: invitations.email,
        role: invitations.role,
        expiresAt: invitations.expiresAt,
      })
      .from(invitations)
      .where(and(eq(invitations.orgId, scope.org.id), eq(invitations.status, 'pending')));
    return { members, invitations: pendingInvitations };
  });

  /**
   * 직원 초대. 토큰은 응답에서 한 번만 돌려주고 DB에는 해시만 남긴다.
   * 메일이 켜져 있으면 초대 메일도 보낸다(실패해도 초대는 만들어지고 링크를 직접 전달할 수 있다).
   * manager는 staff만 초대할 수 있다.
   */
  app.post('/api/org/invitations', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'members.invite');
    const input = inviteMemberInput.parse(request.body);
    if (scope.role === 'manager' && input.role !== 'staff') {
      throw forbidden('관리자는 직원만 초대할 수 있습니다.');
    }
    const email = input.email.toLowerCase();
    const token = randomBytes(32).toString('base64url');
    const created = await db.transaction(async (tx) => {
      const [member] = await tx
        .select({ status: memberships.status })
        .from(memberships)
        .innerJoin(user, eq(user.id, memberships.userId))
        .where(and(eq(memberships.orgId, scope.org.id), eq(user.email, email), ne(memberships.status, 'revoked')))
        .limit(1);
      if (member) {
        throw conflict(
          'ALREADY_MEMBER',
          member.status === 'active' ? '이미 이 사업체의 구성원입니다.' : '이미 초대를 수락하고 승인을 기다리는 구성원입니다.',
          member.status === 'active' ? undefined : '구성원 목록에서 승인하세요.',
        );
      }
      // 같은 이메일로 다시 초대하면 이전 링크는 무효로 하고 새 링크 하나만 남긴다.
      await tx
        .update(invitations)
        .set({ status: 'revoked' })
        .where(and(eq(invitations.orgId, scope.org.id), eq(invitations.email, email), eq(invitations.status, 'pending')));
      const [row] = await tx
        .insert(invitations)
        .values({
          orgId: scope.org.id,
          email,
          role: input.role,
          tokenHash: hashToken(token),
          invitedBy: scope.actor.userId,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        })
        .returning({ id: invitations.id, expiresAt: invitations.expiresAt });
      if (!row) throw new Error('invitation insert failed');
      await audit(tx, {
        actorUserId: scope.actor.userId,
        orgId: scope.org.id,
        action: 'member.invite',
        targetType: 'invitation',
        targetId: row.id,
        detail: { role: input.role },
      });
      return row;
    });
    const mailed = await sendDirect(
      db,
      ctx.mailer,
      'invite',
      inviteMail(email, scope.org.name, input.role === 'manager' ? '관리자' : '직원', appLink(`/?invite=${encodeURIComponent(token)}`)),
      { orgId: scope.org.id },
    );
    return reply.status(201).send({ ...created, token, mailed });
  });

  /** 초대 수락: 로그인한 계정의 이메일이 초대 이메일과 같아야 한다. 수락 후에도 경영자 승인 전에는 접근할 수 없다. */
  /** 수락 전 초대 취소(잘못 보낸 링크를 바로 막는다). 관리자는 직원 초대만 */
  app.post('/api/org/invitations/:id/revoke', async (request) => {
    const scope = await requireOrg(ctx, request, 'members.invite');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invitations)
        .where(and(eq(invitations.id, id), eq(invitations.orgId, scope.org.id)))
        .for('update');
      if (!inv) throw notFound('초대');
      if (inv.status !== 'pending') throw conflict('INVITATION_CLOSED', '이미 수락했거나 취소한 초대입니다.');
      if (scope.role === 'manager' && inv.role !== 'staff') throw forbidden('관리자는 직원 초대만 취소할 수 있습니다.');
      await tx.update(invitations).set({ status: 'revoked' }).where(eq(invitations.id, id));
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'invitation.revoke', targetType: 'invitation', targetId: id });
      return { revoked: true };
    });
  });

  app.post('/api/invitations/accept', async (request) => {
    const actor = await requireActor(ctx, request);
    const { token } = acceptInvitationInput.parse(request.body);
    return db.transaction(async (tx) => {
      // 같은 초대를 두 번 눌러도 한 번만 처리되게 행을 잠근다
      const [inv] = await tx.select().from(invitations).where(eq(invitations.tokenHash, hashToken(token))).for('update');
      if (!inv || inv.status !== 'pending') throw notFound('유효한 초대');
      if (inv.expiresAt.getTime() < Date.now()) {
        throw badRequest('INVITATION_EXPIRED', '초대가 만료되었습니다.', '경영자에게 다시 초대를 요청하세요.');
      }
      if (inv.email !== actor.email.toLowerCase()) {
        throw forbidden('초대받은 이메일 계정으로 로그인해야 합니다.');
      }
      const existing = await tx.query.memberships.findFirst({
        where: and(eq(memberships.orgId, inv.orgId), eq(memberships.userId, actor.userId)),
      });
      if (existing && existing.status !== 'revoked') {
        throw conflict('ALREADY_MEMBER', '이미 이 사업체의 구성원입니다.');
      }
      // 한 사람은 시험·심사용 사업체와 실제 사업체에 함께 속하지 않는다(공용 목록의 보는 쪽이 섞이지 않게)
      const [mixed] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .innerJoin(organizations, eq(organizations.id, memberships.orgId))
        .where(
          and(
            eq(memberships.userId, actor.userId),
            ne(memberships.status, 'revoked'),
            sql`${organizations.sandbox} <> (select o2.sandbox from ${organizations} o2 where o2.id = ${inv.orgId})`,
          ),
        )
        .limit(1);
      if (mixed) {
        throw conflict('SANDBOX_MIXED', '시험·심사용 사업체와 실제 사업체에 함께 속할 수 없습니다.', '다른 계정으로 초대를 받으세요.');
      }
      const values = {
        role: inv.role,
        status: 'pending_approval' as const,
        approvedBy: null,
        approvedAt: null,
        revokedAt: null,
        updatedAt: new Date(),
      };
      const [membership] = existing
        ? await tx.update(memberships).set(values).where(eq(memberships.id, existing.id)).returning()
        : await tx
            .insert(memberships)
            .values({ ...values, orgId: inv.orgId, userId: actor.userId })
            .returning();
      if (!membership) throw new Error('membership upsert failed');
      await tx
        .update(invitations)
        .set({ status: 'accepted', acceptedBy: actor.userId })
        .where(eq(invitations.id, inv.id));
      await audit(tx, {
        actorUserId: actor.userId,
        orgId: inv.orgId,
        action: 'member.accept',
        targetType: 'membership',
        targetId: membership.id,
      });
      await notify(tx, { orgId: inv.orgId, kind: 'member.pending', audience: 'managers', message: '초대를 수락한 구성원이 최종 승인을 기다립니다. 구성원 화면에서 승인하세요.', targetType: 'membership', targetId: membership.id });
      return { membershipId: membership.id, orgId: inv.orgId, status: membership.status };
    });
  });

  /** 경영자 최종 승인·해제. 해제는 다음 요청부터 즉시 반영된다(매 요청 DB 확인). */
  /** 사업체 정보: 이름·사업자등록번호·대표자·전화·주소·영업시간 */
  /** 내 알림(사업체 범위 밖) */
  app.get('/api/me/notices', async (request) => listUserNotices(db, (await requireActor(ctx, request)).userId));
  app.post('/api/me/notices/read', async (request) => {
    const actor = await requireActor(ctx, request);
    const { ids } = z.object({ ids: z.array(z.uuid()).max(50) }).parse(request.body);
    return readUserNotices(db, actor.userId, ids);
  });

  app.get('/api/org/profile', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.read');
    const o = await db.query.organizations.findFirst({ where: eq(organizations.id, scope.org.id) });
    return profileView(o!);
  });
  app.post('/api/org/profile', async (request) => {
    const scope = await requireOrg(ctx, request, 'org.profile');
    const input = updateOrgProfileInput.parse(request.body);
    return db.transaction(async (tx) => {
      const [o] = await tx
        .update(organizations)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(organizations.id, scope.org.id))
        .returning();
      // 값은 감사 기록에 넣지 않는다(개인사업자 정보일 수 있음). 바뀐 항목 이름만 남긴다
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'organization.profile', targetType: 'organization', targetId: scope.org.id, detail: { fields: Object.keys(input) } });
      return profileView(o!);
    });
  });

  /** 구성원 역할 바꾸기(관리자↔직원). 경영자만, 경영자 자신은 경영자 넘기기로 */
  app.post('/api/org/members/:id/role', async (request) => {
    const scope = await requireOrg(ctx, request, 'members.approve');
    const { id } = idParam.parse(request.params);
    const { role } = changeMemberRoleInput.parse(request.body);
    return db.transaction(async (tx) => {
      const [m] = await tx
        .select()
        .from(memberships)
        .where(and(eq(memberships.id, id), eq(memberships.orgId, scope.org.id)))
        .for('update');
      if (!m) throw notFound('구성원');
      if (m.role === 'owner') throw forbidden('경영자 역할은 ‘경영자 넘기기’로 바꿉니다.');
      if (m.status !== 'active') throw conflict('INVALID_STATE', '이용 중인 구성원만 역할을 바꿀 수 있습니다.');
      if (m.role === role) return m;
      const [updated] = await tx.update(memberships).set({ role, updatedAt: new Date() }).where(eq(memberships.id, id)).returning();
      await audit(tx, { actorUserId: scope.actor.userId, orgId: scope.org.id, action: 'member.role', targetType: 'membership', targetId: id, detail: { from: m.role, to: role } });
      await noticeUser(tx, {
        userId: m.userId,
        kind: 'member.role',
        message: `${scope.org.name}에서 역할이 ${role === 'manager' ? '관리자' : '직원'}(으)로 바뀌었습니다.`,
        orgId: scope.org.id,
        orgName: scope.org.name,
      });
      return updated;
    });
  });

  app.post('/api/org/members/:id/:decision', async (request) => {
    const scope = await requireOrg(ctx, request, 'members.approve');
    const { id, decision } = idParam
      .extend({ decision: z.enum(['approve', 'revoke']) })
      .parse(request.params);
    return db.transaction(async (tx) => {
      const [m] = await tx
        .select()
        .from(memberships)
        .where(and(eq(memberships.id, id), eq(memberships.orgId, scope.org.id)))
        .for('update');
      if (!m) throw notFound('구성원');
      if (m.role === 'owner') throw forbidden('경영자 자신의 권한은 여기서 바꿀 수 없습니다.');
      if (decision === 'approve' && m.status !== 'pending_approval') {
        throw conflict('INVALID_STATE', '승인 대기 중인 구성원이 아닙니다.');
      }
      if (decision === 'revoke' && m.status === 'revoked') {
        throw conflict('INVALID_STATE', '이미 해제된 구성원입니다.');
      }
      const now = new Date();
      const [updated] = await tx
        .update(memberships)
        .set(
          decision === 'approve'
            ? { status: 'active', approvedBy: scope.actor.userId, approvedAt: now, updatedAt: now }
            : { status: 'revoked', revokedAt: now, updatedAt: now },
        )
        .where(eq(memberships.id, id))
        .returning();
      if (decision === 'revoke') {
        // 해제된 사람이 남은 초대 링크로 다시 들어오지 못하게 한다.
        const target = await tx.query.user.findFirst({ where: eq(user.id, m.userId), columns: { email: true } });
        if (target) {
          await tx
            .update(invitations)
            .set({ status: 'revoked' })
            .where(
              and(
                eq(invitations.orgId, scope.org.id),
                eq(invitations.email, target.email.toLowerCase()),
                eq(invitations.status, 'pending'),
              ),
            );
        }
      }
      await audit(tx, {
        actorUserId: scope.actor.userId,
        orgId: scope.org.id,
        action: `member.${decision}`,
        targetType: 'membership',
        targetId: id,
      });
      // 본인에게: 승인 대기·해제된 사람은 사업체 알림을 못 보므로 내 알림·메일로
      await noticeUser(tx, {
        userId: m.userId,
        kind: decision === 'approve' ? 'member.approved' : 'member.revoked',
        message:
          decision === 'approve'
            ? `${scope.org.name}의 구성원으로 최종 승인되었습니다. 이제 업무를 시작할 수 있습니다.`
            : `${scope.org.name}의 구성원 권한이 해제되었습니다. 필요하면 사업체 경영자에게 문의하세요.`,
        orgId: scope.org.id,
        orgName: scope.org.name,
      });
      return updated;
    });
  });
}

/** 사용자의 소속 사업체 (해제된 관계 제외). 화면과 외부 AI가 함께 쓴다. */
export async function listMemberships(db: Db, userId: string) {
  return db
    .select({
      orgId: organizations.id,
      kind: organizations.kind,
      name: organizations.name,
      orgStatus: organizations.status,
      role: memberships.role,
      memberStatus: memberships.status,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(memberships.userId, userId), ne(memberships.status, 'revoked')))
    .orderBy(organizations.name);
}

function profileView(o: typeof organizations.$inferSelect) {
  return { name: o.name, kind: o.kind, bizNo: o.bizNo, ceoName: o.ceoName, phone: o.phone, address: o.address, businessHours: o.businessHours };
}
