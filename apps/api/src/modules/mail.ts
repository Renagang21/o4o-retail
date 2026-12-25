import { mailSettingsInput } from '@o4o-retail/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { user, userMailPrefs } from '../db/schema/index.js';
import { requireActor, requireAdminWork, type RequestContext } from '../http/context.js';
import { SOCIAL_PROVIDERS } from '../auth.js';
import { jobStatus } from '../jobs.js';
import { alimtalkStatus, disabledAlimtalk, type AlimtalkProvider } from '../alimtalk.js';
import { recentMail } from '../mail/outbox.js';
import { publicDemoLogin } from '../demo.js';

/** 메일 관련 화면 API: 메일 사용 여부(로그인 전 화면), 내 메일 설정, 운영자 발송 기록 */
export function mailRoutes(app: FastifyInstance, ctx: RequestContext, alimtalk: AlimtalkProvider = disabledAlimtalk) {
  const { db } = ctx;

  // 로그인 전 화면이 '비밀번호 찾기'를 보일지 정한다
  // 로그인 화면이 켜진 기능만 보여 주도록: 메일, 소셜로그인(카카오·Google)
  // 운영자: 정기 작업 실행 상태(마지막 성공·실패·늦음)
  app.get('/api/admin/jobs', async (request) => {
    await requireAdminWork(ctx, request, 'home.jobs');
    return jobStatus(ctx.db, new Date(), ctx.jobs);
  });

  app.get('/api/public/features', async (_request, reply) => {
    // 공용 체험 계정(조건이 모두 맞을 때만, demo.ts publicDemoLogin). 값이 있을 때는 공유 캐시에 남기지 않는다
    const demoLogin = await publicDemoLogin(db);
    if (demoLogin) reply.header('cache-control', 'no-store');
    return {
      mail: !!ctx.mailer,
      social: SOCIAL_PROVIDERS.filter((p) => !!ctx.auth.options.socialProviders?.[p]),
      ...(demoLogin ? { demoLogin } : {}),
    };
  });

  app.get('/api/me/mail-settings', async (request) => {
    const actor = await requireActor(ctx, request);
    const [row] = await db
      .select({ emailVerified: user.emailVerified, notifyEmail: userMailPrefs.notifyEmail })
      .from(user)
      .leftJoin(userMailPrefs, eq(userMailPrefs.userId, user.id))
      .where(eq(user.id, actor.userId));
    return { mailEnabled: !!ctx.mailer, emailVerified: !!row?.emailVerified, notifyEmail: row?.notifyEmail ?? true };
  });

  app.post('/api/me/mail-settings', async (request) => {
    const actor = await requireActor(ctx, request);
    const input = mailSettingsInput.parse(request.body);
    await db
      .insert(userMailPrefs)
      .values({ userId: actor.userId, notifyEmail: input.notifyEmail })
      .onConflictDoUpdate({ target: userMailPrefs.userId, set: { notifyEmail: input.notifyEmail, updatedAt: new Date() } });
    return { notifyEmail: input.notifyEmail };
  });

  app.get('/api/admin/mail', async (request) => {
    await requireAdminWork(ctx, request, 'support.mail');
    return { mailEnabled: !!ctx.mailer, alimtalk: alimtalkStatus(alimtalk), ...(await recentMail(db)) };
  });
}
