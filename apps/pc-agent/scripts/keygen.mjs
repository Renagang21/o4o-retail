#!/usr/bin/env node
// 배포판 서명 키 만들기(Ed25519). 비밀키는 저장소 밖 경로에만 쓰고, 공개키만 출력한다.
//   node scripts/keygen.mjs <비밀키 저장 경로>
//   node scripts/keygen.mjs --show <비밀키 경로>   이미 있는 비밀키의 공개키만 다시 보기(키를 바꾸지 않는다)
// Windows 에서는 keykit/make-signing-key.cmd 를 두 번 누르면 이 스크립트를 대신 실행해 준다.
// 출력된 공개키를 agent.mjs 의 RELEASE_PUBLIC_KEYS 에 넣어 커밋한다. 비밀키는 채팅·저장소·CI 로그에 두지 않는다.
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const spki = (k) => k.export({ type: 'spki', format: 'der' }).toString('base64');
if (process.argv[2] === '--show') {
  const pub = createPublicKey(createPrivateKey(readFileSync(process.argv[3] ?? '', 'utf8')));
  console.log(`공개키(RELEASE_PUBLIC_KEYS 에 추가): ${spki(pub)}`);
  process.exit(0);
}
const out = process.argv[2];
if (!out) {
  console.error('사용법: node scripts/keygen.mjs <비밀키 저장 경로(저장소 밖)>');
  process.exit(1);
}
const path = resolve(out);
if (path.startsWith(resolve(import.meta.dirname, '..', '..', '..'))) {
  console.error('비밀키는 저장소 폴더 밖에 저장하세요.');
  process.exit(1);
}
if (existsSync(path)) {
  console.error('이미 파일이 있습니다. 덮어쓰지 않습니다.');
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
writeFileSync(path, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
console.log(`비밀키 저장: ${path}`);
console.log(`공개키(RELEASE_PUBLIC_KEYS 에 추가): ${spki(publicKey)}`);
