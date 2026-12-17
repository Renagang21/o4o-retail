// 배포용 번들: 워크스페이스 패키지(@o4o-retail/*)는 포함하고, npm 의존성은 node_modules에서 불러온다.
import { build } from 'esbuild';
import { readdirSync, readFileSync, rmSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const external = Object.keys(pkg.dependencies ?? {}).filter((d) => !d.startsWith('@o4o-retail/'));

// 운영 명령은 src/scripts 의 파일을 모두 넣는다(하나씩 적다가 빠뜨린 적이 있다). 개발 때만 쓰는 생성기는 뺀다.
const DEV_ONLY = new Set(['gen-knowledge.ts', 'gen-reference.ts']);
const scripts = readdirSync(new URL('../src/scripts', import.meta.url))
  .filter((f) => f.endsWith('.ts') && !DEV_ONLY.has(f))
  .map((f) => `src/scripts/${f}`);

rmSync(new URL('../dist', import.meta.url), { recursive: true, force: true });
await build({
  entryPoints: ['src/server.ts', 'src/db/migrate.ts', ...scripts],
  outdir: 'dist',
  outbase: 'src',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external: external.flatMap((d) => [d, `${d}/*`]),
  logLevel: 'info',
});
