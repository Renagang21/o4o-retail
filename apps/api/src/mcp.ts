import { oauthProviderAuthServerMetadata, oauthProviderOpenIdConfigMetadata } from '@better-auth/oauth-provider';
import { oauthProviderResourceClient } from '@better-auth/oauth-provider/resource-client';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {
  createListingInput,
  createOrderDraftInput,
  matchProductsInput,
  PRODUCT_INFO_FORMAT,
  productInfoBatchInput,
  supplierImportCheckInput,
  supplierProductFields,
} from '@o4o-retail/shared';
import { and, eq, isNull, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z, ZodError } from 'zod';
import { MCP_SCOPES, mcpResource, type Auth } from './auth.js';
import type { Db } from './db/client.js';
import { oauthClient, oauthConsent, user } from './db/schema/index.js';
import type { Env } from './env.js';
import { resolveOrgScope, type Actor } from './http/context.js';
import { AppError, fromDbError } from './http/errors.js';
import type { Permission } from './http/permissions.js';
import { sendWeb, toWebRequest } from './http/web.js';
import {
  createListing,
  createOrderDraft,
  listListings,
  listOrders,
  loadOrder,
  productQuery,
  searchProducts,
} from './modules/catalog.js';
import { listMemberships } from './modules/organizations.js';
import { matchProducts, planSupplierRows, submitProductInfo, submitSupplierRows } from './modules/product-data.js';

type McpScope = (typeof MCP_SCOPES)[number];

const INSTRUCTIONS = `O4O Retail 업무 도구입니다. 연결한 사용자 본인의 권한으로만 동작합니다.
1. 먼저 workspace 로 소속 사업체와 역할을 확인하고, 다른 도구에는 그 orgId 를 넘기세요.
2. 주문은 초안만 만듭니다. 실제 발주·결제는 사용자가 화면에서 확인 후 진행합니다.
3. create_order_draft 는 주문마다 새 requestId(UUID)를 쓰세요. 같은 requestId 재전송은 같은 초안을 돌려줍니다.
4. 오류 응답의 nextAction 을 사용자에게 그대로 안내하세요.
5. 상품 대조(match_products)는 바코드가 우선이고 상품명은 후보일 뿐입니다. 사용자가 고르기 전에는 연결하지 마세요.
6. 상품 AI 자료(submit_product_info)는 공개 근거 주소가 있는 내용만 쓰고, 근거가 없으면 제출하지 마세요. 운영자 검토 후 반영됩니다.
7. 공급자 상품 일괄 등록은 check_supplier_products 로 먼저 확인하고, 사용자 확인 후 submit_supplier_products 를 새 requestId 로 호출하세요.`;

/**
 * 외부 AI 연결 (ARCH 3장).
 * - OAuth 2.1 (Better Auth OAuth Provider) 로 사용자 동의를 받은 토큰만 받는다. audience 는 이 /mcp 리소스.
 * - 도구는 화면 API와 같은 업무 함수와 같은 사업체 범위 검증(resolveOrgScope)을 거친다.
 *   토큰은 사용자를 증명할 뿐이고, 구성원 해제·사업체 정지는 다음 호출에 바로 반영된다.
 */
