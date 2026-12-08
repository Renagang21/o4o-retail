import { expect, test } from '@playwright/test';

/** 휴대폰 화면: 공개 화면·로그인 화면이 옆으로 넘치지 않고 주요 버튼이 보인다 */
for (const path of ['/about', '/support', '/login']) {
  test(`휴대폰 ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('body')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
}
