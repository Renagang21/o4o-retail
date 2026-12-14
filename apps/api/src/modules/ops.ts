import { eq, sql } from 'drizzle-orm';
import { jobStatus } from '../jobs.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { operatorKakaoConnections } from '../db/schema/index.js';
import { requireAdminWork, type RequestContext } from '../http/context.js';
import { badRequest, conflict, notFound } from '../http/errors.js';
import { operatorAlerts, sendOperatorKakao } from './ops-alerts.js';
import { KakaoGatewayError, memoText, type GrantBox, type KakaoGateway } from '../ops-kakao.js';

/**
 * 운영자 알림 화면 API: 지금 알림 목록(관리자 대시보드), 운영자 본인 카카오톡 알림 연결·시험·해제.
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
  kakao: { gateway: KakaoGateway | null; box: GrantBox | null; dailyLimit: number; appOrigin: string; config?: SystemConfigFlags },
) {
  const { db } = ctx;
  const available = !!(kakao.gateway && kakao.box);

  app.get('/api/admin/alerts', async (request) => {
    const worker = await requireAdminWork(ctx, request, 'home.alerts');
    return { alerts: await operatorAlerts(db, ctx.now?.() ?? new Date(), worker.grant) };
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
      jobStatus(db, now),
      operatorAlerts(db, now),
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

  app.get('/api/admin/kakao-alerts', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'home.kakao');
    const [c] = await db.select().from(operatorKakaoConnections).where(eq(operatorKakaoConnections.userId, actor.userId));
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
  app.post('/api/admin/kakao-alerts/connection', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'home.kakao');
    if (!kakao.gateway || !kakao.box) throw notFound('카카오톡 알림 설정');
    const { token } = z.strictObject({ token: z.string().trim().min(1).max(4096) }).parse(request.body);
    let cipher: string;
    try {
      const g = await kakao.gateway.exchange(token);
      await kakao.gateway.send(g.access);
      cipher = kakao.box.seal(actor.userId, g);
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
    await db
      .insert(operatorKakaoConnections)
      .values({ userId: actor.userId, credentialCipher: cipher, problem: null, connectedAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: operatorKakaoConnections.userId, set: { credentialCipher: cipher, problem: null, lastError: null, connectedAt: now, updatedAt: now } });
    await audit(db, { actorUserId: actor.userId, action: 'ops.kakao_connect', targetType: 'user', targetId: actor.userId });
    return { connected: true };
  });

  app.post('/api/admin/kakao-alerts/test', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'home.kakao');
    const r = await sendOperatorKakao(db, { kakao: kakao.gateway, box: kakao.box, kakaoDailyLimit: kakao.dailyLimit }, actor.userId, memoText('[O4O Retail 운영] 카카오톡 알림 시험입니다.', `${kakao.appOrigin}/admin`));
    if (r !== 'sent') throw conflict('KAKAO_NOT_SENT', '시험 알림을 보내지 못했습니다.', r === 'skipped' ? '먼저 연결하거나 오늘 한도를 확인하세요.' : '연결 상태를 확인하고 필요하면 다시 연결하세요.');
    return { sent: true };
  });

  app.delete('/api/admin/kakao-alerts/connection', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'home.kakao');
    await db
      .update(operatorKakaoConnections)
      .set({ credentialCipher: null, problem: 'disconnected', updatedAt: new Date() })
      .where(eq(operatorKakaoConnections.userId, actor.userId));
    await audit(db, { actorUserId: actor.userId, action: 'ops.kakao_disconnect', targetType: 'user', targetId: actor.userId });
    return { connected: false };
  });
}
