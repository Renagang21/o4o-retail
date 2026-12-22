import { oauthProviderAuthServerMetadata, oauthProviderOpenIdConfigMetadata } from '@better-auth/oauth-provider';
import { oauthProviderResourceClient } from '@better-auth/oauth-provider/resource-client';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { and, eq, isNull, or } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z, ZodError } from 'zod';
import { MCP_SCOPES, mcpResource, type Auth } from './auth.js';
import { audit } from './audit.js';
import type { Db } from './db/client.js';
import { oauthClient, oauthConsent, user } from './db/schema/index.js';
import type { Env } from './env.js';
import { resolveOrgScope, type Actor } from './http/context.js';
import { AppError, fromDbError } from './http/errors.js';
import { sendLimited, type Limiter } from './http/rate-limit.js';
import { hasPermission, type Permission } from './http/permissions.js';
import { kindSpace, MCP_OFFLINE_SCOPE, type AiChannel, type MemberRole, type OrgKind } from '@o4o-retail/shared';
import { siteInfo } from './http/spaces.js';
import type { SiteInfo } from '@o4o-retail/shared';
import { sendWeb, toWebRequest } from './http/web.js';
import { brandFor, type AccountTool, type McpScope, type McpTool, type ToolOutput } from './mcp/define.js';
import { priorRequest, recordRequest, requestFingerprint } from './http/idempotency.js';
import { mcpTools } from './mcp/tools/index.js';
import { COMMON_WORKSPACE, commonPcToolOf, commonToolOf } from './mcp/common-tools.js';
import { unifiedPcTools } from './mcp/tools/pc-common.js';
import { accountTools } from './mcp/tools/account.js';
import { listForums } from './modules/community.js';
import { toMarkdown } from './mcp/markdown.js';
import { aiChannelOf } from './mcp/channel.js';
import { sanitizeForAi } from './mcp/sanitize.js';
import { aiView } from './mcp/views.js';
import { assertAiInputAllowed, filterRestricted, PRODUCT_RESULT_TOOLS } from './mcp/ai-guard.js';
import { listMemberships } from './modules/organizations.js';
import { errorGuideFor, mcpInstructions, resultGuideFor, statusNext } from './ai/knowledge.js';
import { errorKindOf, normalizeErrorCode, type CallOutcome, type UsageRecorder } from './modules/ai-connections.js';


/*
 * 이용 상태 때문에 쓸 수 없을 때의 안내. ChatGPT 등 외부 AI 안에서는 구독·결제를 권하거나 결제 화면으로 이끌지 않는다
 * (OpenAI 플러그인 지침 5.1: 이용할 수 없는 이유 설명만 허용). 웹 화면 안내는 그대로 둔다.
 */
const MCP_SERVICE_LIMITED_NEXT = '이 매장은 지금 이용 기간이 아니어서 외부 AI 도구를 쓸 수 없습니다. 이용 상태는 O4O Retail 웹 화면의 계정 메뉴에서 확인할 수 있습니다.';
const mcpServiceLimited = () =>
  new AppError(403, 'SUBSCRIPTION_REQUIRED', '이 매장은 지금 이용 기간이 아니어서 이 업무를 쓸 수 없습니다.', MCP_SERVICE_LIMITED_NEXT);


/**
 * 외부 AI 도구 묶음.
 * - legacy: 기존 묶음(ChatGPT 55개·일반 62개). 전환 전 운영.
 * - common: 공통 17개. 전환 전 PlayMCP(심사본).
 * - unified: 공통 20개(17 + PC 3). 최종 구성, 모든 연결 같음(docs/operations/MCP-COMMON-20-SWITCH-V1.md).
 */
export type McpToolset = 'legacy' | 'common' | 'unified';
/**
 * unified: 공통 MCP 20개(공통 17 + PC 3). 대표자 결정(2026-12-19): ChatGPT·Claude·PlayMCP·그 밖의 외부 AI 연결에 같은 묶음.
 *   환경변수 MCP_TOOLSET=unified 로만 켠다(심사본·운영 전환은 별도 승인). 켜면 모든 연결이 같은 정의를 받는다.
 * 그 전에는 PlayMCP 는 common(17, 심사본), ChatGPT·일반 연결은 legacy(55·62) 그대로.
 */
export const toolsetOf = (aiChannel: AiChannel, configured?: 'legacy' | 'unified'): McpToolset =>
  configured === 'unified' ? 'unified' : aiChannel === 'play' ? 'common' : 'legacy';

/** 연결 종류별 안내. ChatGPT·PlayMCP 연결에는 PC 도구가 없으므로 PC 안내를 넣지 않는다 */
export const instructionsFor = (aiChannel: AiChannel, toolset: McpToolset = toolsetOf(aiChannel)) => {
  let n = 0;
  // 항목 번호는 내보낼 때 차례로 다시 매긴다(연결 종류마다 빠지는 항목이 있어도 번호가 비지 않게)
  // 글의 원본: src/ai/guides/_mcp-instructions.md. unified 는 연결 종류와 관계없이 같은 글
  const text = toolset === 'legacy' ? mcpInstructions.base : `${mcpInstructions.common}\n`;
  const pc = toolset === 'unified' ? `${mcpInstructions.commonPc}\n` : aiChannel !== 'general' ? '' : `${mcpInstructions.pc}\n`;
  return text.replace('{{PC}}\n', pc).trimEnd().replace(/^\d+(?:-\d+)?\. /gm, () => `${++n}. `);
};

/**
 * 외부 AI 연결 (ARCH 3장).
 * - OAuth 2.1 (Better Auth OAuth Provider) 로 사용자 동의를 받은 토큰만 받는다. audience 는 이 /mcp 리소스.
 * - 도구는 화면 API와 같은 업무 함수와 같은 사업체 범위 검증(resolveOrgScope)을 거친다.
 *   토큰은 사용자를 증명할 뿐이고, 구성원 해제·사업체 정지는 다음 호출에 바로 반영된다.
 * - 도구 정의는 mcp/tools/*(영역별), 정의 계약은 mcp/define.ts. 이 파일은 연결·인증과 공통 등록(동의 범위·사업체 권한·
 *   구독·쓰기 감사·응답 크기)만 맡는다.
 */
