import { defineConfig } from 'drizzle-kit';

// 마이그레이션 폴더는 이 하나만 사용한다 (ADR-0002 2.4).
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  strict: true,
  verbose: true,
});
