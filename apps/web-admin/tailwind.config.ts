import type { Config } from 'tailwindcss';
import { kcosTailwindPreset } from '@o4o-retail/web-shared/tailwind-preset';

export default {
  presets: [kcosTailwindPreset],
  content: ['./index.html', './src/**/*.{ts,tsx}', '../../packages/web-shared/src/**/*.{ts,tsx}'],
} satisfies Config;