/**
 * 도구별 필요 권한(사업체 종류·역할). 도구 정의에서 만든다. 실제 확인은 매 호출 때 서버가 한다(resolveOrgScope).
 * workspace 가 사업체마다 "지금 쓸 수 있는 도구"를 알려 주는 데 쓴다. 도구 목록 자체는 모두에게 같다
 * (협업체·사업체가 늘어도 도구·범위·설정이 바뀌지 않게).
 */
export const mcpToolPermissions: Record<string, Permission> = Object.fromEntries(mcpTools.map((t) => [t.name, t.permission]));

/** 도구 응답 크기 한도(JSON 글자 수). 넘으면 잘라 보내지 않고 조건을 좁히라고 알린다 */
export const MCP_RESULT_MAX_CHARS = 1_000_000;
/** 카카오 PlayMCP 응답 한도(24,000자 초과는 오류). 여유를 둔다 */
export const PLAY_RESULT_MAX_CHARS = 20_000;

/**
 * 이 연결 종류·묶음에 등록하는 사업체 도구(workspace·사업체 없는 도구 제외).
 * legacy: ChatGPT 는 범용 PC 실행 도구 등 excludeFrom 도구를 뺀다. common: mcp/common-tools.ts 의 묶음(+ 일반 연결은 PC 도구).
 */
export const mcpToolsFor = (aiChannel: AiChannel, toolset: McpToolset = toolsetOf(aiChannel)): McpTool[] =>
  toolset === 'unified'
    ? [...mcpTools.flatMap((t) => commonToolOf(t) ?? []), ...unifiedPcTools.map(commonPcToolOf)]
    : toolset === 'common'
    ? [...mcpTools.flatMap((t) => commonToolOf(t) ?? []), ...(aiChannel === 'general' ? mcpTools.filter((t) => t.consent === 'pc:use') : [])]
    : mcpTools.filter((t) => !t.excludeFrom?.includes(aiChannel));

/** 사업체 없이 쓰는 도구(공개 조회·소비자 문의). 공통 묶음에만 있다 */
export const accountToolsFor = (toolset: McpToolset): AccountTool[] => (toolset === 'legacy' ? [] : accountTools);

const allowedTools = (kind: OrgKind, role: MemberRole, aiChannel: AiChannel, toolset: McpToolset) =>
  mcpToolsFor(aiChannel, toolset)
    .filter((t) => hasPermission(kind, role, t.permission))
    .map((t) => t.name)
    .sort();

/** 그 사용자가 그 AI(클라이언트)에 준 동의(범위·콜백). 연결 해제·클라이언트 차단이면 undefined. 매 호출 확인한다 */
export async function aiConnectionOf(db: Db, userId: string, clientId: string) {
  const [row] = await db
    .select({ scopes: oauthConsent.scopes, redirectUris: oauthClient.redirectUris })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(and(eq(oauthConsent.clientId, clientId), eq(oauthConsent.userId, userId), or(isNull(oauthClient.disabled), eq(oauthClient.disabled, false))))
    .limit(1);
  return row;
}

/**
 * OAuth 안내 주소(.well-known): 인증 서버·OpenID·보호 자원. o4o-retail 의 /mcp(ChatGPT)와
 * retailtok 서비스의 /mcp(PlayMCP) 가 같은 모양으로 낸다(발급자는 각 서비스의 BETTER_AUTH_URL).
 */
export function oauthMetadataRoutes(app: FastifyInstance, deps: { auth: Auth; env: Env }) {
  const { auth, env } = deps;
  const resource = mcpResource(env);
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
        // offline_access: 갱신 토큰을 받아 1시간(접근 토큰 수명)마다 다시 로그인하지 않게 한다
        scopes_supported: [...MCP_SCOPES, MCP_OFFLINE_SCOPE],
        bearer_methods_supported: ['header'],
        resource_name: env.APP_SERVICE === 'retailtok' ? 'retailtok' : 'O4O Retail',
      }),
    );
  }
}

