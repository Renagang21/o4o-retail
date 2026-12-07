import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    // 테스트 파일들이 같은 DB를 쓰므로 순서대로 실행한다.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
