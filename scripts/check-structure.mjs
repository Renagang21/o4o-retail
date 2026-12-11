#!/usr/bin/env node
// 구조 점검(CI). 문서: docs/architecture/RETAIL-CORE-REGISTRY-V1.md
//  1. Core 경로 목록(scripts/core-paths.mjs)의 경로가 실제로 있고, 등록부 문서 표와 같다.
//  2. API 계층 방향: 공통 계약(packages/shared) → 기반 → 업무 모듈(modules/*) → 연결 통로.
//     - 기반은 업무 모듈·통로를 가져오지 않는다.
//     - 업무 모듈은 통로를 가져오지 않는다.
//     - 업무 모듈끼리는 아래 MODULE_LINKS 에 적은 관계만, 순환 없이.
//  3. packages/shared 는 apps 를, 웹은 API 소스를 가져오지 않는다.
//  4. (PR 일 때) 바뀐 Core 경로를 영역별로 실행 요약에 적는다. 막지는 않는다.
// 사용: node scripts/check-structure.mjs [--base <git 기준>]
import { execSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORE_AREAS, CORE_PATHS, coreChangesOf } from './core-paths.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const api = 'apps/api/src';
const errors = [];

/** 연결 통로: 경로 등록·외부 AI(MCP)·내장 AI(대화 경로와 도구)·정기 작업·참고 문서 생성. 업무 모듈을 불러 쓰는 쪽 */
const CHANNELS = ['app.ts', 'server.ts', 'mcp.ts', 'mcp/', 'mcp-reference.ts', 'reference.ts', 'ai/tools.ts', 'ai/pending.ts', 'modules/ai.ts', 'scripts/'];

/**
 * 업무 모듈끼리 허용한 관계(가져오는 쪽 → 가져오는 대상). 새 관계는 여기에 적고 이유를 PR 에 쓴다.
 * 같은 기능을 두 번 쓰지 않으려고 둔 것이다. 서로 가져오기(순환)는 허용하지 않는다.
 */
export const MODULE_LINKS = {
  catalog: ['ordering'], // 발주 초안·목록(내장 AI 와 화면이 같은 함수)
  content: ['ledger'], // 이미지 형식 확인
  ledger: ['product-data'], // 거래장 확정 때 없는 상품을 공통 상품 요청으로
  ops: ['ops-alerts'], // 운영자 알림 화면·카카오 시험 발송
  'ops-alerts': ['support'], // 운영자 할 일 요약
  coop: ['community'], // 협업체 게시판 만들기
  cooperation: ['content'], // 캠페인 결과물을 콘텐츠로 저장
  'data-bundle': ['ordering', 'content', 'support', 'store-data', 'coop'], // 자료 묶음 ZIP 이 CSV 를 재사용
  ordering: ['coop'], // 협업체 공급 조건·행사 한도
  'public-pages': ['content', 'store-channels'], // 공개 화면이 자료·직원 호출을 씀
  site: ['content', 'public-pages'], // 홈페이지 미리보기
  workspace: ['ordering'], // 공급자 처리할 일 요약
};

const walk = (dir) =>
  readdirSync(join(root, dir)).flatMap((n) => {
    const p = join(dir, n);
    return statSync(join(root, p)).isDirectory() ? walk(p) : /\.(ts|tsx|mjs)$/.test(n) ? [p] : [];
  });

