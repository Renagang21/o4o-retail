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
