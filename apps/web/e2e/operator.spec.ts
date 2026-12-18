import { expect, test } from '@playwright/test';
import { adminDuties, adminDutyLabel, adminScreens, allowedAdminWorks } from '@o4o-retail/shared';
import { ADMIN, BASE, call, signIn, signUp } from './helpers';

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

test('머리글 업무환경 전환: 전체 관리자는 /admin ↔ /operations 를 오가고, 업무 운영자에게는 보이지 않는다', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE });
  await signIn(ctx.request, ADMIN.email, ADMIN.password);
  const page = await ctx.newPage();
  await page.goto('/admin');
  const sw = page.getByRole('navigation', { name: '업무환경 바꾸기(머리글)' });
  await expect(sw.getByRole('button', { name: '전체 관리자' })).toHaveAttribute('aria-current', 'page');
  await sw.getByRole('button', { name: '업무 운영' }).click();
  await expect(page).toHaveURL(/\/operations$/);
  await expect(sw.getByRole('button', { name: '업무 운영' })).toHaveAttribute('aria-current', 'page');
  await sw.getByRole('button', { name: '전체 관리자' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await ctx.close();

  const op = await browser.newContext({ baseURL: BASE });
  await signIn(op.request, 'e2e-op-support@example.test', 'e2e-operator-password-1');
  const p2 = await op.newPage();
  await p2.goto('/operations');
  await expect(p2.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(p2.getByRole('navigation', { name: '업무환경 바꾸기(머리글)' })).toHaveCount(0);
  await op.close();
});

/*
 * 커뮤니티 포럼 보관(R2): 운영 화면 포럼 목록 ⋯ → 보관(확인) → 회원 목록에서 사라짐 → 되살리기
 */
test('운영 커뮤니티: 포럼 보관·되살리기', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
  await signIn(ctx.request, ADMIN.email, ADMIN.password);
  const slug = `r2-${Date.now().toString(36)}`;
  await call(ctx.request, 'POST', '/api/admin/community/forums', { body: { slug, name: `보관 시험 포럼 ${slug}`, kind: 'open', description: '' } });
  const page = await ctx.newPage();
  await page.goto('/operations/content/community');
  const table = page.getByRole('table', { name: '포럼' });
  const row = table.getByRole('row').filter({ hasText: slug });
  await expect(row).toContainText('운영 중');
  await row.getByRole('button', { name: /업무/ }).click();
  await page.getByRole('menuitem', { name: '보관' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '보관' }).click();
  // 포럼 이름에도 '보관'이 들어 있으므로 상태가 바뀐 것은 '운영 중'이 사라진 것으로 확인한다(보관 완료 전 다음 단계로 넘어가지 않게)
  await expect(row).not.toContainText('운영 중');
  expect((await call<{ slug: string }[]>(ctx.request, 'GET', '/api/community/forums')).some((f) => f.slug === slug)).toBe(false);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await row.getByRole('button', { name: /업무/ }).click();
  await page.getByRole('menuitem', { name: '되살리기' }).click();
  await expect(row).toContainText('운영 중');
  expect((await call<{ slug: string }[]>(ctx.request, 'GET', '/api/community/forums')).some((f) => f.slug === slug)).toBe(true);
  await ctx.close();
});

/*
 * 회원 탈퇴 처리: 행 메뉴 → 처리 사유 입력 창(사유 없이는 처리 단추가 눌리지 않고, 취소하면 아무것도 하지 않음) → 탈퇴
 */
test('관리자 회원 탈퇴 처리: 처리 사유를 받아 보낸다', async ({ browser }) => {
  const member = await browser.newContext({ baseURL: BASE });
  const { email } = await signUp(member.request, 'withdraw-me');
  await member.close();
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
  await signIn(ctx.request, ADMIN.email, ADMIN.password);
  const page = await ctx.newPage();
  await page.goto(`/admin/users?users.q=${encodeURIComponent(email)}`);
  const row = page.getByRole('row').filter({ hasText: email });
  await expect(row).toContainText('이용 중');
  const dlg = page.getByRole('dialog');
  await row.getByRole('button', { name: /업무/ }).click();
  await page.getByRole('menuitem', { name: '탈퇴 처리' }).click();
  await expect(dlg.getByRole('button', { name: '탈퇴 처리' })).toBeDisabled();
  await dlg.getByRole('button', { name: '취소' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(row).toContainText('이용 중');
  await row.getByRole('button', { name: /업무/ }).click();
  await page.getByRole('menuitem', { name: '탈퇴 처리' }).click();
  await dlg.getByLabel(/처리 사유/).fill('로그인 수단이 없어 다시 가입하려는 본인 요청');
  if (process.env.E2E_CAPTURE_DIR) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/withdraw-${width}.png` });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  await dlg.getByRole('button', { name: '탈퇴 처리' }).click();
  await expect(page.getByText(email)).toHaveCount(0);
  await expect(page.locator('.note-error')).toHaveCount(0);
  await ctx.close();
});
