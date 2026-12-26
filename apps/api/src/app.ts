import { playRoutes } from './mcp/play.js';
import { allowedAdminWorks } from '@o4o-retail/shared';
import { contentRoutes } from './modules/content.js';
import { staffRoutes } from './modules/staff.js';
import { registerAdminTaskRoutes } from './modules/admin-tasks.js';
import { registerPurgeRoutes } from './modules/purge.js';
import { cooperationRoutes } from './modules/cooperation.js';
import { contractRoutes } from './modules/contract.js';
import { dataBundleRoutes } from './exports/data-bundle.js';
import { exportRoutes } from './exports/routes.js';
import { accountRoutes } from './modules/account.js';
import { legalRoutes } from './modules/legal.js';
import { configureDemoData } from './demo-data.js';
import { pcRoutes } from './modules/pc.js';
import { ledgerRoutes } from './modules/ledger.js';
import { configureIndexNow } from './indexnow.js';
import { expectedJobs } from './jobs.js';
import { configureMediaSigning, publicRoutes, renderPreview, retailtokRoutes, temporaryErrorPage } from './modules/public-pages.js';
import { siteRoutes } from './modules/site.js';
import { storeDataRoutes } from './modules/store-data.js';
import { productDataRoutes } from './modules/product-data.js';
import { sheetLayoutRoutes } from './modules/sheet-layouts.js';
import { mcpRoutes, mcpToolCatalog, oauthMetadataRoutes, toolsetOf } from './mcp.js';
import { sendWeb, toWebRequest } from './http/web.js';
import cors from '@fastify/cors';
import Fastify from 'fastify';
import { createAuth, mcpResource, webOrigin } from './auth.js';
import { hostRouting } from './http/hosts.js';
import { sessionCookieHygiene } from './http/session-cookies.js';
import { originCheck } from './http/origin.js';
import { appOrigins, retailtokOrigin, siteInfo } from './http/spaces.js';
import { configureServiceGate, configureSubscriptionOffered } from './http/service-gate.js';
import { configureDemo } from './demo.js';
import { configureReviewPc } from './review-virtual-pc.js';
import { ADMIN_ABSOLUTE_SECONDS, ADMIN_AUTH_BASE_PATH, ADMIN_IDLE_SECONDS, createAdminAuth, type GoogleOverride } from './admin-auth.js';
import { adminRefreshCookies, requireAdminWork } from './http/context.js';
import { serveWebApp } from './http/static.js';
import { keyedQueue } from './http/keyed-queue.js';
import { alignClientAuth, CLIENT_AUTH_PATHS } from './http/oauth-client-auth.js';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { createSecretBox } from './billing/crypto.js';
import { createBilling } from './billing/service.js';
import { createTossClient, type TossClient } from './billing/toss.js';
import { createDb } from './db/client.js';
import { createGcsStore, type FileStore } from './storage.js';
import { createGeminiClient, type GeminiClient } from './ai/gemini.js';
import { createGoogleVoice, type VoiceClient } from './ai/voice.js';
import { aiRoutes } from './modules/ai.js';
import { rateLimitsOn, type Env } from './env.js';
import type { RequestContext } from './http/context.js';
import { registerErrorHandler } from './http/errors.js';
import { applyOverrides, createLimiter, LIMIT_RULES, oauthClientIdOf, refreshTokenOf, registerRateLimits, sendLimited } from './http/rate-limit.js';
import { billingRoutes } from './modules/billing.js';
import { orderingRoutes } from './modules/ordering.js';
import { supportRoutes } from './modules/support.js';
import { storeChannelRoutes } from './modules/store-channels.js';
import { storeMessageRoutes } from './modules/store-messages.js';
import { catalogRoutes } from './modules/catalog.js';
import { cooperativeRoutes } from './modules/cooperatives.js';
import { coopRoutes } from './modules/coop.js';
import { communityRoutes } from './modules/community.js';
import { workspaceRoutes } from './modules/workspace.js';
import { organizationRoutes } from './modules/organizations.js';
import { mailRoutes } from './modules/mail.js';
import { meRoutes } from './modules/me.js';
import { gettingStartedRoutes } from './modules/getting-started.js';
import { aiConnectionRoutes, usageRecorder, usageWriteLimit } from './modules/ai-connections.js';
import { programManualRoutes } from './modules/program-manuals.js';
import { kakaoUnlinkRoutes } from './modules/kakao-unlink.js';
import { opsRoutes } from './modules/ops.js';
import { createGrantBox, kakaoFromEnv, type KakaoGateway } from './ops-kakao.js';
import { createSmtpMailer, type Mailer } from './mail/mailer.js';
import { createAlimtalk } from './alimtalk.js';
import { configureMail, kickDispatch, mailIdle } from './mail/outbox.js';
import { configureServiceName } from './service-name.js';

