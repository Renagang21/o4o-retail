#!/usr/bin/env node
// 배포판 zip 만들기: agent.mjs·windows/·package.json·node_modules(운영 의존성) → dist/o4o-pc-agent-<버전>.zip 과 sha256.
// 운영 서버 환경변수 PC_AGENT_LATEST_VERSION·PC_AGENT_DOWNLOAD_URL·PC_AGENT_DOWNLOAD_SHA256 에 이 값을 넣으면 PC 가 업데이트한다.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, cpSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const stage = join(root, 'dist', `o4o-pc-agent-${version}`);
rmSync(join(root, 'dist'), { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const f of ['agent.mjs', 'package.json', 'windows']) cpSync(join(root, f), join(stage, f), { recursive: true });
execFileSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--no-package-lock'], { cwd: stage, stdio: 'inherit' });
const zip = join(root, 'dist', `o4o-pc-agent-${version}.zip`);
execFileSync('zip', ['-qr', zip, `o4o-pc-agent-${version}`], { cwd: join(root, 'dist') });
const sha = createHash('sha256').update(readFileSync(zip)).digest('hex');
writeFileSync(`${zip}.sha256`, `${sha}  o4o-pc-agent-${version}.zip\n`);
console.log(JSON.stringify({ version, zip, sha256: sha }, null, 2));
