// 외부 AI(MCP) 도구 목록 문서(docs/reference/MCP-TOOLS.md). 손으로 고치지 않고 `pnpm --filter @o4o-retail/api docs:reference` 로 다시 만든다.
// 시험(test/reference.test.ts)이 문서와 코드가 같은지 확인한다.
import { permissions, type Permission } from './http/permissions.js';
import type { AiChannel } from '@o4o-retail/shared';
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { MCP_SCOPES } from '@o4o-retail/shared';
import { buildServer, mcpToolCatalog, PLAY_RESULT_MAX_CHARS, type McpToolset } from './mcp.js';
import { LIMIT_RULES } from './http/rate-limit.js';
import { AI_FILES_MAX, AI_PC_TASKS, AI_ROWS_MAX } from './mcp/tools/pc-common.js';
import { COMMON_INPUT_EN, COMMON_OUTPUT_EN, ERROR_EN, MUSE_DOCS, MUSE_ENDPOINT, READINESS_EN, SCOPE_EN, TOOL_DOCS_EN } from './mcp-reference-en.js';
import { brandFor } from './mcp/define.js';

export type ToolArea = '공통' | '매장' | '공급자' | '협업체' | 'PC 업무 자동화';
export type ToolRisk = '읽기 전용' | '작성·수정' | '위험(사람 확인 후 실행)';

export function areaOf(permission: Permission | null): ToolArea {
  if (!permission) return '공통';
  if (permission.startsWith('pc.')) return 'PC 업무 자동화';
  const kinds = permissions[permission].kinds as readonly string[];
  if (kinds.length > 1) return '공통';
  return kinds[0] === 'store' ? '매장' : kinds[0] === 'supplier' ? '공급자' : '협업체';
}

/** 읽기 전용 · 작성·수정(바로 저장) · 위험(요청만 만들고 사람이 화면에서 확인해야 실행). 삭제 도구는 두지 않는다 */
export function riskOf(a: Record<string, boolean | undefined>, confirm: 'screen' | undefined): ToolRisk {
  if (a.readOnlyHint) return '읽기 전용';
  if (confirm === 'screen') return '위험(사람 확인 후 실행)';
  return '작성·수정';
}

/** ChatGPT 에 알리는 표시(annotations) 요약 */
const hintsOf = (a: Record<string, boolean | undefined>) =>
  [a.readOnlyHint ? '읽기' : '쓰기', a.destructiveHint ? '덮어쓰기·되돌리기 어려움' : null, a.openWorldHint ? '외부 영향' : null].filter(Boolean).join(' · ');

/** 연결 종류별 도구 행. 'general'(Claude 등)은 전체, 'chatgpt' 는 ChatGPT 연결에 실제로 등록되는 도구만 */
export function mcpToolRows(_srcDir?: string, aiChannel: AiChannel = 'general', toolset?: McpToolset) {
  const chatgpt = new Set(mcpToolCatalog('chatgpt').map((t) => t.name));
  const common = new Set(mcpToolCatalog('play').map((t) => t.name));
  return mcpToolCatalog(aiChannel, toolset).map((t) => ({
    ...t,
    inChatGpt: chatgpt.has(t.name),
    inCommon: common.has(t.name),
    scope: (t.consent as string | null) ?? 'none (public)',
    area: areaOf(t.permission),
    risk: riskOf(t.annotations, t.confirm),
  }));
}

