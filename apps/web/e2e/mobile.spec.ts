import { expect, request, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ADMIN, BASE, activeOrg, call, signIn, signUp, supplierWithOffers } from './helpers';

/** 휴대폰 화면: 공개 화면·로그인 화면이 옆으로 넘치지 않고 주요 버튼이 보인다 */
for (const path of ['/about', '/support', '/login']) {
  test(`휴대폰 ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('body')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
}

/** 휴대폰 업무 화면: 표가 많은 화면도 본문이 옆으로 밀리지 않고, 작은 버튼도 누르기 쉬운 크기다 */
test('휴대폰 업무 화면(발주·취급상품)', async ({ page }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  const sup = await request.newContext({ baseURL: BASE });
  await signUp(sup, 'm-sup');
  const supOrg = await activeOrg(sup, admin, 'supplier', '휴대폰 유통');
  const [cream] = await supplierWithOffers(sup, admin, supOrg, 'mb');
  await signUp(page.request, 'm-store');
  const store = await activeOrg(page.request, admin, 'store', '휴대폰 매장');
  await call(page.request, 'POST', '/api/org/listings', { org: store, body: { productId: cream } });
  await call(page.request, 'POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supOrg, items: [{ productId: cream, quantity: 1 }] } });
  await page.goto(`/?org=${store}`);
  for (const tab of ['취급상품', '발주']) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect(page.locator('table').first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, tab).toBeLessThanOrEqual(1);
  }
  await page.getByRole('tab', { name: '취급상품' }).click();
  const box = await page.getByRole('button', { name: /판매가 고치기/ }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await admin.dispose();
  await sup.dispose();
});
