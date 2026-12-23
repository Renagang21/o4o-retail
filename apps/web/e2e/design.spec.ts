import { expect, request, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { adminScreens } from '@o4o-retail/shared';
import { ADMIN, BASE, activeOrg, call, gtin, openWork, signIn, signUp, supplierWithOffers } from './helpers';

/*
 * 디자인 기준 점검(기준서 docs/design/RETAIL-DESIGN-SYSTEM-V1.md 7장)
 *  - 화면 폭 PC 1280 · 작은 PC 1024 · 태블릿 768 · 휴대폰 390 · 작은 휴대폰 320 에서 가로로 넘치지 않는다
 *  - 키보드: 탭 줄은 ←→ 로 옮기고, 펼침 메뉴는 열면 첫 항목으로·Esc 로 닫으면 단추로 포커스가 돌아온다
 *  - 키보드 포커스가 눈에 보인다, Pretendard 글꼴이 실제로 불러와진다, 가입 확인 칸이 기준 크기다
 */
const WIDTHS = [1280, 1024, 768, 390, 320];
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const path of ['/about', '/ai', '/pricing', '/support', '/find', '/guide/videos', '/login', '/terms', '/privacy']) {
  test(`화면 폭 ${path}`, async ({ page }) => {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.locator('body')).toBeVisible();
      expect(await overflow(page), `${path} @${width}`).toBeLessThanOrEqual(1);
    }
  });
}

test('화면 폭: My Home·매장 업무 공간의 모든 영역(1024·768)', async ({ page }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'ds-width');
  const store = await activeOrg(page.request, admin, 'store', '폭 시험 매장');
  for (const width of [1024, 768]) {
    await page.setViewportSize({ width, height: 900 });
    for (const my of ['/my', '/my/start', '/my/messages', '/my/ai']) {
      await page.goto(my);
      await expect(page.getByRole('navigation').first()).toBeVisible();
      expect(await overflow(page), `${my} @${width}`).toBeLessThanOrEqual(1);
    }
    await page.goto(`/?org=${store}`);
    const tabs = page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab');
    await expect(tabs.first()).toBeVisible();
    for (let i = 0; i < (await tabs.count()); i++) {
      await tabs.nth(i).click();
      expect(await overflow(page), `store tab ${i} @${width}`).toBeLessThanOrEqual(1);
    }
  }
  await admin.dispose();
});