const AREAS: ToolArea[] = ['공통', '매장', '공급자', '협업체', 'PC 업무 자동화'];
const esc = (v: string) => v.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function renderMcpTools(srcDir: string): string {
  const rows = mcpToolRows(srcDir);
  const kindsOf = (p: Permission | null) => (p ? (permissions[p].kinds as readonly string[]).join('·') : '전체');
  const rolesOf = (p: Permission | null) => (p ? (permissions[p].roles as readonly string[]).join('·') : '전체');
  const count = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
  const lines = [
    '# 외부 AI(MCP) 도구 목록',
    '',
    '> 코드(`apps/api/src/mcp/tools/*`, `ai/tools.ts`, `http/permissions.ts`)에서 만든 문서입니다. 손으로 고치지 말고 `pnpm --filter @o4o-retail/api docs:reference` 로 다시 만드세요.',
    '> 같은 연결 종류 안에서는 모든 사용자에게 같은 도구 목록이 보이고(지금 ChatGPT 55·일반 62·PlayMCP 17, `MCP_TOOLSET=unified` 전환 뒤 모두 공통 20), 실제 사용 가능 여부는 호출 때마다 서버가 사업체 종류·역할·구독·동의 범위로 확인합니다. 협업체가 늘어도 이 목록은 바뀌지 않습니다.',
    '> 연결 종류마다 도구 묶음이 다릅니다(`apps/api/src/mcp/channel.ts`). 이 문서는 일반 연결(Claude 등) 전체 목록이고, ChatGPT 연결(등록 콜백이 chatgpt.com)은 \'ChatGPT\' 칸이 \'제외\'인 도구가 목록에도 없고 호출도 되지 않습니다. ChatGPT 제출 자료는 `CHATGPT-SUBMISSION-TOOLS.md`.',
    '',
    `도구 ${rows.length}개(ChatGPT 연결 ${count((r) => r.inChatGpt)}개) — 읽기 전용 ${count((r) => r.risk === '읽기 전용')} · 작성·수정 ${count((r) => r.risk === '작성·수정')} · 위험(사람 확인 후 실행) ${count((r) => r.risk.startsWith('위험'))}. 지우기만 하는 도구는 없습니다(\`save_product_guide\` 에 빈 본문을 보내면 그 언어 안내가 지워지므로 덮어쓰기로 표시).`,
    '',
    `공통 17개(지금 PlayMCP): 아래 '공통' 칸이 '포함'인 ${count((r) => r.inCommon)}개 + 사업체 없이 쓰는 ${mcpToolCatalog('play').filter((t) => !t.permission && t.name !== 'workspace').map((t) => `\`${t.name}\``).join('·')}(\`mcp/tools/account.ts\`). 공통 묶음에서는 설명 앞에 영문 설명이 붙고 결과 글이 마크다운입니다. 공통 20개(MCP_TOOLSET=unified, 모든 외부 AI 연결)는 공통 17개 + PC 3개(\`get_pc_connection\`·\`request_pc_task\`·\`get_pc_task\`, \`mcp/tools/pc-common.ts\`)입니다(\`docs/operations/MCP-COMMON-20-SWITCH-V1.md\`).`,
    '',
    '| 업무 영역 | 도구 수 |',
    '| --- | --- |',
    ...AREAS.map((a) => `| ${a} | ${count((r) => r.area === a)} |`),
    '',
    '- 업무 영역: 도구가 요구하는 사업체 권한의 사업체 종류로 나눕니다(여러 종류가 쓰면 공통).',
    '- 위험(사람 확인 후 실행): 도구는 요청만 만들고, 사용자가 웹 화면에서 확인해야 실행됩니다.',
    '- ChatGPT 표시: 도구 표시(readOnlyHint·destructiveHint·openWorldHint). 기존 값을 고치거나 덮어쓰는 도구, PC 에서 프로그램을 실행하는 도구는 되돌리기 어려움(destructiveHint)으로 알려 ChatGPT 가 실행 전에 사용자 확인을 받게 합니다.',
    '- 동의 범위: OAuth 연결 때 동의한 범위(설명은 `packages/shared/src/mcp.ts`). ChatGPT 플러그인은 처음 연결 때 `pc:use` 를 뺀 범위와 `offline_access` 를 요청합니다(`integrations/chatgpt-plugin/mcp.json` baseScopes). 동의 화면은 요청된 범위를 보여 주고, `pc:use` 는 \'매장 PC 사용(선택)\' 칸을 따로 체크해야 허용됩니다(기본 꺼짐). 실제로 할 수 있는 일은 호출 때마다 사업체 권한으로 판정합니다.',
    '- 결과: 모든 도구는 글(JSON)과 구조화 결과(structuredContent, outputSchema 는 열린 객체)를 함께 돌려줍니다. 목록은 `{ items, count, hasMore }` 로 감쌉니다. 오류는 `{ error: { code, message, nextAction } }` 입니다.',
    '',
  ];
  for (const area of AREAS) {
    const list = rows.filter((r) => r.area === area).sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) continue;
    lines.push(`## ${area}`, '', '| 도구 | 구분 | ChatGPT | 공통 | ChatGPT 표시 | 동의 범위 | 사업체 권한 | 사업체 종류 | 역할 | 설명 |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const r of list) {
      lines.push(`| \`${r.name}\` | ${r.risk} | ${r.inChatGpt ? '포함' : '제외'} | ${r.inCommon ? '포함' : '-'} | ${hintsOf(r.annotations)} | \`${r.scope}\` | ${r.permission ? `\`${r.permission}\`` : '-'} | ${kindsOf(r.permission)} | ${rolesOf(r.permission)} | ${esc(r.description)} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/*
 * ChatGPT 제출 자료(docs/reference/CHATGPT-SUBMISSION-TOOLS.md, 영어 — OpenAI 심사자가 읽는다).
 * 도구별 목적·표시 3종과 근거·동의 범위·사업체 권한·사람 확인·외부 영향. 도구 정의가 바뀌면 다시 만들어야 시험을 통과한다.
 */
const AREA_EN: Record<ToolArea, string> = { 공통: 'Common', 매장: 'Store', 공급자: 'Supplier', 협업체: 'Collaboration group', 'PC 업무 자동화': 'Store PC automation' };

/** 표시 값만으로 설명할 수 없는 도구의 근거 */
const HINT_NOTES: Record<string, string> = {
  complete_consult_request: 'Marks an open in-store staff call as handled; it leaves the waiting list and cannot be reopened, so ChatGPT confirms with the user first. Nothing is deleted; calling it again reports the current state.',
  save_product_guide: 'An empty body removes that language’s guide text, so it is marked destructive.',
  decide_recruitment_application: 'Creates a pending decision only; the same supplier user reviews and runs it in the O4O Retail web app (AI connection → pending confirmations). It expires if not confirmed.',
  update_order_draft: 'Replaces the item list of an unsent draft. Sent orders cannot be changed. Detects concurrent edits with expectedUpdatedAt.',
  apply_recruitment: 'Sends an application (and optional message) to a recruiting supplier inside O4O Retail. It cannot be withdrawn by the tool, so it is marked destructive and ChatGPT confirms with the user first; the supplier decides in the web app.',
};

/** 공통 17개 문서에서만 붙이는 근거(ChatGPT 55개 제출 문서는 그대로 둔다) */
const COMMON_NOTES: Record<string, string> = {
  send_store_message: 'A signed-in consumer sends a question or an item request to a store’s inbox (or continues their own thread). It only adds a message; nothing is bought or paid, and the store answers in O4O Retail.',
  reply_customer_message: 'Sends the store’s answer to a consumer’s question. A sent answer cannot be edited, so it is marked destructive and the AI confirms the text with the user first.',
  save_content_draft: 'Saves or replaces a draft (store/supplier/group content, or a forum post with forumSlug). Drafts are visible only to the author’s business or the author; publishing happens in the web app. Replacing a draft overwrites its text, so it is marked destructive.',
  prepare_trade_document: 'The AI reads the photo of a supplier’s statement and passes the values; the tool saves a draft entry that the user confirms in the web app. Account numbers are not requested or returned.',
};

export function submissionRationale(r: { name: string; permission?: Permission | null; annotations: Record<string, boolean | undefined>; confirm?: 'screen' }, common = false) {
  const a = r.annotations;
  const parts = [
    a.readOnlyHint
      ? 'readOnlyHint=true: returns data only; nothing is stored or changed.'
      : r.permission === null
        ? 'readOnlyHint=false: saves a record in O4O Retail for the signed-in user.'
        : 'readOnlyHint=false: saves a record in the user’s own business.',
    a.readOnlyHint
      ? 'destructiveHint=false: no changes.'
      : a.destructiveHint
        ? 'destructiveHint=true: overwrites existing values that are not restored automatically, so ChatGPT should confirm with the user first.'
        : 'destructiveHint=false: adds a new record (draft, request or entry) and never overwrites or deletes existing data.',
    a.openWorldHint
      ? 'openWorldHint=true: acts on the store’s own Windows PC (outside O4O Retail) through the paired O4O PC agent.'
      : 'openWorldHint=false: only touches data inside O4O Retail; no external system, message, purchase or payment.',
  ];
  if (r.confirm === 'screen') parts.push('Human confirmation: only creates a pending request; it runs after the user confirms in the O4O Retail web app.');
  const note = (common && COMMON_NOTES[r.name]) || HINT_NOTES[r.name];
  if (note) parts.push(note);
  return parts.join(' ');
}

export function renderSubmissionTools(srcDir: string): string {
  // 제출 자료는 ChatGPT 연결에 실제로 등록되는 도구 묶음 기준
  const rows = mcpToolRows(srcDir, 'chatgpt').sort((x, y) => AREAS.indexOf(x.area) - AREAS.indexOf(y.area) || x.name.localeCompare(y.name));
  const kindsOf = (p: Permission | null) => (p ? (permissions[p].kinds as readonly string[]).join(', ') : 'any');
  const rolesOf = (p: Permission | null) => (p ? (permissions[p].roles as readonly string[]).join(', ') : 'any member');
  const yn = (v: boolean | undefined) => (v ? 'true' : 'false');
  const lines = [
    '# O4O Retail — ChatGPT plugin tool justification',
    '',
    '> Generated from code (`apps/api/src/mcp/tools/*`, `ai/tools.ts`, `http/permissions.ts`). Do not edit by hand: run `pnpm --filter @o4o-retail/api docs:reference`. A test fails when this file and the tool definitions differ.',
    '',
    `${rows.length} tools. Read-only ${rows.filter((r) => r.annotations.readOnlyHint).length}, write ${rows.filter((r) => !r.annotations.readOnlyHint).length} (of which ${rows.filter((r) => r.confirm === 'screen').length} only create a request that a person confirms in the web app). No tool deletes data, sends an order to a supplier, publishes content, or makes a payment.`,
    '',
    '- Every call is checked on the server against the OAuth consent scope, the user’s membership and role in the given `orgId`, the business kind, and its subscription state. Data from one business or collaboration group is never returned for another.',
    '- Every result includes `structuredContent`; lists are `{ items, count, hasMore }`. Errors are `{ error: { code, message, nextAction } }`.',
    '- Create tools accept a `requestId`; resending the same request returns the same result instead of creating a duplicate.',
    '- Purchase-order payments between stores and suppliers happen outside O4O Retail; there is no in-app payment.',
    '- This is the tool set registered for ChatGPT connections (identified by the OAuth client’s registered `chatgpt.com` callback). General store-PC execution tools are not part of it and cannot be called from ChatGPT.',
    '- Results sent to ChatGPT carry no user IDs or email addresses. Products that O4O Retail does not carry (tobacco, nicotine, medicines) and products ChatGPT may not handle (for example alcohol, adult, weapons, surveillance and drug-related items) are excluded from search results and refused by write tools.',
    '',
    '| Tool | Area | Purpose | readOnly | destructive | openWorld | Rationale | OAuth scope | Business permission | Business kinds | Roles | Human confirmation |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const r of rows) {
    const a = r.annotations;
    lines.push(
      `| \`${r.name}\` | ${AREA_EN[r.area]} | ${esc(r.description)} | ${yn(a.readOnlyHint)} | ${yn(a.destructiveHint)} | ${yn(a.openWorldHint)} | ${esc(submissionRationale(r))} | \`${r.scope}\` | ${r.permission ? `\`${r.permission}\`` : '-'} | ${kindsOf(r.permission)} | ${rolesOf(r.permission)} | ${r.confirm === 'screen' ? 'yes (web app)' : 'no'} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

/*
 * 공통 17개 도구 설명서(docs/reference/COMMON-MCP-TOOLS.md, 영어). PlayMCP 심사와 ChatGPT 17개 재제출에 같이 쓴다.
 * 공통 묶음은 PlayMCP·ChatGPT 가 같은 정의라 연결 종류 하나(play)로 만든다.
 */
export function renderCommonTools(srcDir: string): string {
  const rows = mcpToolRows(srcDir, 'play', 'common');
  const who = (r: (typeof rows)[number]) =>
    r.permission
      ? `${(permissions[r.permission].kinds as readonly string[]).join(', ')} — ${(permissions[r.permission].roles as readonly string[]).join(', ')}`
      : r.consent === null
        ? 'anyone (no sign-in)'
        : 'any signed-in user';
  const group = (r: (typeof rows)[number]) => (r.consent === null ? 'Public' : r.permission ? 'Business' : r.name === 'workspace' ? 'Business' : 'Consumer');
  const order = ['Public', 'Consumer', 'Business'];
  const sorted = [...rows].sort((x, y) => order.indexOf(group(x)) - order.indexOf(group(y)) || x.name.localeCompare(y.name));
  const yn = (v: boolean | undefined) => (v ? 'true' : 'false');
  const lines = [
    '# O4O Retail (오포오 리테일) — common MCP tools',
    '',
    '> Generated from code (`apps/api/src/mcp/tools/*`, `mcp/common-tools.ts`, `http/permissions.ts`). Do not edit by hand: run `pnpm --filter @o4o-retail/api docs:reference`. A test fails when this file and the tool definitions differ.',
    '',
    `The same ${rows.length} tools are served today to Kakao PlayMCP (\`https://retailtok.co.kr/mcp\`). After the planned switch (\`MCP_TOOLSET=unified\`) every connection — ChatGPT, Claude and other clients, PlayMCP — gets these tools plus 3 store-PC tools (20 in total): same names, descriptions, input and output schemas, annotations, permission checks and business functions. Read-only ${rows.filter((r) => r.annotations.readOnlyHint).length}, write ${rows.filter((r) => !r.annotations.readOnlyHint).length}. No tool deletes data, sends an order to a supplier, publishes content, or makes a payment.`,
    '',
    '- Public tools work without sign-in and return only what a store has published on its O4O homepage. Every other tool needs OAuth sign-in; the server checks the consent scope, the user’s membership and role in the given `orgId`, and the business kind on every call.',
    '- Results: a Markdown text for the user and the same values as JSON in `structuredContent`. Errors are Markdown text with a next step (`isError: true`).',
    '- Create tools accept a `requestId`; resending the same request returns the same result instead of creating a duplicate.',
    '- Results carry no user IDs, email addresses, phone numbers or account numbers. Products the service does not carry are excluded from search results and refused by write tools.',
    '- Photos: the AI reads a barcode, product name or statement from the photo and passes text; the tools do not receive images.',
    '',
    '| Tool | Group | Title | Purpose | readOnly | destructive | idempotent | openWorld | Rationale | OAuth scope | Who can use it |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const r of sorted) {
    const a = r.annotations;
    lines.push(
      `| \`${r.name}\` | ${group(r)} | ${esc(String(a.title ?? ''))} | ${esc(r.description)} | ${yn(a.readOnlyHint)} | ${yn(a.destructiveHint)} | ${yn(a.idempotentHint)} | ${yn(a.openWorldHint)} | ${esc(submissionRationale(r, true))} | \`${r.scope}\` | ${who(r)} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

/*
 * Muse 심사용 공통 MCP 20개 영문 설명서(docs/reference/MUSE-MCP-20-TOOLS.md). 카카오 심사에 연결된 COMMON-MCP-TOOLS.md(위)는 그대로 둔다.
 * - 운영 https://retailtok.co.kr/mcp 의 지금 묶음(공통 17개)과, 코드에서 메모리 안 연결로 만든 목표 묶음(공통 20개 = 17 + PC 3,
 *   MCP_TOOLSET=unified, 운영 미적용)을 나눠 적는다. 20개 목록은 운영 tools/list 응답이 아니다.
 * - 입력·출력 칸 형식·필수·범위는 실제 tools/list(메모리 안 MCP 연결, DB 없음)에서, 영어 뜻·시험 예시는 mcp-reference-en.ts 에서.
 * - 도구 정의·영어 원본이 바뀌면 다시 만들어야 시험(test/reference.test.ts)을 통과한다.
 */
type JsonSchema = { type?: string | string[]; description?: string; enum?: unknown[]; format?: string; pattern?: string; minLength?: number; maxLength?: number; minimum?: number; maximum?: number; minItems?: number; maxItems?: number; default?: unknown; items?: JsonSchema; properties?: Record<string, JsonSchema>; required?: string[]; anyOf?: JsonSchema[] };
export type ListedTool = { name: string; inputSchema: JsonSchema; outputSchema?: JsonSchema; annotations?: Record<string, unknown>; _meta?: { securitySchemes?: { type: string; scopes?: string[] }[] } };

/** 코드에서 메모리 안 MCP 연결로 만든 tools/list(운영 응답 아님). PlayMCP 연결 기준: common = 공통 17개, unified = 공통 20개 */
export async function listedTools(toolset: 'common' | 'unified', service: 'o4o-retail' | 'retailtok' = 'retailtok'): Promise<ListedTool[]> {
  const site = { service, apex: 'example.test', publicOrigin: 'https://example.test', spaces: null, offSpaces: [] };
  const server = buildServer({} as never, { userId: 'u', email: 'u@example.test', name: 'u' } as never, new Set(MCP_SCOPES), 'mcp:reference', site as never, 'https://example.test/.well-known/oauth-protected-resource', 'play', undefined, toolset);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'reference', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const { tools } = await client.listTools();
  await client.close();
  return JSON.parse(JSON.stringify(tools)) as ListedTool[];
}

const typeOf = (s: JsonSchema): string => {
  if (s.anyOf) return s.anyOf.map(typeOf).join(' or ');
  if (s.type === 'array') return `array of ${s.items ? typeOf(s.items) : 'any'}`;
  if (Array.isArray(s.type)) return s.type.join(' or ');
  return s.format ? `${s.type} (${s.format})` : (s.type ?? 'any');
};
const rangeOf = (s: JsonSchema): string => {
  const parts: string[] = [];
  const all = s.anyOf ? [s, ...s.anyOf] : [s];
  for (const x of all) {
    if (x.enum) parts.push(`one of ${x.enum.map((v) => `\`${String(v)}\``).join(', ')}`);
    if (x.minLength !== undefined || x.maxLength !== undefined) parts.push(`length ${x.minLength ?? 0}–${x.maxLength ?? '∞'}`);
    if (x.minimum !== undefined || x.maximum !== undefined) parts.push(`${x.minimum ?? '−∞'}–${x.maximum !== undefined && x.maximum > 1e12 ? '∞' : (x.maximum ?? '∞')}`);
    if (x.minItems !== undefined || x.maxItems !== undefined) parts.push(`${x.minItems ?? 0}–${x.maxItems ?? '∞'} items`);
    if (x.pattern && !x.format) parts.push(`pattern \`${x.pattern}\``);
  }
  if (s.default !== undefined) parts.push(`default \`${JSON.stringify(s.default)}\``);
  return parts.join('; ') || '-';
};

/** 입력 칸을 점 경로로 펼친다(배열 안은 [], 객체는 .) */
function flatten(s: JsonSchema, prefix = '', parentRequired = true): { path: string; schema: JsonSchema; required: boolean }[] {
  const out: { path: string; schema: JsonSchema; required: boolean }[] = [];
  for (const [k, v] of Object.entries(s.properties ?? {})) {
    const path = prefix ? `${prefix}.${k}` : k;
    const required = parentRequired && (s.required ?? []).includes(k);
    out.push({ path, schema: v, required });
    const obj = v.type === 'object' ? v : v.anyOf?.find((x) => x.type === 'object');
    if (obj) out.push(...flatten(obj, path, required));
    if (v.type === 'array' && v.items?.type === 'object') out.push(...flatten(v.items, `${path}[]`, required));
  }
  return out;
}

/** 서버 코드의 숫자 상수(내보내지 않는 한도 값). 없으면 생성 실패 */
const constOf = (srcDir: string, file: string, name: string) => {
  const m = new RegExp(`const ${name} = ([\\d_]+)`).exec(readFileSync(`${srcDir}${file}`, 'utf8'));
  if (!m) throw new Error(`${file}: ${name} 를 찾지 못했습니다`);
  return Number(m[1]!.replaceAll('_', ''));
};

export async function renderMuseTools(srcDir: string): Promise<string> {
  const [now17, target20] = await Promise.all([listedTools('common'), listedTools('unified')]);
  const in17 = new Set(now17.map((t) => t.name));
  const catalog = new Map(mcpToolCatalog('play', 'unified').map((t) => [t.name, t]));
  const groupOf = (name: string) => {
    const c = catalog.get(name)!;
    return c.permission?.startsWith('pc.') ? 'Store PC' : c.consent === null ? 'Public' : c.permission || name === 'workspace' ? 'Business' : 'Consumer';
  };
  const ORDER = ['Public', 'Consumer', 'Business', 'Store PC'];
  const tools = [...target20].sort((x, y) => ORDER.indexOf(groupOf(x.name)) - ORDER.indexOf(groupOf(y.name)) || x.name.localeCompare(y.name));
  const doc = (name: string) => {
    const d = TOOL_DOCS_EN[name];
    if (!d) throw new Error(`mcp-reference-en.ts: ${name} 의 영어 설명이 없습니다`);
    return d;
  };
  const who = (name: string) => {
    const c = catalog.get(name)!;
    if (c.permission) return `${(permissions[c.permission].kinds as readonly string[]).join(', ')} — ${(permissions[c.permission].roles as readonly string[]).join(', ')}`;
    return c.consent === null ? 'anyone (no sign-in)' : 'any signed-in user (own data only)';
  };
  const scopeOf = (t: ListedTool) => {
    const sc = t._meta?.securitySchemes ?? [];
    return sc.some((x) => x.type === 'noauth') ? 'none (public)' : sc.flatMap((x) => x.scopes ?? []).join(', ');
  };
  const kindOf = (name: string) => {
    const c = catalog.get(name)!;
    const a = c.annotations;
    if (a.readOnlyHint) return 'Read-only';
    if (c.confirm === 'screen') return 'Sensitive write — confirmed in the web app';
    if (a.destructiveHint) return 'Sensitive write — overwrites (confirm in chat first)';
    return 'Write — adds a new record';
  };
  /** 심사상 민감도(MCP 표시와 별개). 쓰기 도구는 모두 영어 원본에 근거를 적는다 */
  const review = (name: string) => {
    const r = doc(name).review;
    const ro = Boolean(catalog.get(name)!.annotations.readOnlyHint);
    if (ro && r) throw new Error(`mcp-reference-en.ts: 읽기 도구 ${name} 에 심사 민감도가 있습니다`);
    if (!ro && !r) throw new Error(`mcp-reference-en.ts: 쓰기 도구 ${name} 의 심사 민감도가 없습니다`);
    return r ? `Sensitive — approve each use` : 'Not sensitive (read-only)';
  };
  const yn = (v: unknown) => (v ? 'true' : 'false');
  const reads = target20.filter((t) => t.annotations?.readOnlyHint).length;
  const pcScope = 'pc:use';
  const pcPerm = 'pc.use' as Permission;
  const usedScopes = [...new Set(target20.map(scopeOf))].filter((s) => s !== 'none (public)').sort();
  const mcpRules = LIMIT_RULES.filter((r) => r.name.startsWith('mcp-'));
  const pcActive = constOf(srcDir, 'modules/pc.ts', 'PC_ACTIVE_JOBS_MAX');
  const pcDaily = constOf(srcDir, 'modules/pc.ts', 'PC_JOBS_PER_DAY_MAX');

  const L: string[] = [
    '# retailtok (리테일톡) — common MCP 20 tools (Muse review reference)',
    '',
    '> Generated from code (`apps/api/src/mcp/tools/*`, `mcp/common-tools.ts`, `mcp/tools/pc-common.ts`, `mcp/play.ts`, `http/permissions.ts`, `http/rate-limit.ts`) and the English source `apps/api/src/mcp-reference-en.ts`. Do not edit by hand: run `pnpm --filter @o4o-retail/api docs:reference`. A test fails when this file differs from the code, when a schema field has no English description, or when a test example does not pass the tool’s input validation.',
    '>',
    '> This document is for the Muse review only. The English tool guide linked to the Kakao PlayMCP review, `COMMON-MCP-TOOLS.md`, is a separate file and is not changed.',
    '',
    `MCP endpoint: **${MUSE_ENDPOINT}** (Streamable HTTP, POST).`,
    '',
    '## 1. Live 17 tools and the generated 20-tool target',
    '',
    `> **Important:** the 20-tool list in this document is **generated in memory from the code** with \`MCP_TOOLSET=unified\`. It is **not** a capture of the live \`tools/list\` of ${MUSE_ENDPOINT}. Today that endpoint serves the ${now17.length} tools of the common set; the 20-tool set appears there only after the switch is approved and deployed.`,
    '',
    '| Set | Tools | Source of this list | Status |',
    '| --- | --- | --- | --- |',
    `| Common 17 (live) | ${now17.length} | Same definitions as the live ${MUSE_ENDPOINT} (also submitted to Kakao PlayMCP) | In production; unchanged by this document |`,
    `| Common 20 (target) | ${target20.length} = ${now17.length} + ${target20.length - now17.length} store-PC tools | Generated in memory from code (\`MCP_TOOLSET=unified\`), not from the live endpoint | **Not enabled in production**; switching needs a separate approval |`,
    '',
    `Within the 20-tool set: read-only ${reads}, write ${target20.length - reads}. The ${now17.length} shared tools have identical definitions in both sets (a test compares both generated \`tools/list\` responses). No tool deletes data, sends an order to a supplier, publishes content, makes a purchase or payment, or sends SMS/e-mail.`,
    '',
    '“MCP annotations” are the hints the server declares (`readOnlyHint`, `destructiveHint`, …). “Review sensitivity” is our recommendation for Muse’s own approval policy and is stricter: every write tool is marked sensitive, including tools whose annotation says non-destructive (see section 3).',
    '',
    '| Tool | Group | Title | Common 17 (live) | Common 20 (target) | MCP annotation kind | readOnly | destructive | idempotent | openWorld | Review sensitivity | OAuth scope | Who can use it |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...tools.map((t) => {
      const a = t.annotations ?? {};
      return `| \`${t.name}\` | ${groupOf(t.name)} | ${esc(doc(t.name).title)} | ${in17.has(t.name) ? 'yes' : '—'} | yes | ${kindOf(t.name)} | ${yn(a.readOnlyHint)} | ${yn(a.destructiveHint)} | ${yn(a.idempotentHint)} | ${yn(a.openWorldHint)} | ${review(t.name)} | \`${scopeOf(t)}\` | ${who(t.name)} |`;
    }),
    '',
    '## 2. Authentication, consent and permissions',
    '',
    '- **Public tools** (`find_stores`, `get_store_homepage`, `search_public_products`) need no sign-in (`securitySchemes: noauth`) and return only what a store published on its O4O homepage.',
    '- **All other tools** need OAuth 2.1 sign-in (authorization code flow; `securitySchemes: oauth2` with the scope listed per tool). The user signs in to retailtok itself; the AI never receives the password.',
    `- **Token for a general client such as Muse:** an OAuth access token (JWT) issued for the resource \`${MUSE_ENDPOINT}\` (request it with \`resource=${MUSE_ENDPOINT}\`; the token audience must be that resource). Protected-resource metadata: \`${new URL(MUSE_ENDPOINT).origin}/.well-known/oauth-protected-resource/mcp\`.`,
    '- **Kakao tokens are different:** the opaque (non-JWT) tokens issued to Kakao PlayMCP are accepted only for clients registered with the PlayMCP callback. A general client cannot use them and must use its own JWT as above; an invalid, expired or revoked token returns HTTP 401 with `WWW-Authenticate`.',
    `- **Origin:** a request that carries an \`Origin\` header other than \`${new URL(MUSE_ENDPOINT).origin}\` is rejected with HTTP 403. Server-to-server calls without an \`Origin\` header are not affected.`,
    '- On **every call** the server checks: the consent scope of the connection, the user’s membership and role in the given `orgId`, the business kind, and the store’s service period. Data of one business is never returned for another; another business’s ID returns `FORBIDDEN` or `NOT_FOUND`.',
    '- **Consent refused**: if the user declines the consent screen, no token is issued and no tool is connected. Disconnecting later in the web app (or removing a membership, or suspending a business) takes effect on the next call.',
    '',
    '| OAuth scope | Meaning | Used by (common 20) |',
    '| --- | --- | --- |',
    ...usedScopes.map((sc) => `| \`${sc}\` | ${esc(SCOPE_EN[sc] ?? '')} | ${target20.filter((t) => scopeOf(t) === sc).map((t) => `\`${t.name}\``).join(', ')} |`),
    '',
    `### Store PC: optional \`${pcScope}\` scope and \`${pcPerm}\` business permission`,
    '',
    `- \`${pcScope}\` is **optional**. The consent screen shows a separate “Store PC use (optional)” box that is **off by default**. If the user leaves it off, the connection is made without \`${pcScope}\`: the three PC tools return \`SCOPE_REQUIRED\` and every other tool works normally. The user can allow it later by reconnecting.`,
    `- \`${pcPerm}\` is the business permission checked on each PC call: business kinds ${(permissions[pcPerm].kinds as readonly string[]).join(', ')}; roles ${(permissions[pcPerm].roles as readonly string[]).join(', ')}.`,
    `- A PC call therefore needs all of: the \`${pcScope}\` consent, the \`${pcPerm}\` permission in that business, and a **designated store PC** paired from the web “Store PC” screen with the O4O PC agent. Without a paired PC, \`request_pc_task\` returns \`PC_NOT_DESIGNATED\`.`,
    `- The AI can request only these fixed tasks: ${AI_PC_TASKS.map((k) => `\`${k}\``).join(', ')}. There is no command, path, script or program-launch execution, and no login, password, payment or final confirmation.`,
    '',
    '## 3. User confirmation, sensitive writes and side effects',
    '',
    '| Kind | Tools | What happens |',
    '| --- | --- | --- |',
    `| Read-only | ${tools.filter((t) => kindOf(t.name) === 'Read-only').map((t) => `\`${t.name}\``).join(', ')} | Returns data only. |`,
    `| Write — adds a new record | ${tools.filter((t) => kindOf(t.name).startsWith('Write')).map((t) => `\`${t.name}\``).join(', ')} | Adds a draft, request, listing or message inside O4O Retail; never overwrites or deletes. |`,
    `| Sensitive write — overwrites | ${tools.filter((t) => kindOf(t.name).includes('overwrites')).map((t) => `\`${t.name}\``).join(', ')} | \`destructiveHint: true\`: the AI confirms with the user in the chat before calling. |`,
    `| Sensitive write — confirmed in the web app | ${tools.filter((t) => kindOf(t.name).includes('web app')).map((t) => `\`${t.name}\``).join(', ')} | Only creates a request. State-changing PC tasks wait as \`waiting_for_user\` until the user confirms them in the O4O Retail web app. |`,
    '',
    '### Review sensitivity (recommended Muse approval policy)',
    '',
    `Following the Muse platform documentation (${MUSE_DOCS} §§3, 5), we recommend that Muse treats **every write tool as a sensitive action and asks the user to approve each use**. This is independent of the MCP annotations above: for example \`send_store_message\` is annotated non-destructive (it only adds a message) but it **delivers the message to the store, a recipient other than the user**, so it is listed as sensitive.`,
    '',
    '| Tool | MCP annotation kind | Review sensitivity | Why |',
    '| --- | --- | --- | --- |',
    ...tools.filter((t) => !t.annotations?.readOnlyHint).map((t) => `| \`${t.name}\` | ${kindOf(t.name)} | ${review(t.name)} | ${esc(doc(t.name).review!)} |`),
    '',
    '**Two different confirmations for `request_pc_task`.** (1) Muse asks the user to approve **each call** before the request is sent to retailtok. (2) For state-changing PC tasks (`web.open`, `window.focus`, `window.input`, `window.invoke`, and procedures containing them) retailtok additionally keeps the task as `waiting_for_user` until the user confirms it **in the retailtok web app**. One does not replace the other: Muse approval only creates the request; nothing changes on the PC until the web confirmation.',
    '',
    '- Every successful write is recorded in the audit log (`mcp.write`, with the connection).',
    '- Results carry no user IDs, e-mail addresses, phone numbers or account numbers. Customer names and contacts are not returned to stores. PC Excel results mask phone, e-mail, resident-registration and card numbers.',
    '- Photos: the AI reads a barcode, product name or invoice from the user’s photo and passes text; tools do not receive images.',
    '',
    '## 4. Errors and limits',
    '',
    '- Results: a Markdown text for the user plus the same values as JSON in `structuredContent`. Lists are `{ items, count, hasMore }`.',
    '- Errors: `isError: true`, Markdown text and `structuredContent.error = { code, message, nextAction }`.',
    '',
    '| Code | Meaning |',
    '| --- | --- |',
    ...ERROR_EN.map(([c, m]) => `| \`${c}\` | ${esc(m)} |`),
    '',
    '| Limit | Value |',
    '| --- | --- |',
    `| Response size | ${PLAY_RESULT_MAX_CHARS.toLocaleString('en-US')} characters per result (Kakao limit 24,000); larger results return \`RESULT_TOO_LARGE\` |`,
    '| Duplicate protection | Create tools accept `requestId`; the same request within 24 hours returns the first result |',
    ...mcpRules.map((r) => `| Rate limit \`${r.name}\` | ${r.max} requests per ${r.windowSeconds} s (${r.by === 'subject' ? 'per user/connection/token' : r.by === 'instance' ? 'per server instance' : 'per IP'}) |`),
    `| Store PC queue | ${pcActive} waiting tasks per store (\`PC_QUEUE_FULL\`) |`,
    `| Store PC daily | ${pcDaily} tasks per store per day (\`PC_DAILY_LIMIT\`) |`,
    `| PC results to the AI | ${AI_FILES_MAX} newest spreadsheet files; ${AI_ROWS_MAX} rows per Excel read |`,
    '',
    '## 5. Review readiness (connection, test accounts, designated PC)',
    '',
    '| Item | Status | Detail |',
    '| --- | --- | --- |',
    ...READINESS_EN.map(([a, b, c]) => `| ${esc(a)} | ${esc(b)} | ${esc(c)} |`),
    '',
    '## 6. Tool reference',
    '',
  ];

  for (const t of tools) {
    const d = doc(t.name);
    const c = catalog.get(t.name)!;
    const a = t.annotations ?? {};
    const purpose = d.purpose ?? c.description;
    L.push(
      `### \`${t.name}\` — ${d.title}`,
      '',
      esc(purpose),
      '',
      `- Sets: common 17 ${in17.has(t.name) ? 'yes' : 'no (added in the 20-tool set)'}; common 20 yes.`,
      `- MCP annotation kind: ${kindOf(t.name)} (readOnly ${yn(a.readOnlyHint)}, destructive ${yn(a.destructiveHint)}, idempotent ${yn(a.idempotentHint)}, openWorld ${yn(a.openWorldHint)}).`,
      `- Review sensitivity: ${review(t.name)}.`,
      `- Sign-in and scope: \`${scopeOf(t)}\`. Business permission: ${c.permission ? `\`${c.permission}\`` : '—'}. Who: ${who(t.name)}.`,
      `- User confirmation: ${esc(d.confirmation)}`,
      `- Side effects: ${esc(d.sideEffects)}`,
      '',
    );
    const fields = flatten(t.inputSchema);
    if (fields.length) {
      L.push('| Input | Type | Required | Limits | Description |', '| --- | --- | --- | --- | --- |');
      for (const f of fields) {
        const en = d.input[f.path] ?? COMMON_INPUT_EN[f.path];
        if (!en) throw new Error(`mcp-reference-en.ts: ${t.name}.${f.path} 입력 칸의 영어 설명이 없습니다`);
        L.push(`| \`${f.path}\` | ${typeOf(f.schema)} | ${f.required ? 'yes' : 'no'} | ${esc(rangeOf(f.schema))} | ${esc(en)} |`);
      }
    } else {
      L.push('Input: none.');
    }
    for (const k of Object.keys(d.input)) {
      if (!fields.some((f) => f.path === k)) throw new Error(`mcp-reference-en.ts: ${t.name}.${k} 는 지금 입력 칸이 아닙니다`);
    }
    L.push('', '| Output (`structuredContent`) | Description |', '| --- | --- |');
    const outKeys = Object.keys(t.outputSchema?.properties ?? {});
    for (const k of outKeys) {
      const en = d.output[k] ?? (COMMON_OUTPUT_EN as Record<string, string>)[k];
      if (!en) throw new Error(`mcp-reference-en.ts: ${t.name} 출력 ${k} 의 영어 설명이 없습니다`);
      L.push(`| \`${k}\` | ${esc(en)} |`);
    }
    for (const k of Object.keys(d.output)) {
      if (!outKeys.includes(k)) throw new Error(`mcp-reference-en.ts: ${t.name} 출력 ${k} 는 지금 출력 칸이 아닙니다`);
    }
    L.push(
      '',
      `Test example — user: “${d.example.prompt}”`,
      '',
      '```json',
      JSON.stringify({ name: t.name, arguments: d.example.input }),
      '```',
      '',
      `Expected: ${d.example.expect}`,
      '',
    );
    if (d.errors?.length) L.push(`Tool-specific errors: ${d.errors.map((e) => `\`${e}\``).join(', ')}.`, '');
  }
  return brandFor('retailtok')(L.join('\n'));
}
