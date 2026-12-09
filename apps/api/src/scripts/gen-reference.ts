// docs/reference/API-ROUTES.md, ERD.md, MCP-TOOLS.md 를 코드에서 다시 만든다.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderApiReference, renderErd } from '../reference.js';
import { renderMcpTools } from '../mcp-reference.js';

const src = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('../../../../docs/reference/', import.meta.url));
writeFileSync(`${out}API-ROUTES.md`, renderApiReference(src));
writeFileSync(`${out}ERD.md`, renderErd());
writeFileSync(`${out}MCP-TOOLS.md`, renderMcpTools(src));
console.log('docs/reference 갱신');
