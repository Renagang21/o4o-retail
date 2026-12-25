import { devices, expect, request, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ADMIN, BASE, call, PASSWORD, signIn, signUp } from './helpers';

/*
 * 서비스별 주소 공간(대표자 결정: 약국과 같은 서브도메인 정책).
 * 대표 주소 retail.test 에서 로그인하면 store.·supplier. 등 업무 공간을 같은 로그인으로 쓰고,
 * 운영 관리는 admin. 에서 Google 로만 들어간다.
 */
const port = Number(process.env.E2E_PORT ?? 4173) + 1;
const at = (space?: string) => `http://${space ? `${space}.` : ''}retail.test:${port}`;

/** 브라우저 안에서 요청한다(시험 호스트 이름은 브라우저만 안다). 지금 열린 주소의 API 로 보낸다 */
async function post(page: Page, path: string, data: unknown) {
  return page.evaluate(
    async ([p, d]) => {
      const r = await fetch(p as string, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
      return { status: r.status, body: await r.text() };
    },
    [path, data] as const,
  );
}

test('비회원도 모바일 안내·로그인 화면에서 메뉴를 펼치지 않고 메인으로 복귀', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/ai', '/login']) {
    await page.goto(at() + path);
    const back = page.getByRole('link', { name: '메인', exact: true });
    await expect(back).toBeVisible();
    await back.click();
    await expect(page).toHaveURL(`${at()}/`);
    await expect(page.locator('.pub-hero')).toBeVisible();
  }
});