export function mcpRoutes(app: FastifyInstance, deps: { db: Db; auth: Auth; env: Env }) {
  const { db, auth, env } = deps;
  const resource = mcpResource(env);
  const resourceMetadataUrl = `${new URL(resource).origin}/.well-known/oauth-protected-resource/mcp`;
  const resourceClient = oauthProviderResourceClient(auth).getActions();

  const authServerMetadata = oauthProviderAuthServerMetadata(auth);
  const openIdMetadata = oauthProviderOpenIdConfigMetadata(auth);
  // 발급자는 {BETTER_AUTH_URL}/api/auth 이므로 RFC 8414 경로 삽입형과 루트형을 모두 제공한다.
  for (const path of ['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/api/auth']) {
    app.get(path, (request, reply) => sendWeb(reply, authServerMetadata(toWebRequest(request, env.BETTER_AUTH_URL))));
  }
  for (const path of ['/.well-known/openid-configuration', '/api/auth/.well-known/openid-configuration']) {
    app.get(path, (request, reply) => sendWeb(reply, openIdMetadata(toWebRequest(request, env.BETTER_AUTH_URL))));
  }
  for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
    app.get(path, async () =>
      resourceClient.getProtectedResourceMetadata({
        resource,
        scopes_supported: [...MCP_SCOPES],
        bearer_methods_supported: ['header'],
        resource_name: 'O4O Retail',
      }),
    );
  }

  app.post('/mcp', async (request, reply) => {
    const webRequest = toWebRequest(request, env.BETTER_AUTH_URL);
    let payload: Awaited<ReturnType<typeof resourceClient.verifyAccessTokenRequest>>;
    try {
      payload = await resourceClient.verifyAccessTokenRequest(webRequest, { verifyOptions: { audience: resource } });
    } catch (error) {
      const e = error as { statusCode?: number; headers?: Headers | Record<string, string>; body?: unknown };
      if (!e.statusCode) throw error;
      return reply
        .status(e.statusCode)
        .headers(e.headers instanceof Headers ? Object.fromEntries(e.headers) : (e.headers ?? {}))
        .send(e.body ?? { error: 'invalid_token' });
    }

    const row = payload.sub
      ? await db.query.user.findFirst({ where: eq(user.id, payload.sub), columns: { id: true, email: true, name: true } })
      : undefined;
    if (!row) return reply.status(401).send({ error: 'invalid_token' });

    const clientId =
      typeof payload.azp === 'string' ? payload.azp : typeof payload.client_id === 'string' ? payload.client_id : null;
    // 접근 토큰은 서명만 검증하므로(DB 미저장) 연결 해제·클라이언트 차단을 매 호출 DB에서 확인한다.
    // 해제한 그 AI(클라이언트)의 동의만 보므로 같은 사용자의 다른 AI 연결에는 영향이 없다.
    const [consent] = clientId
      ? await db
          .select({ scopes: oauthConsent.scopes })
          .from(oauthConsent)
          .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
          .where(
            and(
              eq(oauthConsent.clientId, clientId),
              eq(oauthConsent.userId, row.id),
              or(isNull(oauthClient.disabled), eq(oauthClient.disabled, false)),
            ),
          )
          .limit(1)
      : [];
    if (!consent) {
      return reply
        .status(401)
        .header(
          'www-authenticate',
          `Bearer error="invalid_token", error_description="connection revoked", resource_metadata="${resourceMetadataUrl}"`,
        )
        .send({ error: 'invalid_token', error_description: 'AI 연결이 해제되었습니다. 다시 연결하세요.' });
    }
    // 토큰 범위와 현재 동의 범위가 모두 허용한 것만 쓴다(동의 범위를 줄이면 바로 반영).
    const consented = new Set(consent.scopes);
    const granted = new Set(
      (typeof payload.scope === 'string' ? payload.scope.split(' ') : []).filter((sc) => consented.has(sc)),
    );
    const server = buildServer(db, { userId: row.id, email: row.email, name: row.name }, granted, `mcp:${clientId}`);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      return await sendWeb(reply, transport.handleRequest(webRequest, { parsedBody: request.body }));
    } finally {
      await server.close();
    }
  });

  // 상태 없는(stateless) 서버라 SSE 스트림·세션 종료를 지원하지 않는다.
  app.route({
    method: ['GET', 'DELETE'],
    url: '/mcp',
    handler: (_request, reply) => reply.status(405).header('allow', 'POST').send(),
  });
}