export function mcpRoutes(app: FastifyInstance, deps: { db: Db; auth: Auth; env: Env; limiter?: Limiter | null; usage?: UsageRecorder | null }) {
  const { db, auth, env, limiter } = deps;
  const resource = mcpResource(env);
  const resourceMetadataUrl = `${new URL(resource).origin}/.well-known/oauth-protected-resource/mcp`;
  const resourceClient = oauthProviderResourceClient(auth).getActions();

  oauthMetadataRoutes(app, { auth, env });
  // OpenAI 플러그인 제출의 도메인 확인: 제출 화면이 준 토큰을 그대로 글로 돌려준다(OPENAI_APPS_CHALLENGE, 비밀값 아님)
  app.get('/.well-known/openai-apps-challenge', (_request, reply) =>
    env.OPENAI_APPS_CHALLENGE
      ? reply.type('text/plain; charset=utf-8').header('cache-control', 'no-store').send(env.OPENAI_APPS_CHALLENGE)
      : reply.status(404).header('cache-control', 'no-store').send(),
  );

  /**
   * 토큰이 없거나 틀린 요청만 센다: IP 전체(넉넉히)와, 같은 틀린 토큰의 반복(빨리 막음).
   * 넘으면 401 대신 429. 정상 토큰 사용자는 이 한도와 무관하다.
   */
  const unauthLimited = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!limiter) return null;
    const token = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '')?.[1];
    const [byIp, byToken] = await Promise.all([
      limiter.hit('mcp-unauth', request.ip, request.log),
      token ? limiter.hit('mcp-bad-token', token, request.log) : null,
    ]);
    const r = byToken ?? byIp;
    return r ? sendLimited(reply, r) : null;
  };

  app.post('/mcp', async (request, reply) => {
    const webRequest = toWebRequest(request, env.BETTER_AUTH_URL);
    let payload: Awaited<ReturnType<typeof resourceClient.verifyAccessTokenRequest>>;
    try {
      payload = await resourceClient.verifyAccessTokenRequest(webRequest, { verifyOptions: { audience: resource } });
    } catch (error) {
      const e = error as { statusCode?: number; headers?: Headers | Record<string, string>; body?: unknown };
      if (!e.statusCode) throw error;
      if (await unauthLimited(request, reply)) return reply;
      return reply
        .status(e.statusCode)
        .headers(e.headers instanceof Headers ? Object.fromEntries(e.headers) : (e.headers ?? {}))
        .send(e.body ?? { error: 'invalid_token' });
    }

    const row = payload.sub
      ? await db.query.user.findFirst({ where: eq(user.id, payload.sub), columns: { id: true, email: true, name: true, emailVerified: true } })
      : undefined;
    // 이메일 인증을 마치지 않은(또는 탈퇴한) 회원의 토큰은 받지 않는다
    if (!row || !row.emailVerified) {
      if (await unauthLimited(request, reply)) return reply;
      return reply
        .status(401)
        .header('www-authenticate', `Bearer error="invalid_token", error_description="unknown user", resource_metadata="${resourceMetadataUrl}"`)
        .send({ error: 'invalid_token' });
    }

    const clientId =
      typeof payload.azp === 'string' ? payload.azp : typeof payload.client_id === 'string' ? payload.client_id : null;
    // 접근 토큰은 서명만 검증하므로(DB 미저장) 연결 해제·클라이언트 차단을 매 호출 DB에서 확인한다.
    // 해제한 그 AI(클라이언트)의 동의만 보므로 같은 사용자의 다른 AI 연결에는 영향이 없다.
    const consent = clientId ? await aiConnectionOf(db, row.id, clientId) : undefined;
    if (!consent) {
      if (await unauthLimited(request, reply)) return reply;
      return reply
        .status(401)
        .header(
          'www-authenticate',
          `Bearer error="invalid_token", error_description="connection revoked", resource_metadata="${resourceMetadataUrl}"`,
        )
        .send({ error: 'invalid_token', error_description: 'AI 연결이 해제되었습니다. 다시 연결하세요.' });
    }
    // 인증된 요청: 사용자 + 연결(클라이언트)마다, 그리고 사용자 전체로 센다(동시에 세어 응답 지연을 줄인다).
    // 토큰을 갱신해도 같은 연결이다. 행은 사용자·연결마다 따로라 사용자가 많아도 한 행에 몰리지 않는다
    if (limiter) {
      const [byConn, byUser] = await Promise.all([
        limiter.hit('mcp-connection', `${row.id}:${clientId}`, request.log),
        limiter.hit('mcp-user', row.id, request.log),
      ]);
      const r = byConn ?? byUser;
      if (r) return sendLimited(reply, r);
    }
    // 토큰 범위와 현재 동의 범위가 모두 허용한 것만 쓴다(동의 범위를 줄이면 바로 반영).
    const consented = new Set(consent.scopes);
    const granted = new Set(
      (typeof payload.scope === 'string' ? payload.scope.split(' ') : []).filter((sc) => consented.has(sc)),
    );
    // 연결 종류: 인증된 OAuth 클라이언트의 등록 콜백으로 정한다(mcp/channel.ts). legacy 묶음의 ChatGPT 는 PC 범위를 쓰지 않는다.
    // 공통 20개(unified)는 모든 연결이 같은 묶음이라 PC 범위도 같은 규칙(동의했으면 쓴다)
    const aiChannel = aiChannelOf({ clientId, redirectUris: consent.redirectUris });
    const toolset = toolsetOf(aiChannel, env.MCP_TOOLSET);
    if (toolset !== 'unified' && aiChannel !== 'general') granted.delete('pc:use');
    // 실제 도구 호출(tools/call)의 마지막 결과만 남긴다. 목록 조회·초기화는 호출로 세지 않는다
    let outcome: CallOutcome | null = null;
    const server = buildServer(db, { userId: row.id, email: row.email, name: row.name }, granted, `mcp:${clientId}`, siteInfo(env), resourceMetadataUrl, aiChannel, (o) => {
      outcome = o;
    }, toolset);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      return await sendWeb(reply, transport.handleRequest(webRequest, { parsedBody: request.body }));
    } finally {
      await server.close();
      const done = outcome as CallOutcome | null;
      if (done && clientId) deps.usage?.record(row.id, clientId, done);
    }
  });

  // 상태 없는(stateless) 서버라 SSE 스트림·세션 종료를 지원하지 않는다.
  app.route({
    method: ['GET', 'DELETE'],
    url: '/mcp',
    handler: (_request, reply) => reply.status(405).header('allow', 'POST').send(),
  });
}

/** 문서·시험용: 실제 서버와 같은 정의로 도구 목록(이름·설명·표시·동의 범위·권한)을 만든다. 도구를 실행하지 않는다 */
/** 소속 확인 도구. 사업체 범위가 없어 공통 등록을 거치지 않고 buildServer 안에서 따로 등록한다 */
export const workspaceTool = {
  name: 'workspace',
  description: '연결한 사용자와 소속 사업체(매장·공급자·협업체), 역할, 상태를 확인합니다. 다른 도구보다 먼저 호출하세요.',
  hints: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as Record<string, boolean>,
  consent: 'retail:read' as const,
  output: {
    fields: {
      user: '연결한 사용자(이름)',
      memberships: '소속 사업체마다 orgId·종류·역할·상태·serviceLimited·쓸 수 있는 도구(tools)·안내(nextAction)',
      defaultOrgs: '종류별로 쓸 수 있는 사업체가 하나일 때 그 orgId(store·supplier·cooperative)',
      nextAction: '쓸 수 있는 사업체가 없을 때 안내',
      applyUrl: '사업 참여 신청 주소(소속이 없을 때)',
      note: '사용 안내',
    },
  } as ToolOutput,
};

/** 공통 묶음 workspace 결과. legacy(ChatGPT 심사본) 정의는 바꾸지 않는다 */
const commonWorkspaceOutput: ToolOutput = {
  fields: { ...(workspaceTool.output as { fields: Record<string, string> }).fields, forums: '글 초안을 쓸 수 있는 포럼(slug·name·kind). save_content_draft 의 forumSlug' },
};
const workspaceOutputOf = (common: boolean) => (common ? commonWorkspaceOutput : workspaceTool.output);

