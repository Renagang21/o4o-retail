/**
 * 디자인 규칙 자동 점검(기준서 docs/design/RETAIL-DESIGN-SYSTEM-V1.md 7장). CI 의 `pnpm test` 에서 돈다.
 *  1. 화면 코드(.tsx·.ts)에 색(hex)을 직접 쓰지 않는다(브랜드 로고 그림 예외 파일만 허용).
 *  2. 브라우저 기본 창(alert·confirm·prompt)을 쓰지 않는다(ui.tsx 의 대체 경로만 허용).
 *  3. CSS 의 색(hex)은 tokens.css 에만 둔다(카카오·Google 버튼은 회사 가이드라서 예외).
 *  4. 화면 폭 기준은 639·767·1023px 세 가지만 쓴다.
 *  5. 겹침 순서(z-index)는 토큰(var(--z-*))이나 같은 묶음 안의 1·2 만 쓴다.
 *  6. 표는 표준 목록 표 DataTable(parts/DataTable.tsx)로만 그린다(기준서 12장). 직접 <table> 은
 *     옆으로 넘겨 보는 편집 작업표 match-table·ledger-rows 만 예외(table-scroll 안에 둔다).
 *  8. 목록 검색·거르기 조건(ListWorkspace filters)은 useListQuery 로 주소에 남긴다(기준서 12장).
 *     찾아서 고르는 도구(상품 찾기·회원 약관 조회)와 안내만 둔 곳은 예외 파일로 둔다.
 *  7. 글자·배경 색 짝의 대비가 WCAG AA(본문 4.5:1, 선·아이콘 3:1)를 넘는다(tokens.css 값으로 계산).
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

// 반복 행으로 회귀하기 쉬운 회원·매장 업무 목록. 홈 요약, 알림, 편집표는 대상 밖이다.
const requiredLists = new Map([
  ['pages/MyHome.tsx', ['참여 중인 사업체', '내가 쓴 글', '내가 쓴 댓글']],
  ['pages/Channels.tsx', ['홈페이지 콘텐츠']],
  ['pages/Cooperatives.tsx', ['보낸 공지', '협업체 공지']],
  ['pages/Account.tsx', ['운영자 문의 내역']],
  ['pages/Community.tsx', ['공지·소식·자료']],
  ['pages/Cooperation.tsx', ['판매 매장 모집']],
]);
// filters 가 있어도 목록 조건이 아닌 곳: 상품 찾기(등록할 상품 검색), 메일 발송(안내 문구), 약관 동의 조회(회원 한 명 찾기)
const FILTER_NOT_LIST = new Set(['pages/Products.tsx', 'pages/MailPages.tsx', 'pages/AdminLegal.tsx']);

for (const file of files) {
  const rel = relative(root, file);
  const lines = readFileSync(file, 'utf8').split('\n');
  if (/\.(tsx|ts)$/.test(file)) {
    // 한글 조합 중 Enter: Enter 로 처리하는 코드가 있으면 같은 파일에서 isImeComposing 으로 걸러야 한다
    const captions = requiredLists.get(rel.replaceAll('\\', '/'));
    if (captions) {
      const tables = lines.join('\n').split('<DataTable').slice(1);
      for (const caption of captions) {
        if (!tables.some((t) => t.split('/>')[0].includes('caption="' + caption + '"')))
          report(file, 1, caption + ' 목록에 표준 DataTable이 필요합니다');
      }
    }
    const text = lines.join('\n');
    if (/<ListWorkspace\b/.test(text) && /\bfilters=\{/.test(text) && !text.includes('useListQuery') && !FILTER_NOT_LIST.has(rel.replaceAll('\\', '/')))
      report(file, 1, '목록 검색·거르기 조건은 useListQuery 로 주소에 남기세요(기준서 12장)');
    const usesIme = lines.some((l) => /isImeComposing|isComposing/.test(l));
    lines.forEach((l, i) => {
      // 사업 명칭: '펀딩' 대신 상품 런칭(기준서 13장)
      if (l.includes('펀딩')) report(file, i + 1, "'펀딩' 대신 '상품 런칭'을 쓰세요(기준서 13장)");
      if (!usesIme && /key\s*===?\s*['"]Enter['"]|case\s+['"]Enter['"]/.test(l) && rel !== 'a11y.ts')
        report(file, i + 1, 'Enter 처리는 한글 조합 중 입력을 거르세요(a11y.ts 의 isImeComposing)');
      const code = l.replace(/\/\/.*$/, '');
      if (!HEX_OK_TSX.has(rel) && HEX.test(code)) report(file, i + 1, `화면 코드에 색을 직접 썼습니다: ${code.trim()} → CSS 토큰을 쓰세요`);
      HEX.lastIndex = 0;
      if (!NATIVE_OK.has(rel) && /(^|[^.\w])(window\.)?(alert|confirm|prompt)\(/.test(code))
        report(file, i + 1, '브라우저 기본 창 대신 ui.tsx 의 confirmDialog·promptDialog·noticeDialog 를 쓰세요');
      const table = code.match(/<table\b(?:[^>]*className="([^"]*)")?/);
      if (table && rel !== 'parts/DataTable.tsx' && rel !== 'print.ts' && !/\b(match-table|ledger-rows)\b/.test(table[1] ?? ''))
        report(file, i + 1, '업무 목록은 표준 목록(ListWorkspace + DataTable)으로 그리세요. 직접 <table> 은 편집 작업표(match-table·ledger-rows)만');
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

// 7. 색 대비(WCAG 2.x 상대 휘도)
const tokens = Object.fromEntries(
  [...readFileSync(join(root, 'styles/tokens.css'), 'utf8').matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2]]),
);
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const PAIRS = [
  // [글자, 배경, 기준]
  ...['text', 'text-2', 'muted', 'accent', 'accent-strong', 'ok', 'warn', 'bad'].flatMap((fg) => ['bg', 'surface', 'surface-2'].map((bg) => [fg, bg, 4.5])),
  ['accent-ink', 'accent', 4.5], ['accent-ink', 'accent-hover', 4.5], ['accent-strong', 'accent-soft', 4.5], ['muted', 'neutral-soft', 4.5],
  ['ok', 'ok-soft', 4.5], ['warn', 'warn-soft', 4.5], ['bad', 'bad-soft', 4.5],
  ['side-text', 'side', 4.5], ['side-accent', 'side', 4.5],
  ['field-line', 'surface', 3], ['star', 'surface', 3],
];
for (const [fg, bg, min] of PAIRS) {
  if (!tokens[fg] || !tokens[bg]) { problems.push(`styles/tokens.css 대비 점검: --${fg} 또는 --${bg} 가 없습니다`); continue; }
  const r = ratio(tokens[fg], tokens[bg]);
  if (r < min) problems.push(`styles/tokens.css 대비 부족: --${fg} on --${bg} = ${r.toFixed(2)}:1 (기준 ${min}:1)`);
}

if (problems.length) {
  console.error(`디자인 규칙 위반 ${problems.length}건\n` + problems.join('\n'));
  process.exit(1);
}
console.log(`디자인 규칙 점검 통과(파일 ${files.length}개, 색 대비 ${PAIRS.length}쌍)`);
