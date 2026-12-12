import { expect, test } from '@playwright/test';
import { adminDuties, adminDutyLabel, adminScreens, allowedAdminWorks } from '@o4o-retail/shared';
import { BASE, signIn } from './helpers';

/*
 * A5 화면 권한 점검: 담당 업무를 하나만 맡은 운영자가 볼 수 있는 화면을 모두 열어,
 * 화면 안의 어떤 부품도 맡지 않은 업무의 API 를 불러 403·오류 안내가 나지 않는지 본다.
 * 맡지 않은 화면은 메뉴에 없고, 주소로 와도 안내만 보인다.
 */
for (const duty of adminDuties) {
  test(`운영자(${adminDutyLabel[duty]}만): 볼 수 있는 화면마다 권한 오류가 없다`, async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: BASE });
    await signIn(ctx.request, `e2e-op-${duty}@example.test`, 'e2e-operator-password-1');
    const page = await ctx.newPage();
    const denied: string[] = [];
    page.on('response', (r) => {
      if (r.status() === 403 && r.url().includes('/api/')) denied.push(`${r.request().method()} ${new URL(r.url()).pathname}`);
    });
    const works = new Set(allowedAdminWorks({ role: 'operator', duties: [duty] }));
    const mine = adminScreens.filter((s) => s.works.some((w) => works.has(w)));
    const others = adminScreens.filter((s) => !mine.includes(s));
    expect(mine.length).toBeGreaterThan(1);
    for (const s of mine) {
      denied.length = 0;
      await page.goto(s.path);
      await expect(page.getByRole('heading', { level: 1, name: s.label })).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(denied, `${s.path}`).toEqual([]);
      await expect(page.locator('.note-error'), `${s.path}`).toHaveCount(0);
    }
    // 메뉴에는 맡은 화면만
    const menu = page.getByRole('navigation', { name: /메뉴/ }).first();
    for (const s of others.filter((o) => o.space === 'operations')) await expect(menu.getByRole('button', { name: s.label, exact: true })).toHaveCount(0);
    // 맡지 않은 화면 주소로 와도 그 화면의 자료는 부르지 않는다
    const other = others.find((o) => o.space === 'operations' && o.id !== 'ops.home');
    if (other) {
      denied.length = 0;
      await page.goto(other.path);
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('alert')).toContainText('맡은 업무가 아닙니다');
      expect(denied, `${other.path}`).toEqual([]);
    }
    await ctx.close();
  });
}
