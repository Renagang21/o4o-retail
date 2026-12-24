import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

/*
 * 체험 매장(o4o-management #36): My Home 에서 바로 열고, 업무 공간 위에 체험 안내가 보이며,
 * 다시 로그인해도 같은 체험 매장으로 이어진다. 초기화하면 지워진다.
 * CAPTURE_DIR 를 주면 PC·휴대폰 캡처를 남긴다(대표자 확인용, 저장소에는 넣지 않는다).
 */
const dir = process.env.CAPTURE_DIR;

async function flow({ page }: { page: import('@playwright/test').Page }, info: import('@playwright/test').TestInfo, tag: string) {
  await signUp(page.request, 'trial-ui');
  await page.goto('/my/services');
  const section = page.getByRole('heading', { name: '체험 매장' });
  await expect(section).toBeVisible();
  if (dir) await page.screenshot({ path: `${dir}/trial-myhome-${tag}.png`, fullPage: true });
  await page.getByRole('button', { name: '체험 매장 열기' }).click();
  const band = page.getByRole('status').filter({ hasText: '체험 매장입니다.' });
  await expect(band).toBeVisible();
  await expect(band).toContainText('실제 결제·발주·발송·PC 연결');
  if (dir) await page.screenshot({ path: `${dir}/trial-workspace-${tag}.png` });

  await page.goto('/my/services');
  await expect(page.getByRole('link', { name: '체험 매장 이어서 하기' })).toBeVisible();
  await page.getByRole('link', { name: '체험 매장 이어서 하기' }).click();
  await expect(band).toBeVisible();

  await band.getByRole('button', { name: '체험 초기화' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '초기화' }).click();
  await expect(page).toHaveURL(/\/my/);
  await page.goto('/my/services');
  await expect(page.getByRole('button', { name: '체험 매장 열기' })).toBeVisible();
  void info;
}

test('체험 매장 열기 → 체험 안내 → 이어서 하기 → 초기화', async ({ page }, info) => flow({ page }, info, 'pc'));

test.describe('휴대폰 폭(캡처용)', () => {
  test.skip(!dir, 'CAPTURE_DIR 가 있을 때만');
  test.use({ viewport: { width: 390, height: 844 } });
  test('휴대폰 폭에서도 같은 흐름', async ({ page }, info) => flow({ page }, info, 'phone'));
});
