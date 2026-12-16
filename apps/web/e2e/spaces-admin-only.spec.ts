import { expect, request, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ADMIN, BASE, PASSWORD, signIn } from './helpers';

/*
 * 관리자만 하위 주소로 두는 체계(retailtok, SPACES_ENABLED=admin, 대표자 결정 2026-12-16).
 * 업무 화면은 대표 주소 rt.test 에서 바로 열리고, /admin 은 admin.rt.test 로 보낸다.
 */
const port = Number(process.env.E2E_PORT ?? 4173) + 2;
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

test('대표 주소에서 매장 업무 화면이 열리고, 운영 관리는 admin. 으로 보낸다', async ({ page }) => {
  const email = `rt-${randomUUID().slice(0, 8)}@example.test`;
  const made = await fetch(`${BASE}/__e2e/users`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, name: 'rt 시험' }) });
  expect(made.status).toBe(200);
  await page.goto(`${at()}/about`);
  expect((await post(page, '/api/auth/sign-in/email', { email, password: PASSWORD })).status).toBe(200);
  expect((await post(page, '/api/me/policy-acceptances', { documentIds: [], ageConfirmed: true })).status).toBe(200);
  const created = await post(page, '/api/organizations', { kind: 'store', name: 'rt 시험 매장' });
  expect(created.status, created.body).toBe(201);
  const orgId = JSON.parse(created.body).id as string;
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  expect((await admin.post(`/api/admin/organizations/${orgId}/approve`, { headers: { origin: BASE } })).ok()).toBe(true);
  await admin.dispose();

  await page.goto(`${at()}/?org=${orgId}`);
  await expect(page).toHaveURL(new RegExp(`^${at()}/`));
  await expect(page.getByRole('heading', { name: 'rt 시험 매장' })).toBeVisible();
  await expect(page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab', { name: '상품·거래' })).toBeVisible();

  await page.goto(`${at()}/admin`);
  await expect(page).toHaveURL(new RegExp(`^${at('admin')}/admin`));
});
