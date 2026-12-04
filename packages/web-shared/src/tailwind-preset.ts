import type { Config } from 'tailwindcss';

/** o4o-화장품 웹 앱 공용 Tailwind 설정 — 장밋빛(rose) 기본 색. 본문 대비는 700 이상을 쓴다. */
export const kcosTailwindPreset = {
  content: [],
  theme: {
    extend: {
      colors: {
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
} satisfies Config;