function buildServer(db: Db, actor: Actor, granted: Set<string>, channel: string) {
  const server = new McpServer({ name: 'o4o-retail', version: '1.0.0' }, { instructions: INSTRUCTIONS });

  /** 토큰 범위 확인 → 사업체 범위·역할 검증 → 업무 함수. 오류는 {code, message, nextAction} 로 돌려준다. */
  const run = async (need: McpScope, fn: () => Promise<unknown>) => {
    try {
      if (!granted.has(need)) {
        throw new AppError(
          403,
          'SCOPE_REQUIRED',
          `이 연결에는 ${need} 권한이 없습니다.`,
          `AI 연결을 해제한 뒤 ${need} 범위를 포함해 다시 연결하세요.`,
        );
      }
      const result = await fn();
      return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
    } catch (caught) {
      const error = fromDbError(caught) ?? caught;
      const body =
        error instanceof AppError
          ? { code: error.code, message: error.message, nextAction: error.nextAction }
          : error instanceof ZodError
            ? { code: 'INVALID_INPUT', message: error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }
            : { code: 'INTERNAL', message: '처리 중 오류가 발생했습니다.', nextAction: '잠시 후 다시 시도하세요.' };
      if (!(error instanceof AppError || error instanceof ZodError)) console.error(error);
      return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify({ error: body }) }] };
    }
  };
  const scope = (orgId: string, permission: Permission) => resolveOrgScope(db, actor, orgId, permission);
  const orgId = z.uuid().describe('workspace 에서 확인한 사업체 ID');
  const readOnly = { readOnlyHint: true, openWorldHint: false };

  server.registerTool(
    'workspace',
    {
      description: '연결한 사용자와 소속 사업체(매장·공급자·협동조합), 역할, 상태를 확인합니다. 다른 도구보다 먼저 호출하세요.',
      annotations: readOnly,
    },
    () =>
      run('retail:read', async () => ({
        user: actor,
        memberships: await listMemberships(db, actor.userId),
        note: 'memberStatus=active 이고 orgStatus=active 인 사업체만 업무 도구를 쓸 수 있습니다.',
      })),
  );

  server.registerTool(
    'search_products',
    {
      description: '공통 상품 DB에서 상품을 찾습니다. 바코드는 정확히 일치, 상품명은 부분 일치 후보입니다.',
      inputSchema: { orgId, ...productQuery.shape },
      annotations: readOnly,
    },
    ({ orgId, ...q }) => run('retail:read', async () => searchProducts(db, await scope(orgId, 'org.read'), q)),
  );

  server.registerTool(
    'list_listings',
    { description: '매장 취급상품과 매장 판매가를 봅니다.', inputSchema: { orgId }, annotations: readOnly },
    ({ orgId }) => run('retail:read', async () => listListings(db, await scope(orgId, 'listings.read'))),
  );

  server.registerTool(
    'list_orders',
    { description: '매장 주문 초안 목록을 봅니다.', inputSchema: { orgId }, annotations: readOnly },
    ({ orgId }) => run('retail:read', async () => listOrders(db, await scope(orgId, 'orders.read'))),
  );

  server.registerTool(
    'get_order',
    { description: '주문 초안 상세(상품·수량)를 봅니다.', inputSchema: { orgId, orderId: z.uuid() }, annotations: readOnly },
    ({ orgId, orderId }) =>
      run('retail:read', async () => loadOrder(db, (await scope(orgId, 'orders.read')).org.id, orderId)),
  );

  server.registerTool(
    'add_listing',
    {
      description: '공통 상품을 매장 취급상품으로 등록합니다. 판매가는 매장 자료이며 공유되지 않습니다.',
      inputSchema: { orgId, ...createListingInput.shape },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ orgId, ...input }) =>
      run('retail:write', async () => createListing(db, await scope(orgId, 'listings.write'), input, channel)),
  );

  server.registerTool(
    'create_order_draft',
    {
      description:
        '매장 취급상품으로 주문 초안을 만듭니다. 실제 발주·결제는 하지 않습니다. 주문마다 새 requestId(UUID)를 쓰세요.',
      inputSchema: { orgId, ...createOrderDraftInput.shape },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ orgId, ...input }) =>
      run('retail:write', async () => {
        const { order, created } = await createOrderDraft(db, await scope(orgId, 'orders.write'), input, channel);
        return { created, order, nextAction: '사용자에게 화면의 주문 초안에서 내용을 확인하도록 안내하세요.' };
      }),
  );

  server.registerTool(
    'match_products',
    {
      description:
        '매장 상품 목록(바코드·상품명)을 공통 상품 DB와 대조합니다. 바코드는 정확히(체크숫자 검사), 상품명은 대소문자·공백 무시 정확 일치 후보만 돌려줍니다. 가격·재고는 보내지 마세요.',
      inputSchema: { orgId, rows: matchProductsInput.shape.rows },
      annotations: readOnly,
    },
    ({ orgId, rows }) => run('retail:read', async () => matchProducts(db, await scope(orgId, 'listings.read'), rows)),
  );

  server.registerTool(
    'submit_product_info',
    {
      description: `조사한 상품 AI 자료(형식 ${PRODUCT_INFO_FORMAT})를 운영자 검토 대기로 제출합니다. 각 항목(sections)에는 evidence 에 선언한 https 근거 주소가 있어야 합니다. 근거 없는 효능·수치를 추정해 쓰지 마세요.`,
      inputSchema: { orgId, items: productInfoBatchInput.shape.items },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ orgId, items }) =>
      run('retail:write', async () => ({
        results: await submitProductInfo(db, await scope(orgId, 'products.info.submit'), items, channel),
        nextAction: '운영자 검토 후 상품에 반영됩니다.',
      })),
  );

  const supplierRows = supplierImportCheckInput.shape.rows.describe(
    `공급자 상품 줄 목록. 필드: ${supplierProductFields.map((f) => `${f.key}(${f.label}${f.required ? ', 필수' : ''}: ${f.hint})`).join('; ')}. 원본 줄 번호는 _row 로 넘길 수 있습니다.`,
  );
  server.registerTool(
    'check_supplier_products',
    {
      description: '공급자 상품 일괄 등록 전 확인. 줄별로 새 상품·기존 상품 연결·공급가 수정·오류를 알려 주며 아무것도 저장하지 않습니다.',
      inputSchema: { orgId, rows: supplierRows },
      annotations: readOnly,
    },
    ({ orgId, rows }) =>
      run('retail:read', async () => {
        const { summary, rows: result } = await planSupplierRows(db, await scope(orgId, 'offers.write'), rows);
        return { summary, rows: result };
      }),
  );

  server.registerTool(
    'submit_supplier_products',
    {
      description:
        '공급자 상품을 일괄 등록합니다. 오류 줄은 건너뜁니다. 새 상품은 운영자 검수 전까지 매장에 보이지 않습니다. 같은 requestId 재전송은 같은 결과를 돌려줍니다.',
      inputSchema: { orgId, requestId: z.uuid(), rows: supplierRows },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ orgId, requestId, rows }) =>
      run('retail:write', async () =>
        submitSupplierRows(db, await scope(orgId, 'offers.write'), { requestId, rows }, channel),
      ),
  );

  return server;
}
