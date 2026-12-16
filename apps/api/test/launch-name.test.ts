import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * 사업 명칭 '상품 런칭'(대표자 지시 2026-12-16, 디자인 기준서 13장): 서버·공통 코드의 사용자 글에 '펀딩'이 다시 들어오지 않는다.
 * 외부 AI 연결 안내(_mcp-instructions.md)와 그 생성본은 ChatGPT 심사 계약이라 심사 담당(개발 1)과 조정한 뒤 바꾼다.
 */
const repo = join(import.meta.dirname, '../../..');
const PENDING_REVIEW = new Set(['apps/api/src/ai/guides/_mcp-instructions.md', 'apps/api/src/ai/knowledge.generated.ts', 'apps/api/test/fixtures/knowledge.baseline.json', 'apps/api/test/fixtures/chatgpt-tools.snapshot.json']);

function walk(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|md|json|txt)$/.test(name)) out.push(p);
  }
  return out;
}

describe('사업 명칭: 상품 런칭', () => {
  it("서버·공통·웹 코드와 업무 지식 MD 에 '펀딩'이 없다(심사 계약 글 제외)", () => {
    const left = ['apps/api/src', 'apps/api/test', 'apps/web/src', 'apps/web/e2e', 'packages/shared/src']
      .flatMap((d) => walk(join(repo, d)))
      .map((f) => relative(repo, f))
      .filter((f) => !PENDING_REVIEW.has(f) && f !== 'apps/api/test/launch-name.test.ts' && f !== 'apps/api/test/policy-rename-launch.test.ts' && f !== 'apps/api/src/scripts/policy-rename-launch.ts')
      .filter((f) => readFileSync(join(repo, f), 'utf8').includes('펀딩'));
    expect(left).toEqual([]);
  });
});
