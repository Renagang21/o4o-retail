import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ADMIN, BASE, activeOrg, signIn, signUp } from './helpers';

/*
 * 매장 PC 로 읽은 판매 자료의 잘림 방지(#37): 실제 연결 프로그램이 가상 POS CSV(501줄)를 기본 500줄만 읽으면
 * PC 결과에서 판매·재고로 보내지 못하고 '파일 전체 다시 읽기'를 안내한다. 판매·재고 화면도 잘린 표는 저장하지 않는다.
 * 전체를 다시 읽으면 보내기·저장이 된다.
 */
const AGENT = fileURLToPath(new URL('../../pc-agent/agent.mjs', import.meta.url));
let admin: APIRequestContext;
let agent: ChildProcess | null = null;
let home = '';
let dir = '';
test.beforeAll(async () => {
  admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  home = await mkdtemp(join(tmpdir(), 'e2e-agent-sales-'));
  dir = await mkdtemp(join(tmpdir(), 'e2e-pos-'));
});
test.afterAll(async () => {
  agent?.kill();
  await admin.dispose();
  await rm(home, { recursive: true, force: true });
  await rm(dir, { recursive: true, force: true });
});

test('잘린 PC 엑셀 결과는 판매 자료로 저장하지 않고, 파일 전체를 다시 읽으면 저장한다', async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page.request, 'pc-sales');
  const store = await activeOrg(page.request, admin, 'store', 'PC 판매 매장');
  await page.request.post('/api/org/store-data/settings', { headers: { 'x-org-id': store }, data: { enabled: true, collectAmount: false } });

  // 가상 POS 내보내기 501줄(어제 하루)
  const day = new Date(Date.now() + 9 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
  await writeFile(join(dir, 'pos.csv'), '\uFEFF날짜,상품명,수량\n' + Array.from({ length: 501 }, (_, i) => `${day},가상 상품 ${i},1`).join('\n') + '\n');
  const env = { ...process.env, O4O_AGENT_HOME: home, O4O_AGENT_DEV_ORIGINS: BASE };
  const run = promisify(execFile);
  const code = (await (await page.request.post('/api/org/pc/pairing-codes', { headers: { 'x-org-id': store } })).json()).code as string;
  await run(process.execPath, [AGENT, 'folder', 'add', 'POS', dir], { env });
  await run(process.execPath, [AGENT, 'pair', '--server', BASE, '--code', code, '--name', '카운터 PC'], { env });
  agent = spawn(process.execPath, [AGENT, 'run'], { env, stdio: 'ignore' });

  // 기본 500줄 읽기
  await page.request.post('/api/org/pc/jobs', { headers: { 'x-org-id': store }, data: { requestId: randomUUID(), kind: 'excel.read', input: { folder: 'POS', file: 'pos.csv' }, note: 'pos.csv' } });
  await page.goto(`/?org=${store}&item=pc`);
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole('button', { name: '결과 보기' }).first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByRole('button', { name: '결과 보기' }).first().click();
  await expect(page.getByText('501줄 중 500줄만 읽음')).toBeVisible();
  await expect(page.getByText('파일 끝까지 읽지 못해 판매·재고 기록으로 보낼 수 없습니다', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: '판매·재고 수집으로 보내기' })).toHaveCount(0);
  // 미리보기·취급상품 정리는 그대로
  await expect(page.getByRole('button', { name: '취급상품 정리로 보내기' })).toBeVisible();
  if (process.env.E2E_CAPTURE_DIR) {
    for (const [w, h, n] of [[1280, 900, 'pc'], [390, 844, 'phone']] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.getByText('501줄 중 500줄만 읽음').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/pc-sales-cut-${n}.png` });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }

  // 예전 경로로 잘린 표가 넘어와도 판매·재고 화면은 저장하지 않는다
  await page.evaluate(() =>
    sessionStorage.setItem(
      'o4o:pc-sheet:sales',
      JSON.stringify({ fileName: 'pos.csv', header: ['날짜', '상품명', '수량'], headerRow: 1, rows: [{ row: 2, cells: ['2026-12-01', '가상', '1'] }], truncated: true }),
    ),
  );
  await page.goto(`/?org=${store}&item=sales`);
  await expect(page.getByText('파일 끝까지 읽지 못해(앞 1줄만 읽음) 저장할 수 없습니다', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: '판매 기록 저장' })).toBeDisabled();
  if (process.env.E2E_CAPTURE_DIR) {
    for (const [w, h, n] of [[1280, 900, 'pc'], [390, 844, 'phone']] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.getByText('파일 끝까지 읽지 못해', { exact: false }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/sales-cut-${n}.png` });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }

  // 파일 전체 다시 읽기 → 끝까지 읽은 결과는 보내고 저장한다
  await page.goto(`/?org=${store}&item=pc`);
  await page.getByRole('button', { name: '결과 보기' }).first().click();
  await page.getByRole('button', { name: '파일 전체 다시 읽기' }).click();
  await expect(async () => {
    await page.reload();
    await page.getByRole('button', { name: '결과 보기' }).first().click({ timeout: 2_000 });
    await expect(page.getByText('pos.csv · 501줄', { exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByRole('button', { name: '판매·재고 수집으로 보내기' }).click();
  await expect(page.getByText('매장 PC 에서 읽은 pos.csv 를 불러왔습니다.')).toBeVisible();
  const save = page.getByRole('button', { name: '판매 기록 저장' });
  await expect(save).toBeEnabled();
  await save.click();
  await page.getByRole('dialog').getByRole('button', { name: '확인', exact: true }).click();
  await expect(page.getByText('501개 상품 기록을 저장했습니다', { exact: false })).toBeVisible();
});
