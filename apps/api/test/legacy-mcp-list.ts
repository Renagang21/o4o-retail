import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { MCP_SCOPES } from '@o4o-retail/shared';
import type { Db } from '../src/db/client.js';
import { buildServer } from '../src/mcp.js';

/** legacy 묶음(ChatGPT 심사본 등)의 tools/list·instructions. DB 를 쓰지 않는다 */
export async function legacyToolList(aiChannel: 'chatgpt' | 'general') {
  const site = { service: 'o4o-retail' as const, apex: 'example.test', publicOrigin: 'https://example.test', spaces: null };
  const server = buildServer({} as Db, { userId: 'u', email: 'u@example.test', name: 'u' }, new Set(MCP_SCOPES), 'mcp:test', site, 'https://example.test/.well-known/oauth-protected-resource', aiChannel, undefined, 'legacy');
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'snapshot', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const { tools } = await client.listTools();
  const instructions = client.getInstructions();
  await client.close();
  return { instructions, tools };
}
