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
async function respond(fetchRows: () => Promise<unknown[]>) {
  try {
    const rows = await fetchRows();
    const text = JSON.stringify({ rows, notice: '공개 정보 일부입니다. 검색 결과만으로 재고나 품절을 판단하지 마세요. 매장에 확인하세요.' });
    if (text.length <= 10000) return { content: [{ type: 'text' as const, text }] };
  } catch {
    // DB 오류와 내부 주소는 외부에 보내지 않는다.
  }
  return { isError: true, content: [{ type: 'text' as const, text: '조회하지 못했습니다. 잠시 후 다시 시도하세요.' }] };
}

export function playRoutes(app: FastifyInstance, db: Db, origin: string, apex: string, limiter: Limiter | null) {
  const url = '/mcp/play';
  app.post(url, { bodyLimit: 32768 }, async (request, reply) => {
    if (request.headers.origin && request.headers.origin !== apex) return reply.code(403).send();
    const limited = await limiter?.hit('mcp-unauth', 'play:' + request.ip, request.log);
    if (limited) return sendLimited(reply, limited);
    const server = new McpServer({ name: 'O4ORetail', version: '1.0.0' });
    server.registerTool('find_stores', {
      title: '매장 찾기', annotations: hints('매장 찾기'), description: '공개 홈페이지 제목에서 매장 이름을 찾습니다. 최대 12개를 반환합니다.',
      inputSchema: { query },
    }, ({ query }) => respond(() => publicDirectory(db, origin, { query })));
    server.registerTool('get_store_homepage', {
      title: '매장 홈페이지 확인', annotations: hints('매장 홈페이지 확인'), description: '매장 찾기로 얻은 slug로 현재 공개 홈페이지 제목과 주소를 확인합니다.',
      inputSchema: { slug },
    }, ({ slug }) => respond(() => publicDirectory(db, origin, { slug })));
    server.registerTool('search_public_products', {
      title: '매장 상품 찾기', annotations: hints('매장 상품 찾기'), description: '선택한 매장의 공개 상품명에서 검색합니다. 재고 확인 기능은 없습니다.',
      inputSchema: { slug, query },
    }, ({ slug, query }) => respond(() => publicProductSearch(db, origin, slug, query)));
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await server.connect(transport);
      return await sendWeb(reply, transport.handleRequest(toWebRequest(request, apex), { parsedBody: request.body }));
    } finally {
      await server.close();
    }
  });
  app.route({ method: ['GET', 'DELETE'], url, handler: (_, reply) => reply.code(405).header('allow', 'POST').send() });
}
