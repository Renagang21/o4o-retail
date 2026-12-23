import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ADMIN, BASE, call, signIn, signUp } from './helpers';

/*
 * 포럼 개설자가 자기 글을 공지로 올리고 내린다(o4o-management #43).
 * 공개 포럼 개설 신청 → 운영자 승인 → 개설자 글 → 공지로 올리기 → 목록 맨 위 '공지' → 공지에서 내리기 → 글·댓글 그대로.
 * 일반 회원 화면에는 공지 단추가 없다(서버 차단은 API 시험 community.test.ts). PC(1280)·휴대폰(390) 둘 다 본다.
 */
let admin: APIRequestContext;
test.beforeAll(async () => {
  admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
});
test.afterAll(async () => {
  await admin.dispose();
});

const shot = async (page: Page, name: string, size: string) => {
  if (process.env.E2E_CAPTURE_DIR) await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/${name}-${size}.png` });
};

for (const [size, width, height] of [['pc', 1280, 900], ['phone', 390, 844]] as const) {
  test(`개설자 본인 글 공지로 올리기 → 내리기, 일반 회원에게는 단추 없음 (${size})`, async ({ page, browser }) => {
    await page.setViewportSize({ width, height });
    const tag = randomUUID().slice(0, 6);
    const slug = `notice-${tag}`;
    const forumName = `${tag} 동네 가게 이야기`;
    await signUp(page.request, `e2e-fcreator-${size}`);
    const req = await call<{ id: string }>(page.request, 'POST', '/api/community/forum-requests', { body: { name: forumName, slug, kind: 'open', description: '' } });
    await call(admin, 'POST', `/api/admin/community/forum-requests/${req.id}/approve`, { body: {} });
    const mine = await call<{ id: string }>(page.request, 'POST', `/api/community/forums/${slug}/posts`, { body: { title: '이번 주 모임 안내', body: '금요일 저녁 7시' } });

    const otherCtx = await browser.newContext({ baseURL: BASE, viewport: { width, height } });
    const op = await otherCtx.newPage();
    await signUp(op.request, `e2e-fmember-${size}`);
    await call(op.request, 'POST', `/api/community/posts/${mine.id}/comments`, { body: { body: '참석합니다' } });
    await call(op.request, 'POST', `/api/community/forums/${slug}/posts`, { body: { title: '회원이 쓴 나중 글', body: '내용' } });

    // 개설자: 내 글 → 공지로 올리기
    await page.goto('/?go=community');
    await page.getByRole('button', { name: forumName }).first().click();
    await page.getByRole('button', { name: '이번 주 모임 안내' }).first().click();
    await expect(page.getByRole('heading', { name: '이번 주 모임 안내' })).toBeVisible();
    await page.getByRole('button', { name: '공지로 올리기' }).click();
    await expect(page.getByRole('button', { name: '공지에서 내리기' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /공지\s*이번 주 모임 안내/ })).toBeVisible();
    await shot(page, 'forum-notice-post', size);

    // 남의 글에는 공지 단추가 없다
    await page.getByRole('button', { name: '목록' }).click();
    await page.getByRole('button', { name: '회원이 쓴 나중 글' }).first().click();
    await expect(page.getByRole('heading', { name: '회원이 쓴 나중 글' })).toBeVisible();
    await expect(page.getByRole('button', { name: '공지로 올리기' })).toHaveCount(0);
    await page.getByRole('button', { name: '목록' }).click();

    // 회원 화면: 목록 맨 위에 공지, 공지 단추 없음
    await op.goto('/?go=community');
    await op.getByRole('button', { name: forumName }).first().click();
    const firstTitle = op.getByRole('button', { name: /이번 주 모임 안내|회원이 쓴 나중 글/ }).first();
    await expect(firstTitle).toHaveText('이번 주 모임 안내');
    await expect(op.getByText('공지', { exact: true }).first()).toBeVisible();
    await shot(op, 'forum-notice-list', size);
    await firstTitle.click();
    await expect(op.getByRole('heading', { name: /이번 주 모임 안내/ })).toBeVisible();
    await expect(op.getByRole('button', { name: '공지로 올리기' })).toHaveCount(0);
    await expect(op.getByRole('button', { name: '공지에서 내리기' })).toHaveCount(0);
    await expect(op.getByRole('button', { name: '가리기' })).toHaveCount(0);

    // 개설자: 공지에서 내리기 → 글·댓글 그대로, 일반 글 순서로
    await page.getByRole('button', { name: '이번 주 모임 안내' }).first().click();
    await page.getByRole('button', { name: '공지에서 내리기' }).click();
    await expect(page.getByRole('button', { name: '공지로 올리기' })).toBeVisible();
    await expect(page.getByText('금요일 저녁 7시')).toBeVisible();
    await expect(page.getByText('참석합니다')).toBeVisible();
    await expect(page.getByRole('heading', { name: '댓글 1' })).toBeVisible();
    await page.getByRole('button', { name: '목록' }).click();
    await expect(page.getByRole('button', { name: /이번 주 모임 안내|회원이 쓴 나중 글/ }).first()).toHaveText('회원이 쓴 나중 글');
    await expect(page.getByRole('button', { name: '이번 주 모임 안내' })).toHaveCount(1);
    await expect(page.getByText('공지', { exact: true })).toHaveCount(0);
    await shot(page, 'forum-notice-unpinned', size);
    await otherCtx.close();
  });
}
