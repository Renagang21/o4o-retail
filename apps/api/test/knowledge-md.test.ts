import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { guideOf, parseMd, readGuideDir, renderKnowledge } from '../src/ai/knowledge-md.js';
import { errorRecovery, guideLookup, internalAiRules, internalGuides, statusNext, workGuides } from '../src/ai/knowledge.js';
import { guideTools, guideErrors } from '../src/ai/knowledge.generated.js';
import { defaultNext, encodeToolResult, instructionsFor, mcpToolsFor, withResultGuide } from '../src/mcp.js';
import { accountTools } from '../src/mcp/tools/account.js';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const guideDir = at('../src/ai/guides/');
const docs = readGuideDir(guideDir);

/** AI 가 실제로 받는 업무 지식 전체. 원본을 고쳐 이 값이 바뀌면 기준 파일을 다시 만들고 PR 에 차이를 적는다 */
const delivered = () => ({
  workGuides,
  internalGuides,
  errorRecovery,
  defaultNext: Object.fromEntries([400, 403, 404, 409, 429, 500].map((s) => [s, defaultNext(s)])),
  instructions: { chatgpt: instructionsFor('chatgpt'), general: instructionsFor('general') },
  internalAiRules,
});

/** src 안에서 문자열로 쓰이는 오류 코드(업무 지식 원본·생성 파일 제외) */
function knownCodes() {
  const codes = new Set(Object.keys(errorRecovery));
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.ts') && !e.name.startsWith('knowledge')) for (const m of readFileSync(p, 'utf8').matchAll(/'([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)'/g)) codes.add(m[1]!);
    }
  };
  walk(at('../src/'));
  return codes;
}

describe('업무 지식 Markdown 원본', () => {
  it('생성 파일이 원본과 같다(다르면 pnpm --filter @o4o-retail/api knowledge:gen)', () => {
    expect(readFileSync(at('../src/ai/knowledge.generated.ts'), 'utf8')).toBe(renderKnowledge(docs));
  });

  it('AI 가 받는 업무 지식이 기준과 같다(원본을 고쳤으면 UPDATE_KNOWLEDGE_BASELINE=1 로 기준을 다시 만들고 차이를 PR 에 적는다)', () => {
    const file = at('fixtures/knowledge.baseline.json');
    const now = `${JSON.stringify(delivered(), null, 2)}\n`;
    if (process.env.UPDATE_KNOWLEDGE_BASELINE === '1') writeFileSync(file, now);
    expect(now).toBe(readFileSync(file, 'utf8'));
  });

  it('업무 파일의 도구는 실제 외부 AI 도구이고, 글에 쓴 도구 이름·오류 코드도 실제로 있다', () => {
    const tools = new Set(mcpToolsFor('general').map((t) => t.name).concat('workspace', ...accountTools.map((t) => t.name)));
    for (const [topic, list] of Object.entries(guideTools)) for (const t of list) expect(tools.has(t), `${topic}: ${t}`).toBe(true);
    // 도구가 아닌 snake_case 낱말(상태 값)
    const notTools = new Set(['needs_review', 'stock_request']);
    const codes = knownCodes();
    for (const d of docs) {
      const text = [...d.sections.values()].flat().join('\n');
      for (const [w] of text.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)) expect(tools.has(w) || notTools.has(w), `${d.file}: 없는 도구 ${w}`).toBe(true);
      for (const [w] of text.matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)) expect(codes.has(w), `${d.file}: 없는 오류 코드 ${w}`).toBe(true);
    }
    for (const [topic, map] of Object.entries(guideErrors)) for (const c of Object.keys(map)) expect(codes.has(c), `${topic}: ${c}`).toBe(true);
  });

  it('ChatGPT 와 다른 AI 의 구분: ChatGPT 안내에는 ChatGPT 에 없는 도구가 없고, 내장 AI 전용 업무는 외부 AI 안내에 없다', () => {
    const chatgpt = new Set(mcpToolsFor('chatgpt').map((t) => t.name));
    const onlyOthers = mcpToolsFor('general').filter((t) => !chatgpt.has(t.name)).map((t) => t.name);
    expect(onlyOthers.length).toBeGreaterThan(0);
    for (const n of onlyOthers) expect(instructionsFor('chatgpt')).not.toContain(n);
    for (const n of onlyOthers) expect(instructionsFor('general')).toContain(n);
    for (const k of Object.keys(internalGuides)) expect(Object.keys(workGuides)).not.toContain(k);
    expect(Object.keys(internalGuides)).toEqual(['funding']);
  });

  it('형식에 맞지 않는 원본은 생성을 멈춘다', () => {
    const ok = '---\ntopic: demo\norder: 1\n---\n\n# 시험\n\n## 진행 순서\n\n1. 하나\n\n## 주의\n\n- 둘\n';
    expect(guideOf(parseMd('demo.md', ok)).guide).toEqual({ title: '시험', steps: ['하나'], cautions: ['둘'] });
    const bad = [
      ok.replace('## 주의', '## 모르는 칸'),
      ok.replace('- 둘', ''),
      ok.replace('1. 하나', '하나'),
      ok.replace('## 진행 순서\n\n1. 하나\n\n', ''),
      ok.replace('topic: demo', 'topic: Demo'),
      ok.replace('# 시험\n', ''),
      ok.replace('order: 1\n', ''),
      `${ok}\n## 주의\n\n- 셋\n`,
    ];
    for (const b of bad) expect(() => guideOf(parseMd('demo.md', b))).toThrow();
    // 원본에만 두는 칸(대표 요청)은 AI 에 보내지 않는다
    const withReq = ok.replace('## 주의', '## 대표 요청\n\n- 오늘 할 일 알려줘\n\n## 주의');
    expect(guideOf(parseMd('demo.md', withReq)).guide).not.toHaveProperty('requests');
  });
});

