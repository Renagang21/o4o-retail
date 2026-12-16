import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { legacyToolList } from './legacy-mcp-list.js';

/**
 * ChatGPT 심사 중 도구 계약 고정(대표자 지시: 심사 결과 전 ChatGPT MCP 계약 변경 보류).
 * tools/list 의 이름·설명·입력·출력·표시와 instructions 가 고정본과 바이트 단위로 같아야 한다.
 * 의도한 변경(심사 재제출 등 대표자 승인 뒤)에만 fixtures/chatgpt-tools.snapshot.json 을 다시 만든다.
 */
describe('ChatGPT(legacy) 도구 계약 고정', () => {
  it('tools/list·instructions 가 고정본과 같다', async () => {
    const snapshot = JSON.parse(readFileSync(new URL('./fixtures/chatgpt-tools.snapshot.json', import.meta.url), 'utf8'));
    const now = JSON.parse(JSON.stringify(await legacyToolList('chatgpt')));
    expect(now.tools.length).toBe(55);
    expect(now).toEqual(snapshot);
  });
});
