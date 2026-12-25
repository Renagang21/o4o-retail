import { expect, request, test, type Page } from '@playwright/test';
import { ADMIN, BASE, activeOrg, signIn, signUp } from './helpers';

/*
 * 공용 체험(Demo) 안내 띠(o4o-management #36 12/24 2번). 합성 계정만 쓴다.
 * 서버의 Demo 판정(/api/me 의 demo·memberships[].demo)은 서버 보호 기능(개발 1, DEMO_PROTECT 기본 off) 몫이다.
 * 여기서는 응답에 그 칸을 더해 화면만 본다.
 *  - 일반 계정(기본): 띠가 없다
 *  - Demo 경영자: 매장 업무 공간·My Home 에 띠, Demo 소비자: 내 문의 화면에 띠. 휴대폰 폭에서도 넘치지 않는다
 */
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const asDemo = (page: Page, role: 'owner' | 'consumer') =>
  page.route('**/api/me', async (route) => {
    const res = await route.fetch();
    const me = await res.json();
    const memberships = role === 'owner' ? me.memberships.map((m: object) => ({ ...m, demo: true })) : me.memberships;
    route.fulfill({ response: res, json: { ...me, demo: true, memberships } });
  });

test('일반 계정에는 공용 체험 띠가 없다', async ({ page }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'demo-plain');
  const store = await activeOrg(page.request, admin, 'store', '일반 시험 매장');
  await page.goto(`/?org=${store}`);
  await expect(page.getByRole('tablist', { name: '업무 영역' })).toBeVisible();
  await expect(page.getByRole('note', { name: '공용 체험 계정 안내' })).toHaveCount(0);
  await page.goto('/my');
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await expect(page.getByRole('note', { name: '공용 체험 계정 안내' })).toHaveCount(0);
  await admin.dispose();
});

test('Demo 경영자: 업무 공간·My Home 에 띠(개인정보 금지·공유 고지·기본 자료 보호), 화면 폭', async ({ page }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'demo-owner');
  const store = await activeOrg(page.request, admin, 'store', '체험 시험 매장');
  await asDemo(page, 'owner');
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/?org=${store}`);
    const band = page.getByRole('note', { name: '공용 체험 계정 안내' });
    await expect(band).toBeVisible();
    await expect(band).toContainText('매장 경영자');
    await expect(band).toContainText('실제 개인정보는 넣지 마세요');
    await expect(band).toContainText('다른 체험자에게 보이고');
    await expect(band).toContainText('기본 시연 자료는 고치거나 지울 수 없습니다');
    await expect(band).toContainText('가상 PC 체험');
    expect(await overflow(page), `store @${width}`).toBeLessThanOrEqual(1);
    await page.goto('/my');
    await expect(page.getByRole('note', { name: '공용 체험 계정 안내' })).toBeVisible();
    expect(await overflow(page), `/my @${width}`).toBeLessThanOrEqual(1);
  }
  await admin.dispose();
});

test('Demo 소비자: 내 문의 화면에 띠, 화면 폭', async ({ page }) => {
  await signUp(page.request, 'demo-consumer');
  await asDemo(page, 'consumer');
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/my/messages');
    const band = page.getByRole('note', { name: '공용 체험 계정 안내' });
    await expect(band).toBeVisible();
    await expect(band).toContainText('소비자');
    await expect(band).toContainText('내 문의 화면에서');
    await expect(band).not.toContainText('가상 PC');
    expect(await overflow(page), `/my/messages @${width}`).toBeLessThanOrEqual(1);
  }
});
