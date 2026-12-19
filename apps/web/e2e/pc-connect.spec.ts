import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMIN, BASE, activeOrg, signIn, signUp } from './helpers';

/*
 * PC 연결(WO-O4O-RETAIL-PC-CONNECTION-V1): [PC 연결] → 설치 안내·연결 코드(복사·남은 시간·새 코드) →
 * 이 PC 에 연결 프로그램이 실행되면 화면이 알아서 연결 → 완료. 다시 누르면 '이미 연결됨'.
 * 실제 연결 프로그램(apps/pc-agent/agent.mjs run)을 띄워 확인한다. 설치 파일·Windows 실행은 실제 PC 시험에서.
 */
let admin: APIRequestContext;
let agent: ChildProcess | null = null;
let home = '';
test.beforeAll(async () => {
  admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  home = await mkdtemp(join(tmpdir(), 'e2e-agent-'));
});
test.afterAll(async () => {
  agent?.kill();
  await admin.dispose();
  await rm(home, { recursive: true, force: true });
});

test('PC 연결: 설치 안내와 연결 코드를 보이고, 연결 프로그램이 실행되면 화면이 자동으로 연결한다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signUp(page.request, 'pc-connect');
  const store = await activeOrg(page.request, admin, 'store', 'PC 연결 매장');
  await page.goto(`/?org=${store}&item=pc`);
  await page.getByRole('button', { name: 'PC 연결', exact: true }).click();

  const panel = page.locator('.pc-connect');
  await expect(panel.getByRole('heading', { name: 'PC 연결을 진행하고 있습니다' })).toBeVisible();
  // 시험 서버에는 배포판 정보가 없다: 글자만 있는 '설치 파일' 대신 준비 중 안내
  await expect(panel.getByText('설치 파일을 준비하고 있습니다', { exact: false })).toBeVisible();
  await expect(panel.getByText('설치가 끝나면 이 화면이 자동으로 연결합니다', { exact: false })).toBeVisible();
  const code = panel.locator('.pc-code');
  await expect(code).toHaveText(/^[A-Z0-9]{4} [A-Z0-9]{4}$/);
  await expect(panel.getByText('연결 코드를 복사하여 별도로 잠시 보관하세요', { exact: false })).toBeVisible();
  await expect(panel.getByText(/남은 시간 0[12]분 \d\d초/)).toBeVisible();
  await panel.getByRole('button', { name: '코드 복사' }).click();
  await expect(panel.getByText('복사했습니다')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe((await code.textContent())!.replace(' ', ''));
  const first = await code.textContent();
  await panel.getByRole('button', { name: '새 코드 받기' }).click();
  await expect(code).not.toHaveText(first!);

  if (process.env.E2E_CAPTURE_DIR) {
    for (const [w, h, n] of [[1280, 900, 'pc'], [390, 844, 'phone']] as const) {
      await page.setViewportSize({ width: w, height: h });
      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/pc-connect-${n}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }

  // 설치가 끝나 연결 프로그램이 실행된 상태(같은 PC)
  agent = spawn(process.execPath, [fileURLToPath(new URL('../../pc-agent/agent.mjs', import.meta.url)), 'run'], {
    env: { ...process.env, O4O_AGENT_HOME: home, O4O_AGENT_DEV_ORIGINS: BASE },
    stdio: 'ignore',
  });
  await expect(page.getByText('이 PC 를 연결했습니다', { exact: false })).toBeVisible({ timeout: 20_000 });
  await expect(panel).toHaveCount(0);
  const list = page.getByRole('table', { name: '연결한 PC' });
  await expect(list.getByText('지정 PC')).toBeVisible();
  if (process.env.E2E_CAPTURE_DIR) await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/pc-connect-done.png`, fullPage: true });

  // 다시 누르면 새로 연결하지 않고 이미 연결됨을 알린다(연결한 PC 는 하나 그대로)
  await page.getByRole('button', { name: 'PC 연결', exact: true }).click();
  await expect(page.getByText('이 PC 는 이미 이 사업체에 연결되어 있습니다.')).toBeVisible();
  await expect(list.locator('tbody tr')).toHaveCount(1);
});
