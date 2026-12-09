// 외부 AI(MCP) 도구 목록 문서(docs/reference/MCP-TOOLS.md). 손으로 고치지 않고 `pnpm --filter @o4o-retail/api docs:reference` 로 다시 만든다.
// 시험(test/reference.test.ts)이 문서와 코드가 같은지 확인한다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { permissions, type Permission } from './http/permissions.js';
import { mcpToolCatalog } from './mcp.js';

export type ToolArea = '공통' | '매장' | '공급자' | '협업체' | 'PC 업무 자동화';
export type ToolRisk = '읽기 전용' | '작성·수정' | '위험(사람 확인 후 실행)';

/** 도구마다 필요한 동의 범위(OAuth scope). mcp.ts 의 run('범위', ...) 를 읽는다 */
function scopesFromSource(srcDir: string): Map<string, string> {
  const s = readFileSync(join(srcDir, 'mcp.ts'), 'utf8');
  const out = new Map<string, string>();
  const re = /registerTool\(\s*'([a-z_]+)'/g;
  const ms = [...s.matchAll(re)];
  ms.forEach((m, i) => {
    const body = s.slice(m.index, ms[i + 1]?.index ?? s.length);
    const scope = /run\(\s*'([a-z:]+)'/.exec(body)?.[1];
    if (scope) out.set(m[1]!, scope);
  });
  return out;
}

export function areaOf(permission: Permission | null): ToolArea {
  if (!permission) return '공통';
  if (permission.startsWith('pc.')) return 'PC 업무 자동화';
  const kinds = permissions[permission].kinds as readonly string[];
  if (kinds.length > 1) return '공통';
  return kinds[0] === 'store' ? '매장' : kinds[0] === 'supplier' ? '공급자' : '협업체';
}

/** 읽기 전용 · 작성·수정(바로 저장) · 위험(요청만 만들고 사람이 화면에서 확인해야 실행). 삭제 도구는 두지 않는다 */
export function riskOf(a: Record<string, boolean | undefined>, description: string): ToolRisk {
  if (a.readOnlyHint) return '읽기 전용';
  if (/확인해야 (실행|시작)|확인 대기/.test(description)) return '위험(사람 확인 후 실행)';
  return '작성·수정';
}

/** ChatGPT 에 알리는 표시(annotations) 요약 */
const hintsOf = (a: Record<string, boolean | undefined>) =>
  [a.readOnlyHint ? '읽기' : '쓰기', a.destructiveHint ? '덮어쓰기·되돌리기 어려움' : null, a.openWorldHint ? '외부 영향' : null].filter(Boolean).join(' · ');

export function mcpToolRows(srcDir: string) {
  const scopes = scopesFromSource(srcDir);
  return mcpToolCatalog().map((t) => ({
    ...t,
    scope: t.bizScope ?? scopes.get(t.name) ?? '',
    area: areaOf(t.permission),
    risk: riskOf(t.annotations, t.description),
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
    '> 코드(`apps/api/src/mcp.ts`, `ai/tools.ts`, `http/permissions.ts`)에서 만든 문서입니다. 손으로 고치지 말고 `pnpm --filter @o4o-retail/api docs:reference` 로 다시 만드세요.',
    '> 모든 사용자에게 같은 도구 목록이 보이고, 실제 사용 가능 여부는 호출 때마다 서버가 사업체 종류·역할·구독·동의 범위로 확인합니다. 협업체가 늘어도 이 목록은 바뀌지 않습니다.',
    '',
    `도구 ${rows.length}개 — 읽기 전용 ${count((r) => r.risk === '읽기 전용')} · 작성·수정 ${count((r) => r.risk === '작성·수정')} · 위험(사람 확인 후 실행) ${count((r) => r.risk.startsWith('위험'))}. 삭제 도구는 없습니다.`,
    '',
    '| 업무 영역 | 도구 수 |',
    '| --- | --- |',
    ...AREAS.map((a) => `| ${a} | ${count((r) => r.area === a)} |`),
    '',
    '- 업무 영역: 도구가 요구하는 사업체 권한의 사업체 종류로 나눕니다(여러 종류가 쓰면 공통).',
    '- 위험(사람 확인 후 실행): 도구는 요청만 만들고, 사용자가 웹 화면에서 확인해야 실행됩니다.',
    '- ChatGPT 표시: 도구 표시(readOnlyHint·destructiveHint·openWorldHint). 기존 값을 고치거나 덮어쓰는 도구, PC 에서 프로그램을 실행하는 도구는 되돌리기 어려움(destructiveHint)으로 알려 ChatGPT 가 실행 전에 사용자 확인을 받게 합니다.',
    '- 동의 범위: OAuth 동의 화면에서 허락한 범위. `retail:read`·`retail:write` 는 기본, 나머지는 따로 고릅니다.',
    '',
  ];
  for (const area of AREAS) {
    const list = rows.filter((r) => r.area === area).sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) continue;
    lines.push(`## ${area}`, '', '| 도구 | 구분 | ChatGPT 표시 | 동의 범위 | 사업체 권한 | 사업체 종류 | 역할 | 설명 |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const r of list) {
      lines.push(`| \`${r.name}\` | ${r.risk} | ${hintsOf(r.annotations)} | \`${r.scope}\` | ${r.permission ? `\`${r.permission}\`` : '-'} | ${kindsOf(r.permission)} | ${rolesOf(r.permission)} | ${esc(r.description)} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