/**
 * 문서·시험용 도구 목록. 등록 순서(workspace 다음 mcpTools)와 같다.
 * aiChannel 을 주면 그 연결 종류에 실제로 등록되는 도구만(ChatGPT 제출 문서·ZIP 은 'chatgpt'), 없으면 전체(Claude 등 일반 연결).
 */
export function mcpToolCatalog(aiChannel: AiChannel = 'general', toolset: McpToolset = toolsetOf(aiChannel)) {
  const common = toolset !== 'legacy';
  return [
    {
      name: workspaceTool.name,
      description: common ? COMMON_WORKSPACE.description : workspaceTool.description,
      annotations: (common ? { ...workspaceTool.hints, title: COMMON_WORKSPACE.title, idempotentHint: true } : workspaceTool.hints) as unknown as Record<string, boolean | undefined>,
      permission: null, consent: workspaceTool.consent as McpScope | null, confirm: undefined, output: workspaceOutputOf(common), replay: undefined,
    },
    ...mcpToolsFor(aiChannel, toolset).map((t) => ({ name: t.name, description: t.description, annotations: t.hints as unknown as Record<string, boolean | undefined>, permission: t.permission as Permission | null, consent: t.consent as McpScope | null, confirm: t.confirm, output: t.output, replay: t.replay })),
    ...accountToolsFor(toolset).map((t) => ({ name: t.name, description: t.description, annotations: t.hints as unknown as Record<string, boolean | undefined>, permission: null, consent: t.consent, confirm: undefined, output: t.output, replay: undefined })),
  ];
}

type ToolResult = {
  isError?: boolean;
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
};

const errorResult = (body: Record<string, unknown>, meta?: Record<string, unknown>): ToolResult => ({
  isError: true,
  content: [{ type: 'text', text: JSON.stringify({ error: body }) }],
  structuredContent: { error: body },
  ...(meta ? { _meta: meta } : {}),
});

/** 공통 묶음: 글(TextContent)을 구조화 결과로 만든 마크다운으로 바꾼다. 마크다운이 한도를 넘으면 원래 결과 그대로 */
export function markdownResult(res: ToolResult, max = PLAY_RESULT_MAX_CHARS): ToolResult {
  if (!res.structuredContent) return res;
  const text = toMarkdown(res.structuredContent);
  return text.length > max ? res : { ...res, content: [{ type: 'text', text }] };
}

/** 구조화 결과: 객체는 그대로, 목록은 { items, count } 로 감싼다(MCP 구조화 결과는 객체여야 한다) */
export const structuredOf = (result: unknown, pageLimit?: number, pageNext?: string): Record<string, unknown> =>
  Array.isArray(result)
    ? {
        items: result,
        count: result.length,
        ...(pageLimit
          ? {
              hasMore: result.length >= pageLimit,
              ...(result.length >= pageLimit
                ? { nextAction: `한 번에 ${pageLimit}건까지만 보입니다. ${pageNext ?? '기간·상태·검색어로 조건을 좁혀 다시 요청하세요.'} 전부라고 말하지 마세요.` }
                : {}),
            }
          : {}),
      }
    : result && typeof result === 'object'
      ? (result as Record<string, unknown>)
      : { value: result ?? null };

/**
 * 결과를 글(JSON)과 구조화 결과로 함께. 글은 예전 그대로(목록이면 목록) 두어 이미 연결한 AI 와 호환한다.
 * 한도를 넘으면 잘린 자료 대신 조건을 좁히라는 오류를 돌려준다(잘린 자료를 전부로 오해하지 않게)
 */
export function encodeToolResult(result: unknown, max = MCP_RESULT_MAX_CHARS, pageLimit?: number, pageNext?: string): ToolResult {
  const text = JSON.stringify(result) ?? 'null';
  if (text.length > max) {
    return errorResult({
      code: 'RESULT_TOO_LARGE',
      message: `결과가 너무 큽니다(${text.length.toLocaleString('ko-KR')}자).`,
      nextAction: '상태·기간·상품 등 조건을 좁히거나 나눠서 다시 요청하세요.',
    });
  }
  return { content: [{ type: 'text', text }], structuredContent: structuredOf(result, pageLimit, pageNext) };
}

/**
 * outputSchema: 열린 객체(다른 칸이 더 있어도 됨), 칸은 모두 선택. 칸 이름과 뜻을 알리는 용도이며 결과를 거부하지 않는다
 * (닫힌 객체는 도구가 칸을 하나 더하기만 해도 결과가 거부된다).
 */
export function outputSchemaOf(output: ToolOutput) {
  const shape: Record<string, z.ZodType> =
    'list' in output
      ? {
          items: z.array(z.unknown()).optional().describe(output.list),
          count: z.number().int().optional().describe('items 개수(이번 응답)'),
          hasMore: z.boolean().optional().describe('상한에 닿아 더 있을 수 있음'),
          nextAction: z.string().optional().describe('다음에 할 일'),
        }
      : Object.fromEntries(Object.entries(output.fields).map(([k, d]) => [k, z.unknown().optional().describe(d)]));
  return z.object({ ...shape, error: z.unknown().optional().describe('오류일 때 {code, message, nextAction}') }).loose();
}

/** 도구 입력이 서버 정의와 다를 때(대개 AI 쪽에 옛 도구 정의가 남아 있을 때) */
export const INVALID_TOOL_INPUT_NEXT =
  '입력 형식이 지금 도구 정의와 다릅니다. ChatGPT 는 앱(플러그인) 설정에서 O4O Retail 을 새로 고침(Refresh)한 뒤 다시 시도하고, 그래도 같으면 입력값을 확인하세요.';
/** PlayMCP 용(ChatGPT 안내를 싣지 않는다) */
export const UNKNOWN_TOOL_NEXT = '도구 목록을 다시 받아 그 안에 있는 도구만 쓰세요.';
export const PLAY_INVALID_TOOL_INPUT_NEXT = '입력 형식이 지금 도구 정의와 다릅니다. 도구 설명의 입력 항목을 확인해 다시 시도하세요.';

