import { expect, request, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ADMIN, BASE, PASSWORD, signIn } from './helpers';

/*
 * 서비스별 주소 공간(대표자 결정: 약국과 같은 서브도메인 정책).
 * 대표 주소 retail.test 에서 로그인하면 store.·supplier. 등 업무 공간을 같은 로그인으로 쓰고,
 * 운영 관리는 admin. 에서 Google 로만 들어간다.
 */
const port = Number(process.env.E2E_PORT ?? 4173) + 1;
const at = (space?: string) => `http://${space ? `${space}.` : ''}retail.test:${port}`;

/** 브라우저 안에서 요청한다(시험 호스트 이름은 브라우저만 안다). 지금 열린 주소의 API 로 보낸다 */
async function post(page: Page, path: string, data: unknown) {
  return page.evaluate(
    async ([p, d]) => {
      const r = await fetch(p as string, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
      return { status: r.status, body: await r.text() };
    },
    [path, data] as const,
  );
}

test('대표 주소 로그인 → 내 홈 → 매장 공간, 안내 화면은 대표 주소로, 하단 사업자 표기', async ({ page }) => {
  const email = `space-${randomUUID().slice(0, 8)}@example.test`;
  await page.goto(`${at()}/about`);
  const signUp = await post(page, '/api/auth/sign-up/email', { email, password: PASSWORD, name: '공간 시험' });
  expect(signUp.status, signUp.body).toBe(200);
  await page.goto(`${at('store')}/`);
  const created = await post(page, '/api/organizations', { kind: 'store', name: '공간 시험 매장' });
  expect(created.status, created.body).toBe(201);
  const orgId = JSON.parse(created.body).id as string;
  // 승인은 한 주소 체계 서버의 운영자로(같은 DB)
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  expect((await admin.post(`/api/admin/organizations/${orgId}/approve`, { headers: { origin: BASE } })).ok()).toBe(true);

  await page.goto(`${at()}/`);
  const link = page.getByRole('link', { name: /공간 시험 매장/ });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', `${at('store')}/?org=${orgId}`);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`^${at('store')}/`));
  await expect(page.getByRole('heading', { name: '공간 시험 매장' })).toBeVisible();
  await expect(page.getByRole('tab', { name: '발주' })).toBeVisible();
  await expect(page.getByRole('link', { name: '내 홈' })).toHaveAttribute('href', `${at()}/`);
  await expect(page.locator('.work-foot').getByRole('link', { name: '이용약관' })).toHaveAttribute('href', `${at()}/terms`);

  // 업무 공간 주소의 안내 화면은 대표 주소로 간다
  await page.goto(`${at('store')}/pricing`);
  await expect(page).toHaveURL(`${at()}/pricing`);
});

test('로그인하지 않고 업무 공간에 오면 대표 주소 로그인으로 갔다가 돌아온다', async ({ page }) => {
  await page.goto(`${at('supplier')}/`);
  await expect(page).toHaveURL(new RegExp(`^${at()}/login\\?next=`));
});

test('대표 주소의 /admin 은 운영 관리 주소(admin.)로 보낸다', async ({ page }) => {
  await page.goto(`${at()}/admin`);
  await expect(page).toHaveURL(new RegExp(`^${at('admin')}/`));
  await expect(page.getByRole('button', { name: 'Google 계정으로 로그인' })).toBeVisible();
});

test('운영 관리(admin.)는 Google 로그인만 있고, 들어오면 운영 화면이 열린다', async ({ page }) => {
  await page.goto(`${at('admin')}/`);
  await expect(page.getByRole('button', { name: 'Google 계정으로 로그인' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'O4O Retail' })).toBeVisible();
  await expect(page.getByLabel(/이메일/)).toHaveCount(0);
  // 시험용 Google 확인(실제 Google 대신)
  const res = await post(page, '/api/admin-auth/sign-in/social', { provider: 'google', idToken: { token: 'e2e-google-admin' } });
  expect(res.status, res.body).toBe(200);
  await page.reload();
  await expect(page.locator('.space-name', { hasText: '운영 관리' })).toBeVisible();
  await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible();
  // 관리자 세션으로 업무 공간 API 는 쓰지 못한다
  await page.goto(`${at('store')}/`);
  await expect(page).toHaveURL(new RegExp(`^${at()}/login`));
});
