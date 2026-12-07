import cors from '@fastify/cors';
import Fastify from 'fastify';
import { createAuth } from './auth.js';
import { createSecretBox } from './billing/crypto.js';
import { createBilling } from './billing/service.js';
import { createTossClient, type TossClient } from './billing/toss.js';
import { createDb } from './db/client.js';
import type { Env } from './env.js';
import type { RequestContext } from './http/context.js';
import { registerErrorHandler } from './http/errors.js';
import { billingRoutes } from './modules/billing.js';
import { catalogRoutes } from './modules/catalog.js';
import { cooperativeRoutes } from './modules/cooperatives.js';
import { organizationRoutes } from './modules/organizations.js';

export async function buildApp(env: Env, opts: { logger?: boolean; toss?: TossClient; now?: () => Date } = {}) {
  const { db, pool } = createDb(env.DATABASE_URL);
  const auth = createAuth(db, env);
  const ctx: RequestContext = { db, auth };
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
  app.route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    async handler(request, reply) {
      const url = new URL(request.url, env.BETTER_AUTH_URL);
      const headers = new Headers();
      for (const [key, value] of Object.entries(request.headers)) {
        if (value !== undefined) headers.append(key, Array.isArray(value) ? value.join(', ') : String(value));
      }
      const response = await auth.handler(
        new Request(url, {
          method: request.method,
          headers,
          ...(request.body !== undefined && request.method !== 'GET' ? { body: JSON.stringify(request.body) } : {}),
        }),
      );
      reply.status(response.status);
      for (const [key, value] of response.headers) {
        if (key.toLowerCase() !== 'set-cookie') reply.header(key, value);
      }
      const cookies = response.headers.getSetCookie();
      if (cookies.length) reply.header('set-cookie', cookies);
      return reply.send(response.body ? await response.text() : null);
    },
  });

  organizationRoutes(app, ctx);
  cooperativeRoutes(app, ctx);
  catalogRoutes(app, ctx);
  billingRoutes(app, ctx, billing, env.TOSS_CLIENT_KEY ?? null);

  return { app, db, auth, billing };
}
