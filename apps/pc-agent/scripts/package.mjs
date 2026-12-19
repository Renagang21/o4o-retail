#!/usr/bin/env node
// 배포판 zip 만들기 → dist/o4o-pc-agent-<판>.zip (+ .sha256, 서명하면 .sig, release.json)
//   o4o-pc-agent-<판>/ agent.mjs · package.json · install.cmd · windows/ · node_modules/(운영 의존성) · node/node.exe(Windows용 Node.js)
// zip 은 자동 업데이트 파일(서명)이고, 같은 zip 을 붙인 o4o-pc-agent-<판>-setup.cmd 가 한 번 실행하는 첫 설치 파일이다(scripts/setup.mjs).
//
//   node scripts/package.mjs                         Node.js 포함(nodejs.org 에서 받아 node-runtime.json 의 sha256 확인)
//   node scripts/package.mjs --no-node               Node.js 빼고(로컬 시험용, 설치에는 PC 의 node 필요)
//   node scripts/package.mjs --key <비밀키 PEM 경로>  서명(경로는 저장소 밖). 서명 뒤 agent.mjs 의 고정 공개키로 다시 확인하고,
//                                                    맞지 않으면 실패한다(PC 가 받아들이지 못할 배포판을 내지 않는다)
//   --base-url https://o4o-retail.co.kr/api/public/pc-agent   release.json 의 내려받기 주소(앱이 공개 버킷 agent/ 를 내려줌)
// 서명 키는 GitHub 보호 환경 pc-agent-release 에만 둔다(docs/operations/PC-AGENT-AUTO-UPDATE-PLAN-V1.md).
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RELEASE_PUBLIC_KEYS, signatureValid } from '../agent.mjs';
import { buildSetup } from './setup.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const name = `o4o-pc-agent-${version}`;
const dist = join(root, 'dist');
const stage = join(dist, name);
rmSync(dist, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const f of ['agent.mjs', 'local.mjs', 'package.json', 'install.cmd', 'windows']) cpSync(join(root, f), join(stage, f), { recursive: true });
execFileSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--no-package-lock'], { cwd: stage, stdio: ['ignore', 2, 2] });

if (!args.includes('--no-node')) {
  const rt = JSON.parse(readFileSync(join(root, 'node-runtime.json'), 'utf8'));
  const res = await fetch(`https://nodejs.org/dist/v${rt.version}/${rt.file}`);
  if (!res.ok) throw new Error(`Node.js 를 받지 못했습니다 (HTTP ${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (createHash('sha256').update(buf).digest('hex') !== rt.sha256) throw new Error('받은 Node.js 의 sha256 이 node-runtime.json 과 다릅니다.');
  const nodeZip = join(dist, rt.file);
  writeFileSync(nodeZip, buf);
  const base = rt.file.replace(/\.zip$/, '');
  mkdirSync(join(stage, 'node'));
  for (const f of ['node.exe', 'LICENSE']) writeFileSync(join(stage, 'node', f), execFileSync('unzip', ['-p', nodeZip, `${base}/${f}`], { maxBuffer: 256 * 1024 * 1024 }));
  rmSync(nodeZip);
}

const zip = join(dist, `${name}.zip`);
execFileSync('zip', ['-qrX', zip, name], { cwd: dist });
const sha256 = createHash('sha256').update(readFileSync(zip)).digest('hex');
writeFileSync(`${zip}.sha256`, `${sha256}  ${name}.zip\n`);
const setup = join(dist, `${name}-setup.cmd`);
writeFileSync(setup, buildSetup(readFileSync(zip)));

let signature = null;
const keyPath = opt('key');
if (keyPath) {
  if (resolve(keyPath).startsWith(resolve(root, '..', '..') + sep)) throw new Error('서명 키를 저장소 안에 두지 마세요.');
  const key = createPrivateKey(readFileSync(keyPath, 'utf8'));
  signature = sign(null, Buffer.from(`o4o-pc-agent:${version}:${sha256}`, 'utf8'), key).toString('base64');
  if (!signatureValid({ latestVersion: version, sha256, signature }, RELEASE_PUBLIC_KEYS))
    throw new Error('서명이 agent.mjs 의 고정 공개키(RELEASE_PUBLIC_KEYS)와 맞지 않습니다. 키를 확인하세요.');
  writeFileSync(`${zip}.sig`, `${signature}\n`);
}
const baseUrl = opt('base-url');
const release = {
  latestVersion: version,
  downloadUrl: baseUrl ? `${baseUrl.replace(/\/$/, '')}/${name}.zip` : null,
  setupUrl: baseUrl ? `${baseUrl.replace(/\/$/, '')}/${name}-setup.cmd` : null,
  sha256,
  signature,
  withNode: existsSync(join(stage, 'node', 'node.exe')),
};
writeFileSync(join(dist, 'release.json'), `${JSON.stringify(release, null, 2)}\n`);
console.log(JSON.stringify({ ...release, zip, setup }, null, 2));