test('대표 주소 로그인 → 내 홈 → 매장 공간, 안내 화면은 대표 주소로, 하단 사업자 표기', async ({ page }) => {
  const email = `space-${randomUUID().slice(0, 8)}@example.test`;
  await page.goto(`${at()}/about`);
  await makeUser(email, '공간 시험');
  const signUp = await post(page, '/api/auth/sign-in/email', { email, password: PASSWORD });
  expect(signUp.status, signUp.body).toBe(200);
  await confirmAge(page);
  await page.goto(`${at('store')}/`);
  const created = await post(page, '/api/organizations', { kind: 'store', name: '공간 시험 매장' });
  expect(created.status, created.body).toBe(201);
  const orgId = JSON.parse(created.body).id as string;
  // 승인은 한 주소 체계 서버의 운영자로(같은 DB)
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  expect((await admin.post(`/api/admin/organizations/${orgId}/approve`, { headers: { origin: BASE } })).ok()).toBe(true);

  await page.goto(`${at()}/`);
  const link = page.getByRole('link', { name: /공간 시험 매장/ });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', `${at('store')}/?org=${orgId}`);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`^${at('store')}/`));
  await expect(page.getByRole('heading', { name: '공간 시험 매장' })).toBeVisible();
  await expect(page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab', { name: '상품·거래' })).toBeVisible();
  await expect(page.locator('.topbar').getByRole('link', { name: 'My Home' })).toHaveAttribute('href', `${at()}/my`);
  await expect(page.locator('.topbar').getByRole('link', { name: 'O4O Retail 대표 홈' })).toHaveAttribute('href', `${at()}/`);
  await expect(page.locator('.work-foot').getByRole('link', { name: '이용약관' })).toHaveAttribute('href', `${at()}/terms`);

  await page.locator('.topbar').getByRole('link', { name: '메인', exact: true }).click();
  await expect(page).toHaveURL(`${at()}/`);
  await expect(page.locator('.pub-head .my-home-btn')).toBeVisible();
  await expect(page.locator('.pub-head .main-home-link')).toHaveCount(0);

  // 업무 공간 주소의 안내 화면은 대표 주소로 간다
  await page.goto(`${at('store')}/pricing`);
  await expect(page).toHaveURL(`${at()}/pricing`);
});

test('로그인하지 않고 업무 공간에 오면 대표 주소 로그인으로 갔다가 돌아온다', async ({ page }) => {
  await page.goto(`${at('supplier')}/`);
  await expect(page).toHaveURL(new RegExp(`^${at()}/login\\?next=`));
});

test('대표 주소의 /admin 은 운영 관리 주소(admin.)로 보낸다', async ({ page }) => {
  await page.goto(`${at()}/admin`);
  await expect(page).toHaveURL(new RegExp(`^${at('admin')}/`));
  await expect(page.getByRole('button', { name: 'Google 계정으로 로그인' })).toBeVisible();
});

test('운영 관리(admin.)는 Google 로그인만 있고, 들어오면 운영 화면이 열린다', async ({ page }) => {
  await page.goto(`${at('admin')}/`);
  await expect(page.getByRole('button', { name: 'Google 계정으로 로그인' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'O4O Retail' })).toBeVisible();
  await expect(page.getByLabel(/이메일/)).toHaveCount(0);
  // 시험용 Google 확인(실제 Google 대신)
  const res = await post(page, '/api/admin-auth/sign-in/social', { provider: 'google', idToken: { token: 'e2e-google-admin' } });
  expect(res.status, res.body).toBe(200);
  await page.reload();
  await expect(page.locator('.space-name', { hasText: /전체 관리자|업무 운영/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible();
  // 관리자 세션으로 업무 공간 API 는 쓰지 못한다
  await page.goto(`${at('store')}/`);
  await expect(page).toHaveURL(new RegExp(`^${at()}/login`));
});

test('알림 링크(대표 주소의 처리 화면)는 admin. 의 같은 화면으로 가고, 로그인 뒤 그 화면·목록 조건으로 돌아온다', async ({ page }) => {
  const path = '/operations/support/inquiries?inq.status=answered';
  await page.goto(`${at()}${path}`);
  await expect(page).toHaveURL(`${at('admin')}${path}`);
  // Google 로그인을 시작할 때 돌아올 곳으로 지금 화면을 보낸다(실제 Google 로 가지 않게 여기서 멈춘다)
  let callbackURL: string | undefined;
  await page.route('**/api/admin-auth/sign-in/social', async (route) => {
    callbackURL = (route.request().postDataJSON() as { callbackURL?: string }).callbackURL;
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.getByRole('button', { name: 'Google 계정으로 로그인' }).click();
  await expect.poll(() => callbackURL).toBe(path);
  await page.unroute('**/api/admin-auth/sign-in/social');
  const res = await post(page, '/api/admin-auth/sign-in/social', { provider: 'google', idToken: { token: 'e2e-google-admin' } });
  expect(res.status, res.body).toBe(200);
  await page.goto(`${at('admin')}${callbackURL}`);
  await expect(page).toHaveURL(`${at('admin')}${path}`);
  await expect(page.getByRole('tab', { name: '답변 완료' }).first()).toHaveAttribute('aria-selected', 'true');
});

/* ---- 대표 홈·My Home(WO-O4O-RETAIL-WORKSPACE-ARCHITECTURE-V2 PR-A) ---- */

async function signUpAt(page: Page, label: string) {
  const email = `${label}-${randomUUID().slice(0, 8)}@example.test`;
  await page.goto(`${at()}/about`);
  await makeUser(email, label);
  const res = await post(page, '/api/auth/sign-in/email', { email, password: PASSWORD });
  expect(res.status, res.body).toBe(200);
  await confirmAge(page);
  return email;
}

/** 인증을 마친 시험 계정(시험 서버가 만든다. 이메일 가입 화면 자체는 core.spec 에서 본다) */
async function makeUser(email: string, name: string) {
  const r = await fetch(`${BASE}/__e2e/users`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, name }) });
  expect(r.status).toBe(200);
}

/** 가입 화면을 거치지 않고 만든 계정이므로 만 14세 확인을 API 로 남긴다 */
async function confirmAge(page: Page) {
  const res = await post(page, '/api/me/policy-acceptances', { documentIds: [], ageConfirmed: true });
  expect(res.status, res.body).toBe(200);
}

/** 운영자(한 주소 서버, 같은 DB)로 사업체를 승인한다 */
async function approve(orgId: string) {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  expect((await admin.post(`/api/admin/organizations/${orgId}/approve`, { headers: { origin: BASE } })).ok()).toBe(true);
  await admin.dispose();
}

test('로그인 후 대표 홈은 같은 소개 틀이고, 상단에 서비스 전환·My Home·계정 메뉴, 왼쪽 업무 메뉴는 없다', async ({ page }) => {
  await signUpAt(page, 'home-a');
  await page.goto(`${at()}/`);
  await expect(page.locator('.pub-head')).toBeVisible();
  await expect(page.locator('.side')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /매장 업무는 가볍게/ })).toBeVisible();
  await expect(page.locator('.pub-head').getByRole('link', { name: 'My Home' })).toHaveAttribute('href', '/my');
  await expect(page.getByRole('heading', { name: '내 업무 공간' })).toBeVisible();
  // 사업체가 없어도 함께 쓰는 공간(커뮤니티·크리에이터 캠페인)은 들어간다
  await expect(page.locator('.my-entry').getByRole('link', { name: /커뮤니티/ })).toHaveAttribute('href', `${at('community')}/`);
  await expect(page.locator('.my-entry').getByRole('link', { name: /크리에이터 캠페인/ })).toBeVisible();
  await expect(page.locator('.my-entry').getByRole('link', { name: /상품 런칭/ })).toHaveCount(0);
  await page.getByRole('button', { name: /서비스/ }).click();
  await expect(page.getByRole('menu', { name: '서비스 전환' }).getByText('참여 중인 사업체가 없습니다')).toBeVisible();
  await page.getByRole('button', { name: /home-a/ }).click();
  await expect(page.getByRole('menu', { name: '계정 메뉴' }).getByRole('menuitem', { name: '로그아웃' })).toBeVisible();
  await expect(page.getByRole('link', { name: '운영 관리' })).toHaveCount(0);
});

test('관리자 계정도 대표 홈·My Home 에서는 일반 회원과 같다(운영 관리 링크 없음)', async ({ page }) => {
  await page.goto(`${at()}/about`);
  const res = await post(page, '/api/auth/sign-in/email', { email: ADMIN.email, password: ADMIN.password });
  expect(res.status, res.body).toBe(200);
  for (const path of ['/', '/my', '/my/services']) {
    await page.goto(`${at()}${path}`);
    await expect(page.getByRole('link', { name: 'My Home' }).first()).toBeVisible();
    await page.getByRole('button', { name: /서비스/ }).click();
    await expect(page.getByRole('link', { name: /운영 관리/ })).toHaveCount(0);
    await expect(page.locator(`a[href^="${at('admin')}"]`)).toHaveCount(0);
  }
});

test('My Home: 개인 메뉴와 PC 연결, 복수 사업체 진입, 즐겨찾기는 서버에 저장되어 다른 기기에서도 같고, 이동하면 최근 이동에 남는다', async ({ page, browser }) => {
  const email = await signUpAt(page, 'home-b');
  await page.goto(`${at('store')}/`);
  const s1 = JSON.parse((await post(page, '/api/organizations', { kind: 'store', name: '홈 시험 매장' })).body).id as string;
  const s2 = JSON.parse((await post(page, '/api/organizations', { kind: 'supplier', name: '홈 시험 공급' })).body).id as string;
  await approve(s1);

  await page.goto(`${at()}/my`);
  const nav = page.getByRole('navigation', { name: 'My Home 메뉴' });
  for (const name of ['내 홈', '처음 시작하기', '알림', '내 문의', '서비스 이용·신청', '커뮤니티 활동', '내 정보', 'AI 연결', '계정 설정', '문의·개선 요청']) {
    await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  }
  const space = page.getByRole('region', { name: '내 업무 공간' });
  await expect(space.getByRole('link', { name: /홈 시험 매장/ })).toHaveAttribute('href', `${at('store')}/?org=${s1}`);
  await expect(space.getByRole('link', { name: /홈 시험 공급/ })).toHaveAttribute('href', `${at('supplier')}/?org=${s2}`);
  await expect(space.getByText('승인 대기', { exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'PC 연결', exact: true })).toHaveAttribute('href', `${at('store')}/?org=${s1}&item=pc`);
  await expect(space.getByRole('link', { name: /상품 런칭/ })).toBeVisible();

  await space.getByRole('button', { name: '홈 시험 매장 즐겨찾기' }).click();
  await expect(space.getByRole('heading', { name: '즐겨찾기' })).toBeVisible();
  // 다른 브라우저(다른 PC·휴대폰)에서 같은 계정으로 들어가도 즐겨찾기가 같다
  const other = await browser.newContext({ ...devices['Pixel 7'] });
  const p2 = await other.newPage();
  await p2.goto(`${at()}/about`);
  expect((await post(p2, '/api/auth/sign-in/email', { email, password: PASSWORD })).status).toBe(200);
  await p2.goto(`${at()}/my`);
  await expect(p2.getByRole('region', { name: '내 업무 공간' }).getByRole('button', { name: '홈 시험 매장 즐겨찾기 해제' }).first()).toBeVisible();
  const overflow = await p2.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(p2.locator('.mh-bottom').getByRole('link', { name: '업무 공간' })).toHaveAttribute('href', `${at('store')}/?org=${s1}`);
  await other.close();

  // 이동하면 최근 이동에 남는다
  await space.getByRole('link', { name: /홈 시험 공급/ }).click();
  await expect(page).toHaveURL(new RegExp(`^${at('supplier')}/`));
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.locator('.side')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /AI 연결|내 계정/ })).toHaveCount(0);
  await page.goto(`${at()}/my`);
  await expect(page.getByRole('heading', { name: '최근 이동' })).toBeVisible();
  await expect(page.locator('.chips').getByRole('link', { name: '홈 시험 공급' })).toBeVisible();
});