/** 업무 함수가 다음 할 일을 따로 적지 않은 오류의 기본 안내(외부 AI 가 멈추지 않고 다음 행동을 고르게) */
export function defaultNext(status: number): string {
  // 글의 원본: src/ai/guides/_errors.md 「HTTP 상태」
  const key = status >= 500 ? '500' : [403, 404, 409, 429].includes(status) ? String(status) : '400';
  return statusNext[key]!;
}

/** 오류 결과에 붙이는 HTTP 상태(호출 기록의 실패 종류용). 기호 속성이라 응답 JSON 에는 나가지 않는다 */
const RESULT_STATUS = Symbol('mcpResultStatus');
const withStatus = (result: ToolResult, status: number): ToolResult => Object.defineProperty(result, RESULT_STATUS, { value: status });
/** 상태가 붙지 않은 오류(서버가 직접 만든 형식 오류 등) */
const REQUEST_ERROR_CODES = new Set(['INVALID_TOOL_INPUT', 'INVALID_INPUT', 'RESULT_TOO_LARGE']);

/** 도구 결과 → 호출 기록(성공 여부·정리된 코드·실패 종류만) */
export function outcomeOf(result: unknown): CallOutcome {
  const r = result as (ToolResult & { [RESULT_STATUS]?: number }) | undefined;
  if (!r?.isError) return { ok: true };
  const raw = (r.structuredContent?.error as { code?: unknown } | undefined)?.code;
  const code = normalizeErrorCode(raw);
  const status = r[RESULT_STATUS] ?? (REQUEST_ERROR_CODES.has(code) ? 400 : 500);
  return { ok: false, code, kind: errorKindOf(status) };
}

/** 사업체 범위가 없는 도구(예: PlayMCP 소비자 도구)의 결과: 성공은 encodeToolResult, 오류는 다른 도구와 같은 모양 */
export async function toolResultOf(run: () => Promise<unknown>, max = MCP_RESULT_MAX_CHARS): Promise<ToolResult> {
  try {
    return encodeToolResult(sanitizeForAi(await run()), max);
  } catch (caught) {
    return toErrorResult(caught);
  }
}

/** 오류는 {code, message, nextAction} 로 돌려준다 */
function toErrorResult(caught: unknown, wwwAuthenticate?: (scope: string) => string): ToolResult {
  const result = toErrorResultBody(caught, wwwAuthenticate);
  const error = fromDbError(caught) ?? caught;
  return withStatus(result, error instanceof AppError ? error.statusCode : error instanceof ZodError ? 400 : 500);
}

