import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ADMIN, BASE, activeOrg, signIn, signUp } from './helpers';

/*
 * 사용자 지시형 절차 재사용(o4o-management #37·#39): 날짜 자리 표시({어제 YYYYMMDD})가 든 절차를 실행했는데
 * POS 파일이 아직 없어 첫 단계에서 멈춘다 → PC 에서 파일을 저장한 뒤 '이 단계 다시 하기' → 끝까지 진행 →
 * 절차 결과에서 바로 판매·재고 가져오기(저장 전 확인 그대로). 실제 연결 프로그램·가상 CSV.
 */
const AGENT = fileURLToPath(new URL('../../pc-agent/agent.mjs', import.meta.url));
let admin: APIRequestContext;
let agent: ChildProcess | null = null;
let home = '';
let dir = '';
test.beforeAll(async () => {
  admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  home = await mkdtemp(join(tmpdir(), 'e2e-agent-resume-'));
  dir = await mkdtemp(join(tmpdir(), 'e2e-pos-resume-'));
});
test.afterAll(async () => {
  agent?.kill();
  await admin.dispose();
  await rm(home, { recursive: true, force: true });
  await rm(dir, { recursive: true, force: true });
});

const shot = async (page: import('@playwright/test').Page, name: string, anchor: import('@playwright/test').Locator) => {
  if (!process.env.E2E_CAPTURE_DIR) return;
  for (const [w, h, n] of [[1280, 900, 'pc'], [390, 844, 'phone']] as const) {
    await page.setViewportSize({ width: w, height: h });
    await anchor.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/${name}-${n}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
};

test('멈춘 절차를 사람이 처리한 뒤 이어 하고, 결과를 판매 기록으로 가져온다', async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page.request, 'pc-resume');
  const store = await activeOrg(page.request, admin, 'store', 'PC 이어 하기 매장');
  const h = { 'x-org-id': store };
  await page.request.post('/api/org/store-data/settings', { headers: h, data: { enabled: true, collectAmount: false } });

  const env = { ...process.env, O4O_AGENT_HOME: home, O4O_AGENT_DEV_ORIGINS: BASE };
  const run = promisify(execFile);
  const code = (await (await page.request.post('/api/org/pc/pairing-codes', { headers: h })).json()).code as string;
  await run(process.execPath, [AGENT, 'folder', 'add', 'POS', dir], { env });
  await run(process.execPath, [AGENT, 'pair', '--server', BASE, '--code', code, '--name', '카운터 PC'], { env });
  agent = spawn(process.execPath, [AGENT, 'run'], { env, stdio: 'ignore' });

  const saved = await page.request.post('/api/org/pc/procedures', {
    headers: h,
    data: {
      name: '어제 판매 파일 읽기',
      steps: [
        { kind: 'excel.read', input: { folder: 'POS', file: '판매_{어제 YYYYMMDD}.csv' } },
        { kind: 'files.list', input: { folder: 'POS', extension: 'csv' } },
      ],
    },
  });
  expect(saved.ok()).toBe(true);

  // 저장한 절차 고치기: 날짜 자리 표시 안내
  await page.goto(`/?org=${store}&item=pc`);
  await page.getByRole('button', { name: '어제 판매 파일 읽기 업무' }).first().click();
  await page.getByRole('menuitem', { name: '고치기' }).click();
  const guide = page.getByText('그날 날짜(2026-12-19 꼴)로 바뀝니다', { exact: false });
  await expect(guide).toBeVisible();
  await shot(page, 'pc-procedure-dates', guide);
  await page.getByRole('button', { name: '고치기 그만' }).click();

  // 실행: POS 파일이 아직 없어 첫 단계에서 멈춘다
  await page.getByRole('button', { name: '어제 판매 파일 읽기 실행' }).first().click();
  const retry = page.getByRole('button', { name: '이 단계 다시 하기' });
  await expect(async () => {
    await page.reload();
    await expect(retry).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: '다음 단계부터 이어 하기' })).toBeVisible();
  await shot(page, 'pc-run-stuck', retry);

  // PC 에서 POS 내보내기를 마쳤다 → 이 단계 다시 하기
  const day = new Date(Date.now() + 9 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
  await writeFile(join(dir, `판매_${day.replace(/-/g, '')}.csv`), `\uFEFF날짜,상품명,수량\n${day},가상 상품 가,2\n${day},가상 상품 나,5\n`);
  await retry.click();
  await page.getByRole('dialog').getByRole('button', { name: '이 단계 다시 하기' }).click();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText('2/2단계', { exact: false }).first()).toBeVisible({ timeout: 2_000 });
    await expect(retry).toHaveCount(0);
    await expect(page.getByRole('button', { name: '결과 보기' }).first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });

  // 절차 결과에서 바로 판매·재고 가져오기 → 저장 전 확인
  await page.locator('.review').filter({ hasText: '2/2단계' }).first().getByRole('button', { name: '결과 보기' }).click();
  await page.getByRole('button', { name: '이 결과로 판매·재고 가져오기' }).click();
  await expect(page.getByText(`매장 PC 에서 읽은 판매_${day.replace(/-/g, '')}.csv 를 불러왔습니다.`)).toBeVisible();
  await page.getByRole('button', { name: '판매 기록 저장' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '확인', exact: true }).click();
  await expect(page.getByText('2개 상품 기록을 저장했습니다', { exact: false })).toBeVisible();
});
