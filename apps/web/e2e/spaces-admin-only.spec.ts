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

test('retailtok 회원의 메인은 소개 화면이고 My Home은 개인 공간이다', async ({ page }) => {
  await rtMember(page, 'return-home');
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 880 });
    await page.goto(`${at()}/my`);
    const top = page.locator('.topbar');
    await expect(top.locator('.my-home-btn')).toBeVisible();
    const back = top.getByRole('link', { name: '메인', exact: true });
    await expect(back).toBeVisible();
    expect(await top.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (process.env.CAPTURE_DIR) await page.screenshot({ path: `${process.env.CAPTURE_DIR}/main-return-${width}.png` });
    await back.click();
    await expect(page).toHaveURL(`${at()}/`);
    await expect(page.locator('.pub-hero')).toBeVisible();
    await expect(page.locator('.pub-head .main-home-link')).toHaveCount(0);
    if (process.env.CAPTURE_DIR) await page.screenshot({ path: `${process.env.CAPTURE_DIR}/main-home-${width}.png` });
  }
  // 로그인 뒤에도 / 는 대표 홈이고, '내 매장'으로 업무 화면(/work)에 간다
  await page.locator('.pub-hero').getByRole('link', { name: '내 매장', exact: true }).click();
  await expect(page).toHaveURL(`${at()}/work`);
  await expect(page.locator('.topbar')).toBeVisible();
});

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

  // 옛 업무 주소(/?org=)는 업무 화면 주소(/work?org=)로 그대로 열린다
  await page.goto(`${at()}/?org=${orgId}`);
  await expect(page).toHaveURL(`${at()}/work?org=${orgId}`);
  await expect(page.getByRole('heading', { name: 'rt 시험 매장' })).toBeVisible();
  await expect(page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab', { name: '상품·거래' })).toBeVisible();
  // 업무 화면 상단 바에도 '메인'(대표 홈 /) 바로가기가 있고, 화면 글에 'O4O' 가 나오지 않는다
  await expect(page.locator('.topbar').getByRole('link', { name: '메인', exact: true })).toHaveAttribute('href', `${at()}/`);
  await expect(page.locator('.work-main')).not.toContainText('O4O');
  // 구독이 없는 서비스: 업무 화면 바닥글에 해지·환불 정책이 없다
  await expect(page.getByRole('navigation', { name: '약관' }).getByRole('link', { name: '이용약관' })).toBeVisible();
  await expect(page.getByRole('link', { name: '해지·환불 정책' })).toHaveCount(0);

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
  for (const origin of [at()]) {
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
  // 관리자 주소는 처음부터 관리자 아이콘·제목, /favicon.ico 도 관리자 것
  await page.goto(`${at('admin')}/brand/retailtok/v1/site.webmanifest`);
  const adm = await page.evaluate(async () => {
    const ico = new Uint8Array(await (await fetch('/favicon.ico')).arrayBuffer());
    const want = new Uint8Array(await (await fetch('/brand/retailtok/v1/space/admin.ico')).arrayBuffer());
    return { html: await (await fetch('/admin')).text(), same: ico.length === want.length && ico.every((b, i) => b === want[i]) };
  });
  expect(adm.html).toContain('<title>운영 관리 · retailtok</title>');
  expect(adm.html).toContain('href="/brand/retailtok/v1/space/admin.ico"');
  expect(adm.same).toBe(true);
  await page.goto(`${at('admin')}/admin`);
  await expect(page.locator('link[rel="icon"]').first()).toHaveAttribute('href', /space\/admin/);
  await expect(page).toHaveTitle('운영 관리 · retailtok');

  // 공개 홈: 공개 홈 아이콘, 머리글은 확정 가로형 로고
  await page.goto(`${at()}/about`);
  await expect(page).toHaveTitle('retailtok');
  await expect(page.locator('link[rel="icon"][type="image/png"]').first()).toHaveAttribute('href', '/brand/retailtok/v1/space/pub-32.png');
  await expect(page.locator('img.brand-wordmark').first()).toHaveAttribute('src', '/brand/retailtok/v1/wordmark-h40.png');
  await expect(page.locator('img.brand-wordmark').first()).toBeVisible();
  await expect(page.getByRole('link', { name: '해지·환불 정책' })).toHaveCount(0);
});

