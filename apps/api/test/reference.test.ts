import { adminWorks } from '@o4o-retail/shared';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectRoutes, renderApiReference, renderErd } from '../src/reference.js';
import { z } from 'zod';
import { listedTools, mcpToolRows, renderCommonTools, renderMcpTools, renderMuseTools, renderSubmissionTools } from '../src/mcp-reference.js';
import { MUSE_ENDPOINT, TOOL_DOCS_EN } from '../src/mcp-reference-en.js';
import { accountToolsFor, mcpToolCatalog, mcpToolsFor } from '../src/mcp.js';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const doc = (n: string) => readFileSync(fileURLToPath(new URL(`../../../docs/reference/${n}`, import.meta.url)), 'utf8');

describe('코드에서 만든 참고 문서', () => {
  it('API 목록·ERD 가 코드와 같다(다르면 pnpm --filter @o4o-retail/api docs:reference)', async () => {
    expect(doc('API-ROUTES.md')).toBe(renderApiReference(src));
    expect(doc('ERD.md')).toBe(renderErd());
    expect(doc('MCP-TOOLS.md')).toBe(renderMcpTools(src));
    expect(doc('CHATGPT-SUBMISSION-TOOLS.md')).toBe(renderSubmissionTools(src));
    expect(doc('COMMON-MCP-TOOLS.md')).toBe(renderCommonTools(src));
    expect(doc('MUSE-MCP-20-TOOLS.md')).toBe(await renderMuseTools(src));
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
    const loose = collectRoutes(src).filter(
      (r) => (r.path.startsWith('/api/org/') || r.path.startsWith('/api/admin/')) && !r.access.startsWith('사업체 권한') && !r.access.startsWith('관리 업무'),
    );
    expect(loose.map((r) => `${r.method} ${r.path}`)).toEqual([]);
  });

  it('관리 주소는 모두 관리 업무 등록부의 key 로 판정한다(fail closed)', () => {
    const routes = collectRoutes(src).filter((r) => r.path.startsWith('/api/admin/'));
    expect(routes.length).toBeGreaterThan(70);
    for (const r of routes) {
      const key = /관리 업무 `([\w.]+)`/.exec(r.access)?.[1];
      // 처리 코드에서 key 를 고르는 경로(사업체 결정)는 등록부 key 만 쓰는지 따로 본다
      if (!key) {
        expect(r.access, `${r.method} ${r.path}`).toBe('관리 업무(처리 코드에서 고름)');
        continue;
      }
      expect(Object.keys(adminWorks), `${r.method} ${r.path}`).toContain(key);
    }
  });

  it('Muse 심사용 20개 영문 설명서: 영어 원본이 20개와 같고, 시험 예시가 실제 입력 규칙을 통과하고, 17개는 두 묶음에서 정의가 같다', async () => {
    const names = mcpToolCatalog('play', 'unified').map((t) => t.name).sort();
    expect(Object.keys(TOOL_DOCS_EN).sort()).toEqual(names);
    // 등록과 같은 입력 모양(orgId·requestId·사업체 없이 쓰는 칸 포함)으로 예시를 엄격 검사한다(모르는 칸도 실패)
    const orgId = z.uuid();
    const requestId = z.uuid().optional();
    const shapes: Record<string, z.ZodRawShape> = { workspace: {} };
    for (const t of mcpToolsFor('play', 'unified')) {
      const personal = t.personal;
      shapes[t.name] = personal ? { orgId: orgId.optional(), ...t.input, ...personal.input, ...(t.replay ? { requestId } : {}) } : { orgId, ...t.input, ...(t.replay ? { requestId } : {}) };
    }
    for (const t of accountToolsFor('unified')) shapes[t.name] = t.input as z.ZodRawShape;
    for (const name of names) {
      const r = z.object(shapes[name]!).strict().safeParse(TOOL_DOCS_EN[name]!.example.input);
      expect(r.success, `${name}: ${r.error?.message}`).toBe(true);
    }
    const [now17, target20] = await Promise.all([listedTools('common'), listedTools('unified')]);
    expect(now17).toHaveLength(17);
    expect(target20).toHaveLength(20);
    const byName = new Map(target20.map((t) => [t.name, t]));
    for (const t of now17) expect(byName.get(t.name), t.name).toEqual(t);
    expect(target20.filter((t) => !now17.some((x) => x.name === t.name)).map((t) => t.name).sort()).toEqual(['get_pc_connection', 'get_pc_task', 'request_pc_task']);
  });

  it('Muse 문서는 카카오 심사 문서와 따로다: 기존 문서는 17개 그대로, Muse 문서는 운영 17·생성 20·토큰·민감도를 구분한다', async () => {
    const kakao = doc('COMMON-MCP-TOOLS.md');
    // 카카오 심사에 연결된 기존 설명서: 17개만, Muse·PC 도구 없음
    expect(kakao).not.toMatch(/Muse|request_pc_task|MUSE-MCP-20/);
    expect((kakao.match(/^\| `[a-z_]+` \|/gm) ?? []).length).toBe(17);
    const muse = doc('MUSE-MCP-20-TOOLS.md');
    expect(MUSE_ENDPOINT).toBe('https://retailtok.co.kr/mcp');
    for (const text of [
      `MCP endpoint: **${MUSE_ENDPOINT}**`,
      'generated in memory from the code',
      `resource=${MUSE_ENDPOINT}`,
      'opaque (non-JWT) tokens issued to Kakao PlayMCP',
      'rejected with HTTP 403',
      'Not verified',
      'separate from the existing Kakao PlayMCP review accounts',
      'Two different confirmations for `request_pc_task`',
    ]) expect(muse, text).toContain(text);
    // 쓰기 도구는 모두 심사상 민감(매번 승인). send_store_message 는 표시가 비파괴여도 민감
    const writes = mcpToolCatalog('play', 'unified').filter((t) => !t.annotations.readOnlyHint);
    expect(writes.map((t) => t.name)).toContain('send_store_message');
    expect(mcpToolCatalog('play', 'unified').find((t) => t.name === 'send_store_message')!.annotations.destructiveHint).toBe(false);
    for (const t of writes) expect(muse, t.name).toMatch(new RegExp(`### \`${t.name}\`[\\s\\S]*?- Review sensitivity: Sensitive — approve each use\\.`));
    // 서비스 이름은 retailtok(도구 이름은 그대로)
    expect(muse).not.toContain('O4O Retail(오포오 리테일)');
  });
});
