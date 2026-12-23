// 외부 AI(MCP) 도구 목록 문서(docs/reference/MCP-TOOLS.md). 손으로 고치지 않고 `pnpm --filter @o4o-retail/api docs:reference` 로 다시 만든다.
// 시험(test/reference.test.ts)이 문서와 코드가 같은지 확인한다.
import { permissions, type Permission } from './http/permissions.js';
import type { AiChannel } from '@o4o-retail/shared';
import { mcpToolCatalog, type McpToolset } from './mcp.js';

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