test('옛 주소는 새 주소로: 계정·AI 연결·사업 참여 신청·초대, 로그인 전이면 로그인 후 그곳으로', async ({ page }) => {
  await page.goto(`${at()}/?go=ai`);
  await expect(page).toHaveURL(new RegExp(`^${at()}/login\\?next=`));
  await signUpAt(page, 'home-c');
  await page.goto(`${at()}/?go=account`);
  await expect(page).toHaveURL(`${at()}/my`);
  await page.goto(`${at()}/?go=ai`);
  await expect(page).toHaveURL(`${at()}/my/ai`);
  await page.goto(`${at()}/?apply=supplier`);
  await expect(page).toHaveURL(`${at()}/my/services?apply=supplier#apply`);
  await expect(page.getByRole('radio', { name: /공급자/ })).toBeChecked();
  await page.goto(`${at('store')}/?invite=abc`);
  await expect(page).toHaveURL(`${at()}/my/services?invite=abc`);
  await expect(page.getByText('사업체 초대가 있습니다.')).toBeVisible();
  // 업무 공간 주소로 온 My Home 은 대표 주소로
  await page.goto(`${at('store')}/my/profile`);
  await expect(page).toHaveURL(`${at()}/my/profile`);
  // 비밀번호는 등록 이메일 링크로 바꾼다(#45 8055624947). 현재 비밀번호 칸은 없다. 소셜 전용 회원은 같은 링크로 비밀번호를 만든다
  await expect(page.getByRole('button', { name: '비밀번호 변경 링크 받기' })).toBeVisible();
  await expect(page.getByLabel('현재 비밀번호')).toHaveCount(0);
  await page.route('**/api/auth/list-accounts', (r) =>
    r.fulfill({ json: [{ id: 'k1', providerId: 'kakao', accountId: '1', createdAt: new Date().toISOString(), scopes: [] }] }),
  );
  await page.reload();
  await expect(page.getByText('유일한 로그인 수단')).toBeVisible();
  await expect(page.getByRole('button', { name: '비밀번호 만들기 링크 받기' })).toBeVisible();
  await expect(page.getByLabel('현재 비밀번호')).toHaveCount(0);
});

