import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { activityLabel } from '@o4o-retail/shared';
import { describe, expect, it } from 'vitest';

// 감사 기록 동작 이름(대상.동사)은 활동 기록 화면에서 한글로 보인다. 새 동작을 만들면 이름표도 함께 넣어야 한다(STAGE 4 K10).
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sourceFiles(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('감사 기록 이름표', () => {
  it('코드의 모든 감사 동작이 한글 이름표를 가진다', () => {
    const actions = new Set<string>();
    for (const f of sourceFiles(new URL('../src', import.meta.url).pathname)) {
      for (const m of readFileSync(f, 'utf8').matchAll(/action:\s*[`']([a-z_]+\.[a-z_]+)[`']/g)) actions.add(m[1]!);
    }
    expect(actions.size).toBeGreaterThan(100);
    const untranslated = [...actions].filter((a) => /[a-z]/.test(activityLabel(a))).sort();
    expect(untranslated).toEqual([]);
  });
});

describe('내장 AI 도구 이름표', () => {
  it('서버 내장 AI 도구마다 화면 이름표가 있다(영어 도구 이름이 보이지 않게)', async () => {
    const { bizTools } = await import('../src/ai/tools.js');
    const page = readFileSync(new URL('../../web/src/pages/Assistant.tsx', import.meta.url), 'utf8');
    const block = page.slice(page.indexOf('const toolLabel'), page.indexOf('};', page.indexOf('const toolLabel')));
    const labeled = new Set([...block.matchAll(/^\s+([a-z_]+):/gm)].map((m) => m[1]));
    expect(bizTools.map((t) => t.name).filter((n) => !labeled.has(n))).toEqual([]);
  });
});
