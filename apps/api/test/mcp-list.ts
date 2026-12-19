import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { MCP_SCOPES, type AiChannel } from '@o4o-retail/shared';
import type { Db } from '../src/db/client.js';
import { buildServer, type McpToolset } from '../src/mcp.js';

/** 연결 종류·묶음별 tools/list·instructions(실제 등록 그대로). DB 를 쓰지 않는다 */
/** 서버 이름까지(서비스별 이름 확인용) */
export async function toolListOf(aiChannel: AiChannel, toolset: McpToolset, service: 'o4o-retail' | 'retailtok') {
  const site = { service, apex: 'example.test', publicOrigin: 'https://example.test', spaces: null, offSpaces: [] };
  const server = buildServer({} as Db, { userId: 'u', email: 'u@example.test', name: 'u' }, new Set(MCP_SCOPES), 'mcp:test', site, 'https://example.test/.well-known/oauth-protected-resource', aiChannel, undefined, toolset);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'snapshot', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const { tools } = await client.listTools();
  const instructions = client.getInstructions();
  const serverName = client.getServerVersion()?.name;
  await client.close();
  return JSON.parse(JSON.stringify({ instructions, tools, serverName })) as { instructions?: string; serverName?: string; tools: Array<Record<string, unknown> & { name: string }> };
}

/** 연결 종류·묶음별 tools/list·instructions(o4o-retail, 계약 비교용) */
export async function toolList(aiChannel: AiChannel, toolset: McpToolset) {
  const { instructions, tools } = await toolListOf(aiChannel, toolset, 'o4o-retail');
  return { instructions, tools };
}

/** legacy 묶음(ChatGPT 심사본 등) */
export const legacyToolList = (aiChannel: 'chatgpt' | 'general') => toolList(aiChannel, 'legacy');
