import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../db/client.js';
import { sendLimited, type Limiter } from '../http/rate-limit.js';
import { sendWeb, toWebRequest } from '../http/web.js';
import { publicDirectory, publicProductSearch } from '../modules/public-pages.js';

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

/**
 * PlayMCP 연결 주소. 대표 주소에서는 /mcp/play, 모두의 AI용 매장 서비스 주소(retailtok)가 있으면 그 호스트의 /mcp 에도 같은 도구를 낸다.
 * (대표 주소의 /mcp 는 ChatGPT 등 OAuth 연결용이라 호스트 조건으로 나눈다.)
 */
export function playRoutes(app: FastifyInstance, db: Db, origin: string, apex: string, limiter: Limiter | null, retailtok: string | null = null, apexMcpPath?: '/mcp') {
  register(app, db, origin, apex, limiter, '/mcp/play');
  // retailtok 서비스는 자기 대표 주소의 /mcp 에 같은 도구를 낸다
  if (apexMcpPath) register(app, db, origin, apex, limiter, apexMcpPath);
  if (retailtok) register(app, db, origin, retailtok, limiter, '/mcp', new URL(retailtok).host);
}

function register(app: FastifyInstance, db: Db, origin: string, base: string, limiter: Limiter | null, url: string, host?: string) {
  const constraints = host ? { constraints: { host } } : {};
  app.post(url, { bodyLimit: 32768, ...constraints }, async (request, reply) => {
    if (request.headers.origin && request.headers.origin !== base) return reply.code(403).send();
    const limited = await limiter?.hit('mcp-unauth', 'play:' + request.ip, request.log);
    if (limited) return sendLimited(reply, limited);
    const server = new McpServer({ name: 'O4ORetail', version: '1.0.0' });
    server.registerTool('find_stores', {
      title: '매장 찾기', annotations: hints('매장 찾기'), description: 'Finds stores that publish a homepage on O4O Retail(오포오 리테일) by store name. Returns up to 12 stores with name, slug and homepage link. Use the slug with the other O4O Retail tools.',
      inputSchema: { query },
    }, ({ query }) => respond(() => publicDirectory(db, origin, { query })));
    server.registerTool('get_store_homepage', {
      title: '매장 홈페이지 확인', annotations: hints('매장 홈페이지 확인'), description: 'Gets the current public homepage title and link of one O4O Retail(오포오 리테일) store by slug (from find_stores).',
      inputSchema: { slug },
    }, ({ slug }) => respond(() => publicDirectory(db, origin, { slug })));
    server.registerTool('search_public_products', {
      title: '매장 상품 찾기', annotations: hints('매장 상품 찾기'), description: 'Searches product names that one O4O Retail(오포오 리테일) store shows on its public homepage. Returns product names and the homepage page link. It does not confirm stock; ask the store.',
      inputSchema: { slug, query },
    }, ({ slug, query }) => respond(() => publicProductSearch(db, origin, slug, query)));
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
