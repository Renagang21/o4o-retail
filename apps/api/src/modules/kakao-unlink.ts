import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { audit } from '../audit.js';
import { account, session } from '../db/schema/index.js';
import type { RequestContext } from '../http/context.js';

export const KAKAO_UNLINK_PATH = '/api/kakao/unlink';

/**
 * 카카오 연결 해제 웹훅 (developers.kakao.com 카카오 로그인 → 연결 해제 웹훅, 2026-12-09 확인).
 * - 사용자가 서비스 밖(카카오계정 관리·카카오톡 연결된 서비스 관리·계정 탈퇴·고객센터)에서 앱 연결을 끊으면 카카오가 보낸다.
 *   서비스가 연결 해제 API 로 끊은 경우에는 오지 않는다.
 * - GET(쿼리) 또는 POST(form) 로 app_id·user_id·referrer_type(·group_user_token) 을 보내고,
 *   `Authorization: KakaoAK {대표 어드민 키}` 로 인증한다. 3초 안에 200 으로 답해야 하며, 사용자가 없거나 오류여도 200 이다.
 * - 받으면 그 카카오 회원번호의 로그인 연결만 지운다(회원·업무 자료는 그대로).
 *   그 연결이 마지막 로그인 수단이었으면 열린 세션을 끝낸다(카카오로 더는 본인 확인을 할 수 없으므로).
 * - 대표 어드민 키(KAKAO_ADMIN_KEY)가 없으면 주소 자체를 열지 않는다.
 */
export function kakaoUnlinkRoutes(app: FastifyInstance, ctx: RequestContext, opts: { adminKey: string | null; appId: string | null }) {
  if (!opts.adminKey) return;
  const want = Buffer.from(`KakaoAK ${opts.adminKey}`);
  const authorized = (header: string | undefined) => {
    const got = Buffer.from(header ?? '');
    return got.length === want.length && timingSafeEqual(got, want);
  };
  const input = z.object({
    app_id: z.string().regex(/^\d{1,20}$/),
    user_id: z.string().regex(/^\d{1,30}$/),
    referrer_type: z.string().regex(/^[A-Z_]{1,40}$/).optional(),
  });

  const handle = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!authorized(request.headers.authorization)) {
      return reply.code(401).send({ error: { code: 'UNAUTHORIZED', message: '인증되지 않은 요청입니다.' } });
    }
    const parsed = input.safeParse(request.method === 'GET' ? request.query : request.body);
    // 카카오 규격: 처리할 수 없어도 200 으로 답한다(다시 보내지 않게)
    if (!parsed.success) {
      request.log.warn({ kakaoUnlink: 'invalid_body' }, 'kakao unlink: 형식이 맞지 않는 요청');
      return reply.code(200).send({ ok: true });
    }
    const { app_id: appId, user_id: kakaoUserId, referrer_type: referrerType } = parsed.data;
    if (opts.appId && appId !== opts.appId) {
      request.log.warn({ kakaoUnlink: 'other_app' }, 'kakao unlink: 다른 앱의 요청');
      return reply.code(200).send({ ok: true });
    }
    try {
      const removed = await ctx.db.transaction(async (tx) => {
        const rows = await tx
          .delete(account)
          .where(and(eq(account.providerId, 'kakao'), eq(account.accountId, kakaoUserId)))
          .returning({ userId: account.userId });
        for (const { userId } of rows) {
          const remaining = await tx.$count(account, eq(account.userId, userId));
          if (remaining === 0) await tx.delete(session).where(eq(session.userId, userId));
          await audit(tx, {
            actorUserId: null,
            action: 'auth.kakao_unlinked',
            targetType: 'user',
            targetId: userId,
            detail: { referrerType: referrerType ?? null, remainingLogins: remaining, sessionsEnded: remaining === 0 },
          });
        }
        return rows.length;
      });
      request.log.info({ kakaoUnlink: removed ? 'unlinked' : 'unknown_user', referrerType }, 'kakao unlink 처리');
    } catch (err) {
      request.log.error({ err }, 'kakao unlink: 처리 실패');
    }
    return reply.code(200).send({ ok: true });
  };

  app.register(async (scope) => {
    scope.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 2048 }, (_req, body, done) =>
      done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );
    scope.get(KAKAO_UNLINK_PATH, handle);
    scope.post(KAKAO_UNLINK_PATH, handle);
  });
}
