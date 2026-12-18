import { eq, sql } from 'drizzle-orm';
import { jobStatus } from '../jobs.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { operatorKakaoConnections, user } from '../db/schema/index.js';
import { maskEmail, sendDirect } from '../mail/outbox.js';
import { systemTestMail } from '../mail/templates.js';
import { requireActor, requireAdminWork, type RequestContext } from '../http/context.js';
import { badRequest, conflict, notFound } from '../http/errors.js';
import { operatorAlerts, sendOperatorKakao } from './ops-alerts.js';
import { KakaoGatewayError, memoText, type GrantBox, type KakaoGateway } from '../ops-kakao.js';
import { serviceName } from '../service-name.js';

/**
 * 운영자 알림 화면 API: 지금 알림 목록(관리자 대시보드), 본인 카카오톡 알림 연결·시험·해제(운영자·회원 공용 연결).
 * 카카오톡은 Retail 전용 PlayMCP 클라이언트 설정이 있을 때만 켜진다(없으면 available:false).
 */
export interface SystemConfigFlags {
  mail: boolean;
  fileStorage: 'cloud' | 'database';
  payments: boolean;
  ai: boolean;
  kakaoLogin: boolean;
  adminGoogleOnly: boolean;
}

export function opsRoutes(
  app: FastifyInstance,
  ctx: RequestContext,
  kakao: { gateway: KakaoGateway | null; box: GrantBox | null; dailyLimit: number; appOrigin: string; systemUrl?: string; config?: SystemConfigFlags },
) {
  const { db } = ctx;
  const available = !!(kakao.gateway && kakao.box);

  app.get('/api/admin/alerts', async (request) => {
    const worker = await requireAdminWork(ctx, request, 'home.alerts');
    return { alerts: await operatorAlerts(db, ctx.now?.() ?? new Date(), worker.grant, ctx.jobs) };
  });

  /**
   * 시스템 상태 한 화면(전체 관리자, A4): DB·마이그레이션·정기 작업·연동 설정(켜짐 여부만)·메일 대기열·운영 알림 수.
   * 비밀값·주소는 내보내지 않는다.
   */
  app.get('/api/admin/system', async (request) => {
    await requireAdminWork(ctx, request, 'admin.system');
    const now = ctx.now?.() ?? new Date();
    const started = Date.now();
    const [dbRow] = (await db.execute<{ now: string; version: string }>(sql`select now()::text as now, current_setting('server_version') as version`)).rows;
    const dbMs = Date.now() - started;
    const migrations = (await db.execute<{ n: number; last: string | null }>(sql`select count(*)::int as n, max(created_at)::text as last from drizzle.__drizzle_migrations`).catch(() => ({ rows: [] as { n: number; last: string | null }[] }))).rows[0] ?? null;
    const [jobs, alerts, mail, orgs, users, admins] = await Promise.all([
      jobStatus(db, now, ctx.jobs),
      operatorAlerts(db, now, undefined, ctx.jobs),
      db.execute<{ status: string; n: number }>(sql`select status, count(*)::int as n from mail_outbox where created_at > now() - interval '7 days' group by status`),
      db.execute<{ status: string; n: number }>(sql`select status::text, count(*)::int as n from organizations group by status`),
      db.execute<{ n: number; withdrawn: number }>(sql`select count(*)::int as n, count(*) filter (where withdrawn_at is not null)::int as withdrawn from auth_user where (email_verified or withdrawn_at is not null) and not sandbox`),
      db.execute<{ role: string; n: number }>(sql`select role, count(*)::int as n from platform_admins where revoked_at is null group by role`),
    ]);
    return {
      checkedAt: now,
      database: { ok: true, responseMs: dbMs, version: dbRow?.version ?? null, serverTime: dbRow?.now ?? null },
      migrations: migrations ? { applied: migrations.n, lastAppliedAt: migrations.last } : null,
      jobs: jobs.jobs,
      alerts: { total: alerts.length, items: alerts.slice(0, 10).map((a) => ({ key: a.key, level: a.level, message: a.message, count: a.count ?? null, path: a.path })) },
      mail7d: Object.fromEntries(mail.rows.map((r) => [r.status, r.n])),
      organizations: Object.fromEntries(orgs.rows.map((r) => [r.status, r.n])),
      users: users.rows[0] ?? { n: 0, withdrawn: 0 },
      staff: Object.fromEntries(admins.rows.map((r) => [r.role, r.n])),
      config: kakao.config ?? null,
      kakaoAlerts: available,
    };
  });

  /** 메일 발송 시험: 요청한 관리자 본인 주소로 한 통 보낸다(설정은 서버 비밀값이라 화면에서 바꾸지 않는다) */
  app.post('/api/admin/system/test-mail', async (request) => {
    const worker = await requireAdminWork(ctx, request, 'admin.system');
    if (!ctx.mailer) throw conflict('MAIL_OFF', '메일 발송이 꺼져 있습니다.', '배포 설정(메일 발신 계정·앱 비밀번호)을 넣은 뒤 다시 시도하세요.');
    const [me] = await db.select({ email: user.email }).from(user).where(eq(user.id, worker.userId));
    if (!me) throw notFound('관리자 계정');
    const sent = await sendDirect(db, ctx.mailer, 'system.test', systemTestMail(me.email, kakao.systemUrl ?? `${kakao.appOrigin}/admin/system`), { userId: worker.userId });
    await audit(db, { actorUserId: worker.userId, action: 'system.test_mail', targetType: 'user', targetId: worker.userId, detail: { sent } });
    return { sent, to: maskEmail(me.email) };
  });

  // 카카오톡 알림 연결(나에게 보내기): 운영자는 관리자 홈에서, 회원은 My Home 계정 설정에서 같은 연결을 쓴다
  kakaoRoutes('/api/admin/kakao-alerts', async (request) => (await requireAdminWork(ctx, request, 'home.kakao')).userId, `[${serviceName()} 운영] 카카오톡 알림 시험입니다.`, '/admin', 'ops.kakao');
  kakaoRoutes('/api/me/kakao-alerts', async (request) => (await requireActor(ctx, request)).userId, `[${serviceName()}] 카카오톡 알림 시험입니다.`, '/my', 'me.kakao');

  function kakaoRoutes(base: string, who: (request: FastifyRequest) => Promise<string>, testText: string, testPath: string, auditPrefix: string) {
    app.get(base, async (request) => {
      const userId = await who(request);
      const [c] = await db.select().from(operatorKakaoConnections).where(eq(operatorKakaoConnections.userId, userId));
      return {
        available,
        connected: !!c?.credentialCipher,
        problem: c?.problem ?? null,
        lastSentAt: c?.lastSentAt ?? null,
        lastError: c?.lastError ?? null,
        dailyLimit: kakao.dailyLimit,
      };
    });

    /** PlayMCP 에서 받은 1회용 연결 코드로 연결한다. 도구가 있는지까지 확인한 뒤 저장한다 */
    app.post(`${base}/connection`, async (request) => {
      const userId = await who(request);
      if (!kakao.gateway || !kakao.box) throw notFound('카카오톡 알림 설정');
      const { token } = z.strictObject({ token: z.string().trim().min(1).max(4096) }).parse(request.body);
      let cipher: string;
      try {
        const g = await kakao.gateway.exchange(token);
        await kakao.gateway.send(g.access);
        cipher = kakao.box.seal(userId, g);
      } catch (err) {
        if (err instanceof KakaoGatewayError && err.code === 'OTT_REJECTED') {
          throw badRequest('OTT_REJECTED', '연결 코드가 맞지 않거나 이미 썼거나 만료되었습니다.', 'PlayMCP 에서 새 연결 코드를 받아 다시 넣으세요.');
        }
        if (err instanceof KakaoGatewayError && err.code === 'MEMO_TOOL_MISSING') {
          throw conflict('MEMO_TOOL_MISSING', 'PlayMCP 에 나에게 보내기 도구가 없습니다.', 'PlayMCP 에서 카카오톡 나에게 보내기 도구를 추가한 뒤 다시 연결하세요.');
        }
        throw conflict('KAKAO_UNAVAILABLE', '카카오 PlayMCP 에 연결하지 못했습니다.', '잠시 후 다시 시도하세요.');
      }
      const now = new Date();
      // 연결 전에 쌓인 알림은 보내지 않는다(연결한 뒤 생긴 알림부터)
      await db
        .insert(operatorKakaoConnections)
        .values({ userId, credentialCipher: cipher, problem: null, connectedAt: now, noticeCheckedAt: now, updatedAt: now })
        .onConflictDoUpdate({ target: operatorKakaoConnections.userId, set: { credentialCipher: cipher, problem: null, lastError: null, connectedAt: now, noticeCheckedAt: now, updatedAt: now } });
      await audit(db, { actorUserId: userId, action: `${auditPrefix}_connect`, targetType: 'user', targetId: userId });
      return { connected: true };
    });

    app.post(`${base}/test`, async (request) => {
      const userId = await who(request);
      const r = await sendOperatorKakao(db, { kakao: kakao.gateway, box: kakao.box, kakaoDailyLimit: kakao.dailyLimit }, userId, memoText(testText, `${kakao.appOrigin}${testPath}`));
      if (r !== 'sent') throw conflict('KAKAO_NOT_SENT', '시험 알림을 보내지 못했습니다.', r === 'skipped' ? '먼저 연결하거나 오늘 한도를 확인하세요.' : '연결 상태를 확인하고 필요하면 다시 연결하세요.');
      return { sent: true };
    });

    app.delete(`${base}/connection`, async (request) => {
      const userId = await who(request);
      await db
        .update(operatorKakaoConnections)
        .set({ credentialCipher: null, problem: 'disconnected', updatedAt: new Date() })
        .where(eq(operatorKakaoConnections.userId, userId));
      await audit(db, { actorUserId: userId, action: `${auditPrefix}_disconnect`, targetType: 'user', targetId: userId });
      return { connected: false };
    });
  }
}
