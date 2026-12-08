#!/usr/bin/env node
// 배포판 zip 만들기: agent.mjs·windows/·package.json·node_modules(운영 의존성) → dist/o4o-pc-agent-<버전>.zip 과 sha256.
// 서명: `node scripts/package.mjs --key <Ed25519 비밀키 PEM 경로(저장소 밖)>` 이면 (버전·sha256) 서명을 함께 낸다.
// 운영 서버 환경변수 PC_AGENT_LATEST_VERSION·PC_AGENT_DOWNLOAD_URL·PC_AGENT_DOWNLOAD_SHA256·PC_AGENT_DOWNLOAD_SIGNATURE 에 이 값을 넣으면 PC 가 업데이트한다.
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, cpSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const stage = join(root, 'dist', `o4o-pc-agent-${version}`);
rmSync(join(root, 'dist'), { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const f of ['agent.mjs', 'package.json', 'windows']) cpSync(join(root, f), join(stage, f), { recursive: true });
execFileSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--no-package-lock'], { cwd: stage, stdio: ['ignore', 2, 2] });
const zip = join(root, 'dist', `o4o-pc-agent-${version}.zip`);
execFileSync('zip', ['-qr', zip, `o4o-pc-agent-${version}`], { cwd: join(root, 'dist') });
const sha = createHash('sha256').update(readFileSync(zip)).digest('hex');
writeFileSync(`${zip}.sha256`, `${sha}  o4o-pc-agent-${version}.zip\n`);
const keyArg = process.argv.indexOf('--key');
let signature = null;
if (keyArg > 0) {
  const key = createPrivateKey(readFileSync(process.argv[keyArg + 1], 'utf8'));
  signature = sign(null, Buffer.from(`o4o-pc-agent:${version}:${sha}`, 'utf8'), key).toString('base64');
  writeFileSync(`${zip}.sig`, `${signature}\n`);
}
console.log(JSON.stringify({ version, zip, sha256: sha, signature: signature ?? '(서명 안 함: --key 없음 — 업데이트에 쓸 수 없음)' }, null, 2));
