import { contentRoutes } from './modules/content.js';
import { cooperationRoutes } from './modules/cooperation.js';
import { legalRoutes } from './modules/legal.js';
import { pcRoutes } from './modules/pc.js';
import { ledgerRoutes } from './modules/ledger.js';
import { publicRoutes, renderPreview } from './modules/public-pages.js';
import { productDataRoutes } from './modules/product-data.js';
import { mcpRoutes } from './mcp.js';
import { sendWeb, toWebRequest } from './http/web.js';
import cors from '@fastify/cors';
import Fastify from 'fastify';
import { createAuth, mcpResource, webOrigin } from './auth.js';
import { createSecretBox } from './billing/crypto.js';
import { createBilling } from './billing/service.js';
import { createTossClient, type TossClient } from './billing/toss.js';
import { createDb } from './db/client.js';
import { createGcsStore, type FileStore } from './storage.js';
import { createGeminiClient, type GeminiClient } from './ai/gemini.js';
import { createGoogleVoice, type VoiceClient } from './ai/voice.js';
import { aiRoutes } from './modules/ai.js';
import type { Env } from './env.js';
import type { RequestContext } from './http/context.js';
import { registerErrorHandler } from './http/errors.js';
import { billingRoutes } from './modules/billing.js';
import { orderingRoutes } from './modules/ordering.js';
import { supportRoutes } from './modules/support.js';
import { storeChannelRoutes } from './modules/store-channels.js';
import { catalogRoutes } from './modules/catalog.js';
import { cooperativeRoutes } from './modules/cooperatives.js';
import { organizationRoutes } from './modules/organizations.js';

export async function buildApp(
  env: Env,
  opts: { logger?: boolean; toss?: TossClient; now?: () => Date; files?: FileStore | null; gemini?: GeminiClient | null; voice?: VoiceClient | null } = {},
) {
  const { db, pool } = createDb(env.DATABASE_URL);
  const auth = createAuth(db, env);
  const files =
    opts.files !== undefined ? opts.files : env.GCS_PRIVATE_BUCKET && env.GCS_PUBLIC_BUCKET ? createGcsStore({ private: env.GCS_PRIVATE_BUCKET, public: env.GCS_PUBLIC_BUCKET }) : null;
  const ctx: RequestContext = { db, auth, files };
  const toss = opts.toss ?? (env.TOSS_SECRET_KEY ? createTossClient(env.TOSS_SECRET_KEY) : null);
  const box = env.BILLING_ENCRYPTION_KEY ? createSecretBox(env.BILLING_ENCRYPTION_KEY) : null;
  const billing = createBilling({ db, toss, box, ...(opts.now ? { now: opts.now } : {}) });

  const app = Fastify({
    logger: opts.logger ?? env.NODE_ENV !== 'test',
    bodyLimit: 1024 * 1024,
  });
  app.addHook('onClose', async () => {
    await pool.end();
  });

  await app.register(cors, {
    origin: env.WEB_ORIGINS.split(',').map((s) => s.trim()),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  });
  registerErrorHandler(app);
  app.get('/health', async () => ({ ok: true }));

  // Better Auth 엔드포인트를 Fastify 요청/응답으로 연결한다.
  // OAuth 토큰 엔드포인트는 폼 본문을 쓴다 (RFC 6749). 폼 처리는 이 경로 안에서만 받는다(나머지 업무 API는 415).
  await app.register(async (authScope) => {
    authScope.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) =>
      done(null, body),
    );
    authScope.route({
      method: ['GET', 'POST'],
      url: '/api/auth/*',
      handler: (request, reply) => sendWeb(reply, auth.handler(toWebRequest(request, env.BETTER_AUTH_URL))),
    });
  });

  organizationRoutes(app, ctx, { mcpUrl: mcpResource(env) });
  cooperativeRoutes(app, ctx);
  catalogRoutes(app, ctx);
  orderingRoutes(app, ctx);
  supportRoutes(app, ctx);
  storeChannelRoutes(app, ctx);
  billingRoutes(app, ctx, billing, env.TOSS_CLIENT_KEY ?? null);
  productDataRoutes(app, ctx);
  ledgerRoutes(app, ctx);
  contentRoutes(app, ctx, { publicOrigin: webOrigin(env), renderPreview });
  publicRoutes(app, ctx);
  cooperationRoutes(app, ctx);
  legalRoutes(app, ctx);
  pcRoutes(app, ctx);
  aiRoutes(app, ctx, {
    gemini: opts.gemini !== undefined ? opts.gemini : env.GEMINI_API_KEY ? createGeminiClient(env.GEMINI_API_KEY) : null,
    voice: opts.voice !== undefined ? opts.voice : env.GOOGLE_CLOUD_PROJECT ? createGoogleVoice(env.GOOGLE_CLOUD_PROJECT) : null,
  });
  mcpRoutes(app, { db, auth, env });

  return { app, db, auth, billing, files };
}
