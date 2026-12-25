import { expect, test, type Page } from '@playwright/test';
import { PASSWORD, mailLink, signUp } from './helpers';

/*
 * 공개 홈페이지 로그인 팝업(o4o-management #45 8055624947).
 * - 상단 '로그인'·'회원가입'은 같은 화면 위에 팝업을 띄우고, 주소(/login·/signup)는 그대로다(새 탭·직접 진입은 화면).
 * - 팝업 본문은 /login 과 같다(소셜·이메일·회원가입·비밀번호 찾기). 휴대폰 폭에서도 가로로 넘치지 않는다.
 * - 이메일 로그인 뒤 같은 화면이 로그인 상태로 다시 열린다. My Home 비밀번호는 등록 이메일 링크로 바꾼다.
 */
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shots = process.env.LOGIN_POPUP_SHOTS;
/** 소셜 로그인이 켜진 서버에서만 이메일 칸이 접혀 있다(시험 서버는 소셜이 없어 처음부터 펼침) */
const openEmail = async (dialog: ReturnType<Page['getByRole']>) => {
  const toggle = dialog.getByRole('button', { name: /이메일로 로그인/ });
  if (await toggle.count()) await toggle.click();
};

test('홈페이지 로그인 팝업: 화면 폭·닫기·주소 유지·이메일 로그인 뒤 같은 화면', async ({ page, browser }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/about');
    if (width < 640) await page.getByRole('button', { name: '메뉴' }).click();
    const link = page.getByRole('banner').getByRole('link', { name: '로그인', exact: true });
    await expect(link).toHaveAttribute('href', '/login');
    await link.click();
    const dialog = page.getByRole('dialog', { name: '로그인' });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/about$/);
    await expect(dialog.getByRole('tab', { name: '회원가입' })).toBeVisible();
    await openEmail(dialog);
    await expect(dialog.getByLabel('이메일')).toBeVisible();
    expect(await overflow(page), `popup @${width}`).toBeLessThanOrEqual(1);
    if (shots) await page.screenshot({ path: `${shots}/login-popup-${width}.png` });
    await dialog.getByRole('button', { name: '닫기' }).click();
    await expect(dialog).toHaveCount(0);
  }
  // 회원가입 단추는 가입 탭으로 연다
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('banner').getByRole('link', { name: '회원가입', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '회원가입' }).getByRole('tab', { name: '회원가입' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // 이메일 로그인 → 같은 화면이 로그인 상태로
  const other = await browser.newContext();
  const { email } = await signUp(other.request, 'popup');
  const password = PASSWORD;
  await other.close();
  await page.getByRole('banner').getByRole('link', { name: '로그인', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '로그인' });
  await openEmail(dialog);
  await dialog.getByLabel('이메일').fill(email);
  await dialog.getByLabel('비밀번호').fill(password);
  await dialog.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('banner').getByRole('link', { name: '로그인', exact: true })).toHaveCount(0);

  // My Home: 현재 비밀번호 칸 없이 등록 이메일 링크
  await page.goto('/my/profile');
  await expect(page.getByLabel('현재 비밀번호')).toHaveCount(0);
  await page.getByRole('button', { name: '비밀번호 변경 링크 받기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '링크를 보냈습니다' })).toBeVisible();
  if (shots) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({ path: `${shots}/my-profile-${width}.png`, fullPage: true });
    }
  }
  // 메일 링크 → 기존 재설정 화면 → 새 비밀번호. 서버가 모든 기기의 로그인을 끊으므로 새 비밀번호로 다시 로그인한다
  const link = new URL((await mailLink(email))!);
  await page.goto(link.pathname + link.search);
  if (!page.url().includes('/reset-password')) await page.waitForURL(/\/reset-password/);
  const next = 'popup-new-password-1';
  await page.getByRole('textbox', { name: '새 비밀번호', exact: true }).fill(next);
  await page.getByRole('textbox', { name: '새 비밀번호 확인' }).fill(next);
  await page.getByRole('button', { name: '비밀번호 바꾸기' }).click();
  await expect(page.getByRole('link', { name: /로그인/ }).first()).toBeVisible();
  const relogin = await page.context().request.post('/api/auth/sign-in/email', { headers: { origin: new URL(page.url()).origin }, data: { email, password: next } });
  expect(relogin.status(), await relogin.text()).toBe(200);
  // 현재 비밀번호로 바꾸는 옛 경로는 서버가 막는다(1팀 A)
  const old = await page.context().request.post('/api/auth/change-password', { headers: { origin: new URL(page.url()).origin }, data: { currentPassword: next, newPassword: 'another-password-2' } });
  expect(old.status()).toBe(403);
  expect(await old.text()).toContain('PASSWORD_CHANGE_BY_EMAIL');
});

test('/login 직접 진입은 지금처럼 화면이다(팝업 아님)', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: '로그인' })).toHaveAttribute('aria-selected', 'true');
});

test('공용 체험 계정 버튼: 서버가 값을 줄 때만 보이고 기존 이메일 로그인으로 들어간다(AI 연결 로그인에는 없음)', async ({ page, browser }) => {
  // 서버 조건 확인(보호·Demo 지정·비밀번호 일치)은 API 시험(demo-login-button)이 본다. 여기서는 응답에 합성 값을 더해 화면만 본다
  const other = await browser.newContext();
  const { email } = await signUp(other.request, 'demo-btn');
  await other.close();
  await page.goto('/about');
  await page.getByRole('banner').getByRole('link', { name: '로그인', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '로그인' }).getByRole('button', { name: '공용 체험 계정으로 둘러보기' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.route('**/api/public/features', async (route) => {
    const res = await route.fetch();
    route.fulfill({ response: res, json: { ...(await res.json()), demoLogin: { email, password: PASSWORD } } });
  });
  await page.goto('/login?client_id=abc&response_type=code');
  await expect(page.getByRole('tab', { name: '로그인' })).toBeVisible();
  await expect(page.getByRole('button', { name: '공용 체험 계정으로 둘러보기' })).toHaveCount(0);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/about');
    if (width < 640) await page.getByRole('button', { name: '메뉴' }).click();
    await page.getByRole('banner').getByRole('link', { name: '로그인', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '로그인' });
    await expect(dialog.getByRole('button', { name: '공용 체험 계정으로 둘러보기' })).toBeVisible();
    await expect(dialog.getByText('여러 사람이 함께 쓰는 체험 계정')).toBeVisible();
    expect(await overflow(page), `demo button @${width}`).toBeLessThanOrEqual(1);
    if (shots) await page.screenshot({ path: `${shots}/demo-button-${width}.png` });
    await dialog.getByRole('button', { name: '닫기' }).click();
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('banner').getByRole('link', { name: '로그인', exact: true }).click();
  await page.getByRole('dialog', { name: '로그인' }).getByRole('button', { name: '공용 체험 계정으로 둘러보기' }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('banner').getByRole('link', { name: '로그인', exact: true })).toHaveCount(0);
});