/** 지금 탭 아이콘(.ico)·제목 */
async function tab(page: Page) {
  return page.evaluate(() => ({ title: document.title, icon: document.querySelector<HTMLLinkElement>('link[rel="icon"]:not([type])')?.getAttribute('href') }));
}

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
  await expect(shared.getByRole('link', { name: /상품 런칭/ })).toHaveAttribute('href', `/?org=${store}&item=launches`);
  expect(await page.content()).not.toMatch(/(community|funding|campaign|store|supplier|coop)\.rt\.test/);

  // 상단 서비스 전환: 같은 곳들
  await page.getByRole('button', { name: '서비스 ▾' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: /rt 공간 공급자/ })).toHaveAttribute('href', `${at()}/?org=${supplier}`);
  await expect(menu.getByRole('menuitem', { name: /커뮤니티/ })).toHaveAttribute('href', '/?go=community');
  await expect(menu.getByRole('menuitem', { name: /상품 런칭/ })).toHaveAttribute('href', `/?org=${store}&item=launches`);
  await page.keyboard.press('Escape');

  // My Home 탭: 대표 아이콘·'My Home · retailtok'
  const home = await tab(page);
  expect(home.icon).toBe('/brand/retailtok/v1/space/retailtok.ico');
  expect(home.title).toMatch(/My Home · retailtok$/);
  // 각 공간으로 실제 이동: 사업체 업무(탭 아이콘·제목이 업무 공간마다 다르다)
  for (const [name, id, key, label] of [['rt 공간 매장', store, 'store', '매장'], ['rt 공간 공급자', supplier, 'supplier', '공급자'], ['rt 공간 협업체', coop, 'coop', '협업체']] as const) {
    await page.goto(`${at()}/?org=${id}`);
    await expect(page).toHaveURL(new RegExp(`^${at()}/`));
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.locator('.topbar')).not.toContainText('개발용');
    await expect.poll(() => tab(page)).toEqual({ title: `${label} · retailtok`, icon: `/brand/retailtok/v1/space/${key}.ico` });
  }
  // 상품 런칭: 매장의 상품 런칭 업무가 바로 열린다(한 주소 체계에서는 상품 런칭·캠페인 업무도 사업체 화면 안에서)
  await page.goto(`${at()}/?org=${store}&item=launches`);
  await expect(page.getByRole('heading', { name: 'rt 공간 매장' })).toBeVisible();
  await expect(page.getByRole('tab', { name: '상품 런칭', selected: true })).toBeVisible();
  await expect.poll(() => tab(page)).toEqual({ title: '상품 런칭 · retailtok', icon: '/brand/retailtok/v1/space/funding.ico' });
  // 옛 업무 항목 id(?item=fundings)도 같은 업무를 연다
  await page.goto(`${at()}/?org=${store}&item=fundings`);
  await expect(page.getByRole('tab', { name: '상품 런칭', selected: true })).toBeVisible();
  await page.goto(`${at()}/?org=${store}&item=launches`);
  // 같은 매장에서 다른 업무로 옮기면 매장 아이콘으로 돌아온다
  await page.getByRole('tab', { name: '홈' }).first().click();
  await expect.poll(() => tab(page)).toEqual({ title: '매장 · retailtok', icon: '/brand/retailtok/v1/space/store.ico' });
  // 공급자의 크리에이터 캠페인 업무도 이 주소에서
  await page.goto(`${at()}/?org=${supplier}&item=campaigns`);
  await expect(page.getByRole('tab', { name: '크리에이터 캠페인', selected: true })).toBeVisible();
  await expect.poll(() => tab(page)).toEqual({ title: '크리에이터 캠페인 · retailtok', icon: '/brand/retailtok/v1/space/campaign.ico' });
  // 크리에이터(개인)
  await page.goto(`${at()}/?go=creator`);
  await expect(page.getByRole('heading', { name: '크리에이터', exact: true })).toBeVisible();
  await expect.poll(() => tab(page)).toEqual({ title: '크리에이터 캠페인 · retailtok', icon: '/brand/retailtok/v1/space/campaign.ico' });
  // 커뮤니티
  await page.goto(`${at()}/?go=community`);
  await expect(page).toHaveURL(new RegExp(`^${at()}/`));
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.locator('.work-main')).toContainText('커뮤니티');
  await expect.poll(() => tab(page)).toEqual({ title: '커뮤니티 · retailtok', icon: '/brand/retailtok/v1/space/community.ico' });

  // 로고: 대표 홈(/)으로 간다
  await expect(page.locator('.topbar').getByRole('link', { name: 'retailtok 대표 홈' })).toHaveAttribute('href', `${at()}/`);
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
  await expect(page).toHaveURL(new RegExp(`^${at()}/work\\?go=community`));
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

  // 사업체 없는 일반 회원: 상품 런칭 없음, 남의 사업체 주소는 안내만, 관리자 화면 접근 불가
  const owner = await browser.newPage();
  await rtMember(owner, 'owner');
  const store = await rtOrg(owner, 'store', 'rt 남의 매장');
  await owner.close();
  const page = await browser.newPage();
  await rtMember(page, 'plain');
  await page.goto(`${at()}/my`);
  await expect(page.locator('.place-grid').getByRole('link', { name: /커뮤니티/ })).toBeVisible();
  await expect(page.locator('.place-grid').getByRole('link', { name: /상품 런칭/ })).toHaveCount(0);
  await page.goto(`${at()}/?org=${store}`);
  await expect(page.getByRole('alert')).toContainText('이용할 수 있는 사업체가 아닙니다');
  await expect(page.getByRole('heading', { name: 'rt 남의 매장' })).toHaveCount(0);
  const asAdmin = await page.evaluate(async () => (await fetch('/api/admin/organizations', { credentials: 'include' })).status);
  expect([401, 403, 404]).toContain(asAdmin);
  await page.close();
});

