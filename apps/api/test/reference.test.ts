import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectRoutes, renderApiReference, renderErd } from '../src/reference.js';
import { mcpToolRows, renderMcpTools, renderSubmissionTools } from '../src/mcp-reference.js';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const doc = (n: string) => readFileSync(fileURLToPath(new URL(`../../../docs/reference/${n}`, import.meta.url)), 'utf8');

describe('코드에서 만든 참고 문서', () => {
  it('API 목록·ERD 가 코드와 같다(다르면 pnpm --filter @o4o-retail/api docs:reference)', () => {
    expect(doc('API-ROUTES.md')).toBe(renderApiReference(src));
    expect(doc('ERD.md')).toBe(renderErd());
    expect(doc('MCP-TOOLS.md')).toBe(renderMcpTools(src));
    expect(doc('CHATGPT-SUBMISSION-TOOLS.md')).toBe(renderSubmissionTools(src));
  });

  it('외부 AI 도구는 모두 읽기·삭제·외부 영향 표시를 명시하고, 동의 범위·권한이 정해져 있다(ChatGPT 심사 조건)', () => {
    const rows = mcpToolRows(src);
    expect(rows.length).toBeGreaterThan(40);
    for (const r of rows) {
      for (const hint of ['readOnlyHint', 'destructiveHint', 'openWorldHint']) {
        expect(typeof r.annotations[hint], `${r.name}.${hint}`).toBe('boolean');
      }
      expect(r.scope, r.name).toMatch(/^(retail|ledger|content|pc):(read|write|use)$/);
      if (r.name !== 'workspace') expect(r.permission, r.name).toBeTruthy();
      // 읽기 도구가 쓰기 범위를 요구하거나, 쓰기 도구가 읽기 범위만 요구하지 않는다
      if (r.annotations.readOnlyHint) expect(r.scope, r.name).not.toMatch(/:write$/);
      else expect(r.scope, r.name).not.toMatch(/:read$/);
      // 도구 설명에 특정 협업체 이름이 없다(협업체가 늘어도 도구 계약 불변)
      expect(r.description).not.toMatch(/O4O 약국|약사회/);
    }
  });

  it('사업체·운영자 주소는 모두 권한 확인을 거친다', () => {
    const loose = collectRoutes(src).filter((r) => (r.path.startsWith('/api/org/') || r.path.startsWith('/api/admin/')) && !r.access.startsWith('사업체 권한') && r.access !== '플랫폼 운영자');
    expect(loose.map((r) => `${r.method} ${r.path}`)).toEqual([]);
  });
});
