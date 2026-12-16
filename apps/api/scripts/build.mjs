// 배포용 번들: 워크스페이스 패키지(@o4o-retail/*)는 포함하고, npm 의존성은 node_modules에서 불러온다.
import { build } from 'esbuild';
import { readFileSync, rmSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const external = Object.keys(pkg.dependencies ?? {}).filter((d) => !d.startsWith('@o4o-retail/'));

rmSync(new URL('../dist', import.meta.url), { recursive: true, force: true });
await build({
  entryPoints: ['src/server.ts', 'src/db/migrate.ts', 'src/scripts/grant-admin.ts', 'src/scripts/billing-renew.ts', 'src/scripts/storage.ts', 'src/scripts/mail-dispatch.ts', 'src/scripts/cleanup-test-data.ts', 'src/scripts/review-seed.ts', 'src/scripts/role-test-seed.ts', 'src/scripts/retailtok-seed.ts', 'src/scripts/retailtok-policies.ts', 'src/scripts/product-policy-scan.ts'],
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
