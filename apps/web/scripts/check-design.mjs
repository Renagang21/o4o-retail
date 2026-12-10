/**
 * 디자인 규칙 자동 점검(기준서 docs/design/RETAIL-DESIGN-SYSTEM-V1.md 7장). CI 의 `pnpm test` 에서 돈다.
 *  1. 화면 코드(.tsx·.ts)에 색(hex)을 직접 쓰지 않는다(브랜드 로고 그림 예외 파일만 허용).
 *  2. 브라우저 기본 창(alert·confirm·prompt)을 쓰지 않는다(ui.tsx 의 대체 경로만 허용).
 *  3. CSS 의 색(hex)은 tokens.css 에만 둔다(카카오·Google 버튼은 회사 가이드라서 예외).
 *  4. 화면 폭 기준은 639·767·1023px 세 가지만 쓴다.
 *  5. 겹침 순서(z-index)는 토큰(var(--z-*))이나 같은 묶음 안의 1·2 만 쓴다.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../src', import.meta.url));
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
})(root);

const HEX = /#[0-9a-fA-F]{3,8}\b/g;
// Google·카카오 로고 그림의 공식 색, 인쇄용 문서(흑백 인쇄 전용 스타일)
const HEX_OK_TSX = new Set(['pages/SocialLogin.tsx', 'print.ts']);
const NATIVE_OK = new Set(['ui.tsx']); // 대화상자 자리가 없을 때만 쓰는 대체 경로
const BREAKPOINTS = new Set(['639px', '767px', '1023px']);
const problems = [];
const report = (file, line, msg) => problems.push(`${relative(root, file)}:${line} ${msg}`);

for (const file of files) {
  const rel = relative(root, file);
  const lines = readFileSync(file, 'utf8').split('\n');
  if (/\.(tsx|ts)$/.test(file)) {
    lines.forEach((l, i) => {
      const code = l.replace(/\/\/.*$/, '');
      if (!HEX_OK_TSX.has(rel) && HEX.test(code)) report(file, i + 1, `화면 코드에 색을 직접 썼습니다: ${code.trim()} → CSS 토큰을 쓰세요`);
      HEX.lastIndex = 0;
      if (!NATIVE_OK.has(rel) && /(^|[^.\w])(window\.)?(alert|confirm|prompt)\(/.test(code))
        report(file, i + 1, '브라우저 기본 창 대신 ui.tsx 의 confirmDialog·promptDialog·noticeDialog 를 쓰세요');
    });
  }
  if (file.endsWith('.css')) {
    const isTokens = rel === 'styles/tokens.css';
    lines.forEach((l, i) => {
      const code = l.replace(/\/\*.*?\*\//g, '');
      if (!isTokens && HEX.test(code) && !/btn-(kakao|google)/.test(code)) report(file, i + 1, `색(hex)은 tokens.css 에만 둡니다: ${code.trim()}`);
      HEX.lastIndex = 0;
      for (const m of code.matchAll(/(?:max|min)-width:\s*([\d.]+px)/g)) {
        if (/@media/.test(code) && !BREAKPOINTS.has(m[1])) report(file, i + 1, `화면 폭 기준은 639·767·1023px 만 씁니다: ${m[1]}`);
      }
      const z = code.match(/z-index:\s*([^;]+);/);
      if (z && !/var\(--z-/.test(z[1]) && !/^[12]$/.test(z[1].trim())) report(file, i + 1, `z-index 는 토큰(var(--z-*))을 씁니다: ${z[1]}`);
    });
  }
}

if (problems.length) {
  console.error(`디자인 규칙 위반 ${problems.length}건\n` + problems.join('\n'));
  process.exit(1);
}
console.log(`디자인 규칙 점검 통과(파일 ${files.length}개)`);
