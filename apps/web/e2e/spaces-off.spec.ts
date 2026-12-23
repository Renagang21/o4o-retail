import { expect, request, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ADMIN, BASE, PASSWORD, signIn } from './helpers';

/*
 * retailtok 도 O4O Retail 과 같은 하위 주소 체계(대표자 결정 2026-12-17).
 * 상품 런칭·크리에이터 캠페인은 약국 공동 공간을 쓰므로 retailtok 에서는 하위 주소·링크·메뉴를 내지 않는다(SPACES_OFF).
 */
const port = Number(process.env.E2E_PORT ?? 4173) + 3;
const at = (space?: string) => `http://${space ? `${space}.` : ''}rt.test:${port}`;

async function post(page: Page, path: string, data: unknown) {
  return page.evaluate(
    async ([p, d]) => {
      const r = await fetch(p as string, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
      return { status: r.status, body: await r.text() };
    },
    [path, data] as const,
  );
}

test('retailtok 하위 주소: 매장 업무는 store., 상품 런칭·캠페인은 링크·메뉴·주소 모두 없다', async ({ page }) => {
  const email = `rts-${randomUUID().slice(0, 8)}@example.test`;
  const made = await fetch(`${BASE}/__e2e/users`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, name: 'rts 시험' }) });
  expect(made.status).toBe(200);
  await page.goto(`${at()}/about`);
  expect((await post(page, '/api/auth/sign-in/email', { email, password: PASSWORD })).status).toBe(200);
  expect((await post(page, '/api/me/policy-acceptances', { documentIds: [], ageConfirmed: true })).status).toBe(200);
  await page.goto(`${at()}/my`);
  await expect(page.getByRole('heading', {name: '이용할 서비스'})).toBeVisible();
  await expect(page.getByText(/크리에이터 캠페인|상품 런칭/)).toHaveCount(0);
  const created = await post(page, '/api/organizations', { kind: 'store', name: 'rts 시험 매장' });
  expect(created.status, created.body).toBe(201);
  const orgId = JSON.parse(created.body).id as string;
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  expect((await admin.post(`/api/admin/organizations/${orgId}/approve`, { headers: { origin: BASE } })).ok()).toBe(true);
  await admin.dispose();

  const reads: string[] = [];
  page.on('request', r => {
    if (r.method() === 'POST' && /notices\/read|notifications\/seen/.test(r.url())) reads.push(r.url());
  });
  // My Home: 매장은 store., 함께 쓰는 공간은 커뮤니티만
  await page.goto(`${at()}/my`);
  const space = page.getByRole('region', { name: '내 업무 공간' });
  await expect(space.getByRole('link', { name: /rts 시험 매장/ })).toHaveAttribute('href', `${at('store')}/?org=${orgId}`);
  await expect(space.getByRole('link', { name: /커뮤니티/ })).toHaveAttribute('href', `${at('community')}/`);
  await expect(page.getByRole('link', { name: /상품 런칭|크리에이터 캠페인/ })).toHaveCount(0);
  await expect(space.getByRole('heading', { name: '처리할 일' })).toBeVisible();
  await expect(page.getByRole('heading', {name: '읽지 않은 알림'})).toBeVisible();
  expect(reads).toEqual([]);
  if (process.env.CAPTURE_DIR) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 880 });
      await page.screenshot({ path: `${process.env.CAPTURE_DIR}/rt-spaces-myhome-${width}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
  }

  // 관리자만 나누던 때의 업무 주소(/work?org=)는 그 매장의 store. 로 간다
  await page.goto(`${at()}/work?org=${orgId}`);
  await expect(page).toHaveURL(`${at('store')}/?org=${orgId}`);
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.getByText('상품 런칭 참여')).toHaveCount(0);

  // 꺼진 공간 주소·공개 주소(pub.)의 서버 처리는 API 시험(spaces-off.test.ts)이 확인한다
});

test('retailtok 공개 시작 화면: 끈 상품 런칭·크리에이터 캠페인은 안내하지 않는다(o4o-management #50)', async ({ page }) => {
  await page.goto(`${at()}/start/supplier`);
  await expect(page.getByRole('heading', { name: '승인되면 바로 하는 일' })).toBeVisible();
  await expect(page.getByText('받은 발주 처리')).toBeVisible();
  // 본문 안내만 본다(아래 공통 안내의 '대금은 당사자끼리' 문구는 지급 책임 안내라 그대로 둔다)
  await expect(page.locator('main').getByText(/상품 런칭|크리에이터 캠페인/)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '함께 하는 일' })).toHaveCount(0);
  await page.goto(`${at()}/start/store`);
  await expect(page.getByText('공급자 판매 매장 모집 신청')).toBeVisible();
  await expect(page.locator('main').getByText(/상품 런칭/)).toHaveCount(0);
  // 공개 메뉴·역할 안내에 크리에이터가 없고, 시작 화면 주소로 와도 서비스 소개로 간다
  await page.goto(`${at()}/about`);
  await expect(page.getByRole('heading', { name: '어떤 일로 오셨나요?' })).toBeVisible();
  await expect(page.getByRole('link', { name: /크리에이터/ })).toHaveCount(0);
  await page.goto(`${at()}/start/creator`);
  await expect(page).toHaveURL(/\/about$/);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${at()}/start/supplier`);
    await expect(page.getByText('받은 발주 처리')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `@${width}`).toBeLessThanOrEqual(1);
    if (process.env.CAPTURE_DIR) await page.screenshot({ path: `${process.env.CAPTURE_DIR}/rt-start-supplier-${width}.png`, fullPage: true });
  }
});