test('화면 폭: 공급자 주요 화면(받은 발주·공급 상품·콘텐츠), 휴대폰은 받은 발주 목록이 설정보다 먼저, 검수 반려 표시', async ({ page }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'ds-sup');
  const sup = await activeOrg(page.request, admin, 'supplier', '폭 시험 공급');
  const [cream] = await supplierWithOffers(page.request, admin, sup, 'dsw');
  // 운영자가 반려한 공급 상품은 '검수 대기'가 아니라 '반려'로 보인다(o4o-management #50)
  const rej = await call<{ rows: { productId: string }[] }>(page.request, 'POST', '/api/org/supplier-import/submit', {
    org: sup,
    body: { requestId: randomUUID(), rows: [{ name: 'dsw 반려 세럼', barcode: gtin(), supplierCode: 'dsw-3', supplyPriceWon: 3000, stock: 5 }] },
  });
  await call(admin, 'POST', `/api/admin/products/${rej.rows[0]!.productId}/review`, { body: { decision: 'rejected', reason: '중복 상품' } });
  const stCtx = await request.newContext({ baseURL: BASE });
  await signUp(stCtx, 'ds-sup-store');
  const store = await activeOrg(stCtx, admin, 'store', '폭 시험 발주 매장');
  const d = await call<{ id: string }>(stCtx, 'POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: sup, items: [{ productId: cream, quantity: 1 }] } });
  await call(stCtx, 'POST', `/api/org/orders/${d.id}/submit`, { org: store, body: {} });

  await page.goto(`/?org=${sup}`);
  await openWork(page, '공급 상품');
  const offers = page.getByRole('table', { name: '공급 상품' });
  await expect(offers.getByRole('row').filter({ hasText: 'dsw 반려 세럼' })).toContainText('반려');
  await expect(offers.getByRole('row').filter({ hasText: 'dsw 반려 세럼' })).not.toContainText('검수 대기');
  await expect(offers.getByRole('row').filter({ hasText: 'dsw 수분크림' })).toContainText('검수 완료');
  for (const [area, item] of [['상품·주문', '받은 발주'], ['상품·주문', '공급 상품'], ['콘텐츠', '콘텐츠']] as const) {
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/?org=${sup}`);
      const areas = page.getByRole('tablist', { name: '업무 영역' });
      await areas.getByRole('tab', { name: area, exact: true }).click();
      await page.getByRole('tablist', { name: /세부 업무/ }).getByRole('tab', { name: item, exact: true }).click();
      await expect(page.locator('main')).toBeVisible();
      if (item === '받은 발주') {
        // 매일 보는 목록이 먼저, 가끔 바꾸는 설정은 접혀서 목록 아래
        const table = page.getByRole('table', { name: '받은 발주', exact: true });
        const settings = page.getByText('발주 설정(재고 적음 기준·발주 조건 안내)');
        await expect(table).toBeVisible();
        await expect(page.getByLabel('재고 적음 기준')).toBeHidden();
        expect((await table.boundingBox())!.y, `받은 발주 목록이 설정보다 위 @${width}`).toBeLessThan((await settings.boundingBox())!.y);
      }
      expect(await overflow(page), `공급자 ${item} @${width}`).toBeLessThanOrEqual(1);
    }
  }
  await stCtx.dispose();
  await admin.dispose();
});

test('키보드: 탭 줄 화살표 이동 · 펼침 메뉴 포커스 · 포커스 표시', async ({ page }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'ds-key');
  const store = await activeOrg(page.request, admin, 'store', '키보드 시험 매장');
  await page.goto(`/?org=${store}`);
  const tabs = page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await tabs.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');

  // 키보드로 옮긴 포커스는 테두리가 보인다
  const outline = await tabs.first().evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');

  // 펼침 메뉴(계정): Enter 로 열면 첫 항목에 포커스, ↓ 로 옮기고, Esc 로 닫으면 단추로 돌아온다
  const account = page.locator('.topbar .dd-btn').last();
  await account.focus();
  await page.keyboard.press('Enter');
  const items = page.locator('.topbar .dd-panel').getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.topbar .dd-panel')).toHaveCount(0);
  await expect(account).toBeFocused();
  await admin.dispose();
});

test('글꼴·가입 확인 칸: Pretendard 를 불러오고 확인 칸이 기준 크기다', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('tab', { name: '회원가입' }).click();
  const toggle = page.getByRole('button', { name: /이메일로 가입/ });
  if (await toggle.count()) await toggle.click();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "Pretendard Variable"', '가'))).toBe(true);
  const boxes = await page.getByRole('checkbox').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => `${Math.round(r.width)}x${Math.round(r.height)}`));
  // 시험 DB 에 게시 약관이 없으면 확인 칸은 만 14세 하나뿐이다. 모든 확인 칸은 기준 크기(18px)로 같다
  expect(boxes.length).toBeGreaterThanOrEqual(1);
  expect(new Set([...boxes, '18x18']).size, boxes.join(',')).toBe(1);
});

/*
 * DS-2 목록·업무 화면
 *  - 목록 표(DataTable): 머리글로 정렬(aria-sort), 검색·거르기 조건은 주소에 남아 새로 고침에도 유지
 *  - 휴대폰 카드 보기: 표 머리글은 숨기고 칸마다 이름표(data-label), 가로로 넘치지 않음
 *  - 운영 관리 서랍: 1023px 이하에서 '메뉴' 단추로 열고 Esc 로 닫으면 단추로 포커스가 돌아온다
 */
test('운영 관리: 회원 표 정렬·검색 주소 유지·휴대폰 카드·서랍 메뉴', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
  await signIn(ctx.request, ADMIN.email, ADMIN.password);
  const prefix = `ds2sort-${test.info().retry}-`;
  for (const label of [prefix + 'b', prefix + 'a']) {
    const r = await request.newContext({ baseURL: BASE });
    await signUp(r, label);
    await r.dispose();
  }
  const page = await ctx.newPage();
  await page.goto('/operations/members/users');
  const users = page.getByRole('table', { name: '회원 목록' });
  await expect(users).toBeVisible();

  // 정렬: 회원(이름) 머리글을 누르면 오름차순, 한 번 더 누르면 내림차순
  const nameHead = users.getByRole('columnheader', { name: /회원/ });
  await nameHead.getByRole('button').click();
  await expect(nameHead).toHaveAttribute('aria-sort', 'ascending');
  const names = async () => (await users.locator('tbody tr td[data-label="회원"]').allInnerTexts()).map((t) => t.split(/\s/)[0]!);
  const asc = await names();
  expect(asc.length).toBeGreaterThan(1);
  expect(asc).toEqual([...asc].sort((a, b) => a.localeCompare(b, 'ko')));
  await nameHead.getByRole('button').click();
  await expect(nameHead).toHaveAttribute('aria-sort', 'descending');

  // 검색 조건은 주소에 남고, 새로 고쳐도 같은 조건으로 열린다
  await page.getByLabel('회원 검색').fill(prefix);
  await page.getByLabel('회원 검색').press('Enter');
  await expect(page).toHaveURL(new RegExp('users[.]q=' + prefix));
  await page.reload();
  await expect(page.getByLabel('회원 검색')).toHaveValue(prefix);
  await expect(users.locator('tbody tr')).toHaveCount(2);

  // 휴대폰: 카드 보기(전체 선택만 표시, 칸 이름표), 가로 넘침 없음
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(users.getByLabel('모두 고르기')).toBeVisible();
  await expect(users.locator('thead th:not(.pick)').first()).toBeHidden();
  await expect(users.locator('tbody tr').first()).toHaveCSS('display', 'block');
  await expect(users.locator('tbody td[data-label="로그인 수단"]').first()).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(1);

  // 서랍 메뉴: 열면 첫 메뉴에 포커스, Esc 로 닫으면 단추로 돌아오고, 메뉴를 고르면 그 화면 주소로 옮긴다
  await page.setViewportSize({ width: 768, height: 900 });
  const menu = page.getByRole('button', { name: /메뉴/ });
  await expect(page.getByRole('navigation', { name: '업무 운영 메뉴' })).toBeHidden();
  await menu.click();
  const nav = page.getByRole('navigation', { name: '업무 운영 메뉴' });
  await expect(nav.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
  await expect(menu).toBeFocused();
  await menu.click();
  await nav.getByRole('button', { name: '문의함', exact: true }).click();
  await expect(nav).toBeHidden();
  await expect(page).toHaveURL(/\/operations\/support\/inquiries$/);
  await expect(page.getByRole('heading', { level: 1, name: '문의함' })).toBeFocused();
  // 뒤로 가기는 운영 관리 안에서 앞 화면으로
  await page.goBack();
  await expect(page).toHaveURL(/\/operations\/members\/users/);
  await expect(page.getByRole('heading', { level: 1, name: '회원 찾기' })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(1);

  // PC: 왼쪽 메뉴가 늘 보이고 '메뉴' 단추는 없다
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(nav).toBeVisible();
  await expect(menu).toBeHidden();
  await ctx.close();
});

test('발주 목록 거르기 조건은 주소에 남아 새로 고침에도 유지된다', async ({ page }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'ds2-order');
  const store = await activeOrg(page.request, admin, 'store', '조건 주소 매장');
  await page.goto(`/?org=${store}`);
  await openWork(page, '발주');
  const status = page.getByRole('search', { name: '발주 목록 조건' }).getByLabel('상태');
  await status.selectOption('accepted');
  const chosen = 'accepted';
  await expect(page).toHaveURL(new RegExp(`orders\\.status=${chosen}`));
  await page.reload();
  await expect(page.getByRole('search', { name: '발주 목록 조건' }).getByLabel('상태')).toHaveValue(chosen);
  await admin.dispose();
});

test('서버 공개 화면: 매장 홈페이지·QR 상태·TV/태블릿 화면 폭과 상태 안내(DS-3)', async ({ page }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'ds3-pub');
  const store = await activeOrg(page.request, admin, 'store', 'DS3 공개 화면 매장');
  const slug = `ds3-${Date.now().toString(36)}`;
  await call(page.request, 'POST', '/api/org/site', { org: store, body: { slug, title: 'DS3 가게', intro: '동네 가게입니다', enabled: true } });
  const qr = await call(page.request, 'POST', '/api/org/qr-codes', { org: store, body: { label: '꺼 둔 QR', targetType: 'link', url: 'https://example.com/', active: false } });
  const tv = await call(page.request, 'POST', '/api/org/screens', { org: store, body: { name: '쉬는 TV', items: [], enabled: false } });
  const pages: Array<[string, string | null]> = [
    [`/pub/h/${slug}`, null],
    [`/pub/q/${qr.code}`, '안내가 끝났습니다'],
    ['/pub/q/no-such-code-1', '페이지를 찾을 수 없습니다'],
    [tv.path, '안내가 끝났습니다'],
  ];
  for (const [path, state] of pages) {
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      if (state) await expect(page.locator('.state h1')).toHaveText(state);
      else await expect(page.locator('body')).toContainText('DS3 가게');
      expect(await overflow(page), `${path} @${width}`).toBeLessThanOrEqual(1);
    }
  }
  // TV 화면 모드: 마우스 포인터를 숨긴다
  await expect(page.locator('body.screen')).toHaveCount(1);
  // 공개 화면도 같은 주색(로고 청록) 토큰을 쓴다
  const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  expect(accent).toMatch(/^#[0-9a-f]{6}$/i);
});

/** 보이는 입력칸 중 이름(label·aria-label·aria-labelledby·title)이 없는 것 */
const unnamedFields = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLInputElement>('input, select, textarea'))
      .filter((el) => el.type !== 'hidden' && el.offsetParent && !(el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title')))
      .map((el) => `${el.tagName.toLowerCase()} "${(el.parentElement?.textContent ?? '').trim().slice(0, 30)}"`),
  );

test('입력칸 이름: 매장 업무 모든 세부 화면·관리 메뉴·운영 관리에 이름 없는 입력칸이 없다(DS-4)', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'ds4-names');
  const store = await activeOrg(page.request, admin, 'store', '이름 점검 매장');
  const check = async (p: Page, where: string) => {
    await p.waitForLoadState('networkidle');
    expect(await unnamedFields(p), where).toEqual([]);
  };
  await page.goto(`/?org=${store}`);
  const areas = page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab');
  await expect(areas.first()).toBeVisible();
  for (let i = 0; i < (await areas.count()); i++) {
    await areas.nth(i).click();
    const subs = page.getByRole('tablist', { name: /세부 업무/ }).getByRole('tab');
    const n = await subs.count();
    if (!n) await check(page, `영역 ${i}`);
    for (let j = 0; j < n; j++) {
      await subs.nth(j).click();
      await check(page, `영역 ${i}/${j}`);
    }
  }
  await page.getByRole('button', { name: /관리 ▾/ }).click();
  const names = await page.getByRole('menuitem').allTextContents();
  await page.keyboard.press('Escape');
  for (const nm of names) {
    await page.getByRole('button', { name: /관리 ▾/ }).click();
    await page.getByRole('menuitem', { name: nm, exact: true }).click();
    await check(page, `관리/${nm}`);
  }
  const ap = await browser.newPage({ baseURL: BASE });
  await signIn(ap.request, ADMIN.email, ADMIN.password);
  for (const s of adminScreens) {
    await ap.goto(s.path);
    await expect(ap.getByRole('heading', { level: 1, name: s.label })).toBeVisible();
    await check(ap, `운영 관리 ${s.path}`);
  }
  await ap.close();
  await admin.dispose();
});

test('운영 관리 모든 화면(등록부): PC 1280·휴대폰 390 에서 가로로 넘치지 않는다', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE });
  await signIn(ctx.request, ADMIN.email, ADMIN.password);
  const page = await ctx.newPage();
  for (const s of adminScreens) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(s.path);
      await expect(page.getByRole('heading', { level: 1, name: s.label })).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await overflow(page), `${s.path} @${width}`).toBeLessThanOrEqual(1);
    }
  }
  await ctx.close();
});

test('200% 확대(PC 1280 → 640px 폭): 업무·공개 화면이 가로로 넘치지 않는다(DS-4)', async ({ page }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'ds4-zoom');
  const store = await activeOrg(page.request, admin, 'store', '확대 점검 매장');
  await page.setViewportSize({ width: 640, height: 400 });
  for (const path of ['/about', '/login', '/my', `/?org=${store}`]) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(await overflow(page), `${path} @640`).toBeLessThanOrEqual(1);
  }
  const areas = page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab');
  for (let i = 0; i < (await areas.count()); i++) {
    await areas.nth(i).click();
    expect(await overflow(page), `store tab ${i} @640`).toBeLessThanOrEqual(1);
  }
  await admin.dispose();
});

test('긴 글자 줄(주소·표 구분선 등)이 있는 본문도 320px 에서 넘치지 않는다', async ({ page }) => {
  // 운영 개인정보처리방침에서 발견(2026-12-11): pre-wrap 본문 안의 끊을 곳 없는 긴 줄이 4px 넘침
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/privacy');
  await page.locator('main').first().evaluate((main) => {
    const pre = document.createElement('div');
    pre.className = 'pre';
    pre.textContent = `본문\n${'https://example.com/'.repeat(4)}|${'-'.repeat(60)}|`;
    main.querySelector('article, section, div')?.append(pre);
  });
  expect(await overflow(page)).toBeLessThanOrEqual(1);
});

test('고객 문의 대화방: 매장 고객 문의·My Home 내 문의 화면 폭과 이어 쓰기', async ({ page, browser }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'ds-msg-owner');
  const store = await activeOrg(page.request, admin, 'store', '문의 시험 매장');
  const slug = `ds-msg-${Date.now().toString(36)}`;
  await call(page.request, 'POST', '/api/org/site', { org: store, body: { slug, title: '문의 시험 홈페이지', enabled: true } });
  const consumerCtx = await browser.newContext({ baseURL: BASE });
  const consumer = await consumerCtx.newPage();
  await signUp(consumer.request, 'ds-msg-consumer');
  const stock = await call(consumer.request, 'POST', '/api/me/store-messages', { body: { storeSlug: slug, kind: 'stock_request', productName: '건전지 AAA', body: '건전지 AAA 도 들여 주실 수 있나요?' } });
  await call(consumer.request, 'POST', '/api/me/store-messages', { body: { storeSlug: slug, body: '주말에도 문을 여나요? 토요일 오후에 들르려고 합니다.' } });
  await call(page.request, 'POST', `/api/org/store-messages/${stock.id}/reply`, { org: store, body: { reply: '다음 주에 들여 놓겠습니다.' } });

  // 고객: 매장 답변 도착 → 이어 쓰기
  await consumer.goto('/my/messages');
  await expect(consumer.getByText('답변 도착')).toBeVisible();
  await consumer.getByRole('button', { name: '문의 시험 매장 문의 이어 쓰기' }).first().click();
  await consumer.getByRole('dialog').locator('textarea').fill('들어오면 두 개 사러 갈게요.');
  await consumer.getByRole('dialog').getByRole('button', { name: '보내기' }).click();
  await expect(consumer.getByText('들어오면 두 개 사러 갈게요.')).toBeVisible();
  for (const width of WIDTHS) {
    await consumer.setViewportSize({ width, height: 900 });
    expect(await overflow(consumer), `/my/messages @${width}`).toBeLessThanOrEqual(1);
  }

  // 매장: 답할 차례 2건(이어 쓴 구비 요청 포함), 종류 거르기
  await page.goto(`/?org=${store}`);
  await openWork(page, '고객 문의');
  await expect(page.getByText('들어오면 두 개 사러 갈게요.')).toBeVisible();
  await expect(page.getByText('답할 차례')).toHaveCount(3); // 탭 1 + 상태 2
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page), `고객 문의 @${width}`).toBeLessThanOrEqual(1);
  }
  await page.getByLabel('종류').selectOption('stock_request');
  await expect(page.getByText('주말에도 문을 여나요?', { exact: false })).toHaveCount(0);
  await consumerCtx.close();
  await admin.dispose();
});

test('이미 받은 방문 구매 예약: 고객 문의에서 예약 확인 → 고객 내 문의에 매장 확인 표시(결제는 매장에서)', async ({ page, browser }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'ds-visit-owner');
  const store = await activeOrg(page.request, admin, 'store', '예약 시험 매장');
  const slug = `ds-visit-${Date.now().toString(36)}`;
  await call(page.request, 'POST', '/api/org/site', { org: store, body: { slug, title: '예약 시험 홈페이지', enabled: true } });
  const consumerCtx = await browser.newContext({ baseURL: BASE });
  const consumer = await consumerCtx.newPage();
  const { userId } = await signUp(consumer.request, 'ds-visit-consumer');
  const day = new Date(Date.now() + 9 * 3600_000 + 2 * 86400_000).toISOString().slice(0, 10);
  // 새 예약은 받지 않는다(2026-12-20) → 이미 받아 둔 예약을 시험 서버로 만들고, 기존 예약 처리 경로가 그대로인지 본다
  const made = await consumer.request.post(`${BASE}/__e2e/visit-reservation`, { data: { userId, storeSlug: slug, items: [{ name: '보리차 1L', quantity: 2 }], visitDate: day } });
  expect(made.status(), await made.text()).toBe(200);

  await page.goto(`/?org=${store}`);
  await openWork(page, '고객 문의');
  await expect(page.getByText('예약 접수')).toBeVisible();
  await expect(page.getByText('보리차 1L 2개').first()).toBeVisible();
  await page.getByRole('button', { name: '고객 문의 업무' }).first().click();
  await page.getByRole('menuitem', { name: '예약 확인' }).click();
  await page.getByRole('dialog').locator('textarea').fill('준비해 두겠습니다.');
  await page.getByRole('dialog').getByRole('button', { name: '예약 확인' }).click();
  await page.getByRole('tab', { name: '전체' }).click();
  await expect(page.getByText('매장 확인')).toBeVisible();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page), `방문 예약 @${width}`).toBeLessThanOrEqual(1);
  }

  await consumer.goto('/my/messages');
  await expect(consumer.getByText('매장 확인')).toBeVisible();
  await expect(consumer.getByText('준비해 두겠습니다.')).toBeVisible();
  await consumerCtx.close();
  await admin.dispose();
});

test('매장 홈페이지 → 이 매장에 문의하기 → 내 문의에서 새 문의(구비 요청) 작성', async ({ page, browser }) => {
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'ds-ask-owner');
  const store = await activeOrg(page.request, admin, 'store', '홈페이지 문의 매장');
  const slug = `ds-ask-${Date.now().toString(36)}`;
  await call(page.request, 'POST', '/api/org/site', { org: store, body: { slug, title: '홈페이지 문의 매장', intro: '동네 생활용품점', enabled: true } });
  const draft = await call(page.request, 'POST', '/api/org/site/draft', { org: store, body: { pages: [{ path: '', title: '홈', html: '<h1>{{store.name}}</h1><p>{{site.intro}}</p>{{block:products}}' }] } });
  await call(page.request, 'POST', '/api/org/site/publish', { org: store, body: { confirmed: true, expectedVersion: draft.version } });

  const consumerCtx = await browser.newContext({ baseURL: BASE });
  const consumer = await consumerCtx.newPage();
  await signUp(consumer.request, 'ds-ask-consumer');
  const shot = async (name: string) => {
    const dir = process.env.CAPTURE_DIR;
    if (dir) await consumer.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
  };
  for (const width of WIDTHS) {
    await consumer.setViewportSize({ width, height: 900 });
    await consumer.goto(`/pub/h/${slug}`);
    expect(await overflow(consumer), `/pub/h @${width}`).toBeLessThanOrEqual(1);
    if (width === 1280 || width === 390) await shot(`homepage-${width}`);
  }
  await consumer.getByRole('link', { name: '이 매장에 문의하기' }).click();
  await expect(consumer).toHaveURL(new RegExp(`/my/messages\\?store=${slug}$`));
  await expect(consumer.getByRole('heading', { name: '홈페이지 문의 매장에 문의하기' })).toBeVisible();
  for (const width of WIDTHS) {
    await consumer.setViewportSize({ width, height: 900 });
    expect(await overflow(consumer), `/my/messages?store @${width}`).toBeLessThanOrEqual(1);
    if (width === 1280 || width === 390) await shot(`compose-${width}`);
  }
  await consumer.getByLabel('종류').selectOption('stock_request');
  await consumer.getByLabel('상품').fill('건전지 AA');
  await consumer.getByRole('button', { name: '보내기' }).click();
  await expect(consumer.getByRole('dialog')).toContainText('문의를 보냈습니다.');
  await consumer.getByRole('dialog').getByRole('button').first().click();
  await expect(consumer).toHaveURL(/\/my\/messages$/);
  await expect(consumer.getByText('건전지 AA 상품을 들여 주실 수 있을까요?')).toBeVisible();

  await page.goto(`/?org=${store}`);
  await openWork(page, '고객 문의');
  await expect(page.getByText('건전지 AA 상품을 들여 주실 수 있을까요?')).toBeVisible();
  await consumerCtx.close();
  await admin.dispose();
});

test('거래장 초안·정정 초안 편집: 휴대폰 320~412·PC 에서 문서가 가로로 넘치지 않고 줄 표 안에서만 밀린다', async ({ page }) => {
  test.setTimeout(90_000);
  const admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
  await signUp(page.request, 'ds-ledger');
  const store = await activeOrg(page.request, admin, 'store', '폭 시험 거래장');
  const doc = (no: string) => ({
    documentType: 'purchase', sellerName: '가상유통', documentNumber: no, issuedOn: '2026-12-03', statedLineTotal: '29000',
    rows: [
      { id: 'r1', productName: '가상 수분크림 50ml', quantity: '2', unit: '개', unitPrice: '12000', amount: '24000' },
      { id: 'r2', productName: '가상 핸드크림', quantity: '1', unit: '박스', unitPrice: '5000', amount: '5000' },
    ],
  });
  const c = await call<any>(page.request, 'POST', '/api/org/trade-documents', { org: store, body: { requestId: randomUUID(), document: doc('W-C') } });
  await call(page.request, 'POST', `/api/org/trade-documents/${c.id}/confirm`, { org: store, body: { expectedVersion: c.version, expectedRevision: c.revision, acknowledgeMissingOriginal: true } });
  await call(page.request, 'POST', '/api/org/trade-documents', { org: store, body: { requestId: randomUUID(), document: doc('W-D') } });

  const open = async (button: string) => {
    await page.goto(`/?org=${store}`);
    await openWork(page, '거래장');
    await page.getByRole('table', { name: '거래장 기록' }).getByRole('button', { name: button }).first().click();
    await expect(page.getByLabel('r1 단가')).toBeVisible();
  };
  // 줄 표 안의 칸·저장 단추가 화면 안으로 들어오는지(표 안 가로 밀기로 닿는지)
  const reachable = async (name: string, width: number) => {
    const el = page.getByLabel(name).or(page.getByRole('button', { name })).first();
    await el.scrollIntoViewIfNeeded();
    const box = (await el.boundingBox())!;
    expect(box.x, `${name} @${width}`).toBeGreaterThanOrEqual(0);
    expect(box.x + Math.min(box.width, 40), `${name} @${width}`).toBeLessThanOrEqual(width);
  };

  for (const width of [320, 360, 390, 412, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await open('확인하기'); // 일반 초안
    expect(await overflow(page), `초안 @${width}`).toBeLessThanOrEqual(1);
    for (const name of ['r1 수량', 'r1 단가', 'r1 금액', 'r2 금액', '고친 내용 저장']) await reachable(name, width);
    await open('보기'); // 확정 상세
    expect(await overflow(page), `확정 @${width}`).toBeLessThanOrEqual(1);
    await expect(page.getByRole('button', { name: '정정 초안 만들기' })).toBeVisible();
  }

  // 휴대폰 390: 정정 초안에서 표 안 칸을 고쳐 저장하고, 사유를 적어 확정 단추까지 닿는다
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '정정 초안 만들기' }).click();
  await expect(page.getByRole('button', { name: '정정해서 확정합니다' })).toBeVisible();
  expect(await overflow(page), '정정 초안 @390').toBeLessThanOrEqual(1);
  await page.getByLabel('r2 단가').fill('10000');
  await page.getByLabel('r2 금액').fill('10000');
  await page.getByLabel('품목 합계').fill('34000');
  await page.getByRole('button', { name: '고친 내용 저장' }).click();
  await expect(page.getByRole('button', { name: '고친 내용 저장' })).toBeDisabled();
  const original = await call<any>(page.request, 'GET', `/api/org/trade-documents/${c.id}`, { org: store });
  const draft = await call<any>(page.request, 'GET', `/api/org/trade-documents/${original.correction.draftId}`, { org: store });
  expect(draft.document.rows.find((r: any) => r.id === 'r2').unitPrice).toBe('10000');
  await page.getByLabel('정정 사유').fill('핸드크림 단가 오독 정정');
  await reachable('정정해서 확정합니다', 390);
  await expect(page.getByRole('button', { name: '정정해서 확정합니다' })).toBeEnabled();
  expect(await overflow(page), '정정 초안 저장 뒤 @390').toBeLessThanOrEqual(1);
  await admin.dispose();
});
