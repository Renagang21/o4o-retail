import { expect, request, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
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

/** rt 대표 주소에서 가입·로그인한 회원(약관·나이 확인까지) */
async function rtMember(page: Page, label: string) {
  const email = `rt-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const made = await fetch(`${BASE}/__e2e/users`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, name: `rt ${label}` }) });
  expect(made.status).toBe(200);
  await page.goto(`${at()}/about`);
  expect((await post(page, '/api/auth/sign-in/email', { email, password: PASSWORD })).status).toBe(200);
  expect((await post(page, '/api/me/policy-acceptances', { documentIds: [], ageConfirmed: true })).status).toBe(200);
  return email;
}

/** rt 에서 사업체를 만들고 운영자가 승인한다 */
async function rtOrg(page: Page, kind: 'store' | 'supplier' | 'cooperative', name: string) {
  const created = await post(page, '/api/organizations', { kind, name });
  expect(created.status, created.body).toBe(201);
  const orgId = JSON.parse(created.body).id as string;
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  expect((await admin.post(`/api/admin/organizations/${orgId}/approve`, { headers: { origin: BASE } })).ok()).toBe(true);
  await admin.dispose();
  return orgId;
}

test('retailtok 브랜드: 파비콘·홈 화면 아이콘·공유 정보·화면 로고가 retailtok 것이다(O4O Retail 자산과 분리)', async ({ page }) => {
  // rt.test 는 브라우저의 주소 풀이로만 열린다: 그 주소의 화면 안에서 받아 본다
  const expected = readFileSync(new URL('../public/brand/retailtok/v1/favicon.ico', import.meta.url)).toString('base64');
  for (const origin of [at(), at('admin')]) {
    await page.goto(`${origin}/brand/retailtok/v1/site.webmanifest`);
    const got = await page.evaluate(async () => {
      const html = await (await fetch('/')).text();
      const manifest = (await (await fetch('/brand/retailtok/v1/site.webmanifest')).json()) as { name: string; icons: { src: string }[] };
      const icons = await Promise.all(manifest.icons.map(async (i) => (await fetch(i.src)).status));
      const ico = new Uint8Array(await (await fetch('/favicon.ico')).arrayBuffer());
      let bin = '';
      for (const b of ico) bin += String.fromCharCode(b);
      return { html, name: manifest.name, icons, ico: btoa(bin) };
    });
    expect(got.html, origin).toContain('<title>retailtok</title>');
    expect(got.html, origin).toContain('href="/brand/retailtok/v1/favicon-32.png"');
    expect(got.html, origin).toContain('rel="manifest" href="/brand/retailtok/v1/site.webmanifest"');
    expect(got.html, origin).toContain(`content="${at()}/brand/retailtok/v1/og-image.png"`);
    expect(got.html, origin).not.toContain('/brand/v1/');
    expect(got.html, origin).not.toContain('O4O Retail');
    expect(got.name).toBe('retailtok');
    expect(got.icons).toEqual([200, 200, 200]);
    // 주소 없이 찾는 /favicon.ico 도 retailtok 것
    expect(got.ico === expected, origin).toBe(true);
  }
  await page.goto(`${at()}/about`);
  await expect(page).toHaveTitle('retailtok');
  await expect(page.locator('img.brand-mark').first()).toHaveAttribute('src', '/brand/retailtok/v1/logo-96.png');
});

test('retailtok 전체 서비스 공간: My Home·서비스 전환·공동 공간·사업체 업무가 모두 대표 주소의 진입 값으로 이어진다', async ({ page }) => {
  test.setTimeout(120_000);
  await rtMember(page, 'all');
  const store = await rtOrg(page, 'store', 'rt 공간 매장');
  const supplier = await rtOrg(page, 'supplier', 'rt 공간 공급자');
  const coop = await rtOrg(page, 'cooperative', 'rt 공간 협업체');

  // My Home: 사업체마다 대표 주소 ?org=, 함께 쓰는 서비스는 진입 값. 공간 하위 주소(community.·funding.·campaign.)로 가지 않는다
  await page.goto(`${at()}/my/services`);
  for (const [name, id] of [['rt 공간 매장', store], ['rt 공간 공급자', supplier], ['rt 공간 협업체', coop]] as const) {
    await expect(page.locator('.notice-list li', { hasText: name }).getByRole('link', { name: '업무 공간으로' })).toHaveAttribute('href', `${at()}/?org=${id}`);
  }
  const shared = page.locator('.place-grid');
  await expect(shared.getByRole('link', { name: /커뮤니티/ })).toHaveAttribute('href', '/?go=community');
  await expect(shared.getByRole('link', { name: /크리에이터 캠페인/ })).toHaveAttribute('href', '/?go=creator');
  await expect(shared.getByRole('link', { name: /펀딩/ })).toHaveAttribute('href', `/?org=${store}&item=fundings`);
  expect(await page.content()).not.toMatch(/(community|funding|campaign|store|supplier|coop)\.rt\.test/);

  // 상단 서비스 전환: 같은 곳들
  await page.getByRole('button', { name: '서비스 ▾' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: /rt 공간 공급자/ })).toHaveAttribute('href', `${at()}/?org=${supplier}`);
  await expect(menu.getByRole('menuitem', { name: /커뮤니티/ })).toHaveAttribute('href', '/?go=community');
  await expect(menu.getByRole('menuitem', { name: /펀딩/ })).toHaveAttribute('href', `/?org=${store}&item=fundings`);
  await page.keyboard.press('Escape');

  // 각 공간으로 실제 이동: 사업체 업무
  for (const [name, id] of [['rt 공간 매장', store], ['rt 공간 공급자', supplier], ['rt 공간 협업체', coop]] as const) {
    await page.goto(`${at()}/?org=${id}`);
    await expect(page).toHaveURL(new RegExp(`^${at()}/`));
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.locator('.topbar')).not.toContainText('개발용');
  }
  // 펀딩: 매장의 펀딩 업무가 바로 열린다(한 주소 체계에서는 펀딩·캠페인 업무도 사업체 화면 안에서)
  await page.goto(`${at()}/?org=${store}&item=fundings`);
  await expect(page.getByRole('heading', { name: 'rt 공간 매장' })).toBeVisible();
  await expect(page.getByRole('tab', { name: '펀딩', selected: true })).toBeVisible();
  // 공급자의 크리에이터 캠페인 업무도 이 주소에서
  await page.goto(`${at()}/?org=${supplier}&item=campaigns`);
  await expect(page.getByRole('tab', { name: '크리에이터 캠페인', selected: true })).toBeVisible();
  // 크리에이터(개인)
  await page.goto(`${at()}/?go=creator`);
  await expect(page.getByRole('heading', { name: '크리에이터', exact: true })).toBeVisible();
  // 커뮤니티
  await page.goto(`${at()}/?go=community`);
  await expect(page).toHaveURL(new RegExp(`^${at()}/`));
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.locator('.work-main')).toContainText('커뮤니티');

  // 로고: 대표 주소 하나 체계에서는 '/' 가 업무 공간이라 공개 홈페이지(/about)로 간다
  await expect(page.locator('.topbar').getByRole('link', { name: 'retailtok 대표 홈' })).toHaveAttribute('href', '/about');
  await page.goto(`${at()}/about`);
  await expect(page.locator('.pub-brand')).toBeVisible();
  // My Home 으로 돌아오기
  await page.goto(`${at()}/?org=${store}`);
  await page.locator('.topbar .my-home-btn').click();
  await expect(page).toHaveURL(`${at()}/my`);
});

test('retailtok 커뮤니티 글 링크(My Home 활동·알림 메일)는 대표 주소 ?go=community 로 그 글을 연다', async ({ page }) => {
  await rtMember(page, 'post');
  const slug = `rt-${randomUUID().slice(0, 6)}`;
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  const forum = await admin.post('/api/admin/community/forums', { headers: { origin: BASE }, data: { name: 'rt 시험 포럼', slug, description: '', kind: 'open' } });
  expect(forum.status(), await forum.text()).toBe(201);
  await admin.dispose();
  const made = await post(page, `/api/community/forums/${slug}/posts`, { title: 'rt 글 링크 시험', body: '본문', type: 'discussion' });
  expect(made.status, made.body).toBe(201);
  const postId = JSON.parse(made.body).id as string;

  await page.goto(`${at()}/my/activity`);
  const link = page.getByRole('link', { name: 'rt 글 링크 시험' });
  await expect(link).toHaveAttribute('href', `/?go=community&post=${postId}&forum=${slug}`);
  await expect(page.getByRole('link', { name: '커뮤니티', exact: true })).toHaveAttribute('href', '/?go=community');
  await link.click();
  await expect(page).toHaveURL(new RegExp(`^${at()}/\\?go=community`));
  await expect(page.getByRole('heading', { name: 'rt 글 링크 시험' })).toBeVisible();
});

test('retailtok 권한·로그인 흐름: 로그인 전 진입 값은 로그인 뒤로 이어지고, 남의 사업체·운영 관리는 열리지 않는다', async ({ browser }) => {
  // 로그인 전 커뮤니티·크리에이터·사업체 진입 → 로그인 화면(돌아올 곳 유지)
  const anon = await browser.newPage();
  for (const q of ['?go=community', '?go=creator', '?org=x']) {
    await anon.goto(`${at()}/${q}`);
    await expect(anon).toHaveURL(`${at()}/login?next=${encodeURIComponent(`/${q}`)}`);
  }
  // 운영 관리: admin. 은 관리자 전용 Google 로그인만(일반 로그인 화면 없음)
  await anon.goto(`${at()}/admin`);
  await expect(anon).toHaveURL(new RegExp(`^${at('admin')}/admin`));
  await expect(anon.getByRole('button', { name: /Google/ })).toBeVisible();
  await anon.close();

  // 사업체 없는 일반 회원: 펀딩 없음, 남의 사업체 주소는 안내만, 관리자 화면 접근 불가
  const owner = await browser.newPage();
  await rtMember(owner, 'owner');
  const store = await rtOrg(owner, 'store', 'rt 남의 매장');
  await owner.close();
  const page = await browser.newPage();
  await rtMember(page, 'plain');
  await page.goto(`${at()}/my`);
  await expect(page.locator('.place-grid').getByRole('link', { name: /커뮤니티/ })).toBeVisible();
  await expect(page.locator('.place-grid').getByRole('link', { name: /펀딩/ })).toHaveCount(0);
  await page.goto(`${at()}/?org=${store}`);
  await expect(page.getByRole('alert')).toContainText('이용할 수 있는 사업체가 아닙니다');
  await expect(page.getByRole('heading', { name: 'rt 남의 매장' })).toHaveCount(0);
  const asAdmin = await page.evaluate(async () => (await fetch('/api/admin/organizations', { credentials: 'include' })).status);
  expect([401, 403, 404]).toContain(asAdmin);
  await page.close();
});
