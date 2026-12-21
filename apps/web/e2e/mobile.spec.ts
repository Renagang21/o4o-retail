import { expect, request, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ADMIN, BASE, activeOrg, call, signIn, signUp, supplierWithOffers, openWork } from './helpers';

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
    await openWork(page, tab);
    await expect(page.locator('table').first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, tab).toBeLessThanOrEqual(1);
  }
  await openWork(page, '취급상품');
  const box = await page.getByRole('button', { name: /판매가 고치기/ }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await admin.dispose();
  await sup.dispose();
});

/** 휴대폰: 알림에서 발주를 누르면 그 발주 상세가 화면에 보이고, 열 수 없는 발주는 안내가 보인다 */
test('휴대폰 알림 → 발주 바로 열기', async ({ page }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  const st = await request.newContext({ baseURL: BASE });
  await signUp(st, 'mn-store');
  const store = await activeOrg(st, admin, 'store', '휴대폰 알림 매장');
  await signUp(page.request, 'mn-sup');
  const supOrg = await activeOrg(page.request, admin, 'supplier', '휴대폰 알림 유통');
  const [cream] = await supplierWithOffers(page.request, admin, supOrg, 'mn');
  const d = await call<{ id: string }>(st, 'POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supOrg, items: [{ productId: cream, quantity: 2 }] } });
  await call(st, 'POST', `/api/org/orders/${d.id}/submit`, { org: store, body: {} });

  await page.goto(`/?org=${supOrg}`);
  await page.getByRole('button', { name: /알림 \d+건/ }).click();
  await page.getByRole('dialog', { name: '알림' }).getByRole('button', { name: /휴대폰 알림 매장에서 발주가 왔습니다/ }).click();
  const detail = page.getByRole('region', { name: '발주 상세' });
  await expect(detail).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  await page.goto(`/?org=${supOrg}&item=supplier-orders&sorders.open=${randomUUID()}`);
  await expect(page.getByRole('status').filter({ hasText: '알림의 발주를 열 수 없습니다' })).toBeInViewport();
  await expect(page.getByRole('region', { name: '발주 상세' })).toHaveCount(0);
  await admin.dispose();
  await st.dispose();
});