describe('업무 지식 전달 시점', () => {
  const md = `---\ntopic: demo\norder: 1\ntools: demo_write, demo_list\n---\n\n# 시험 업무\n\n## 진행 순서\n\n1. 하나\n\n## 주의\n\n- 둘\n\n## 사용자 확인\n\n- 수량이 맞는지\n\n## 다음 업무\n\n- 화면에서 보내기\n\n## 오류 대응\n\n- OUT_OF_STOCK: 재고가 모자란 줄을 사용자에게 보여 주고 수량을 줄일지 묻습니다.\n`;
  const g = guideOf(parseMd('demo.md', md));
  const other = guideOf(parseMd('other.md', md.replace('topic: demo', 'topic: other').replace('order: 1', 'order: 2').replace('tools: demo_write, demo_list', 'tools: other_tool').replace('재고가 모자란', '다른 업무')));
  const lookup = guideLookup({ demo: g.guide, other: other.guide }, { demo: g.tools, other: other.tools }, { demo: g.errors, other: other.errors });

  it('결과에는 그 업무의 확인·다음 업무 칸만 붙고(순서·주의는 붙지 않음), 업무 없는 도구는 그대로다', () => {
    expect(lookup.resultGuideFor('demo_write')).toEqual({ topic: 'demo', confirm: ['수량이 맞는지'], next: ['화면에서 보내기'] });
    expect(lookup.resultGuideFor('unknown_tool')).toBeUndefined();
    const obj = withResultGuide('demo_write', encodeToolResult({ id: 'x' }), lookup.resultGuideFor);
    expect(JSON.parse(obj.content[0]!.text)).toEqual({ id: 'x', workGuide: { topic: 'demo', confirm: ['수량이 맞는지'], next: ['화면에서 보내기'] } });
    // 목록은 글의 모양(배열)을 그대로 두고 구조화 결과에만 붙인다
    const list = withResultGuide('demo_list', encodeToolResult([{ id: 1 }]), lookup.resultGuideFor);
    expect(JSON.parse(list.content[0]!.text)).toEqual([{ id: 1 }]);
    expect(list.structuredContent).toMatchObject({ items: [{ id: 1 }], workGuide: { topic: 'demo' } });
    const same = encodeToolResult({ id: 'y' });
    expect(withResultGuide('unknown_tool', same, lookup.resultGuideFor)).toBe(same);
  });

  it('오류에는 실패한 업무의 그 코드 안내만 쓴다', () => {
    expect(lookup.errorGuideFor('demo_write', 'OUT_OF_STOCK')).toContain('재고가 모자란');
    expect(lookup.errorGuideFor('other_tool', 'OUT_OF_STOCK')).toContain('다른 업무');
    expect(lookup.errorGuideFor('demo_write', 'NOT_FOUND')).toBeUndefined();
  });

  it('결과 안내는 업무 파일에 적은 도구에만 붙고, 오류 대응은 프로그램 안내가 없는 코드만 적는다', () => {
    const listed = new Set(Object.values(guideTools).flat());
    for (const t of mcpToolsFor('general')) {
      const r = withResultGuide(t.name, encodeToolResult({}));
      if (!listed.has(t.name)) expect(r).toEqual(encodeToolResult({}));
    }
    expect(JSON.parse(withResultGuide('create_order_draft', encodeToolResult({ id: 'x' })).content[0]!.text).workGuide.topic).toBe('orders');
    expect(guideErrors).toEqual({ products: { ALREADY_LISTED: expect.stringContaining('list_listings') } });
    expect(Object.keys(statusNext)).toEqual(['400', '403', '404', '409', '429', '500']);
  });
});
