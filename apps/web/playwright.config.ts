import { defineConfig, devices } from '@playwright/test';

/**
 * 웹 핵심 화면 자동 시험. 실제 API + 빌드한 웹을 한 출처로 띄워 브라우저로 확인한다.
 * 먼저 `pnpm --filter @o4o-retail/web build`, 시험 DB 주소(E2E_DATABASE_URL 또는 TEST_DATABASE_URL)가 필요하다.
 * 시험 DB 는 실행 때 비운다. 운영 DB 주소를 넣지 않는다.
 */
const port = Number(process.env.E2E_PORT ?? 4173);
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    trace: 'off',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /(mobile|spaces[a-z-]*)\.spec\.ts/ },
    // 서비스별 주소 공간: *.retail.test 를 시험 서버로 보낸다(두 번째 서버, port+1)
    {
      name: 'spaces',
      testMatch: /spaces[a-z-]*\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://retail.test:${port + 1}`,
        launchOptions: { args: ['--host-resolver-rules=MAP retail.test 127.0.0.1, MAP *.retail.test 127.0.0.1, MAP rt.test 127.0.0.1, MAP *.rt.test 127.0.0.1'] },
      },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    command: 'pnpm --filter @o4o-retail/api exec tsx ../web/e2e/server.ts',
    url: `http://127.0.0.1:${port}/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
  },
});