test('retailtok 운영 관리: 구독·이용료 화면과 PG 점검·환불정책 종류가 없다(구독 없는 서비스)', async ({ page }) => {
  await page.goto(`${at('admin')}/`);
  const res = await post(page, '/api/admin-auth/sign-in/social', { provider: 'google', idToken: { token: 'e2e-google-admin' } });
  expect(res.status, res.body).toBe(200);
  await page.goto(`${at('admin')}/admin/legal`);
  await expect(page.getByRole('heading', { name: '약관·사업자 정보' }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'PG 신청 전 점검' })).toHaveCount(0);
  await expect(page.getByRole('option', { name: /환불/ })).toHaveCount(0);
  // 약관 이름을 누르면 원문이 열린다(시험용 초안을 만들어 확인하고 지운다)
  const draft = await post(page, '/api/admin/policies', { kind: 'terms', audience: 'all', title: '이용약관', content: '원문 보기 시험 본문입니다.', effectiveDate: '2099-01-01', changeType: 'initial', changeReason: '', comparison: '' });
  expect(draft.status, draft.body).toBe(201);
  await page.reload();
  await page.getByRole('table', { name: '약관 판' }).getByRole('row', { name: /초안/ }).getByRole('button', { name: /^이용약관 · / }).first().click();
  const doc = page.getByRole('region', { name: '약관 원문' });
  await expect(doc).toContainText('원문 보기 시험 본문입니다.');
  if (process.env.CAPTURE_DIR) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 880 });
      await page.screenshot({ path: `${process.env.CAPTURE_DIR}/legal-view-${width}.png` });
    }
    await page.setViewportSize({ width: 1280, height: 880 });
  }
  await doc.getByRole('button', { name: '닫기' }).click();
  const draftId = JSON.parse(draft.body).id as string;
  expect(await page.evaluate(async (id) => (await fetch(`/api/admin/policies/${id}`, { method: 'DELETE', credentials: 'include' })).status, draftId)).toBeLessThan(300);
  const menu = page.locator('.side-nav').first();
  await expect(menu.getByRole('button', { name: '이용료·환불' })).toHaveCount(0);
  await page.goto(`${at('admin')}/operations`);
  await expect(page.locator('.side-nav').first().getByRole('button').first()).toBeVisible();
  // 오늘 할 일: 구독 항목(결제 실패)은 없고, 협업체 상품 런칭 항목은 남는다
  await expect(page.getByText('상품 런칭 승인 대기')).toBeVisible();
  await expect(page.getByText('결제 실패(갱신 미납) 사업체')).toHaveCount(0);
  await expect(page.locator('.side-nav').first().getByRole('button', { name: '구독·결제·이용실적' })).toHaveCount(0);
  await page.goto(`${at('admin')}/admin/system`);
  await expect(page.getByText('메일 발송').first()).toBeVisible();
  await expect(page.getByText('결제(토스)')).toHaveCount(0);
  // 없는 화면 주소는 관리자 첫 화면으로
  await page.goto(`${at('admin')}/admin/billing`);
  await expect(page).not.toHaveURL(/\/admin\/billing/);
});