const importsOf = (file) => {
  const src = readFileSync(join(root, file), 'utf8');
  return [...src.matchAll(/(?:from|import\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
};

const resolveRel = (file, spec) => normalize(join(dirname(file), spec)).replace(/\.js$/, '.ts');

const inApi = (f) => relative(api, f);
const layerOf = (f) => {
  const r = inApi(f);
  if (r.startsWith('..')) return 'outside';
  if (CHANNELS.some((c) => (c.endsWith('/') ? r.startsWith(c) : r === c))) return 'channel';
  if (r.startsWith('modules/')) return 'module';
  return 'base';
};
const moduleName = (f) => inApi(f).replace(/^modules\//, '').replace(/\.ts$/, '');

// 1. Core 경로
const registryDoc = join(root, 'docs/architecture/RETAIL-CORE-REGISTRY-V1.md');
const doc = existsSync(registryDoc) ? readFileSync(registryDoc, 'utf8') : '';
if (!doc) errors.push('docs/architecture/RETAIL-CORE-REGISTRY-V1.md 가 없습니다.');
for (const p of CORE_PATHS) {
  if (!existsSync(join(root, p))) errors.push(`Core 경로가 없습니다: ${p} (scripts/core-paths.mjs)`);
  if (doc && !doc.includes(`\`${p}\``)) errors.push(`Core 경로가 등록부 문서에 없습니다: ${p}`);
}
for (const m of doc.matchAll(/^\| (\w+) \| /gm)) {
  if (['영역', '등급'].includes(m[1])) continue;
  if (/^[a-z]+$/.test(m[1]) && !CORE_AREAS.some((a) => a.area === m[1])) errors.push(`등록부 문서의 영역 ${m[1]} 이 scripts/core-paths.mjs 에 없습니다.`);
}

// 2. API 계층
const edges = new Map();
for (const file of walk(api)) {
  const from = layerOf(file);
  for (const spec of importsOf(file)) {
    if (!spec.startsWith('.')) continue;
    const target = resolveRel(file, spec);
    const to = layerOf(target);
    const where = `${file} → ${target}`;
    if (from === 'base' && (to === 'module' || to === 'channel')) errors.push(`기반 계층이 ${to === 'module' ? '업무 모듈' : '연결 통로'}을 가져옵니다: ${where}`);
    if (from === 'module' && to === 'channel') errors.push(`업무 모듈이 연결 통로를 가져옵니다: ${where}`);
    if (from === 'module' && to === 'module') {
      const a = moduleName(file);
      const b = moduleName(target);
      if (a === b) continue;
      if (!(MODULE_LINKS[a] ?? []).includes(b)) errors.push(`허용 목록에 없는 업무 모듈 관계 ${a} → ${b}: ${where} (scripts/check-structure.mjs MODULE_LINKS)`);
      edges.set(a, new Set([...(edges.get(a) ?? []), b]));
    }
  }
}
// 허용 목록 자체에 순환이 없는지
const allLinks = new Map(Object.entries(MODULE_LINKS).map(([k, v]) => [k, new Set(v)]));
const seen = new Set();
const stack = new Set();
const visit = (n, path) => {
  if (stack.has(n)) return errors.push(`업무 모듈 순환: ${[...path, n].join(' → ')}`);
  if (seen.has(n)) return;
  seen.add(n);
  stack.add(n);
  for (const m of allLinks.get(n) ?? []) visit(m, [...path, n]);
  stack.delete(n);
};
for (const n of allLinks.keys()) visit(n, []);
// 쓰지 않는 허용 관계는 지운다(목록이 실제와 같게)
for (const [a, bs] of allLinks) for (const b of bs) if (!edges.get(a)?.has(b)) errors.push(`쓰지 않는 허용 관계 ${a} → ${b} 를 MODULE_LINKS 에서 지우세요.`);

// 3. 패키지 방향
for (const file of walk('packages/shared/src')) {
  for (const spec of importsOf(file)) if (spec.includes('apps/') || spec.startsWith('@o4o-retail/api') || spec.startsWith('@o4o-retail/web')) errors.push(`packages/shared 가 앱을 가져옵니다: ${file} → ${spec}`);
}
for (const file of walk('apps/web/src')) {
  for (const spec of importsOf(file)) if (spec.includes('apps/api') || spec.startsWith('@o4o-retail/api')) errors.push(`웹이 API 소스를 가져옵니다: ${file} → ${spec}`);
}

// 4. 바뀐 Core 경로(표시만)
const baseIdx = process.argv.indexOf('--base');
const base = baseIdx > 0 ? process.argv[baseIdx + 1] : null;
if (base) {
  let files = [];
  try {
    files = execSync(`git diff --name-only ${base}...HEAD`, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch {
    console.log(`(기준 ${base} 와 비교하지 못했습니다)`);
  }
  const changes = coreChangesOf(files);
  const lines = changes.size
    ? ['### Core 경로 변경', '', '계약(표 구조·API 응답·권한 의미·함수 모양)이 바뀌면 PR 에 "Core 계약 변경"과 소비처 표를 적습니다.', '', ...[...changes].map(([a, fs]) => `- **${a}**: ${fs.map((f) => `\`${f}\``).join(', ')}`)]
    : ['### Core 경로 변경 없음'];
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
}

if (errors.length) {
  console.error(`구조 점검 실패 ${errors.length}건\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('구조 점검 통과: Core 경로', CORE_PATHS.length, '개, 업무 모듈 관계', [...edges.values()].reduce((n, s) => n + s.size, 0), '개');
