#!/usr/bin/env node
// 개발 환경 점검: Node·pnpm 버전과 o4o-약국 참고 저장소, 운영 API 연결을 확인한다.
// 읽기만 하며 아무것도 설치하거나 바꾸지 않는다.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const wantNode = readFileSync(resolve(root, '.nvmrc'), 'utf8').trim();
const wantPnpm = pkg.packageManager.split('@')[1];

let failed = false;
const line = (ok, label, detail) => {
  if (ok === false) failed = true;
  const mark = ok === true ? 'OK  ' : ok === false ? 'FAIL' : 'WARN';
  console.log(`[${mark}] ${label}: ${detail}`);
};
const run = (cmd) => {
  try {
    return execSync(cmd, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return null;
  }
};
const major = (v) => Number(String(v).replace(/^v/, '').split('.')[0]);

const node = process.versions.node;
if (node === wantNode) line(true, 'Node', node);
else if (major(node) === major(wantNode))
  line(null, 'Node', `${node} (기준 ${wantNode}, 같은 메이저라 사용 가능)`);
else line(false, 'Node', `${node} (기준 ${wantNode})`);

const pnpm = run('pnpm -v');
if (pnpm === wantPnpm) line(true, 'pnpm', pnpm);
else
  line(
    pnpm ? null : false,
    'pnpm',
    `${pnpm ?? '없음'} (기준 ${wantPnpm}; corepack enable 후 다시 실행)`,
  );

const platformDir = process.env.O4O_PLATFORM_DIR ?? resolve(root, '..', 'o4o-platform');
const platformHead = existsSync(platformDir)
  ? run(`git -C "${platformDir}" rev-parse --short HEAD`)
  : null;
line(
  platformHead ? true : null,
  'o4o-platform(참고용)',
  platformHead
    ? `${platformDir} @ ${platformHead}`
    : `${platformDir} 없음 — 세션에 o4o-platform 저장소를 함께 선택`,
);
if (platformHead) {
  const pNvm = existsSync(resolve(platformDir, '.nvmrc'))
    ? readFileSync(resolve(platformDir, '.nvmrc'), 'utf8').trim()
    : null;
  const pPkg = JSON.parse(readFileSync(resolve(platformDir, 'package.json'), 'utf8'));
  const same = pNvm === wantNode && pPkg.packageManager === pkg.packageManager;
  line(
    same ? true : null,
    'o4o-약국와 버전 일치',
    `o4o-약국 Node ${pNvm} / ${pPkg.packageManager}`,
  );
}

try {
  const res = await fetch('https://api.neture.co.kr/health', { signal: AbortSignal.timeout(8000) });
  const body = await res.json().catch(() => ({}));
  line(res.ok ? true : null, 'O4O API', `HTTP ${res.status} ${body.status ?? ''}`.trim());
} catch (e) {
  line(null, 'O4O API', `연결 실패 (${e.name}) — 네트워크 허용 호스트 확인`);
}

process.exit(failed ? 1 : 0);
