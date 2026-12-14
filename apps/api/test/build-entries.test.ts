import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));

describe('배포 번들', () => {
  it('운영 작업(workflow)이 부르는 dist 스크립트는 모두 build.mjs 진입점에 있다', () => {
    const build = readFileSync(root('apps/api/scripts/build.mjs'), 'utf8');
    const dir = root('.github/workflows');
    const used = new Set<string>();
    for (const f of readdirSync(dir)) {
      for (const m of readFileSync(`${dir}/${f}`, 'utf8').matchAll(/dist\/([\w/-]+)\.js/g)) used.add(m[1]!);
    }
    expect(used.size).toBeGreaterThan(0);
    expect([...used].filter((s) => !build.includes(`'src/${s}.ts'`))).toEqual([]);
  });
});
