import { createHash } from 'node:crypto';
import { oauthProviderResourceClient } from '@better-auth/oauth-provider/resource-client';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { mcpResource, type Auth } from '../auth.js';
import type { Db } from '../db/client.js';
import { oauthAccessToken, user } from '../db/schema/index.js';
import type { Env } from '../env.js';
import { sendLimited, type Limiter } from '../http/rate-limit.js';
import { siteInfo } from '../http/spaces.js';
import { sendWeb, toWebRequest } from '../http/web.js';
import { aiConnectionOf, buildServer, PLAY_RESULT_MAX_CHARS, toolResultOf } from '../mcp.js';
import { publicDirectory, publicProductSearch } from '../modules/public-pages.js';
import { listMyStoreMessages, MESSAGE_MAX_CHARS, sendStoreMessage } from '../modules/store-messages.js';
import { AppError } from '../http/errors.js';
import { aiChannelOf } from './channel.js';
import { PLAY_SERVICE } from './play-tools.js';

const query = z.string().trim().min(1).max(80);
const slug = z.string().regex(/^[a-z0-9-]{3,40}$/);
const hints = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true });
type Row = { title?: string; name?: string; url: string; slug?: string };
const NOTICE = '공개된 정보 일부입니다. 재고·품절은 매장에 확인하세요. (Public info only; ask the store for stock.)';
/** 카카오 PlayMCP 권장: 사람이 읽기 쉬운 마크다운 글(AI 채팅은 TextContent 만 받음). 같은 값은 structuredContent 로도 준다 */
export function playMarkdown(rows: Row[]) {
  if (!rows.length) return `찾은 결과가 없습니다. (No results)\n\n${NOTICE}`;
  const lines = rows.map((r) => `- [${r.title ?? r.name}](${r.url})${r.slug ? ` — slug: \`${r.slug}\`` : ''}`);
  return `${lines.join('\n')}\n\n${NOTICE}`;
}
async function respond(fetchRows: () => Promise<Row[]>) {
  try {
    const rows = await fetchRows();
    const text = playMarkdown(rows);
    if (text.length <= 10000) return { content: [{ type: 'text' as const, text }], structuredContent: { rows } };
  } catch {
    // DB 오류와 내부 주소는 외부에 보내지 않는다.
  }
  return { isError: true, content: [{ type: 'text' as const, text: '조회하지 못했습니다. 잠시 후 다시 시도하세요.' }] };
}

/** 로그인 없이 쓰는 공개 조회 도구. 이 밖의 도구는 OAuth 로그인 뒤에만 실행된다(지연 인증) */
export const PLAY_PUBLIC_TOOLS = ['find_stores', 'get_store_homepage', 'search_public_products'] as const;

function addPublicTools(server: McpServer, db: Db, origin: string) {
  server.registerTool('find_stores', {
    title: '매장 찾기', annotations: hints('매장 찾기'), description: `Finds stores that publish a homepage on ${PLAY_SERVICE} by store name. Returns up to 12 stores with name, slug and homepage link. Use the slug with the other O4O Retail tools.`,
    inputSchema: { query },
  }, ({ query }) => respond(() => publicDirectory(db, origin, { query })));
  server.registerTool('get_store_homepage', {
    title: '매장 홈페이지 확인', annotations: hints('매장 홈페이지 확인'), description: `Gets the current public homepage title and link of one ${PLAY_SERVICE} store by slug (from find_stores).`,
    inputSchema: { slug },
  }, ({ slug }) => respond(() => publicDirectory(db, origin, { slug })));
  server.registerTool('search_public_products', {
    title: '매장 상품 찾기', annotations: hints('매장 상품 찾기'), description: `Searches product names that one ${PLAY_SERVICE} store shows on its public homepage. Returns product names and the homepage page link. It does not confirm stock; ask the store.`,
    inputSchema: { slug, query },
  }, ({ slug, query }) => respond(() => publicProductSearch(db, origin, slug, query)));
}

/**
 * 소비자 도구(로그인한 회원 누구나, 사업체 없음). 매장 쪽 문의 도구는 mcp/tools/messages.ts.
 * 동의 범위: 보내기 retail:write, 보기 retail:read. 토큰 없이 부르면 위에서 401 로 막힌다.
 */
function addConsumerTools(server: McpServer, db: Db, caller: Caller | null) {
  const need = (scope: string) => {
    if (!caller) throw new AppError(401, 'UNAUTHORIZED', '로그인이 필요합니다.');
    if (!caller.scopes.includes(scope)) throw new AppError(403, 'SCOPE_REQUIRED', `이 연결에는 ${scope} 권한이 없습니다.`, `PlayMCP 연결을 해제한 뒤 ${scope} 범위를 포함해 다시 연결하세요.`);
    return caller;
  };
  server.registerTool('send_store_message', {
    title: '매장에 문의하기',
    annotations: { title: '매장에 문의하기', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    description: `Sends a question from the signed-in member to one ${PLAY_SERVICE} store (slug from find_stores), for example about stock or opening hours. The store replies in O4O Retail; check it later with list_my_store_messages. Do not include phone, account, card or ID numbers. Up to 10 questions an hour.`,
    inputSchema: { storeSlug: slug, body: z.string().trim().min(1).max(MESSAGE_MAX_CHARS).describe('문의 내용(1000자 이내, 긴 숫자 번호 금지)') },
  }, ({ storeSlug, body }) => toolResultOf(() => sendStoreMessage(db, need('retail:write').userId, { storeSlug, body }), PLAY_RESULT_MAX_CHARS));
  server.registerTool('list_my_store_messages', {
    title: '내 문의 보기',
    annotations: { title: '내 문의 보기', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    description: `Lists the signed-in member's questions to ${PLAY_SERVICE} stores and the stores' replies (latest 50).`,
    inputSchema: {},
  }, () => toolResultOf(() => listMyStoreMessages(db, need('retail:read').userId), PLAY_RESULT_MAX_CHARS));
}

/** 회원 도구 호출이 들어 있나(JSON-RPC 한 건 또는 묶음) */
function callsMemberTool(body: unknown) {
  const public_ = new Set<string>(PLAY_PUBLIC_TOOLS);
  return (Array.isArray(body) ? body : [body]).some((m) => {
    const msg = m as { method?: unknown; params?: { name?: unknown } } | null;
    return msg?.method === 'tools/call' && !(typeof msg.params?.name === 'string' && public_.has(msg.params.name));
  });
}

/** 저장된 접근 토큰 찾기 값(Better Auth OAuth 제공자 기본: SHA-256, base64url) */
const storedTokenOf = (token: string) => createHash('sha256').update(token).digest('base64url');

/** apexMcp: retailtok 서비스는 자기 대표 주소의 /mcp 에 같은 도구를 낸다(그 서비스에는 ChatGPT 용 /mcp 가 없다) */
type Deps = { db: Db; auth: Auth; env: Env; limiter: Limiter | null; retailtok: string | null; apexMcp?: boolean };
type Caller = { userId: string; email: string; name: string; clientId: string; scopes: string[] };

/**
 * PlayMCP 연결 주소. 대표 주소에서는 /mcp/play, 모두의 AI용 매장 서비스 주소(retailtok)가 있으면 그 호스트의 /mcp 에도 같은 도구를 낸다.
 * (대표 주소의 /mcp 는 ChatGPT 등 OAuth 연결용이라 호스트 조건으로 나눈다. 그 계약은 바꾸지 않는다.)
 *
 * 인증(K3·지연 인증): 회원 역할로 MCP 를 나누지 않고 한 주소에 공개 도구와 회원 도구를 함께 낸다.
 * - 토큰 없이: 도구 목록과 공개 도구만. 회원 도구 호출은 401(WWW-Authenticate) → PlayMCP 가 로그인을 띄운다.
 * - 토큰: 카카오는 인가 요청에 resource 를 넣지 않아 audience 없는 불투명 토큰이 나온다. 그 토큰은 저장된 토큰 표에서
 *   직접 확인하되(만료·폐기), 콜백이 PlayMCP 뿐인 클라이언트의 토큰만 받는다. /mcp 용 JWT(audience = /mcp)도 받는다.
 * - 그 뒤는 /mcp 와 같다: 이메일 인증 회원, 연결 동의·클라이언트 차단 확인, 동의 범위, 사업체 권한(resolveOrgScope).
 */
export function playRoutes(app: FastifyInstance, deps: Deps) {
  const site = siteInfo(deps.env);
  register(app, deps, site.apex, '/mcp/play');
  if (deps.apexMcp) register(app, deps, site.apex, '/mcp');
  if (deps.retailtok) register(app, deps, deps.retailtok, '/mcp', new URL(deps.retailtok).host);
}

function register(app: FastifyInstance, deps: Deps, base: string, url: string, host?: string) {
  const { db, auth, env, limiter } = deps;
  const site = siteInfo(env);
  const resource = mcpResource(env);
  const resourceMetadataUrl = `${new URL(resource).origin}/.well-known/oauth-protected-resource/mcp`;
  const resourceClient = oauthProviderResourceClient(auth).getActions();
  const constraints = host ? { constraints: { host } } : {};

  const unauthorized = async (request: FastifyRequest, reply: FastifyReply, error?: string) => {
    const limited = await limiter?.hit('mcp-unauth', 'play:' + request.ip, request.log);
    if (limited) return sendLimited(reply, limited);
    return reply
      .status(401)
      .header('www-authenticate', `Bearer resource_metadata="${resourceMetadataUrl}"${error ? `, error="invalid_token", error_description="${error}"` : ''}`)
      .send({ error: error ? 'invalid_token' : 'unauthorized', error_description: '로그인이 필요한 도구입니다. (Sign in to O4O Retail.)' });
  };

  /** 토큰이 가리키는 회원·연결. 받을 수 없는 토큰이면 사유 글 */
  const callerOf = async (token: string): Promise<Caller | string> => {
    let userId: string | null = null;
    let clientId: string | null = null;
    let scopes: string[] = [];
    let opaque = false;
    if (token.split('.').length === 3) {
      try {
        const p = await resourceClient.verifyBearerToken(token, { verifyOptions: { audience: resource } });
        userId = typeof p.sub === 'string' ? p.sub : null;
        clientId = typeof p.azp === 'string' ? p.azp : typeof p.client_id === 'string' ? p.client_id : null;
        scopes = typeof p.scope === 'string' ? p.scope.split(' ') : [];
      } catch {
        return 'invalid token';
      }
    } else {
      const [row] = await db
        .select({ userId: oauthAccessToken.userId, clientId: oauthAccessToken.clientId, scopes: oauthAccessToken.scopes })
        .from(oauthAccessToken)
        .where(and(eq(oauthAccessToken.token, storedTokenOf(token)), isNull(oauthAccessToken.revoked), gt(oauthAccessToken.expiresAt, new Date())))
        .limit(1);
      if (!row) return 'invalid token';
      ({ userId, clientId, scopes } = row);
      opaque = true;
    }
    if (!userId || !clientId) return 'invalid token';
    const member = await db.query.user.findFirst({ where: eq(user.id, userId), columns: { id: true, email: true, name: true, emailVerified: true } });
    if (!member?.emailVerified) return 'unknown user';
    const connection = await aiConnectionOf(db, member.id, clientId);
    if (!connection) return 'connection revoked';
    // resource 없는 불투명 토큰은 PlayMCP 연결의 것만 받는다(다른 AI 의 사용자 정보용 토큰으로 업무 도구를 쓰지 못하게)
    if (opaque && aiChannelOf({ clientId, redirectUris: connection.redirectUris }) !== 'play') return 'invalid token';
    const consented = new Set(connection.scopes);
    return { userId: member.id, email: member.email, name: member.name, clientId, scopes: scopes.filter((s) => consented.has(s)) };
  };

  app.post(url, { bodyLimit: 1_048_576, ...constraints }, async (request, reply) => {
    if (request.headers.origin && request.headers.origin !== base) return reply.code(403).send();
    const token = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '')?.[1]?.trim();
    let caller: Caller | null = null;
    if (token) {
      const c = await callerOf(token);
      // 만료·폐기된 토큰은 401 로 다시 로그인하게 한다(카카오 기준)
      if (typeof c === 'string') return unauthorized(request, reply, c);
      caller = c;
    } else if (callsMemberTool(request.body)) {
      return unauthorized(request, reply);
    }

    if (caller) {
      if (limiter) {
        const [byConn, byUser] = await Promise.all([
          limiter.hit('mcp-connection', `${caller.userId}:${caller.clientId}`, request.log),
          limiter.hit('mcp-user', caller.userId, request.log),
        ]);
        const r = byConn ?? byUser;
        if (r) return sendLimited(reply, r);
      }
    } else {
      const limited = await limiter?.hit('mcp-unauth', 'play:' + request.ip, request.log);
      if (limited) return sendLimited(reply, limited);
    }

    // 회원 도구는 로그인하지 않아도 목록에는 보인다(지연 인증). 실행은 위에서 401 로 막고, 동의 범위가 비어 있어 등록 단계에서도 막힌다
    const actor = caller ? { userId: caller.userId, email: caller.email, name: caller.name } : { userId: '', email: '', name: '' };
    const server = buildServer(db, actor, new Set(caller?.scopes ?? []), caller ? `mcp:${caller.clientId}` : 'mcp:play', site, resourceMetadataUrl, 'play');
    addPublicTools(server, db, site.publicOrigin);
    addConsumerTools(server, db, caller);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await server.connect(transport);
      return await sendWeb(reply, transport.handleRequest(toWebRequest(request, base), { parsedBody: request.body }));
    } finally {
      await server.close();
    }
  });
  app.route({ method: ['GET', 'DELETE'], url, ...constraints, handler: (_, reply) => reply.code(405).header('allow', 'POST').send() });
}
