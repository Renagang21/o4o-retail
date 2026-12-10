/*
 * 서버가 만드는 화면(매장 홈페이지·콘텐츠·QR·TV 화면·POP 인쇄)과 메일이 쓰는 디자인 토큰.
 * 값은 웹 앱 `apps/web/src/styles/tokens.css` 와 같아야 한다(test/design-tokens.test.ts 가 대조한다).
 * 기준서: docs/design/RETAIL-DESIGN-SYSTEM-V1.md
 */
export const TOKENS = {
  accent: '#127566',
  'accent-hover': '#0e5f53',
  'accent-strong': '#0d4f45',
  'accent-soft': '#e3f2ee',
  'accent-ink': '#ffffff',
  text: '#1c2421',
  'text-2': '#3f4b46',
  muted: '#5f6c67',
  line: '#e2e6e3',
  'line-strong': '#c9d2ce',
  bg: '#f6f7f5',
  surface: '#ffffff',
  'surface-2': '#f1f4f2',
  ok: '#1d6b3c',
  'ok-soft': '#e2f3e8',
  warn: '#8a5100',
  'warn-soft': '#fdf1dc',
  bad: '#a3302a',
  'bad-soft': '#fbe6e4',
} as const;

export type TokenName = keyof typeof TOKENS;

/**
 * 글꼴: 서버 화면은 CSP 가 외부·자체 글꼴 내려받기를 막으므로(default-src 'none') 기기에 있는 글꼴을 쓴다.
 * Pretendard 가 설치된 기기에서는 웹 앱과 같은 글꼴로 보인다.
 */
export const FONT_STACK = `'Pretendard Variable',Pretendard,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',system-ui,sans-serif`;

/** 서버 화면 <style> 맨 앞에 넣는 토큰 정의 */
export const TOKEN_CSS = `:root{${Object.entries(TOKENS)
  .map(([k, v]) => `--${k}:${v}`)
  .join(';')};--radius-sm:6px;--radius:10px;--radius-lg:14px;--radius-full:999px;--font-sans:${FONT_STACK}}`;