test('retailtok 대표 홈 연결 입구: 서비스별 공개 링크와 PC 업무, 모바일 폭', async ({ page }) => {
  await rtMember(page, 'home-connect');
  await page.goto(`${at()}/`);
  await expect(page.getByRole('region', { name: 'PC·외부 AI 연결' }).getByRole('link', { name: 'PC 연결·설정' })).toHaveAttribute('href', '/my/start');
  const store = await rtOrg(page, 'store', 'rt 홈 연결 매장');
  await page.goto(`${at()}/`);
  const panel = page.getByRole('region', { name: 'PC·외부 AI 연결' });
  await expect(panel.getByRole('link', { name: 'PC 연결·설정' })).toHaveAttribute('href', `${at()}/?org=${store}&item=pc`);
  await expect(panel.getByRole('button', { name: '승인 요청 중' })).toBeDisabled();

  // 승인 후 각 서비스에 실제 공개 URL을 설정하면 자동으로 활성화된다(외부 서비스에는 접속하지 않음).
  await page.route('**/api/public/ai-connect', (r) => r.fulfill({ json: {
    mcpUrl: `${at()}/mcp`,
    chatgptAppUrl: 'https://chatgpt.com/apps/retailtok-test',
    playmcpAppUrl: 'https://playmcp.kakao.com/mcp/retailtok-test',
  } }));
  await page.route('**/api/me/ai-connections', (r) => r.fulfill({ json: [
    { channel: 'play', clientDisabled: false, tokenState: 'active' },
  ] }));
  await page.reload();
  await expect(panel.getByRole('link', { name: 'ChatGPT 연결' })).toHaveAttribute('href', 'https://chatgpt.com/apps/retailtok-test');
  await expect(panel.getByRole('link', { name: '모두의 AI 열기' })).toHaveAttribute('href', 'https://playmcp.kakao.com/mcp/retailtok-test');
  await expect(panel.getByText('계정 미연결')).toBeVisible();
  await expect(panel.getByText('계정 연결됨 · 실제 이용은 AI에서 확인')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});

test('retailtok 설치 파일과 코드 복사, 자동 연결 확인', async ({page}) => {
  await rtMember(page, 'pc-setup');
  const store = await rtOrg(page, 'store', '연결 시험 매장');
  await page.goto(at() + '/?org=' + store + '&item=pc');
  await page.route('**/api/org/pc/pairing-codes/*', route => route.fulfill({json:{state:'waiting'}}));
  await page.getByRole('button', { name: 'PC 연결 코드 받기' }).click();
  const setup = page.getByRole('link', {name:'Windows 설치 파일 다운로드'});
  await expect(setup).toHaveAttribute('download','retailtok-Setup.exe');
  await expect(page.getByText(/PowerShell|install\.cmd/)).toHaveCount(0);
  for (const width of [1280,390]) {
    await page.setViewportSize({width,height:920});
    await setup.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    if (process.env.CAPTURE_DIR) await page.screenshot({path: process.env.CAPTURE_DIR + '/pc-setup-' + width + '.png'});
  }
  await page.getByRole('button', {name:'코드 복사',exact:true}).click();
  await expect(page.getByText(/연결 코드가 복사되었습니다|자동 복사를 할 수 없습니다/)).toBeVisible();
  await page.route('**/api/org/pc/pairing-codes/*', route => route.fulfill({json:{state:'online'}}));
  await expect(page.getByText(/PC 연결이 완료되었습니다/)).toBeVisible({timeout:12000});
  await expect(page.locator('.pc-code')).toHaveCount(0);
});
