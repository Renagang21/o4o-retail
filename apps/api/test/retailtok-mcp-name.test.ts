import { describe, expect, it } from 'vitest';
import { toolListOf } from './mcp-list.js';

/** retailtok(PlayMCP 등록)은 서비스 이름만 retailtok 으로 보이고, 도구 이름·입력·출력 구조는 o4o-retail 과 같다 */
describe('retailtok MCP 서비스 이름', () => {
  it('도구 계약은 같고 설명·안내·서버 이름만 retailtok', async () => {
    const o4o = await toolListOf('play', 'common', 'o4o-retail');
    const rt = await toolListOf('play', 'common', 'retailtok');
    expect(o4o.serverName).toBe('o4o-retail');
    expect(rt.serverName).toBe('retailtok');
    expect(rt.tools.map((t) => t.name)).toEqual(o4o.tools.map((t) => t.name));
    expect(rt.tools).toHaveLength(17);
    const shape = (t: Record<string, unknown>) => JSON.stringify({ i: t.inputSchema, o: t.outputSchema, m: t._meta });
    expect(rt.tools.map(shape)).toEqual(o4o.tools.map(shape));
    const text = JSON.stringify({ i: rt.instructions, d: rt.tools.map((t) => [t.title, t.description, (t.annotations as { title?: string } | undefined)?.title]) });
    expect(text).not.toMatch(/O4O Retail|오포오|O4O 운영자|O4O 발주/);
    expect(text).toContain('retailtok(리테일톡)');
    expect(rt.instructions).toContain('retailtok 업무 도구');
    // o4o-retail 쪽 글은 그대로
    expect(JSON.stringify(o4o)).toContain('O4O Retail(오포오 리테일)');
  });
});
