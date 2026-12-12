import { expect, test, type Page } from '@playwright/test';
import { BASE, PASSWORD, signUp } from './helpers';

/*
 * 로그인·가입 뒤 돌아갈 주소(next): 같은 사이트 경로만 따르고, 받을 수 없는 값은 기본 경로로 간다.
 * 다른 사이트로 나가는 요청은 막아 두고, 끝난 주소의 출처를 확인한다.
 */
const bad = ['//other.example/', '/\\other.example/', '/\t/other.example/', 'https://other.example/', '/.//other.example/'];

async function blockOutside(page: Page) {
  const outside: string[] = [];
  await page.route((u) => u.hostname.endsWith('other.example'), (route) => {
    outside.push(route.request().url());
    return route.abort();
  });
  return outside;
}

test('로그인 상태의 /signup?next= : 같은 사이트 경로는 따르고, 받을 수 없는 값은 /my 로', async ({ page }) => {
  await signUp(page.request, 'rd-signed');
  const outside = await blockOutside(page);
  await page.goto(`/signup?next=${encodeURIComponent('/my/ai')}`);
  await expect(page).toHaveURL(`${BASE}/my/ai`);
  for (const next of bad) {
    await page.goto(`/signup?next=${encodeURIComponent(next)}`);
    await expect(page, next).toHaveURL(`${BASE}/my`);
  }
  expect(outside).toEqual([]);
});

test('이메일 로그인 뒤 next: 같은 사이트 경로는 따르고, 받을 수 없는 값은 / 로', async ({ page, browser }) => {
  const { email } = await signUp(page.request, 'rd-login');
  const login = async (next: string) => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    const outside = await blockOutside(p);
    await p.goto(`/login?next=${encodeURIComponent(next)}`);
    const open = p.getByRole('button', { name: /이메일로 로그인/ });
    if (await open.isVisible().catch(() => false)) await open.click();
    await p.getByLabel(/^이메일/).fill(email);
    await p.getByLabel(/^비밀번호/).fill(PASSWORD);
    await p.getByRole('button', { name: /^로그인/ }).last().click();
    await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    const url = new URL(p.url());
    await ctx.close();
    return { url, outside };
  };
  const ok = await login('/my/ai');
  expect(ok.url.origin).toBe(BASE);
  expect(ok.url.pathname).toBe('/my/ai');
  for (const next of bad) {
    const r = await login(next);
    expect(r.url.origin, next).toBe(BASE);
    expect(r.outside, next).toEqual([]);
  }
});
