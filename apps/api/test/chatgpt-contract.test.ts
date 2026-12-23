import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { brandFor } from '../src/mcp/define.js';
import { legacyToolList, toolList, toolListOf } from './mcp-list.js';

/**
 * ChatGPT 도구 계약.
 * - 최종 구성은 모든 외부 AI 연결이 같은 공통 20개(공통 17개 + PC 3개, 대표자 결정 2026-12-19, test/unified20.test.ts).
 *   전환 전까지 운영은 legacy 55개 심사본을 유지한다.
 * - 아래 '55개 고정본' 시험은 심사본 보호용 **임시 조치**다. 정식 전환(MCP_TOOLSET=unified) PR 에서 이 시험을 지운다
 *   (docs/operations/MCP-COMMON-20-SWITCH-V1.md).
 */
describe('ChatGPT 도구 계약', () => {
  it('[임시] 전환 전 legacy 55개 tools/list·instructions 가 심사본 고정본과 같다', async () => {
    const snapshot = JSON.parse(readFileSync(new URL('./fixtures/chatgpt-tools.snapshot.json', import.meta.url), 'utf8'));
    const now = await legacyToolList('chatgpt');
    expect(now.tools.length).toBe(55);
    expect(now).toEqual(snapshot);
  });

  it('전환 후(common) ChatGPT 는 PlayMCP 와 같은 17개를 이름·설명·입력·출력·표시·안내문까지 똑같이 받는다', async () => {
    const chatgpt = await toolList('chatgpt', 'common');
    const play = await toolList('play', 'common');
    expect(chatgpt.tools.length).toBe(17);
    expect(chatgpt).toEqual(play);
  });

  it('전환 후 ChatGPT(o4o-retail)는 retailtok 의 공통 17개와 서비스 이름만 다르고 정의가 같다', async () => {
    const chatgpt = await toolListOf('chatgpt', 'common', 'o4o-retail');
    const retailtok = await toolListOf('play', 'common', 'retailtok');
    const { serverName: _a, ...c } = chatgpt;
    const { serverName: _b, ...r } = retailtok;
    expect(JSON.parse(brandFor('retailtok')(JSON.stringify(c)))).toEqual(r);
  });
});
