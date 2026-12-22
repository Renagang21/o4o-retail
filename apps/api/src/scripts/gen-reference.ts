// docs/reference/API-ROUTES.md, ERD.md, MCP-TOOLS.md, CHATGPT-SUBMISSION-TOOLS.md, COMMON-MCP-TOOLS.md, MUSE-MCP-20-TOOLS.md 를 코드에서 다시 만든다.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderApiReference, renderErd } from '../reference.js';
import { renderCommonTools, renderMcpTools, renderMuseTools, renderSubmissionTools } from '../mcp-reference.js';

const src = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('../../../../docs/reference/', import.meta.url));
writeFileSync(`${out}API-ROUTES.md`, renderApiReference(src));
writeFileSync(`${out}ERD.md`, renderErd());
writeFileSync(`${out}MCP-TOOLS.md`, renderMcpTools(src));
writeFileSync(`${out}CHATGPT-SUBMISSION-TOOLS.md`, renderSubmissionTools(src));
writeFileSync(`${out}COMMON-MCP-TOOLS.md`, renderCommonTools(src));
writeFileSync(`${out}MUSE-MCP-20-TOOLS.md`, await renderMuseTools(src));
console.log('docs/reference 갱신');