test('서비스 전환 후 상태 안내: 운영 승인 대기·구성원 최종 승인 대기·이용 정지는 업무 메뉴 대신 안내만 보인다', async ({ page }) => {
  // 메뉴로 이동할 수 있어도 권한이 생기는 것은 아니다 — 서버가 막고, 화면은 이유를 알린다
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  const owner = await request.newContext({ baseURL: BASE });
  await signUp(owner, 'st-own');
  const pendingOrg = (await call<{ id: string }>(owner, 'POST', '/api/organizations', { body: { kind: 'store', name: '상태 승인대기 매장' } })).id;
  const liveOrg = (await call<{ id: string }>(owner, 'POST', '/api/organizations', { body: { kind: 'supplier', name: '상태 정지 공급' } })).id;
  await call(admin, 'POST', `/api/admin/organizations/${liveOrg}/approve`);
  const staffMail = await signUpAt(page, 'st-staff');
  const inv = await call<{ token: string }>(owner, 'POST', '/api/org/invitations', { org: liveOrg, body: { email: staffMail, role: 'staff' } });
  expect((await post(page, '/api/invitations/accept', { token: inv.token })).status).toBe(200);

  // 1) 구성원 최종 승인 대기
  await page.goto(`${at()}/`);
  await page.getByRole('button', { name: /서비스/ }).click();
  await page.getByRole('menu', { name: '서비스 전환' }).getByRole('menuitem', { name: /상태 정지 공급/ }).click();
  await expect(page).toHaveURL(new RegExp(`^${at('supplier')}/`));
  await expect(page.getByText('최종 승인 대기').first()).toBeVisible();
  await expect(page.locator('.area-bar')).toHaveCount(0);
  const denied = await page.evaluate(async (org) => (await fetch('/api/org/members', { headers: { 'x-org-id': org } })).status, liveOrg);
  expect(denied).toBe(403);

  // 2) 운영 승인 대기(신청자 본인)
  const ownerPage = await page.context().browser()!.newPage();
  await ownerPage.goto(`${at()}/about`);
  const ownerMail = JSON.parse(await (await owner.get('/api/auth/get-session')).text()).user.email as string;
  expect((await post(ownerPage, '/api/auth/sign-in/email', { email: ownerMail, password: PASSWORD })).status).toBe(200);
  await ownerPage.goto(`${at('store')}/?org=${pendingOrg}`);
  await expect(ownerPage.getByText('운영자 승인 후 업무를 시작할 수 있습니다', { exact: false })).toBeVisible();
  await expect(ownerPage.locator('.area-bar')).toHaveCount(0);

  // 3) 이용 정지: 경영자가 승인한 뒤 운영자가 정지하면 업무 대신 안내
  const members = await call<{ id: string; status: string }[]>(owner, 'GET', '/api/org/members', { org: liveOrg });
  const pendingMember = (Array.isArray(members) ? members : (members as any).members).find((m: { status: string }) => m.status === 'pending_approval');
  await call(owner, 'POST', `/api/org/members/${pendingMember.id}/approve`, { org: liveOrg });
  await page.reload();
  await expect(page.locator('.area-bar')).toBeVisible();
  await call(admin, 'POST', `/api/admin/organizations/${liveOrg}/suspend`);
  await page.reload();
  await expect(page.getByText('현재 이 사업체의 업무를 이용할 수 없습니다', { exact: false })).toBeVisible();
  await expect(page.locator('.area-bar')).toHaveCount(0);
  // My Home 에도 같은 상태가 보인다
  await page.goto(`${at()}/my/services`);
  await expect(page.getByText('이용 정지').first()).toBeVisible();
  await ownerPage.close();
  await owner.dispose();
  await admin.dispose();
});