export async function buildApp(
  env: Env,
  opts: { logger?: boolean; toss?: TossClient; now?: () => Date; files?: FileStore | null; gemini?: GeminiClient | null; voice?: VoiceClient | null; mailer?: Mailer | null; adminGoogle?: GoogleOverride; kakao?: KakaoGateway | null } = {},
) {
  const { db, pool } = createDb(env.DATABASE_URL, { max: env.DB_POOL_MAX });
  const mailer = opts.mailer !== undefined ? opts.mailer : createSmtpMailer(env);
  configureMail({ enabled: !!mailer, appOrigin: webOrigin(env) });
  const auth = createAuth(db, env, mailer);
  const files =
    opts.files !== undefined ? opts.files : env.GCS_PRIVATE_BUCKET && env.GCS_PUBLIC_BUCKET ? createGcsStore({ private: env.GCS_PRIVATE_BUCKET, public: env.GCS_PUBLIC_BUCKET }) : null;
  const site = siteInfo(env);
  const retailtok = retailtokOrigin(env);
  const adminAuth = site.spaces ? createAdminAuth(db, env, site.spaces.admin, opts.adminGoogle) : null;
  const jobs = expectedJobs({ subscription: env.APP_SERVICE !== 'retailtok', mail: !!mailer });
  const ctx: RequestContext = { db, auth, files, mailer, adminAuth, jobs, ...(opts.now ? { now: opts.now } : {}) };
  const toss = opts.toss ?? (env.TOSS_SECRET_KEY ? createTossClient(env.TOSS_SECRET_KEY) : null);
  // 매장 구독 제한: 비우면 결제를 받을 수 있을 때만 켠다
  const retailtokService = env.APP_SERVICE === 'retailtok';
  configureDemo({ on: env.DEMO_PROTECT === 'on', mailAllow: env.DEMO_MAIL_ALLOW });
  configureReviewPc({ service: env.APP_SERVICE, pair: env.REVIEW_VIRTUAL_PC });
  configureServiceGate(db, !retailtokService && (env.SUBSCRIPTION_ENFORCEMENT ?? (toss ? 'on' : 'off')) === 'on');
  configureSubscriptionOffered(db, !retailtokService);
  configureServiceName(env.APP_SERVICE);
  const box = env.BILLING_ENCRYPTION_KEY ? createSecretBox(env.BILLING_ENCRYPTION_KEY) : null;
  const billing = createBilling({ db, toss, box, ...(opts.now ? { now: opts.now } : {}) });
  // 공용 체험 기본 시연 자료 보호(기준 시각이 없으면 꺼짐)
  configureDemoData({ baseUntil: env.DEMO_BASE_UNTIL ? new Date(env.DEMO_BASE_UNTIL) : null });

  const useLogger = opts.logger ?? env.NODE_ENV !== 'test';
  const app = Fastify({
    logger: useLogger ? loggerOptions(env) : false,
    bodyLimit: 1024 * 1024,
    // 접속자 IP 는 신뢰할 프록시 수만큼만 X-Forwarded-For 를 거슬러 읽는다.
    trustProxy: (_address: string, hop: number) => hop < env.TRUST_PROXY_HOPS,
  });
  app.addHook('onClose', async () => {
    // 응답 뒤 보내던 메일을 마치고 닫는다
    await mailIdle();
    await pool.end();
  });

  await app.register(cors, {
    origin: appOrigins(env),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  });
  registerErrorHandler(app);
  // MCP 응답에 서버 처리 시간을 싣는다(Server-Timing). 바깥에서 잰 시간을 네트워크 왕복과 서버 처리로 나눠 본다.
  // app = 요청을 받은 뒤 응답까지(요청 제한·인증·도구 실행 포함), up = 이 서버 인스턴스가 뜬 뒤 지난 시간(처음 시작한 인스턴스 구분)
  const mcpStarted = new WeakMap<object, number>();
  app.addHook('onRequest', async (request) => {
    if (request.url.startsWith('/mcp')) mcpStarted.set(request, performance.now());
  });
  app.addHook('onSend', async (request, reply, payload) => {
    const started = mcpStarted.get(request);
    if (started !== undefined) reply.header('server-timing', `app;dur=${(performance.now() - started).toFixed(1)}, up;dur=${Math.round(process.uptime() * 1000)}`);
    return payload;
  });
  // 요청 제한: 운영(production)은 기본 켬. 한도는 RATE_LIMIT_OVERRIDES 로 바꾼다
  const limiter = rateLimitsOn(env) ? createLimiter(db, applyOverrides(LIMIT_RULES, env.RATE_LIMIT_OVERRIDES)) : null;
  if (limiter) registerRateLimits(app, limiter, temporaryErrorPage);
  // 요청 중 쌓인 알림 메일을 응답 뒤 한 번 보낸다(못 보낸 것은 정기 작업 o4o-retail-mail 이 보낸다)
  if (mailer) app.addHook('onResponse', async () => kickDispatch(db, mailer, (err) => app.log.error({ err }, 'mail dispatch failed')));
  hostRouting(app, site, retailtok);
  // 주소 공간: 대표 주소 전용 옛 로그인 쿠키가 공용 쿠키와 다른 계정을 가리키지 않게 정리한다
  // 로그인 쿠키를 대표 도메인 전체로 나누는 체계(SPACES_ENABLED=true)에서만. 관리자만 나누는 체계는 호스트 전용 쿠키 하나다
  if (env.SPACES_ENABLED === 'true') sessionCookieHygiene(app);
  originCheck(app, appOrigins(env));
  app.get('/api/site', async () => site);
  // 살아 있음(DB 와 무관) / 요청 받을 준비(DB 연결 확인)
  app.get('/health', async () => ({ ok: true }));
  app.get('/health/ready', async (_request, reply) => {
    try {
      await db.execute(sql`select 1`);
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });
  if (env.WEB_DIST_DIR) serveWebApp(app, env.WEB_DIST_DIR, { service: env.APP_SERVICE, origin: site.apex });

  // Better Auth 엔드포인트를 Fastify 요청/응답으로 연결한다.
  // OAuth 토큰 엔드포인트는 폼 본문을 쓴다 (RFC 6749). 폼 처리는 이 경로 안에서만 받는다(나머지 업무 API는 415).
  const refreshQueue = keyedQueue();
  await app.register(async (authScope) => {
    authScope.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) =>
      done(null, body),
    );
    authScope.route({
      method: ['GET', 'POST'],
      url: '/api/auth/*',
      handler: async (request, reply) => {
        const path = request.url.split('?')[0]!;
        const isToken = request.method === 'POST' && path === '/api/auth/oauth2/token';
        // retailtok(PlayMCP)만: 비밀값을 헤더·본문 어느 쪽으로 보내도 받는다(등록한 방식으로 옮김, http/oauth-client-auth.ts).
        // o4o-retail(ChatGPT) OAuth 계약은 별도 지시 전까지 그대로 둔다
        if (retailtokService && request.method === 'POST' && CLIENT_AUTH_PATHS.has(path)) {
          const aligned = await alignClientAuth(db, request.headers.authorization, request.body);
          if (aligned) {
            if (aligned.authorization) request.headers.authorization = aligned.authorization;
            else delete request.headers.authorization;
            request.body = aligned.body;
          }
        }
        // 토큰 교환·갱신은 연결(OAuth 클라이언트)마다 센다(공용 IP 한도는 onRequest 규칙 oauth-token)
        if (limiter && isToken) {
          const clientId = oauthClientIdOf(request.headers.authorization, request.body);
          if (clientId) {
            const r = await limiter.hit('oauth-token-client', clientId, request.log);
            if (r) return sendLimited(reply, r);
          }
        }
        /*
         * 같은 갱신 토큰으로 동시에 온 요청(ChatGPT 의 동시 갱신·재시도)은 이 인스턴스 안에서 한 줄로 세운다(R1-10).
         * 먼저 온 요청이 회전을 끝내면, 다음 요청은 재사용 간격(30초) 안이라 같은 연결을 이어 간다.
         * DB 잠금을 쓰지 않는다: 잠금 연결을 잡은 채 인증 처리가 두 번째 연결을 기다리면 작은 풀이 교착된다(병합 검토).
         * 인스턴스 사이의 드문 동시 요청은 재사용 간격이 받는다.
         */
        const refreshToken = isToken ? refreshTokenOf(request.body) : null;
        if (refreshToken) {
          const key = createHash('sha256').update(refreshToken).digest('hex');
          return sendWeb(reply, refreshQueue.run(key, () => auth.handler(toWebRequest(request, env.BETTER_AUTH_URL))));
        }
        return sendWeb(reply, auth.handler(toWebRequest(request, env.BETTER_AUTH_URL)));
      },
    });
  });

  if (adminAuth) {
    await app.register(async (scope) => {
      scope.route({
        method: ['GET', 'POST'],
        url: `${ADMIN_AUTH_BASE_PATH}/*`,
        handler: (request, reply) => sendWeb(reply, adminAuth.handler(toWebRequest(request, site.spaces!.admin))),
      });
    });
  }
  // 관리자 화면이 로그인 상태를 확인한다(주소 공간이 꺼져 있으면 일반 로그인 + 운영자 확인)
  app.get('/api/admin/session', async (request) => {
    const actor = await requireAdminWork(ctx, request, 'home.session');
    return {
      user: { id: actor.userId, email: actor.email, name: actor.name },
      role: actor.grant.role,
      duties: actor.grant.duties,
      works: allowedAdminWorks(actor.grant),
      sessionHours: adminAuth ? ADMIN_IDLE_SECONDS / 3600 : null,
      absoluteHours: adminAuth ? ADMIN_ABSOLUTE_SECONDS / 3600 : null,
    };
  });
  // 관리자 세션을 뒤로 밀며 만든 새 쿠키를 응답에 싣는다(유휴 만료가 브라우저에서도 실제로 미뤄지게)
  if (adminAuth) {
    app.addHook('onSend', async (request, reply, payload) => {
      const cookies = adminRefreshCookies.get(request);
      if (!cookies?.length) return payload;
      const prev = reply.getHeader('set-cookie');
      const list = prev === undefined ? [] : Array.isArray(prev) ? prev.map(String) : [String(prev)];
      reply.header('set-cookie', [...list, ...cookies]);
      return payload;
    });
  }

  organizationRoutes(app, ctx, { mcpUrl: mcpResource(env) });
  registerAdminTaskRoutes(app, ctx);
  registerPurgeRoutes(app, ctx);
  staffRoutes(app, ctx, { adminUrl: site.spaces ? `${site.spaces.admin}/` : `${webOrigin(env)}/admin` });
  cooperativeRoutes(app, ctx);
  coopRoutes(app, ctx);
  communityRoutes(app, ctx);
  meRoutes(app, ctx);
  gettingStartedRoutes(
    app,
    ctx,
    {
      chatgptAppUrl: env.CHATGPT_APP_URL ?? null,
      playmcpAppUrl: env.PLAYMCP_APP_URL ?? null,
      mcpUrl: mcpResource(env),
      // 'ChatGPT 에게' 안내는 지금 ChatGPT 연결 묶음(MCP_TOOLSET)에 있는 도구만(공통 20개 전환 때 저절로 따라간다)
      chatgptTools: mcpToolCatalog('chatgpt', toolsetOf('chatgpt', env.MCP_TOOLSET)).map((t) => t.name),
    },
    { kakao: !!((opts.kakao !== undefined ? opts.kakao : kakaoFromEnv(env)) && env.BILLING_ENCRYPTION_KEY) },
  );
  aiConnectionRoutes(app, ctx);
  programManualRoutes(app, ctx);
  workspaceRoutes(app, ctx);
  catalogRoutes(app, ctx);
  orderingRoutes(app, ctx);
  supportRoutes(app, ctx);
  mailRoutes(app, ctx, createAlimtalk(env));
  opsRoutes(app, ctx, {
    gateway: opts.kakao !== undefined ? opts.kakao : kakaoFromEnv(env),
    box: env.BILLING_ENCRYPTION_KEY ? createGrantBox(env.BILLING_ENCRYPTION_KEY) : null,
    dailyLimit: env.OPS_KAKAO_DAILY_LIMIT,
    appOrigin: webOrigin(env),
    systemUrl: `${site.spaces ? site.spaces.admin : webOrigin(env)}/admin/system`,
    // 시스템 상태 화면용: 연동이 켜졌는지만(값은 보이지 않는다)
    config: {
      mail: !!mailer,
      fileStorage: files ? 'cloud' : 'database',
      payments: !!(opts.toss ?? env.TOSS_SECRET_KEY),
      ai: !!(opts.gemini ?? env.GEMINI_API_KEY),
      kakaoLogin: !!env.KAKAO_CLIENT_ID,
      adminGoogleOnly: !!adminAuth,
    },
  });
  storeChannelRoutes(app, ctx);
  storeMessageRoutes(app, ctx);
  billingRoutes(app, ctx, billing, env.TOSS_CLIENT_KEY ?? null);
  productDataRoutes(app, ctx);
  ledgerRoutes(app, ctx);
  storeDataRoutes(app, ctx);
  sheetLayoutRoutes(app, ctx);
  contentRoutes(app, ctx, { publicOrigin: site.publicOrigin, renderPreview });
  configureMediaSigning(env.BETTER_AUTH_SECRET);
  // 홈페이지 변경을 검색엔진에 알림(운영 https 공개 주소에서만, 보내고 잊기)
  configureIndexNow({ db, secret: env.BETTER_AUTH_SECRET, publicOrigin: site.publicOrigin, enabled: env.NODE_ENV === 'production' && site.publicOrigin.startsWith('https://'), log: app.log });
  siteRoutes(app, ctx, { publicOrigin: site.publicOrigin });
  publicRoutes(app, ctx, { publicOrigin: site.publicOrigin, apexOrigin: site.apex, peerOrigin: env.PEER_SERVICE_ORIGIN?.replace(/\/$/, '') });
  cooperationRoutes(app, ctx);
  legalRoutes(app, ctx);
  contractRoutes(app, ctx);
  exportRoutes(app, ctx);
  dataBundleRoutes(app, ctx);
  accountRoutes(app, ctx, { kakaoAdminKey: env.KAKAO_ADMIN_KEY ?? null });
  kakaoUnlinkRoutes(app, ctx, { adminKey: env.KAKAO_ADMIN_KEY ?? null, appId: env.KAKAO_APP_ID ?? null });
  pcRoutes(app, ctx, {
    latestVersion: env.PC_AGENT_LATEST_VERSION ?? null,
    downloadUrl: env.PC_AGENT_DOWNLOAD_URL ?? null,
    sha256: env.PC_AGENT_DOWNLOAD_SHA256 ?? null,
    signature: env.PC_AGENT_DOWNLOAD_SIGNATURE ?? null,
  });
  aiRoutes(app, ctx, {
    gemini: opts.gemini !== undefined ? opts.gemini : env.GEMINI_API_KEY ? createGeminiClient(env.GEMINI_API_KEY) : null,
    voice: opts.voice !== undefined ? opts.voice : env.GOOGLE_CLOUD_PROJECT ? createGoogleVoice(env.GOOGLE_CLOUD_PROJECT) : null,
  });
  // MCP 도구 호출의 마지막 결과(연결마다 한 줄, 기다리지 않음). 시험은 aiUsage.flush() 로 기다린다
  const aiUsage = usageRecorder(db, {
    now: opts.now,
    log: app.log,
    maxInflight: usageWriteLimit(env.DB_POOL_MAX),
    // 빈 연결이 없거나 연결을 기다리는 요청이 있으면 기록을 건너뛴다(업무 요청 우선)
    poolBusy: () => pool.waitingCount > 0 || (pool.totalCount >= env.DB_POOL_MAX && pool.idleCount === 0),
  });
  if (retailtokService) {
    // retailtok 서비스: /mcp 는 PlayMCP 연결(공개·회원 도구 모두). ChatGPT 용 /mcp 는 o4o-retail 서비스에만
    playRoutes(app, { db, auth, env, limiter, retailtok: null, apexMcp: true });
    // PlayMCP 사전 등록 OAuth: 401 이 가리키는 보호 자원 안내와 인증 서버 안내를 이 서비스 주소에서 낸다
    oauthMetadataRoutes(app, { auth, env });
  } else {
    playRoutes(app, { db, auth, env, limiter, retailtok });
    if (retailtok) retailtokRoutes(app, { retailtok, apexOrigin: site.apex });
    mcpRoutes(app, { db, auth, env, limiter, usage: aiUsage });
  }

  return { app, db, auth, adminAuth, billing, files, mailer, aiUsage };
}

/**
 * 운영(production)에서는 Cloud Logging 이 읽는 JSON 형식(severity·message)으로 남긴다.
 * 요청 로그에 인증 헤더·쿠키는 남기지 않는다(기본 직렬화가 헤더를 넣지 않는다).
 */
function loggerOptions(env: Env) {
  if (env.NODE_ENV !== 'production') return true;
  const severity: Record<string, string> = { trace: 'DEBUG', debug: 'DEBUG', info: 'INFO', warn: 'WARNING', error: 'ERROR', fatal: 'CRITICAL' };
  return {
    level: 'info',
    messageKey: 'message',
    formatters: { level: (label: string) => ({ severity: severity[label] ?? 'DEFAULT' }) },
  };
}
