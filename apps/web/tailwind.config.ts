import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // o4o-화장품 기본 색 — 장밋빛(rose) 계열. 본문 대비는 700 이상을 쓴다.
        brand: {
          50: '#fff1f3',
          100: '#ffe4e8',
          200: '#fecdd5',
          500: '#e11d48',
          600: '#be123c',
          700: '#9f1239',
          800: '#881337',
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
