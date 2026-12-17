import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));

describe('배포 번들', () => {
  // build.mjs 는 src/scripts 를 모두 넣고 개발용 생성기(gen-*)만 뺀다.
  // 운영 작업(workflow)과 운영 문서가 부르는 dist 스크립트가 그 규칙 안에 있는지 본다.
  it('운영 작업·운영 문서가 부르는 dist 스크립트는 모두 번들에 들어간다', () => {
    const build = readFileSync(root('apps/api/scripts/build.mjs'), 'utf8');
    const used = new Set<string>();
    for (const dir of ['.github/workflows', 'docs/operations']) {
      for (const f of readdirSync(root(dir)).filter((n) => /\.(ya?ml|md)$/.test(n))) {
        for (const m of readFileSync(root(`${dir}/${f}`), 'utf8').matchAll(/dist\/([\w/-]+)\.js/g)) used.add(m[1]!);
      }
    }
    expect(used.size).toBeGreaterThan(0);
    expect(build).toMatch(/readdirSync\(new URL\('..\/src\/scripts'/);
    const bundled = (s: string) =>
      build.includes(`'src/${s}.ts'`) || (s.startsWith('scripts/') && existsSync(root(`apps/api/src/${s}.ts`)) && !s.startsWith('scripts/gen-'));
    expect([...used].filter((s) => !bundled(s))).toEqual([]);
    expect(used).toContain('scripts/policy-rename-launch');
  });
});