function toErrorResultBody(caught: unknown, wwwAuthenticate?: (scope: string) => string): ToolResult {
  const error = fromDbError(caught) ?? caught;
  if (!(error instanceof AppError || error instanceof ZodError)) console.error(error);
  // 동의 범위가 모자라면 OpenAI 규약대로 다시 연결(범위 추가)을 알리는 값을 붙인다
  const scopeNeeded = error instanceof AppError && error.code === 'SCOPE_REQUIRED' ? (error.details as { scope?: string } | undefined)?.scope : undefined;
  return errorResult(
    error instanceof AppError
      ? { code: error.code, message: error.message, nextAction: error.nextAction ?? defaultNext(error.statusCode), details: error.details }
      : error instanceof ZodError
        ? { code: 'INVALID_INPUT', message: error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '), nextAction: defaultNext(400) }
        : { code: 'INTERNAL', message: '처리 중 오류가 발생했습니다.', nextAction: '잠시 후 다시 시도하세요.' },
    scopeNeeded && wwwAuthenticate ? { 'mcp/www_authenticate': [wwwAuthenticate(scopeNeeded)] } : undefined,
  );
}

/** 도구마다 알리는 인증 방식(OpenAI 플러그인 규약). 필요한 동의 범위 하나 */
const securitySchemes = (scope: McpScope) => [{ type: 'oauth2', scopes: [scope] }];

/** 외부 AI 로 내보낼 결과: 사람·내부 식별자를 빼고(mcp/sanitize.ts), 쓰기 결과에는 어느 사업체에 반영됐는지 붙인다 */
function forAi(out: unknown, writeOrg?: { name: string; kind: OrgKind }) {
  const clean = sanitizeForAi(out);
  if (writeOrg && clean && typeof clean === 'object' && !Array.isArray(clean) && !('org' in clean)) {
    return { ...(clean as Record<string, unknown>), org: writeOrg };
  }
  return clean;
}

/**
 * 업무 지식(src/ai/guides/*.md) 전달.
 * - 성공 결과: 그 도구가 속한 업무의 '사용자 확인·상태 정보·결과 설명·다음 업무' 칸만 workGuide 로 붙인다(원본에 칸이 없으면 그대로).
 *   목록 결과는 글(content)의 모양을 바꾸지 않으려고 구조화 결과에만 붙인다.
 * - 오류: 업무 함수가 nextAction 을 적지 않은 오류만, 그 업무의 '오류 대응'에 같은 코드가 있으면 그 글을 nextAction 으로 쓴다.
 */
export function withResultGuide(tool: string, res: ToolResult, guideFor = resultGuideFor): ToolResult {
  const guide = !res.isError && guideFor(tool);
  if (!guide) return res;
  const parsed = JSON.parse(res.content[0]?.text ?? 'null') as unknown;
  const content = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? [{ type: 'text' as const, text: JSON.stringify({ ...parsed, workGuide: guide }) }] : res.content;
  return { ...res, content, structuredContent: { ...res.structuredContent, workGuide: guide } };
}

/**
 * 공통 묶음용 업무 지식: 그 묶음에 없는 외부 AI 도구 이름을 적은 줄은 뺀다(업무 지식 원본은 하나로 두고, 없는 도구로 안내하지 않게).
 * 다른 묶음(legacy)은 원본 그대로.
 */
const allToolNames = new Set([...mcpTools.map((t) => t.name), ...accountTools.map((t) => t.name), ...unifiedPcTools.map((t) => t.name)]);
export function scopedGuides(toolset: McpToolset, aiChannel: AiChannel) {
  if (toolset === 'legacy') return { resultGuide: resultGuideFor, errorGuide: errorGuideFor };
  const known = new Set(['workspace', ...mcpToolsFor(aiChannel, toolset).map((t) => t.name), ...accountTools.map((t) => t.name)]);
  const fits = (line: string) => [...line.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].every(([w]) => known.has(w) || !allToolNames.has(w));
  return {
    resultGuide: (tool: string) => {
      const g = resultGuideFor(tool);
      if (!g) return g;
      return Object.fromEntries(
        Object.entries(g)
          .map(([k, v]) => [k, Array.isArray(v) ? v.filter((x) => typeof x !== 'string' || fits(x)) : v] as const)
          .filter(([, v]) => !Array.isArray(v) || v.length),
      );
    },
    errorGuide: (tool: string, code: string) => {
      const h = errorGuideFor(tool, code);
      return h && fits(h) ? h : undefined;
    },
  };
}

const withErrorGuide = (tool: string, caught: unknown, guideFor = errorGuideFor) => {
  if (!(caught instanceof AppError) || caught.nextAction) return caught;
  const hint = guideFor(tool, caught.code);
  return hint ? new AppError(caught.statusCode, caught.code, caught.message, hint, caught.details) : caught;
};

/** 업무 함수가 낸 구독 제한 오류도 외부 AI 에서는 결제를 권하지 않는 안내로 바꾼다 */
const forAiError = (caught: unknown) =>
  caught instanceof AppError && caught.code === 'SUBSCRIPTION_REQUIRED' ? mcpServiceLimited() : caught;

export function buildServer(
  db: Db,
  actor: Actor,
  granted: Set<string>,
  channel: string,
  site: SiteInfo,
  resourceMetadataUrl: string,
  aiChannel: AiChannel = 'general',
  onOutcome?: (outcome: CallOutcome) => void,
  toolset: McpToolset = toolsetOf(aiChannel),
) {
  const publicOrigin = site.publicOrigin;
  // 공통 묶음(17·20)은 같은 규칙: 영어 요약·마크다운 결과·20,000자 한도·workspace 포럼
  const common = toolset !== 'legacy';
  const guides = scopedGuides(toolset, aiChannel);
  const brand = brandFor(site.service);
  const server = new McpServer({ name: site.service, version: '1.1.0' }, { instructions: brand(instructionsFor(aiChannel, toolset)) });
  if (site.service === 'retailtok') {
    // 도구 설명·제목의 서비스 이름만 바꾼다(이름·입력 구조는 그대로)
    type Config = { title?: string; description?: string; annotations?: { title?: string } };
    type Register = (name: unknown, config: Config, handler: unknown) => unknown;
    const register = server.registerTool.bind(server) as unknown as Register;
    (server as unknown as { registerTool: Register }).registerTool = (name, config, handler) =>
      register(
        name,
        {
          ...config,
          ...(config.title ? { title: brand(config.title) } : {}),
          ...(config.description ? { description: brand(config.description) } : {}),
          ...(config.annotations?.title ? { annotations: { ...config.annotations, title: brand(config.annotations.title) } } : {}),
        },
        handler,
      );
  }
  /** 공통 묶음은 결과 글을 마크다운으로(구조화 결과는 JSON 그대로) */
  const finish = (res: ToolResult): ToolResult => (common ? markdownResult(res, maxChars) : res);
  if (onOutcome) {
    // 모든 도구 처리 함수를 감싸 결과(성공·오류 코드)만 알린다. 입력·결과 내용은 넘기지 않는다
    type Register = (name: unknown, config: unknown, handler: (...a: unknown[]) => Promise<unknown>) => unknown;
    const register = server.registerTool.bind(server) as unknown as Register;
    (server as unknown as { registerTool: Register }).registerTool = (name, config, handler) =>
      register(name, config, async (...a: unknown[]) => {
        try {
          const result = await handler(...a);
          onOutcome(outcomeOf(result));
          return result;
        } catch (error) {
          onOutcome({ ok: false, code: 'INTERNAL', kind: 'server' });
          throw error;
        }
      });
  }
  const wwwAuthenticate = (scope: string) =>
    `Bearer resource_metadata="${resourceMetadataUrl}", error="insufficient_scope", scope="${scope}", error_description="이 연결에는 ${scope} 범위가 없습니다"`;
  // 입력 형식 오류는 SDK 가 글 한 줄로 돌려준다. 다른 오류와 같은 {code, message, nextAction} 모양으로 바꾼다
  const sdk = server as unknown as { createToolError: (message: string) => ToolResult };
  sdk.createToolError = (message: string) => {
    const result = finish(toolErrorOf(message));
    onOutcome?.(outcomeOf(result));
    return result;
  };
  const toolErrorOf = (message: string) =>
    /Input validation error/.test(message)
      ? errorResult({ code: 'INVALID_TOOL_INPUT', message: message.replace(/^MCP error -?\d+: /, ''), nextAction: play ? PLAY_INVALID_TOOL_INPUT_NEXT : INVALID_TOOL_INPUT_NEXT })
      : /^MCP error -?\d+: Tool .+ (not found|disabled)$/.test(message)
        ? // 이 연결의 도구 목록에 없는 이름(예: 옛 목록을 쓰는 AI). 서버 오류로 세거나 다시 시도하라고 하지 않는다
          errorResult({ code: 'INVALID_TOOL_INPUT', message: '이 연결에 없는 도구입니다.', nextAction: UNKNOWN_TOOL_NEXT })
        : errorResult({ code: 'INTERNAL', message: '처리 중 오류가 발생했습니다.', nextAction: '잠시 후 다시 시도하세요.' });

  const requireConsent = (need: McpScope) => {
    if (!granted.has(need)) {
      throw new AppError(
        403,
        'SCOPE_REQUIRED',
        `이 연결에는 ${need} 권한이 없습니다.`,
        `AI 연결을 해제한 뒤 ${need} 범위를 포함해 다시 연결하세요.`,
        { scope: need },
      );
    }
  };
  // 외부 AI 업무 도구는 서비스 이용이다. 매장 구독이 없거나 끝나면 조회 도구도 쓰지 않는다
  // (자료 확인·내보내기·계약 절차는 웹 화면에서. 구독 정책 2026-12-09)
  const scope = async (orgId: string, permission: Permission) => {
    const s = await resolveOrgScope(db, actor, orgId, permission);
    if (s.serviceLimited) throw mcpServiceLimited();
    return s;
  };
  const orgId = z.uuid().describe('workspace 에서 확인한 사업체 ID');
  const requestId = z.uuid().optional().describe('새로 만들 때마다 새 UUID. 같은 requestId 재전송은 처음 결과를 돌려줍니다(두 번 만들어지지 않음)');
  /** 그 사업체의 웹 업무 화면 주소(주소 공간을 쓰면 사업체 종류의 공간) */
  const screenUrlOf = (kind: OrgKind, id: string) => (item?: string) => {
    const origin = site.spaces ? site.spaces[kindSpace[kind]] : site.apex;
    return `${origin}/?org=${encodeURIComponent(id)}${item ? `&item=${encodeURIComponent(item)}` : ''}`;
  };

  const play = aiChannel === 'play';
  // 공통 묶음(지금 PlayMCP, 전환 뒤 모든 연결)은 같은 한도: PlayMCP 는 24,000자 초과를 오류로 처리한다. 그 안에서 조건을 좁히라고 알린다
  const maxChars = common ? PLAY_RESULT_MAX_CHARS : MCP_RESULT_MAX_CHARS;
  server.registerTool(
    workspaceTool.name,
    {
      description: common ? COMMON_WORKSPACE.description : workspaceTool.description,
      annotations: common ? { ...workspaceTool.hints, title: COMMON_WORKSPACE.title, idempotentHint: true } : workspaceTool.hints,
      outputSchema: outputSchemaOf(workspaceOutputOf(common)),
      _meta: { securitySchemes: securitySchemes(workspaceTool.consent) },
    },
    async () => {
      try {
        requireConsent('retail:read');
        const rows = await listMemberships(db, actor.userId);
        const memberships = await Promise.all(
          rows.map(async (m) => {
            if (m.memberStatus !== 'active') return { ...m, tools: [], nextAction: '사업체 경영자의 승인을 기다리세요.' };
            if (m.orgStatus !== 'active') return { ...m, tools: [], nextAction: m.orgStatus === 'pending' ? '운영자 승인 뒤에 쓸 수 있습니다.' : '이 사업체는 지금 쓸 수 없습니다.' };
            const sc = await resolveOrgScope(db, actor, m.orgId, 'org.read').catch(() => null);
            if (!sc) return { ...m, tools: [], nextAction: '이 사업체에 접근할 수 없습니다.' };
            if (sc.serviceLimited) {
              return { ...m, serviceLimited: true, tools: [], nextAction: MCP_SERVICE_LIMITED_NEXT };
            }
            return { ...m, serviceLimited: false, tools: allowedTools(m.kind, m.role, aiChannel, toolset), screenUrl: screenUrlOf(m.kind, m.orgId)() };
          }),
        );
        // 종류(매장·공급자·협업체)마다 쓸 수 있는 사업체가 하나면 그 orgId 를 기본값으로 알린다(묻지 않고 쓴다)
        const usable = memberships.filter((m) => 'screenUrl' in m);
        const defaultOrgs: Partial<Record<OrgKind, string>> = {};
        for (const kind of new Set(usable.map((m) => m.kind))) {
          const same = usable.filter((m) => m.kind === kind);
          if (same.length === 1) defaultOrgs[kind] = same[0]!.orgId;
        }
        const applyUrl = `${site.apex}/my/services#apply`;
        return finish(encodeToolResult({
          // 사용자 ID·이메일은 보내지 않는다(외부 AI 응답 개인정보 최소화)
          user: { name: actor.name },
          memberships,
          defaultOrgs,
          // 공통 묶음: 사업체 없이도 글 초안을 쓸 수 있는 포럼(save_content_draft 의 forumSlug)
          ...(common ? { forums: (await listForums(db, actor.userId)).slice(0, 30).map((f) => ({ slug: f.slug, name: f.name, kind: f.kind })) } : {}),
          note: 'tools 는 그 사업체에서 이 사용자 역할로 쓸 수 있는 도구입니다. 다른 도구를 부르면 권한 오류가 납니다. 사업체마다 orgId 를 바꿔 같은 도구를 씁니다. 업무에 맞는 종류의 사업체가 하나면(defaultOrgs) 묻지 말고 그 orgId 를 쓰고, 대화에서 한 번 고른 사업체는 다시 묻지 마세요. screenUrl 은 그 사업체의 웹 업무 화면입니다.',
          ...(usable.length === 0
            ? {
                nextAction: memberships.length
                  ? '아직 쓸 수 있는 사업체가 없습니다(승인 대기 등). 각 사업체의 nextAction 을 사용자에게 안내하세요.'
                  : brand(`아직 소속 사업체가 없습니다. 사용자에게 O4O Retail 웹에서 사업 참여 신청을 하거나 사업체 경영자의 초대를 받도록 안내하세요: ${applyUrl}`),
                applyUrl,
              }
            : {}),
        }, maxChars));
      } catch (caught) {
        return finish(toErrorResult(caught, wwwAuthenticate));
      }
    },
  );

  /**
   * 공통 등록: 동의 범위 → 사업체 범위·역할(도구가 선언한 권한)·구독 → (재전송이면 처음 결과) → 업무 → 응답 크기 → 쓰기 감사.
   * 읽기 전용이 아닌 도구가 성공하면 외부 AI 경로(mcp:클라이언트)로 감사 기록을 남긴다.
   */
  const register = (t: McpTool, personal = common ? t.personal : undefined) =>
    server.registerTool(
      t.name,
      {
        description: t.description,
        inputSchema: personal
          ? { orgId: orgId.optional().describe(`workspace 에서 확인한 사업체 ID. 사업체 없이 ${personal.key} 로 쓸 때는 비움`), ...t.input, ...personal.input, ...(t.replay ? { requestId } : {}) }
          : { orgId, ...t.input, ...(t.replay ? { requestId } : {}) },
        outputSchema: outputSchemaOf(t.output),
        annotations: t.hints,
        _meta: { securitySchemes: securitySchemes(t.consent) },
      },
      (async ({ orgId: id, ...input }: { orgId?: string } & Record<string, unknown>) => {
        let res: ToolResult;
        let replayed = false;
        try {
          requireConsent(t.consent);
          if (personal && !id) {
            if (input[personal.key] === undefined) {
              throw new AppError(400, 'INVALID_TOOL_INPUT', `orgId 또는 ${personal.key} 가 필요합니다.`, `사업체 일이면 workspace 의 orgId 를, 사업체 없이 쓰는 일이면 ${personal.key} 를 넣어 다시 요청하세요.`);
            }
            if (!actor.userId) throw new AppError(401, 'UNAUTHORIZED', '로그인이 필요한 도구입니다.');
            const { requestId: _r, ...rest } = input;
            res = encodeToolResult(sanitizeForAi(await personal.handle({ db, actor, site }, rest)), maxChars);
            res = finish(res);
            if (!t.hints.readOnlyHint && !res.isError) {
              await audit(db, { actorUserId: actor.userId, orgId: null, action: 'mcp.write', targetType: 'mcp_tool', targetId: t.name, detail: { channel } }).catch(() => undefined);
            }
            return res;
          }
          if (!id) throw new AppError(400, 'INVALID_TOOL_INPUT', 'orgId 가 필요합니다.', 'workspace 에서 사업체 orgId 를 확인해 넣으세요.');
          if (personal) for (const k of Object.keys(personal.input)) delete input[k];
          const sc = await scope(id, t.permission);
          const ctx = { db, actor, channel, aiChannel, publicOrigin, scope: sc, screenUrl: screenUrlOf(sc.org.kind, sc.org.id) };
          const writeOrg = t.hints.readOnlyHint ? undefined : { name: sc.org.name, kind: sc.org.kind };
          // 외부 AI 채널별 상품 제한: 쓰기·일괄 확인 입력은 거부하고, 상품을 찾는 결과에서는 그 줄을 뺀다
          // (상품을 ID 로 지정하는 읽기 도구도 거부한다. 매장 상품 목록 대조 match_products 는 결과에서만 뺀다)
          if (t.name !== 'match_products') await assertAiInputAllowed(db, sc, aiChannel, input);
          const forChannel = (out: unknown) => aiView(t.name, PRODUCT_RESULT_TOOLS.has(t.name) ? filterRestricted(aiChannel, out) : out);
          if (t.replay && typeof input.requestId === 'string') {
            const { requestId: rid, ...rest } = input;
            const fp = requestFingerprint(`mcp:${t.name}`, rest);
            const prior = await priorRequest<unknown>(db, sc.org.id, rid as string, fp);
            if (prior !== null) {
              replayed = true;
              res = encodeToolResult(forAi(forChannel(prior), writeOrg), maxChars);
            } else {
              const out = await t.handle(ctx, rest as never);
              await recordRequest(db, { orgId: sc.org.id, requestId: rid as string, fingerprint: fp, result: out ?? null, userId: actor.userId });
              res = encodeToolResult(forAi(forChannel(out), writeOrg), maxChars);
            }
          } else {
            const { requestId: _unused, ...rest } = input;
            const limit = typeof t.pageLimit === 'function' ? t.pageLimit(input) : t.pageLimit;
            res = encodeToolResult(forAi(forChannel(await t.handle(ctx, (t.replay ? rest : input) as never)), writeOrg), maxChars, limit, t.pageNext);
          }
        } catch (caught) {
          res = toErrorResult(withErrorGuide(t.name, forAiError(caught), guides.errorGuide), wwwAuthenticate);
        }
        res = finish(withResultGuide(t.name, res, guides.resultGuide));
        if (!t.hints.readOnlyHint && !res.isError && !replayed) {
          await audit(db, { actorUserId: actor.userId, orgId: id, action: 'mcp.write', targetType: 'mcp_tool', targetId: t.name, detail: { channel } }).catch(() => undefined);
        }
        return res;
      }) as never,
    );
  /**
   * 사업체 없는 도구(공통 묶음): 공개 조회는 로그인 없이, 소비자 문의는 로그인 회원 본인 것만(동의 범위 확인).
   * 결과 정리·크기 한도·오류 모양은 사업체 도구와 같다.
   */
  const registerAccount = (t: AccountTool) =>
    server.registerTool(
      t.name,
      {
        title: t.hints.title,
        description: t.description,
        inputSchema: t.input,
        outputSchema: outputSchemaOf(t.output),
        annotations: t.hints,
        _meta: { securitySchemes: t.consent ? securitySchemes(t.consent) : [{ type: 'noauth' }] },
      },
      (async (input: Record<string, unknown>) => {
        let res: ToolResult;
        try {
          if (t.consent) {
            if (!actor.userId) throw new AppError(401, 'UNAUTHORIZED', '로그인이 필요한 도구입니다.', brand('O4O Retail 에 로그인해 연결한 뒤 다시 요청하세요.'));
            requireConsent(t.consent);
          }
          const out = await t.handle({ db, actor: actor.userId ? actor : null, aiChannel, publicOrigin }, input as never);
          res = encodeToolResult(sanitizeForAi(out), maxChars);
        } catch (caught) {
          res = toErrorResult(caught, wwwAuthenticate);
        }
        if (!t.hints.readOnlyHint && !res.isError) {
          await audit(db, { actorUserId: actor.userId, orgId: null, action: 'mcp.write', targetType: 'mcp_tool', targetId: t.name, detail: { channel } }).catch(() => undefined);
        }
        return finish(res);
      }) as never,
    );
  const seen = new Set<string>(['workspace']);
  for (const t of [...mcpToolsFor(aiChannel, toolset), ...accountToolsFor(toolset)]) {
    if (seen.has(t.name)) throw new Error(`외부 AI 도구 이름이 겹칩니다: ${t.name}`);
    seen.add(t.name);
    if ('permission' in t) register(t, common ? t.personal : undefined);
    else registerAccount(t);
  }
  return server;
}