test('로그인 전 옛 신청 주소 → 로그인 화면 → 로그인하면 사업 참여 신청 화면으로', async ({ page }) => {
  const email = await signUpAt(page, 'legacy-out');
  await page.context().clearCookies();
  await page.goto(`${at()}/?apply=store`);
  await expect(page).toHaveURL(new RegExp(`^${at()}/login\\?next=`));
  await page.getByRole('button', { name: /이메일로 로그인/ }).click();
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel('비밀번호').fill(PASSWORD);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page).toHaveURL(`${at()}/my/services?apply=store#apply`);
  await expect(page.locator('input[name=kind][value=store]')).toBeChecked();
});

test('휴대폰: My Home 의 모든 메뉴와 대표 홈이 가로로 넘치지 않고, 메뉴로 이동할 수 있다', async ({ browser }) => {
  const phone = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await phone.newPage();
  {
    await signUpAt(page, 'mob-home');
    for (const path of ['/', '/my', '/my/start', '/my/notifications', '/my/messages', '/my/services', '/my/activity', '/my/profile', '/my/ai', '/my/settings', '/my/support']) {
      await page.goto(`${at()}${path}`);
      await expect(page.locator('.topbar, .pub-head').first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
    await page.goto(`${at()}/my`);
    const bottom = page.getByRole('navigation', { name: '하단 바로가기' });
    await expect(bottom.getByRole('link', { name: '내 문의' })).toHaveAttribute('href', '/my/messages');
    await bottom.getByRole('button', { name: '전체 메뉴' }).click();
    const sheet = page.getByRole('dialog', { name: '전체 메뉴' });
    await expect(sheet.getByText('PC 연결', { exact: true })).toHaveCount(0);
    await expect(sheet.getByRole('link', { name: '매장 찾기', exact: true })).toHaveAttribute('href', '/find');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await bottom.getByRole('button', { name: '전체 메뉴' }).click();
    await sheet.getByRole('link', { name: '계정 설정', exact: true }).click();
    await expect(page).toHaveURL(`${at()}/my/settings`);
    await page.getByRole('button', { name: /서비스/ }).click();
    await expect(page.getByRole('menu', { name: '서비스 전환' })).toBeVisible();
  }
  await phone.close();
});

test('매장이 하나면 다른 매장 선택이 없고, 둘이면 이름 옆에서 바꾼다. 상품 런칭은 상품 런칭 공간으로 이동한다', async ({ page }) => {
  await signUpAt(page, 'pick');
  await page.goto(`${at('store')}/`);
  const a = JSON.parse((await post(page, '/api/organizations', { kind: 'store', name: '선택시험 1호점' })).body).id as string;
  await approve(a);
  await page.goto(`${at('store')}/?org=${a}`);
  await expect(page.getByRole('heading', { name: '선택시험 1호점' })).toBeVisible();
  await expect(page.getByRole('button', { name: '다른 매장 ▾' })).toHaveCount(0);
  await expect(page.locator('.side')).toHaveCount(0);
  // 상품 런칭: 매장 업무 화면에 따로 두지 않고 상품 런칭 공간으로
  await page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab', { name: '사업 협력' }).click();
  await expect(page.getByRole('link', { name: '상품 런칭 참여 →' })).toHaveAttribute('href', `${at('launch')}/?org=${a}`);

  const b = JSON.parse((await post(page, '/api/organizations', { kind: 'store', name: '선택시험 2호점' })).body).id as string;
  await approve(b);
  await page.reload();
  await page.getByRole('button', { name: '다른 매장 ▾' }).click();
  await page.getByRole('menu', { name: '사업체 선택' }).getByRole('menuitem', { name: /선택시험 2호점/ }).click();
  await expect(page.getByRole('heading', { name: '선택시험 2호점' })).toBeVisible();
  await expect(page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab', { name: '매장 홈' })).toHaveAttribute('aria-selected', 'true');
  expect(new URL(page.url()).searchParams.get('org')).toBe(b);
  // 상품 런칭 공간에서는 그 사업체의 상품 런칭 업무만
  await page.goto(`${at('launch')}/?org=${b}`);
  await expect(page.getByRole('heading', { name: '선택시험 2호점' })).toBeVisible();
  await expect(page.getByRole('tablist', { name: '업무 영역' })).toHaveCount(0);
  // My Home 으로 갔다가 다시 업무 공간으로
  await page.locator('.topbar').getByRole('link', { name: 'My Home' }).click();
  await expect(page).toHaveURL(`${at()}/my`);
  await page.getByRole('region', { name: '내 업무 공간' }).getByRole('link', { name: /선택시험 1호점/ }).click();
  await expect(page.getByRole('heading', { name: '선택시험 1호점' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${at()}/my`);
  await page.locator('.mh-bottom').getByRole('button', { name: '업무 공간' }).click();
  const chooser = page.getByRole('dialog', {name: '업무 공간'});
  await expect(chooser.getByRole('link', {name: /선택시험 1호점/})).toBeVisible();
  await expect(chooser.getByRole('link', {name: /선택시험 2호점/})).toBeVisible();
});

test('휴대폰: 매장 업무 화면의 영역·항목 줄과 매장 관리 메뉴가 넘치지 않는다', async ({ browser }) => {
  const phone = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await phone.newPage();
  await signUpAt(page, 'mob-ws');
  await page.goto(`${at('store')}/`);
  const a = JSON.parse((await post(page, '/api/organizations', { kind: 'store', name: '휴대폰 영역 매장' })).body).id as string;
  await approve(a);
  await page.goto(`${at('store')}/?org=${a}`);
  const areas = page.getByRole('tablist', { name: '업무 영역' });
  for (const name of ['매장 홈', '상품·거래', '매장 콘텐츠', '매장 운영·활용', '사업 협력', 'AI·업무 자동화']) {
    await areas.getByRole('tab', { name }).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, name).toBeLessThanOrEqual(1);
  }
  await page.getByRole('button', { name: '⚙ 관리 ▾' }).click();
  await page.getByRole('menuitem', { name: '사업체 정보' }).click();
  await expect(page.getByRole('tablist', { name: '매장 관리' }).getByRole('tab', { name: '사업체 정보' })).toHaveAttribute('aria-selected', 'true');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await phone.close();
});

/* ---- BUG-O4O-RETAIL-STORE-ENTRY-AFTER-APPROVAL-V1: 신청 → 운영자 승인 → My Home → 실제 업무 공간 주소 ---- */

/** 대표 주소에서(My Home 의 신청과 같은 주소) 신청하고, 운영자가 승인하고, My Home 의 ‘업무 공간으로’로 들어간다 */
async function applyApproveEnter(page: Page, kind: 'store' | 'supplier' | 'cooperative', name: string, space: string) {
  await page.goto(`${at()}/my/services`);
  const res = await post(page, '/api/organizations', { kind, name });
  expect(res.status, res.body).toBe(201);
  const orgId = JSON.parse(res.body).id as string;
  await approve(orgId);
  await page.goto(`${at()}/my/services`);
  const row = page.getByRole('table', { name: '참여 중인 사업체' }).locator('tbody tr', { hasText: name });
  await expect(row.getByText('경영자')).toBeVisible();
  await expect(row.getByText('이용 중')).toBeVisible();
  await row.getByRole('link', { name: '업무 공간으로' }).click();
  await expect(page).toHaveURL(`${at(space)}/?org=${orgId}`);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText('이 공간에서 이용할 사업체가 아직 없습니다')).toHaveCount(0);
  return orgId;
}

test('일반 회원: 사업 참여 신청 → 운영자 승인 → My Home → 매장 업무 공간 진입', async ({ page }) => {
  await signUpAt(page, 'entry-member');
  await applyApproveEnter(page, 'store', '진입시험 일반 매장', 'store');
  await expect(page.getByRole('tablist', { name: '업무 영역' })).toBeVisible();
});

test('플랫폼 관리자 겸 경영자: 매장·공급자·협업체 모두 신청 → 승인 → My Home → 업무 공간 진입', async ({ page }) => {
  await page.goto(`${at()}/about`);
  const res = await post(page, '/api/auth/sign-in/email', { email: ADMIN.email, password: ADMIN.password });
  expect(res.status, res.body).toBe(200);
  const tag = randomUUID().slice(0, 6);
  await applyApproveEnter(page, 'store', `진입시험 관리자 매장 ${tag}`, 'store');
  await expect(page.getByRole('tablist', { name: '업무 영역' })).toBeVisible();
  await applyApproveEnter(page, 'supplier', `진입시험 관리자 공급자 ${tag}`, 'supplier');
  await applyApproveEnter(page, 'cooperative', `진입시험 관리자 협업체 ${tag}`, 'coop');
});

test('대표 주소 전용 옛 로그인 쿠키가 남아 있어도 대표 주소와 매장 공간이 같은 계정을 읽고, 옛 쿠키는 지워진다', async ({ page, context, browser }) => {
  // 서브도메인 공유 전 대표 주소에서만 쓰이던 로그인(관리자 겸 경영자)이 남아 있는 상태를 만든다
  await page.goto(`${at()}/about`);
  expect((await post(page, '/api/auth/sign-in/email', { email: ADMIN.email, password: ADMIN.password })).status).toBe(200);
  const shared = (await context.cookies(at())).find((c) => c.name === 'better-auth.session_token')!;
  expect(shared.domain).toBe('.retail.test');
  await context.clearCookies();
  await context.addCookies([{ name: shared.name, value: shared.value, url: at(), httpOnly: true, sameSite: 'Lax' }]);
  // 그 뒤 다른 계정이 공유 쿠키로 로그인했다(옛 쿠키가 먼저 만들어져 브라우저가 먼저 보낸다)
  const side = await browser.newContext();
  const sidePage = await side.newPage();
  const other = await signUpAt(sidePage, 'entry-other');
  const otherCookie = (await side.cookies(at())).find((c) => c.name === 'better-auth.session_token')!;
  await side.close();
  await context.addCookies([{ ...otherCookie }]);
  const names = (await context.cookies(at())).filter((c) => c.name === 'better-auth.session_token').map((c) => c.domain);
  expect(names.sort()).toEqual(['.retail.test', 'retail.test'].sort());

  // 대표 주소와 매장 공간이 같은 계정(공유 쿠키)을 읽는다
  await page.goto(`${at()}/my`);
  const apexMe = await page.evaluate(async () => (await (await fetch('/api/me', { credentials: 'include' })).json()).user.email);
  expect(apexMe).toBe(other);
  await page.goto(`${at('store')}/`);
  const storeMe = await page.evaluate(async () => (await (await fetch('/api/me', { credentials: 'include' })).json()).user.email);
  expect(storeMe).toBe(other);
  // 대표 주소 전용 옛 쿠키는 지워졌다
  const left = (await context.cookies(at())).filter((c) => c.name === 'better-auth.session_token').map((c) => c.domain);
  expect(left).toEqual(['.retail.test']);
});

test('주소의 사업체가 이 계정의 것이 아니면 로그인한 계정과 로그아웃을 안내하고, 다른 종류 공간이면 맞는 공간으로 보낸다', async ({ page }) => {
  // 다른 계정의 매장
  await signUpAt(page, 'entry-owner');
  await page.goto(`${at()}/my`);
  const foreign = JSON.parse((await post(page, '/api/organizations', { kind: 'store', name: '남의 매장' })).body).id as string;
  await approve(foreign);
  // 내 공급자
  const email = await signUpAt(page, 'entry-me');
  await page.goto(`${at()}/my`);
  const mine = JSON.parse((await post(page, '/api/organizations', { kind: 'supplier', name: '진입시험 내 공급자' })).body).id as string;
  await approve(mine);

  await page.goto(`${at('store')}/?org=${foreign}`);
  const alert = page.getByRole('alert').filter({ hasText: '이용할 수 있는 사업체가 아닙니다' });
  await expect(alert).toContainText(email);
  await expect(alert.getByRole('button', { name: '로그아웃' })).toBeVisible();
  await expect(page.getByText('남의 매장')).toHaveCount(0);
  await expect(page.getByText(`로그인한 계정: ${email}`)).toBeVisible();

  // 공급자를 매장 공간 주소로 열면 공급자 공간으로
  await page.goto(`${at('store')}/?org=${mine}`);
  await expect(page).toHaveURL(`${at('supplier')}/?org=${mine}`);
  await expect(page.getByRole('heading', { name: '진입시험 내 공급자' })).toBeVisible();
});

/* ---- WO-O4O-RETAIL-BRAND-ASSET-APPLICATION-V1: 모든 주소의 로고·파비콘 ---- */

test('모든 공간 주소에서 공식 파비콘·홈 화면 아이콘·공유 이미지가 나온다', async ({ page }) => {
  const files = ['/brand/v1/favicon.ico', '/brand/v1/favicon-32.png', '/brand/v1/apple-touch-icon.png', '/brand/v1/icon-512.png', '/brand/v1/logo-96.png', '/brand/v1/og-image.png', '/favicon.ico'];
  for (const space of [undefined, 'store', 'supplier', 'coop', 'community', 'launch', 'campaign', 'admin']) {
    // 시험 호스트 이름은 브라우저만 알므로 그 주소의 파일을 연 뒤 브라우저 안에서 읽는다
    await page.goto(`${at(space)}/brand/v1/site.webmanifest`);
    const got = await page.evaluate(async (list) => {
      const html = await (await fetch('/')).text();
      const types = await Promise.all(list.map(async (f) => { const r = await fetch(f); return `${r.status} ${r.headers.get('content-type')}`; }));
      const manifest = await (await fetch('/brand/v1/site.webmanifest')).json();
      return { html, types, name: manifest.name as string };
    }, files);
    const where = space ?? 'apex';
    expect(got.html, where).toContain('href="/brand/v1/favicon-32.png"');
    expect(got.html, where).toContain('rel="apple-touch-icon" href="/brand/v1/apple-touch-icon.png"');
    expect(got.html, where).toContain('/brand/v1/og-image.png');
    got.types.forEach((t, k) => expect(t, `${where} ${files[k]}`).toMatch(/^200 image\//));
    expect(got.name).toBe('O4O Retail');
  }
});

test('대표 홈·로그인·My Home·업무 공간·운영 관리 화면에 공식 로고 그림이 실제로 보인다', async ({ page }) => {
  const loaded = async (sel: string) => {
    const img = page.locator(sel).first();
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  };
  await page.goto(`${at()}/about`);
  await loaded('.pub-head img.brand-mark');
  await page.goto(`${at()}/login`);
  await loaded('img.brand-logo-img');
  await page.goto(`${at('admin')}/`);
  await loaded('img.brand-logo-img');
  await signUpAt(page, 'brand');
  await page.goto(`${at()}/my`);
  await loaded('.topbar img.brand-mark');
  await page.goto(`${at('store')}/`);
  await loaded('.topbar img.brand-mark');
  await page.goto(`${at('community')}/`);
  await loaded('.topbar img.brand-mark');
});

test('대표 홈 첫 연결: 비회원 안내, 회원 PC 진입, 승인 전 모두의 AI 비활성', async ({ page }) => {
  await page.goto(`${at()}/`);
  const panel = page.getByRole('region', { name: 'PC·외부 AI 연결' });
  await expect(panel.getByRole('link', { name: 'PC 연결·설정' })).toHaveAttribute('href', '/login?next=%2Fmy%2Fstart');
  await expect(panel.getByRole('link', { name: 'ChatGPT 연결 안내' })).toHaveAttribute('href', '/ai');
  await expect(panel.getByRole('button', { name: '승인 요청 중' })).toBeDisabled();

  await signUpAt(page, 'home-connect-store');
  const created = await post(page, '/api/organizations', { kind: 'store', name: '홈 연결 시험 매장' });
  expect(created.status, created.body).toBe(201);
  const id = JSON.parse(created.body).id as string;
  await approve(id);
  await page.goto(`${at()}/`);
  await expect(panel.getByRole('link', { name: 'PC 연결·설정' })).toHaveAttribute('href', `${at('store')}/?org=${id}&item=pc`);
  await expect(panel.getByRole('link', { name: 'ChatGPT 연결 안내' })).toHaveAttribute('href', '/my/ai');
  await panel.getByRole('link', { name: 'PC 연결·설정' }).click();
  await expect(page).toHaveURL(/item=pc/);
});
