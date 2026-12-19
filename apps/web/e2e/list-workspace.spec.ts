import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

test('회원 목록은 현재 쪽만 고르고 단건 작업과 직접 링크를 유지한다', async ({ page }) => {
  await signUp(page.request, 'list-member');
  const posts = Array.from({ length: 21 }, (_, i) => ({
    id: String(i), title: `소식 ${i + 1}`, status: 'published', commentCount: 0, likeCount: 1,
    createdAt: '2026-12-18T00:00:00Z', forumSlug: 'shop', forumName: '매장',
  }));
  await page.route('**/api/community/me', (route) => route.fulfill({ json: { posts, comments: [] } }));
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/my/activity');
    const list = page.locator('.list-ws').filter({ has: page.getByRole('heading', { name: '내가 쓴 글' }) });
    const bar = list.getByRole('region', { name: '고른 항목 작업' });
    await list.getByLabel('소식 1 고르기', { exact: true }).check();
    const href = await list.getByRole('link', { name: '소식 1', exact: true }).getAttribute('href');
    expect(href).toBeTruthy();
    await expect(bar.getByRole('link', { name: '글 열기' })).toHaveAttribute('href', href!);
    await list.getByLabel('모두 고르기').check();
    await expect(bar).toContainText('20개 고름');
    await expect(bar.getByRole('link')).toHaveCount(0);
    await list.getByLabel('다음 쪽').click();
    await expect(bar).toHaveCount(0);
    await expect(list.getByLabel('소식 21 고르기')).not.toBeChecked();
    await list.getByLabel('이전 쪽').click();
    await expect(list.locator('input:checked')).toHaveCount(0);
  }
});

test('운영자 문의 내역·공지 소식은 표준 목록이고 거르기 조건이 주소에 남는다', async ({ page }) => {
  await signUp(page.request, 'list-inquiry');
  const made = await page.request.post('/api/inquiries', { data: { category: 'question', title: '목록 시험 문의', body: '표준 목록으로 보이는지 확인합니다.' } });
  expect(made.status(), await made.text()).toBe(201);
  const articles = [
    { id: 'a1', kind: 'notice', title: '공지 시험 글', summary: '요약', publishedAt: '2026-12-18T00:00:00Z' },
  ];
  await page.route('**/api/community/articles*', (route) => route.fulfill({ json: articles }));
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/my/support');
    const list = page.locator('.list-ws').filter({ has: page.getByRole('heading', { name: '운영자 문의 내역' }) });
    await expect(list).toContainText('목록 시험 문의');
    await expect(list).toContainText('표준 목록으로 보이는지 확인합니다.');
    if (process.env.E2E_CAPTURE_DIR) await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/my-support-${width}.png`, fullPage: true });
    await list.getByLabel('문의 상태').selectOption('closed');
    await expect(page).toHaveURL(/inquiries\.status=closed/);
    await expect(list).toContainText('이 상태의 문의가 없습니다.');
    await page.reload();
    await expect(page.getByLabel('문의 상태')).toHaveValue('closed');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

    await page.goto('/?go=community');
    const news = page.locator('.list-ws').filter({ has: page.getByRole('heading', { name: '공지·소식·자료' }) });
    await expect(news.getByRole('button', { name: '공지 시험 글' })).toBeVisible();
    if (process.env.E2E_CAPTURE_DIR) await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/community-${width}.png`, fullPage: true });
    await news.getByLabel('운영 글 종류').selectOption('notice');
    await expect(page).toHaveURL(/articles\.kind=notice/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
});
