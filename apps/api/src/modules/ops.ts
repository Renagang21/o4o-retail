import { eq } from 'drizzle-orm';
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
export function opsRoutes(app: FastifyInstance, ctx: RequestContext, kakao: { gateway: KakaoGateway | null; box: GrantBox | null; dailyLimit: number; appOrigin: string }) {
  const { db } = ctx;
  const available = !!(kakao.gateway && kakao.box);

  app.get('/api/admin/alerts', async (request) => {
    const worker = await requireAdminWork(ctx, request, 'home.alerts');
    return { alerts: await operatorAlerts(db, ctx.now?.() ?? new Date(), worker.grant) };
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
