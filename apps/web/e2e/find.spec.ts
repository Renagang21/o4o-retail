import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ADMIN, BASE, PASSWORD, activeOrg, call, signIn, signUp } from './helpers';

/**
 * 공동 매장 찾기(WO-O4O-RETAIL-JOINT-STORE-SEARCH-V1): 로그인 없이 찾기 → 문의하기 →
 * 그 서비스의 로그인 → 첫 동의(만 14세 이상) → 원래 매장의 문의 화면으로 돌아와 문의를 보낸다.
 * 상대 서비스 합치기·장애는 API 통합 시험(joint-store-search.test.ts)이 본다.
 */

const tag = randomUUID().slice(0, 6);
let admin: APIRequestContext;
let owner: APIRequestContext;
let slug: string;
const storeName = `찾기${tag} 상회`;

test.beforeAll(async () => {
  admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  owner = await request.newContext({ baseURL: BASE });
  await signUp(owner, 'e2e-find');
  const org = await activeOrg(owner, admin, 'store', storeName);
  await call(owner, 'POST', '/api/org/profile', { org, body: { address: '서울시 가상구 찾기로 3' } });
  slug = `find-${tag}`;
  await call(owner, 'POST', '/api/org/site', { org, body: { slug, title: `${storeName} 홈페이지`, intro: `곡물차${tag} 전문\n동네 배달 상담`, enabled: true } });
});

test('로그인 없이 매장을 찾고, 문의하기 → 로그인 → 첫 동의 → 그 매장 문의 화면으로 돌아와 보낸다', async ({ page }) => {
  // 처음 쓰는 손님: 인증을 마친 이메일 계정(만 14세 이상 확인은 아직 없음)
  const email = `find-guest-${tag}@example.test`;
  expect((await page.request.post(`${BASE}/__e2e/users`, { data: { email, password: PASSWORD, name: '찾기 손님' } })).status()).toBe(200);

  await page.goto('/');
  await page.getByRole('link', { name: '매장 찾기' }).first().click();
  await expect(page).toHaveURL(/\/find$/);
  await expect(page.getByText('매장 이름, 상품, 지역(동네 이름)으로 찾아 보세요.')).toBeVisible();

  // 없는 말: 안내 문구
  await page.getByLabel('찾을 말(2~50자)').fill(`없는말${tag}`);
  await page.getByRole('button', { name: '찾기', exact: true }).click();
  await expect(page.getByText(/검색 결과가 없습니다\. 매장에서 취급하는 모든 상품이 등록되어 있지는 않습니다\./)).toBeVisible();

  // 여러 줄 소개의 낱말로 찾는다. 검색어는 주소에 남아 새로 고침해도 그대로
  await page.getByLabel('찾을 말(2~50자)').fill(`곡물차${tag}`);
  await page.getByRole('button', { name: '찾기', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: storeName });
  await expect(row).toContainText('서울시 가상구 찾기로 3');
  await expect(row).toContainText('O4O Retail');
  await expect(page).toHaveURL(new RegExp(`find\\.q=${encodeURIComponent(`곡물차${tag}`)}`));
  await page.reload();
  await expect(page.getByLabel('찾을 말(2~50자)')).toHaveValue(`곡물차${tag}`);
  await expect(page.getByRole('link', { name: storeName })).toHaveAttribute('href', new RegExp(`/pub/h/${slug}$`));

  // 문의하기 → 로그인(가려던 곳을 들고) → 첫 동의 → 원래 매장 문의 화면
  await page.getByRole('button', { name: `${storeName} 문의하기` }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel('비밀번호').fill(PASSWORD);
  await page.getByRole('button', { name: '로그인', exact: true }).last().click();
  await page.getByRole('checkbox', { name: /만 14세 이상/ }).check();
  await page.getByRole('button', { name: '동의하고 계속' }).click();
  await expect(page).toHaveURL(new RegExp(`/my/messages\\?store=${slug}`));
  await expect(page.getByRole('heading', { name: `${storeName}에 문의하기` })).toBeVisible();
  await page.getByLabel(/보낼 글/).fill('곡물차 종류가 궁금합니다');
  await page.getByRole('button', { name: '보내기' }).click();
  await expect(page.getByRole('dialog')).toContainText('문의를 보냈습니다');
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();

  // 로그인한 회원은 My Home 메뉴에서 다시 매장 찾기로 간다
  await page.goto('/my');
  await page.getByRole('navigation', { name: 'My Home 메뉴' }).first().getByRole('link', { name: '매장 찾기', exact: true }).click();
  await expect(page).toHaveURL(/\/find$/);
  await expect(page.getByRole('heading', { name: '매장 찾기' })).toBeVisible();
});
