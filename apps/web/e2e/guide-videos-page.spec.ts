import { expect, request, test, type Page } from '@playwright/test';
import { ADMIN, BASE, signIn } from './helpers';

/*
 * 영상 가이드 실제 화면(o4o-management #46): 운영자가 기존 운영 글(종류 guide)로 등록·교체·게시 해제한 영상이
 * 비로그인 /guide/videos 에 PC·휴대폰으로 보이고, 홈 Hero '영상 가이드' 단추로 들어간다.
 * 합성 자료(가상 영상 ID)만 쓰고, 유튜브 주소는 시험 안에서 가짜 응답으로 막는다(외부 접속 없음).
 * 끝나면 게시를 해제해 다른 시험 화면에 남지 않게 한다.
 */
async function stubYoutube(page: Page) {
  await page.route(/^https:\/\/www\.youtube-nocookie\.com\//, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title><body>stub player</body>' }));
  await page.route(/^https:\/\/([a-z]+\.)?(youtube\.com|youtu\.be|ytimg\.com|googlevideo\.com)\//, (r) => r.abort());
}

const guide = (title: string, linkUrl: string, published = true) => ({ kind: 'guide', title, summary: '[시험] 화면 확인용 설명', body: '', linkUrl, published });

test('영상 가이드: 등록·교체·게시 해제가 비로그인 화면에 그대로 보이고, 홈 단추로 들어간다(PC·휴대폰)', async ({ page }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  const save = async (path: string, data: unknown) => {
    const res = await admin.post(path, { headers: { origin: BASE }, data });
    expect(res.ok(), await res.text()).toBe(true);
    return (await res.json()) as { id: string };
  };
  // 일반 운영 글(공지)은 영상 가이드 화면에 나오지 않는다
  const notice = await save('/api/admin/community/articles', { kind: 'notice', title: '[시험] 일반 공지(가이드 아님)', summary: '', body: '본문', linkUrl: null, published: true });
  const a = await save('/api/admin/community/articles', guide('[시험] 매장 첫 설정', 'https://youtu.be/E2eGuideA01'));
  const b = await save('/api/admin/community/articles', guide('[시험] 상품 등록하기', 'https://www.youtube.com/watch?v=E2eGuideB02'));
  const draft = await save('/api/admin/community/articles', guide('[시험] 아직 안 올린 영상', 'https://www.youtube.com/watch?v=E2eGuideD03', false));

  await stubYoutube(page);
  try {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      // 홈 Hero 의 '영상 가이드' 단추 → 목록
      await page.goto('/');
      const btn = page.locator('.pub-hero').getByRole('link', { name: '영상 가이드', exact: true });
      await expect(btn).toBeVisible();
      await btn.click();
      await expect(page).toHaveURL(`${BASE}/guide/videos`);
      await expect(page.getByRole('heading', { level: 1, name: /영상 가이드/ })).toBeVisible();

      const items = page.getByRole('list', { name: '영상 가이드 목록' }).getByRole('listitem');
      await expect(items.getByRole('heading', { name: '[시험] 매장 첫 설정' })).toBeVisible();
      await expect(items.getByRole('heading', { name: '[시험] 상품 등록하기' })).toBeVisible();
      await expect(page.getByText('[시험] 아직 안 올린 영상')).toHaveCount(0);
      await expect(page.getByText('[시험] 일반 공지(가이드 아님)')).toHaveCount(0);
      // 재생은 유튜브 개인정보 강화 모드 임베드, 자동재생 없음, 원 시청 주소 링크
      const frameA = items.filter({ hasText: '[시험] 매장 첫 설정' }).locator('iframe');
      await expect(frameA).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/E2eGuideA01?rel=0&playsinline=1');
      expect(await frameA.getAttribute('allow')).not.toContain('autoplay');
      await expect(items.filter({ hasText: '[시험] 매장 첫 설정' }).getByRole('link', { name: /YouTube에서 보기/ })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=E2eGuideA01');
      // 가로 넘침 없음, 휴대폰은 한 줄에 하나
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      const boxes = await items.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
      if (width === 390) expect(new Set(boxes).size).toBe(boxes.length);
      if (process.env.CAPTURE_DIR) await page.screenshot({ path: `${process.env.CAPTURE_DIR}/guide-videos-page-${width}.png`, fullPage: true });
      if (process.env.CAPTURE_DIR) {
        await page.goto('/');
        await page.screenshot({ path: `${process.env.CAPTURE_DIR}/guide-home-hero-${width}.png` });
      }
    }

    // 교체: 같은 글의 제목·주소를 바꾸면 화면도 바뀐다
    await save(`/api/admin/community/articles/${a.id}`, guide('[시험] 매장 첫 설정(새 판)', 'https://www.youtube.com/watch?v=E2eGuideN09'));
    await page.goto('/guide/videos');
    const replaced = page.getByRole('listitem').filter({ hasText: '[시험] 매장 첫 설정(새 판)' });
    await expect(replaced.locator('iframe')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/E2eGuideN09?rel=0&playsinline=1');
    await expect(page.getByRole('heading', { name: '[시험] 매장 첫 설정', exact: true })).toHaveCount(0);

    // 게시 해제: 목록에서 빠지고, 모두 빠지면 빈 안내
    await save(`/api/admin/community/articles/${b.id}`, guide('[시험] 상품 등록하기', 'https://www.youtube.com/watch?v=E2eGuideB02', false));
    await page.reload();
    await expect(page.getByRole('heading', { name: '[시험] 상품 등록하기' })).toHaveCount(0);
    await save(`/api/admin/community/articles/${a.id}`, guide('[시험] 매장 첫 설정(새 판)', 'https://www.youtube.com/watch?v=E2eGuideN09', false));
    await page.reload();
    await expect(page.getByRole('status').filter({ hasText: '아직 등록된 영상 가이드가 없습니다.' })).toBeVisible();
  } finally {
    // 다른 시험 화면에 남지 않게 모두 게시 해제
    for (const [id, t, u] of [[a.id, '[시험] 매장 첫 설정(새 판)', 'https://www.youtube.com/watch?v=E2eGuideN09'], [b.id, '[시험] 상품 등록하기', 'https://www.youtube.com/watch?v=E2eGuideB02'], [draft.id, '[시험] 아직 안 올린 영상', 'https://www.youtube.com/watch?v=E2eGuideD03']] as const) {
      await admin.post(`/api/admin/community/articles/${id}`, { headers: { origin: BASE }, data: guide(t, u, false) });
    }
    await admin.post(`/api/admin/community/articles/${notice.id}`, { headers: { origin: BASE }, data: { kind: 'notice', title: '[시험] 일반 공지(가이드 아님)', summary: '', body: '본문', linkUrl: null, published: false } });
    await admin.dispose();
  }
});
