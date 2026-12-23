import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ADMIN, BASE, PASSWORD, activeOrg, call, gtin, mailLink, signIn, signUp, supplierWithOffers, openWork } from './helpers';

/**
 * 웹 핵심 화면 자동 시험(실제 API + 빌드한 웹).
 * 준비 자료는 API 로 만들고, 사람이 쓰는 화면 흐름을 브라우저로 확인한다.
 */

let admin: APIRequestContext;

test.beforeAll(async () => {
  admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
});
test.afterAll(async () => {
  await admin.dispose();
});

test('공개 고객센터에서 로그인 없이 도입 문의를 남기고, 운영자 화면에서 본다', async ({ page }) => {
  await page.goto('/support');
  await expect(page.getByRole('heading', { name: '도입·제휴 문의' })).toBeVisible();
  const form = page.locator('#inquiry');
  await form.getByLabel('문의 종류').selectOption('supplier');
  await form.getByLabel('회사·매장 이름').fill('시험 유통');
  await form.getByLabel('담당자 이름').fill('시험 담당');
  await form.getByRole('textbox', { name: '이메일' }).fill('lead-e2e@example.test');
  await form.getByRole('textbox', { name: '문의 내용' }).fill('입점 절차가 궁금합니다.');
  const send = form.getByRole('button', { name: '문의 보내기' });
  await expect(send).toBeDisabled(); // 동의 전
  await form.getByRole('checkbox').check();
  await send.click();
  await expect(page.getByRole('status')).toContainText('문의를 접수했습니다');

  const list = (await call<{ items: { companyName: string }[] }>(admin, 'GET', '/api/admin/public-inquiries?status=open&size=200')).items;
  expect(list.map((q) => q.companyName)).toContain('시험 유통');
});

test('가입 → 로그인 실패 안내 → 로그인', async ({ page }) => {
  const email = `ui-${randomUUID().slice(0, 8)}@example.test`;
  await page.goto('/signup');
  await page.getByLabel('이름').fill('화면 가입');
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel('비밀번호').fill(PASSWORD);
  // 만 14세 이상 확인 전에는 가입할 수 없다
  await expect(page.getByRole('button', { name: '가입하기' })).toBeDisabled();
  await page.getByRole('checkbox', { name: /만 14세 이상입니다/ }).check();
  await expect(page.getByRole('link', { name: '개인정보처리방침' })).toBeVisible();
  await page.getByRole('button', { name: '가입하기' }).click();
  // 가입 신청만으로는 끝나지 않는다: 인증 메일 안내가 보이고, 인증 전에는 로그인되지 않는다
  await expect(page.getByText('인증 메일을 보냈습니다.')).toBeVisible();
  expect((await page.request.get('/api/me')).status()).toBe(401);
  await page.getByRole('button', { name: '로그인 화면으로' }).click();
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel('비밀번호').fill(PASSWORD);
  await page.getByRole('button', { name: '로그인', exact: true }).last().click();
  await expect(page.getByRole('alert')).toContainText('이메일 인증을 아직 마치지 않았습니다');
  // 메일의 링크를 누르면 가입이 끝나고 로그인된다. 만 14세 이상 확인은 첫 동의 화면에서 기록한다
  const link = await mailLink(email);
  expect(link).toBeTruthy();
  await page.goto(new URL(link!).pathname + new URL(link!).search);
  await page.getByRole('checkbox', { name: /만 14세 이상/ }).check();
  await page.getByRole('button', { name: '동의하고 계속' }).click();
  await expect(page.getByText('사업 참여').first()).toBeVisible();

  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel('비밀번호').fill('wrong-password-123');
  await page.getByRole('button', { name: '로그인', exact: true }).last().click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('비밀번호').fill(PASSWORD);
  await page.getByRole('button', { name: '로그인', exact: true }).last().click();
  await expect(page.getByText('사업 참여').first()).toBeVisible();
});

test('첫 이용: 공급자 시작 화면 → 가입 → 인증 메일 → 신청 화면으로 복귀 → 신청 → 중복 신청 안내 → 승인 → 업무 공간', async ({ page }) => {
  const email = `journey-${randomUUID().slice(0, 8)}@example.test`;
  const name = `여정 공급 ${randomUUID().slice(0, 4)}`;
  await page.goto('/start/supplier');
  // O4O Retail 은 상품 런칭·크리에이터 캠페인 공간을 쓰므로 안내도 그대로(retailtok 은 spaces-off.spec)
  await expect(page.getByRole('heading', { name: '함께 하는 일' })).toBeVisible();
  await expect(page.getByText('상품 런칭 등록')).toBeVisible();
  await expect(page.getByText('크리에이터 캠페인', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: '공급자로 시작하기' }).click();
  await expect(page).toHaveURL(/\/signup\?next=/);
  await page.getByLabel('이름').fill('여정 가입');
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel('비밀번호').fill(PASSWORD);
  await page.getByRole('checkbox', { name: /만 14세 이상입니다/ }).check();
  await page.getByRole('button', { name: '가입하기' }).click();
  await expect(page.getByText('인증 메일을 보냈습니다.')).toBeVisible();
  // 인증 링크는 가려던 신청 화면으로 돌아온다(예전에는 첫 화면으로 갔다)
  const link = new URL((await mailLink(email))!);
  expect(link.searchParams.get('callbackURL')).toBe('/my/services?apply=supplier#apply');
  await page.goto(link.pathname + link.search);
  await page.getByRole('checkbox', { name: /만 14세 이상/ }).check();
  await page.getByRole('button', { name: '동의하고 계속' }).click();
  await expect(page).toHaveURL(/\/my\/services\?apply=supplier/);
  await expect(page.getByRole('radio', { name: /공급자/ })).toBeChecked();
  await page.getByLabel('사업체 이름').fill(name);
  await page.getByRole('button', { name: '신청하기' }).click();
  await expect(page.getByText(/^신청이 접수되었습니다. 운영자가 승인하면/)).toBeVisible();
  // 같은 신청을 한 번 더 보내면 안내하고 받지 않는다
  await page.getByRole('button', { name: '다른 사업체 신청' }).click();
  await page.getByRole('radio', { name: /공급자/ }).check();
  await page.getByLabel('사업체 이름').fill(name);
  await page.getByRole('button', { name: '신청하기' }).click();
  await expect(page.getByRole('alert')).toContainText('이미 승인 대기 중입니다');

  const pending = await call<{ items: { id: string; name: string }[] }>(admin, 'GET', `/api/admin/organizations?status=pending&q=${encodeURIComponent(name)}`);
  expect(pending.items).toHaveLength(1);
  await call(admin, 'POST', `/api/admin/organizations/${pending.items[0]!.id}/approve`);
  await page.reload();
  await page.getByRole('row', { name: new RegExp(name) }).getByRole('link', { name: '업무 공간으로' }).first().click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
});

test('매장: 처리할 일 → 발주 목록 거르기 → 보내기, 활동 기록에 남는다', async ({ page }) => {
  const sup = await request.newContext({ baseURL: BASE });
  await signUp(sup, 'e2esup');
  const supOrg = await activeOrg(sup, admin, 'supplier', '화면시험 유통');
  const [cream] = await supplierWithOffers(sup, admin, supOrg, 'ui');

  await signUp(page.request, 'e2estore');
  const store = await activeOrg(page.request, admin, 'store', '화면시험 매장');
  await call(page.request, 'POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supOrg, items: [{ productId: cream, quantity: 3 }] } });

  await page.goto(`/?org=${store}`);
  const signal = page.getByRole('button', { name: /보내지 않은 발주 초안/ });
  await expect(signal).toContainText('1');
  await signal.click();
  await expect(page.getByRole('tab', { name: '발주', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('상태')).toHaveValue('draft');

  await page.getByLabel('상태').selectOption('submitted');
  await expect(page.getByText('조건에 맞는 발주가 없습니다.')).toBeVisible();
  await page.getByLabel('상태').selectOption('draft');
  await page.getByRole('button', { name: /화면시험 유통/ }).click();
  await page.getByRole('button', { name: '공급자에게 보내기' }).click();
  await expect(page.locator('.detail').getByText('보냄(공급자 확인 전)')).toBeVisible();

  await openWork(page, '활동 기록');
  await expect(page.getByRole('cell', { name: '발주 보냄' }).first()).toBeVisible();
  await sup.dispose();
});

test('알림·처리할 일: 알림은 그 발주를 바로 열고, 할 일은 같은 거르기로 연다. 다른 매장·없는 발주는 목록과 안내로', async ({ page }) => {
  const st = await request.newContext({ baseURL: BASE });
  await signUp(st, 'nt-store');
  await signUp(page.request, 'nt-sup');
  const supOrg = await activeOrg(page.request, admin, 'supplier', '바로열기 유통');
  const [cream] = await supplierWithOffers(page.request, admin, supOrg, 'nt');
  const store = await activeOrg(st, admin, 'store', '바로열기 매장');
  const ids: string[] = [];
  for (const qty of [2, 3]) {
    const d = await call<{ id: string }>(st, 'POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supOrg, items: [{ productId: cream, quantity: qty }] } });
    await call(st, 'POST', `/api/org/orders/${d.id}/submit`, { org: store, body: {} });
    ids.push(d.id);
  }
  // 첫 발주는 접수해 둔다 → 할 일: 접수할 발주 1, 출고할 발주 1
  await call(page.request, 'POST', `/api/org/supplier-orders/${ids[0]}`, { org: supOrg, body: { action: 'accept' } });

  await page.goto(`/?org=${supOrg}`);
  await page.getByRole('button', { name: /출고할 발주/ }).click();
  await expect(page.getByRole('tab', { name: '출고 대기' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('table', { name: '받은 발주', exact: true }).getByRole('row', { name: /바로열기 매장/ })).toHaveCount(1);
  // 같은 업무 안에서 다시 할 일·알림으로 와도 그 조건으로 새로 연다
  await page.getByRole('button', { name: /알림 \d+건/ }).click();
  await page.getByRole('dialog', { name: '알림' }).getByRole('button', { name: /바로열기 매장에서 발주가 왔습니다/ }).first().click();
  const detail = page.getByRole('region', { name: '발주 상세' });
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('heading', { name: /바로열기 매장/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: '전체' })).toHaveAttribute('aria-selected', 'true');
  await expect(page).not.toHaveURL(/sorders\.open=/);

  // 다른 매장: 주소에 남의 발주 id 를 넣어도 내용은 보이지 않고 안내와 목록만
  await signUp(page.request, 'nt-other');
  const other = await activeOrg(page.request, admin, 'store', '다른 매장');
  for (const id of [ids[1]!, randomUUID()]) {
    await page.goto(`/?org=${other}&item=orders&orders.open=${id}`);
    await expect(page.getByRole('status').filter({ hasText: '알림의 발주를 열 수 없습니다' })).toBeVisible();
    await expect(page.getByRole('region', { name: '발주 상세' })).toHaveCount(0);
    await expect(page).not.toHaveURL(/orders\.open=/);
  }
  await st.dispose();
});

test('공급자: 받은 발주를 여러 건 골라 한 번에 접수하고 재고 기준을 바꾼다', async ({ page }) => {
  await signUp(page.request, 'e2esup2');
  const supOrg = await activeOrg(page.request, admin, 'supplier', '일괄시험 유통');
  const [cream, hand] = await supplierWithOffers(page.request, admin, supOrg, 'bk');

  const st = await request.newContext({ baseURL: BASE });
  await signUp(st, 'e2estore2');
  const store = await activeOrg(st, admin, 'store', '일괄시험 매장');
  for (const productId of [cream, hand]) {
    const d = await call<{ id: string }>(st, 'POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supOrg, items: [{ productId, quantity: 2 }] } });
    await call(st, 'POST', `/api/org/orders/${d.id}/submit`, { org: store, body: {} });
  }

  await page.goto(`/?org=${supOrg}`);
  await openWork(page, '받은 발주');
  await page.getByRole('table', { name: '받은 발주', exact: true }).getByRole('checkbox', { name: '모두 고르기' }).check();
  await page.getByRole('button', { name: '고른 발주 접수 (2)' }).click();
  await expect(page.getByRole('status').filter({ hasText: '2건 처리했습니다.' })).toBeVisible();

  // 가끔 바꾸는 설정은 목록 아래 ‘발주 설정’에 접혀 있다
  await page.getByText('발주 설정(재고 적음 기준·발주 조건 안내)').click();
  await page.getByLabel('재고 적음 기준').fill('30');
  await page.getByRole('button', { name: '기준 바꾸기' }).click();
  await expect(page.getByText('재고 30개 이하를')).toBeVisible();
  await st.dispose();
});

test('운영자: 정기 작업 표와 도입 문의 목록이 보인다', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE });
  await signIn(ctx.request, ADMIN.email, ADMIN.password);
  const page = await ctx.newPage();
  // 한 주소 방식(시험)에서는 운영 관리가 /admin·/operations 경로의 관리자 전용 화면이다
  await page.goto('/admin');
  await expect(page.getByRole('cell', { name: /자동결제·계약 처리\(하루 1번\)/ })).toBeVisible();
  await page.goto('/operations/support/inquiries');
  await expect(page.getByRole('heading', { name: '도입·제휴 문의(로그인 전)' })).toBeVisible();
  // 옛 한 페이지 주소(알림 메일의 #admin-구역)는 새 화면으로 간다
  await page.goto('/admin#admin-approvals');
  await expect(page).toHaveURL(/\/operations\/members\/approvals$/);
  await expect(page.getByRole('heading', { name: '사업 참여 승인', exact: true }).first()).toBeVisible();
  await ctx.close();
});

test('매장: 취급상품 판매가를 고치고 취급을 멈추며, 공급자 발주 조건이 발주 화면에 보인다', async ({ page }) => {
  const sup = await request.newContext({ baseURL: BASE });
  await signUp(sup, 'e2esup3');
  const supOrg = await activeOrg(sup, admin, 'supplier', '조건시험 유통');
  const [cream] = await supplierWithOffers(sup, admin, supOrg, 'tm');
  await call(sup, 'POST', '/api/org/supplier-settings', { org: supOrg, body: { minOrderWon: 10000, orderNote: '오후 2시 마감' } });

  await signUp(page.request, 'e2estore3');
  const store = await activeOrg(page.request, admin, 'store', '조건시험 매장');
  await call(page.request, 'POST', '/api/org/listings', { org: store, body: { productId: cream } });
  await call(page.request, 'POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supOrg, items: [{ productId: cream, quantity: 2 }] } });

  await page.goto(`/?org=${store}`);
  await openWork(page, '취급상품');
  await page.getByRole('button', { name: /판매가 고치기/ }).click();
  await page.getByRole('textbox', { name: /판매가\(원\)/ }).fill('4,500');
  await page.getByRole('button', { name: '저장' }).click();
  await expect(page.getByText('4,500원')).toBeVisible();

  await page.getByRole('button', { name: /업무$/ }).first().click();
  await page.getByRole('menuitem', { name: '취급 중지' }).click();
  // 브라우저 기본 창이 아니라 화면 안 확인 창
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('취급상품에서 뺄까요?');
  await dialog.getByRole('button', { name: '취급 중지' }).click();
  await expect(page.getByRole('button', { name: /업무$/ })).toHaveCount(0);

  await openWork(page, '발주');
  await page.getByRole('button', { name: /조건시험 유통/ }).click();
  await expect(page.locator('.detail')).toContainText('최소 주문 10,000원');
  await expect(page.locator('.detail')).toContainText('오후 2시 마감');
  await sup.dispose();
});

test('매장: 사업체 정보에 주소를 적기 전에는 발주 초안에 경고가 보이고, 공급자는 보낸 발주의 배송지를 본다', async ({ page }) => {
  const sup = await request.newContext({ baseURL: BASE });
  const supUser = await signUp(sup, 'e2esup4');
  const supOrg = await activeOrg(sup, admin, 'supplier', '배송지시험 유통');
  const [cream] = await supplierWithOffers(sup, admin, supOrg, 'sp');

  await signUp(page.request, 'e2estore4');
  const store = await activeOrg(page.request, admin, 'store', '배송지시험 매장');
  const d = await call<{ id: string }>(page.request, 'POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supOrg, items: [{ productId: cream, quantity: 2 }] } });

  await page.goto(`/?org=${store}`);
  await openWork(page, '발주');
  await page.getByRole('button', { name: /배송지시험 유통/ }).click();
  await expect(page.locator('.detail')).toContainText('매장 주소가 비어 있어');

  await openWork(page, '사업체 정보');
  await page.getByLabel('주소').fill('가상시 가상로 7');
  await page.getByLabel('전화').fill('02-000-7777');
  await page.getByRole('button', { name: '저장' }).click();
  await expect(page.getByText('저장했습니다.')).toBeVisible();

  await call(page.request, 'POST', `/api/org/orders/${d.id}/submit`, { org: store, body: {} });
  const supPage = await page.context().browser()!.newContext({ baseURL: BASE });
  await signIn(supPage.request, supUser.email, PASSWORD);
  const p2 = await supPage.newPage();
  await p2.goto(`/?org=${supOrg}`);
  await openWork(p2, '받은 발주');
  await p2.getByRole('button', { name: '배송지시험 매장 발주 열기' }).first().click();
  await expect(p2.locator('.detail')).toContainText('가상시 가상로 7');
  await expect(p2.locator('.detail')).toContainText('02-000-7777');
  await supPage.close();
  await sup.dispose();
});

test('불러오기에 실패하면 안내와 ‘다시 시도’가 보이고, 누르면 다시 불러온다', async ({ page }) => {
  let fail = true;
  await page.route('**/api/public/pricing', (r) => (fail ? r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":{"code":"UNAVAILABLE","message":"잠시 쓸 수 없습니다."}}' }) : r.continue()));
  await page.goto('/pricing');
  await expect(page.getByText('가격을 불러오지 못했습니다')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByText('가격을 불러오지 못했습니다')).toHaveCount(0);

  await signUp(page.request, 'e2eretry');
  const store = await activeOrg(page.request, admin, 'store', '재시도 매장');
  let failList = true;
  await page.route('**/api/org/listings', (r) => (failList && r.request().method() === 'GET' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"code":"INTERNAL","message":"서버 오류입니다."}}' }) : r.continue()));
  await page.goto(`/?org=${store}`);
  await openWork(page, '취급상품');
  const retry = page.getByRole('alert').getByRole('button', { name: '다시 시도' });
  await expect(retry).toBeVisible();
  failList = false;
  await retry.click();
  await expect(retry).toHaveCount(0);
});

test('공급자: 발주를 그대로 접수하고, 송장 파일로 출고를 채우며, 매장은 공급자 연락처를 본다(일부 수량 접수는 없다)', async ({ page }) => {
  await signUp(page.request, 'e2esup4');
  const supOrg = await activeOrg(page.request, admin, 'supplier', '4차 유통');
  await call(page.request, 'POST', '/api/org/profile', { org: supOrg, body: { phone: '02-000-4444' } });
  const [cream, hand] = await supplierWithOffers(page.request, admin, supOrg, 'r4');

  const st = await request.newContext({ baseURL: BASE });
  await signUp(st, 'e2estore4');
  const store = await activeOrg(st, admin, 'store', '4차 매장');
  const ids: string[] = [];
  for (const qty of [3, 1]) {
    const d = await call<{ id: string }>(st, 'POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supOrg, items: [{ productId: cream, quantity: qty }, { productId: hand, quantity: 2 }] } });
    await call(st, 'POST', `/api/org/orders/${d.id}/submit`, { org: store, body: {} });
    ids.push(d.id);
  }

  // 첫 발주: 화면에서 그대로 접수. 줄마다 수량을 바꾸는 칸은 없다
  await page.goto(`/?org=${supOrg}`);
  await openWork(page, '받은 발주');
  await page.getByRole('button', { name: '4차 매장 발주 열기' }).last().click();
  await expect(page.getByLabel('r4 수분크림 접수 수량')).toHaveCount(0);
  await page.getByRole('button', { name: '접수(재고 차감)' }).click();
  await expect(page.getByRole('button', { name: '접수(재고 차감)' })).toHaveCount(0);

  // 두 번째는 그대로 접수 → 출고 대기에서 송장 파일로 채워 한 번에 출고
  await call(page.request, 'POST', `/api/org/supplier-orders/${ids[1]}`, { org: supOrg, body: { action: 'accept' } });
  // 화면 접수로 이미 ‘출고 대기’에 와 있으므로, 다른 칸을 거쳐 새로 읽는다
  await page.getByRole('tab', { name: '전체' }).click();
  await page.getByRole('tab', { name: '출고 대기' }).click();
  const csv = `발주번호,택배사,송장번호\n${ids[0]!.slice(0, 8)},가상택배,T-0001\n${ids[1]!.slice(0, 8)},가상택배,T-0002\nzzzzzzzz,가상택배,T-9999\n`;
  await page.getByLabel('송장 파일').setInputFiles({ name: '송장.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
  await expect(page.getByRole('status').filter({ hasText: '2건에 송장번호를 채우고 골랐습니다.' })).toBeVisible();
  await expect(page.getByText('화면에 없는 발주')).toBeVisible();
  await expect(page.getByLabel('택배사(공통)')).toHaveValue('가상택배');
  await page.getByRole('button', { name: '고른 발주 출고 (2)' }).click();
  await expect(page.getByRole('status').filter({ hasText: '2건 처리했습니다.' })).toBeVisible();

  // 매장: 공급자 연락처(수량 변경 안내는 없다)
  const sp = await st.storageState();
  const ctx = await page.context().browser()!.newContext({ baseURL: BASE, storageState: sp });
  const p2 = await ctx.newPage();
  await p2.goto(`/?org=${store}`);
  await openWork(p2, '발주');
  await p2.getByRole('button', { name: /^4차 유통.* 열기$/ }).last().click();
  await expect(p2.getByText('공급자가 일부 수량을 바꿔 접수했습니다')).toHaveCount(0);
  await expect(p2.getByText('공급자 연락처: 02-000-4444')).toBeVisible();
  await expect(p2.getByRole('button', { name: '발주서 인쇄' })).toBeVisible();
  await ctx.close();
  await st.dispose();
});

test('구성원: 승인되면 내 알림에 뜨고, My Home 알림에서 보면 읽음이 된다', async ({ page }) => {
  const ow = await request.newContext({ baseURL: BASE });
  await signUp(ow, 'e2eown5');
  const store = await activeOrg(ow, admin, 'store', '알림 매장');
  const me = await signUp(page.request, 'e2estaff5');
  const inv = await call<{ token: string }>(ow, 'POST', '/api/org/invitations', { org: store, body: { email: me.email, role: 'staff' } });
  const acc = await call<{ membershipId: string }>(page.request, 'POST', '/api/invitations/accept', { body: { token: inv.token } });
  await call(ow, 'POST', `/api/org/members/${acc.membershipId}/approve`, { org: store, body: {} });

  await page.goto('/my');
  await expect(page.getByRole('link', { name: /^알림\s*1$/ })).toBeVisible();
  await page.getByRole('navigation', { name: 'My Home 메뉴' }).getByRole('link', { name: /^알림/ }).click();
  await expect(page).toHaveURL(/\/my\/notifications$/);
  await expect(page.getByText('알림 매장의 구성원으로 최종 승인되었습니다.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: /^알림\s*1$/ })).toHaveCount(0);
  await ow.dispose();
});

test('매장: 판매·재고 수집을 켜고 POS 판매·재고 CSV 를 가져와 요약과 발주 추천을 본다', async ({ page }) => {
  await signUp(page.request, 'e2esales');
  const store = await activeOrg(page.request, admin, 'store', '판매 수집 매장');
  const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  await page.goto(`/?org=${store}`);
  await openWork(page, '판매·재고');
  await page.getByLabel('수집 사용').check();
  await expect(page.getByText('수집 중')).toBeVisible();
  await page.getByLabel('판매 금액(매출액)도 받기').check();

  // 가상 POS 판매 내보내기(고객 열은 고르지 않아 보내지 않는다)
  const sales = `판매일자,상품코드,상품명,판매수량,판매금액,고객명\n${yesterday},P-100,가상 두유,3,"4,500",가상고객\n${today},P-100,가상 두유,2,3000,가상고객\n합계,,,5,7500,\n`;
  await page.getByLabel('파일 열기').setInputFiles({ name: 'pos-sales.csv', mimeType: 'text/csv', buffer: Buffer.from(sales, 'utf8') });
  await expect(page.getByText('보낼 줄 2')).toBeVisible();
  await expect(page.getByLabel('기간 시작')).toHaveValue(yesterday);
  await page.getByRole('button', { name: '판매 기록 저장' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
  await expect(page.getByRole('status').filter({ hasText: '2개 상품 기록을 저장했습니다' })).toBeVisible();
  await expect(page.getByText('판매 금액 7,500원')).toBeVisible();

  // 재고: 오늘 기준 1개 → 판매 자료가 있는 2일의 평균 5/2 × 14일 − 1 = 34 (자료 없는 날을 판매 0으로 세지 않는다)
  await page.getByRole('tab', { name: '재고', exact: true }).click();
  await page.getByLabel('파일 열기').setInputFiles({ name: 'pos-stock.csv', mimeType: 'text/csv', buffer: Buffer.from('상품코드,상품명,재고수량\nP-100,가상 두유,1\n', 'utf8') });
  await page.getByRole('button', { name: '재고 기록 저장' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
  await page.getByLabel('평균 계산 기간(일)').fill('7');
  const row = page.locator('tr').filter({ hasText: '가상 두유' }).filter({ hasText: '공통 상품 미연결' });
  await expect(row).toContainText('34');
  await expect(page.getByText('판매 자료가 있는 날은 2일입니다')).toBeVisible();
  await expect(page.locator('tr').filter({ hasText: 'pos-stock.csv' })).toBeVisible();
});

test('매장: 자동으로 못 맞춘 칸을 한 번 고르면 같은 양식 파일은 다음에 그 칸을 불러온다', async ({ page }) => {
  await signUp(page.request, 'e2elayout');
  const store = await activeOrg(page.request, admin, 'store', '양식 기억 매장');
  const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  await page.goto(`/?org=${store}`);
  await openWork(page, '판매·재고');
  await page.getByLabel('수집 사용').check();
  await expect(page.getByText('수집 중')).toBeVisible();

  // '나간 개수'는 자동으로 수량 칸으로 알아보지 못한다 → 직접 고른다
  const first = `판매일자,상품코드,상품명,나간 개수\n${today},P-200,가상 보리차,4\n`;
  await page.getByLabel('파일 열기').setInputFiles({ name: 'pos-a.csv', mimeType: 'text/csv', buffer: Buffer.from(first, 'utf8') });
  await expect(page.getByText('보낼 줄 1')).toHaveCount(0);
  await page.getByLabel('판매 수량 열').selectOption({ label: 'D · 나간 개수' });
  await page.getByRole('button', { name: '판매 기록 저장' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
  await expect(page.getByRole('status').filter({ hasText: '1개 상품 기록을 저장했습니다' })).toBeVisible();

  // 칸 순서가 바뀐 같은 양식: 지난번 칸 맞춤을 불러온다
  const second = `나간 개수,상품명,상품코드,판매일자\n6,가상 보리차,P-200,${today}\n`;
  await page.getByLabel('파일 열기').setInputFiles({ name: 'pos-b.csv', mimeType: 'text/csv', buffer: Buffer.from(second, 'utf8') });
  await expect(page.getByText('지난번에 맞춘 칸을 불러왔습니다')).toBeVisible();
  await expect(page.getByLabel('판매 수량 열')).toHaveValue('0');
  await expect(page.getByText('보낼 줄 1')).toBeVisible();
});

test('소셜 로그인이 켜져 있으면 소셜 버튼이 먼저 보이고, 이메일 로그인은 펼쳐서 쓴다', async ({ page }) => {
  // 시험 서버에는 소셜 설정이 없으므로 켜진 기능 응답만 바꿔서 화면 배치를 확인한다
  await page.route('**/api/public/features', (route) => route.fulfill({ json: { mail: true, social: ['kakao', 'google'] } }));
  await page.goto('/login');
  await expect(page.getByRole('button', { name: '카카오 로그인' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Google 계정으로 로그인' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '이메일' })).toHaveCount(0);
  await page.getByRole('button', { name: /이메일로 로그인/ }).click();
  await expect(page.getByRole('textbox', { name: '이메일' })).toBeVisible();
  await page.getByRole('tab', { name: '회원가입' }).click();
  await expect(page.getByRole('button', { name: 'Google 계정으로 시작하기' })).toBeVisible();
  await expect(page.getByRole('button', { name: /이메일로 가입/ })).toBeVisible();
});

test('소셜 설정이 하나만 켜지면 그 버튼만 보인다', async ({ page }) => {
  await page.route('**/api/public/features', (route) => route.fulfill({ json: { mail: true, social: ['google'] } }));
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Google 계정으로 로그인' })).toBeVisible();
  await expect(page.getByRole('button', { name: '카카오 로그인' })).toHaveCount(0);
});

test('매장: 취급상품 가격표를 골라 인쇄 주소를 만들고, 공통 상품 정보 정정을 요청하면 운영자가 반영한다', async ({ page, browser }) => {
  const sup = await request.newContext({ baseURL: BASE });
  await signUp(sup, 'e2esup5');
  const supOrg = await activeOrg(sup, admin, 'supplier', '정정시험 유통');
  const [cream, hand] = await supplierWithOffers(sup, admin, supOrg, 'fx');

  await signUp(page.request, 'e2estore5');
  const store = await activeOrg(page.request, admin, 'store', '정정시험 매장');
  await call(page.request, 'POST', '/api/org/listings', { org: store, body: { productId: cream } });
  await call(page.request, 'POST', '/api/org/listings', { org: store, body: { productId: hand } });

  await page.goto(`/?org=${store}`);
  await openWork(page, '취급상품');
  // 가격표: 두 상품을 모두 고르면 인쇄 주소에 두 취급상품이 담긴다
  await page.getByRole('table', { name: '취급상품', exact: true }).getByRole('checkbox', { name: '모두 고르기' }).check();
  await expect(page.getByText('2개 고름')).toBeVisible();
  const big = page.getByRole('link', { name: /가격표 인쇄\(크게/ });
  const href = (await big.getAttribute('href'))!;
  expect(href).toContain('size=large');
  expect(decodeURIComponent(href.split('ids=')[1]).split(',')).toHaveLength(2);
  const sheet = await page.request.get(href);
  expect(sheet.status()).toBe(200);
  expect(await sheet.text()).toContain('class="tags large"');

  // 정보 정정 요청
  await page.getByRole('button', { name: /업무$/ }).first().click();
  await page.getByRole('menuitem', { name: '정보 정정' }).click();
  const form = page.getByRole('form', { name: /정보 정정 요청/ });
  await form.getByLabel('브랜드').fill('고친 브랜드');
  await form.getByLabel('이유').fill('포장 표기와 다릅니다.');
  await form.getByRole('button', { name: '정정 요청 보내기' }).click();
  await expect(page.getByText('정정 요청을 보냈습니다.')).toBeVisible();
  await page.getByRole('button', { name: '닫기' }).click();
  await expect(page.getByRole('heading', { name: '보낸 정보 정정 요청' })).toBeVisible();

  // 운영자 화면에서 반영
  const ctx = await browser.newContext({ baseURL: BASE });
  await signIn(ctx.request, ADMIN.email, ADMIN.password);
  const ap = await ctx.newPage();
  await ap.goto('/operations/products/corrections');
  const sec = ap.locator('section', { has: ap.getByRole('heading', { name: '공통 상품 정정 요청' }) });
  await expect(sec).toContainText('정정시험 매장');
  await sec.getByRole('button', { name: '반영' }).first().click();
  const dialog = ap.getByRole('dialog');
  await dialog.getByRole('button', { name: '반영' }).click();
  await expect(sec).not.toContainText('정정시험 매장');
  await ctx.close();

  await page.reload();
  await openWork(page, '취급상품');
  await expect(page.getByText('고친 브랜드').first()).toBeVisible();
  await sup.dispose();
});

test('경영자: 계약·해지 화면에서 자료를 ZIP 하나로 내려받는다', async ({ page }) => {
  await signUp(page.request, 'e2ezip');
  const store = await activeOrg(page.request, admin, 'store', '묶음시험 매장');
  await page.goto(`/?org=${store}`);
  await openWork(page, '계약·해지');
  const wait = page.waitForEvent('download');
  await page.getByRole('link', { name: '자료 모두 한 번에 받기(ZIP)' }).click();
  const dl = await wait;
  expect(await dl.failure()).toBeNull();
  // 내용이 ZIP(PK 머리)이고 매장 CSV 가 들어 있다(파일 이름은 실제 브라우저가 응답 머리글로 정한다)
  const bytes = readFileSync((await dl.path())!);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  expect(bytes.includes(Buffer.from('매장상품.csv'))).toBe(true);
});

test('매장: 발주 분석에서 보낸 발주를 공급자·상품별로 보고, 콘텐츠를 틀에서 시작한다', async ({ page }) => {
  const sup = await request.newContext({ baseURL: BASE });
  await signUp(sup, 'e2esup6');
  const supOrg = await activeOrg(sup, admin, 'supplier', '분석시험 유통');
  const [cream] = await supplierWithOffers(sup, admin, supOrg, 'an');
  await signUp(page.request, 'e2estore6');
  const store = await activeOrg(page.request, admin, 'store', '분석시험 매장');
  const d = await call<{ id: string }>(page.request, 'POST', '/api/org/orders', { org: store, body: { requestId: randomUUID(), supplierOrgId: supOrg, items: [{ productId: cream, quantity: 3 }] } });
  await call(page.request, 'POST', `/api/org/orders/${d.id}/submit`, { org: store, body: {} });

  await page.goto(`/?org=${store}`);
  await openWork(page, '발주');
  const sec = page.locator('section', { has: page.getByRole('heading', { name: '발주 분석' }) });
  await expect(sec.getByRole('table', { name: '공급자별 발주' })).toContainText('분석시험 유통');
  await expect(sec.getByRole('table', { name: '상품별 발주' })).toContainText('3');
  await sec.getByRole('button', { name: '최근 7일' }).click();
  await expect(page).toHaveURL(/oana\.days=7|days=7/);

  await openWork(page, '우리 자료함');
  await page.getByRole('button', { name: '새 콘텐츠' }).click();
  await page.getByLabel('틀에서 시작').selectOption({ label: '행사·할인 안내' });
  await expect(page.getByRole('textbox', { name: /제목/ }).first()).toHaveValue('[행사 이름] 안내');
  await sup.dispose();
});

test('전체 관리자: 운영자 초대는 담당 업무를 직접 고른다(기본 미선택·전체 선택·전체 해제), 초대를 취소할 수 있다', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE });
  await signIn(ctx.request, ADMIN.email, ADMIN.password);
  const page = await ctx.newPage();
  await page.goto('/admin/staff');
  await expect(page.getByRole('heading', { level: 1, name: '관리자·운영자' })).toBeVisible();
  // 자기 자신은 목록에 '나'로 보이고 바꾸기·해제 단추가 없다
  const staff = page.getByRole('table', { name: '관리자·운영자 목록' });
  const meRow = staff.locator('tr', { hasText: ADMIN.email });
  await expect(meRow).toContainText('나');
  await expect(meRow.getByRole('button')).toHaveCount(0);

  const email = `op-${Date.now()}@example.test`;
  await page.getByLabel('이메일').fill(email);
  const duties = page.getByRole('group', { name: /맡길 업무/ });
  const boxes = duties.getByRole('checkbox');
  await expect(boxes).toHaveCount(6);
  for (const b of await boxes.all()) await expect(b).not.toBeChecked();
  const send = page.getByRole('button', { name: '초대 보내기' });
  await expect(send).toBeDisabled();
  await duties.getByRole('button', { name: '전체 선택' }).click();
  for (const b of await boxes.all()) await expect(b).toBeChecked();
  await duties.getByRole('button', { name: '전체 해제' }).click();
  for (const b of await boxes.all()) await expect(b).not.toBeChecked();
  await duties.getByRole('checkbox', { name: /고객 지원/ }).check();
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.getByText(`${email} 에게 초대 메일을 보냈습니다.`)).toBeVisible();
  const invites = page.getByRole('table', { name: '수락 전 초대' });
  const row = invites.locator('tr', { hasText: email });
  await expect(row).toContainText('고객 지원');
  await row.getByRole('button', { name: /업무$/ }).click();
  await page.getByRole('menuitem', { name: '초대 취소' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
  await expect(invites.locator('tr', { hasText: email })).toHaveCount(0);
  await ctx.close();
});

test('상품 찾기·공급 상품: 한 번에 다 못 보이면 더 보기로 이어 본다(같은 조건, 겹치지 않음)', async ({ page }) => {
  const sup = await request.newContext({ baseURL: BASE });
  await signUp(sup, 'more-sup');
  const supOrg = await activeOrg(sup, admin, 'supplier', '더보기 유통');
  const tag = `더보기${randomUUID().slice(0, 6)}`;
  // 공급 상품 101개(서버는 100개씩)
  const rows = Array.from({ length: 101 }, (_, i) => ({ name: `${tag} 공급 ${String(i).padStart(3, '0')}`, barcode: gtin(), supplierCode: `${tag}-${i}`, supplyPriceWon: 1000, stock: 5 }));
  const sub = await call<{ rows: { productId: string }[] }>(sup, 'POST', '/api/org/supplier-import/submit', { org: supOrg, body: { requestId: randomUUID(), rows } });
  for (const r of sub.rows) await call(admin, 'POST', `/api/admin/products/${r.productId}/review`, { body: { decision: 'verified' } });

  await signUp(page.request, 'more-store');
  const store = await activeOrg(page.request, admin, 'store', '더보기 매장');
  await page.goto(`/?org=${store}`);

  // 상품 찾기: 50개씩
  await openWork(page, '취급상품');
  const find = page.locator('.list-ws').filter({ has: page.getByRole('search', { name: '상품 찾기 조건' }) });
  await find.getByLabel('상품명 또는 바코드').fill(tag);
  await find.getByRole('button', { name: '검색', exact: true }).click();
  await expect(find.getByRole('navigation', { name: '쪽 이동' })).toContainText('50건 중 1–20');
  await find.getByRole('button', { name: '찾기 결과 더 보기' }).click();
  await expect(find.getByRole('navigation', { name: '쪽 이동' })).toContainText('100건 중 1–20');
  await find.getByRole('button', { name: '찾기 결과 더 보기' }).click();
  await expect(find.getByRole('navigation', { name: '쪽 이동' })).toContainText('101건 중');
  await expect(find.getByRole('button', { name: '찾기 결과 더 보기' })).toHaveCount(0);

  // 발주의 공급 상품: 100개씩
  await openWork(page, '발주');
  await page.getByLabel('공급 상품 검색').fill(tag);
  await page.getByRole('button', { name: '찾기', exact: true }).click();
  const offers = page.getByRole('table', { name: '공급 상품', exact: true });
  await expect(offers.getByRole('row')).toHaveCount(101); // 머리줄 + 100
  await page.getByRole('button', { name: '공급 상품 더 보기' }).click();
  await expect(offers.getByRole('row')).toHaveCount(102);
  await expect(offers.getByRole('row', { name: new RegExp(`${tag} 공급 100`) })).toHaveCount(1);
  await expect(page.getByRole('button', { name: '공급 상품 더 보기' })).toHaveCount(0);
  await sup.dispose();
});

test('거래장 초안: 사진과 대조해 빠진 줄을 더하고 잘못 읽은 줄을 빼서 저장한다', async ({ page }) => {
  await signUp(page.request, 'ledger-rows');
  const store = await activeOrg(page.request, admin, 'store', '줄 고치기 매장');
  const doc = await call<{ id: string }>(page.request, 'POST', '/api/org/trade-documents', {
    org: store,
    body: {
      requestId: randomUUID(),
      document: {
        documentType: 'purchase',
        sellerName: '줄고치기 유통',
        documentNumber: `INV-${randomUUID().slice(0, 6)}`,
        issuedOn: '2026-12-01',
        statedLineTotal: '34000',
        rows: [
          { id: 'r1', productName: '수분크림 50ml', quantity: '2', unit: '개', unitPrice: '12000', amount: '24000' },
          { id: 'r2', productName: '잘못 읽은 줄', quantity: '1', unit: '개', unitPrice: '5000', amount: '5000' },
        ],
      },
    },
  });

  await page.goto(`/?org=${store}`);
  await openWork(page, '거래장');
  await page.getByRole('button', { name: '확인하기' }).first().click();
  await page.getByRole('button', { name: '잘못 읽은 줄 줄 빼기' }).click();
  await page.getByRole('button', { name: '줄 추가', exact: true }).click();
  await page.getByLabel('r2 품명').fill('핸드크림');
  await page.getByLabel('r2 수량').fill('1');
  await page.getByLabel('r2 단위').fill('박스');
  await page.getByLabel('r2 단가').fill('10000');
  await page.getByLabel('r2 금액').fill('10000');
  const savedRes = page.waitForResponse((r) => r.url().endsWith('/api/org/trade-documents') && r.request().method() === 'POST');
  await page.getByRole('button', { name: '고친 내용 저장' }).click();
  expect((await savedRes).ok()).toBe(true);
  await expect(page.getByRole('button', { name: '고친 내용 저장' })).toBeDisabled();
  // 한 줄만 남으면 뺄 수 없다(품목 줄은 하나 이상)
  await page.getByRole('button', { name: '핸드크림 줄 빼기' }).click();
  await expect(page.getByRole('button', { name: '수분크림 50ml 줄 빼기' })).toBeDisabled();

  const saved = await call<{ version: number; document: { rows: { productName: string | null; amount: string | null }[] } }>(page.request, 'GET', `/api/org/trade-documents/${doc.id}`, { org: store });
  expect(saved.version).toBe(2);
  expect(saved.document.rows.map((r) => [r.productName, r.amount])).toEqual([
    ['수분크림 50ml', '24000'],
    ['핸드크림', '10000'],
  ]);
});

test('확정 거래명세서 정정: 원본 상세 → 정정 초안 → 정정 확정, 원본·정정본을 서로 연다', async ({ page }) => {
  await signUp(page.request, 'ledger-fix');
  const store = await activeOrg(page.request, admin, 'store', '정정 매장');
  const made = await call<{ id: string; version: number; revision: string }>(page.request, 'POST', '/api/org/trade-documents', {
    org: store,
    body: {
      requestId: randomUUID(),
      document: {
        documentType: 'purchase',
        sellerName: '정정 유통',
        documentNumber: `INV-${randomUUID().slice(0, 6)}`,
        issuedOn: '2026-12-03',
        statedLineTotal: '29000',
        rows: [
          { id: 'r1', productName: '수분크림 50ml', quantity: '2', unit: '개', unitPrice: '12000', amount: '24000' },
          { id: 'r2', productName: '핸드크림', quantity: '1', unit: '박스', unitPrice: '5000', amount: '5000' },
        ],
      },
    },
  });
  await call(page.request, 'POST', `/api/org/trade-documents/${made.id}/confirm`, {
    org: store,
    body: { expectedVersion: made.version, expectedRevision: made.revision, acknowledgeMissingOriginal: true },
  });

  await page.goto(`/?org=${store}`);
  await openWork(page, '거래장');
  await page.getByRole('table', { name: '거래장 기록' }).getByRole('button', { name: /보기/ }).first().click();
  await page.getByRole('button', { name: '정정 초안 만들기' }).click();
  await expect(page.getByText('확정한 기록을 고치는 정정 초안입니다')).toBeVisible();
  await page.getByLabel('r2 단가').fill('10000');
  await page.getByLabel('r2 금액').fill('10000');
  await page.getByLabel('품목 합계').fill('34000');
  await page.getByRole('button', { name: '고친 내용 저장' }).click();
  await expect(page.getByRole('button', { name: '고친 내용 저장' })).toBeDisabled();
  const confirmBtn = page.getByRole('button', { name: '정정해서 확정합니다' });
  await expect(confirmBtn).toBeDisabled(); // 사유 전
  await page.getByLabel('정정 사유').fill('핸드크림 단가를 잘못 읽어 고침');
  await confirmBtn.click();
  // 원본에도 사진이 없으면 사진 없이 확정함을 확인받는다
  await page.getByLabel('원본 사진 없이 확정합니다').check();
  await confirmBtn.click();
  await expect(page.getByText('정정해서 확정한 기록입니다')).toBeVisible();

  await page.getByRole('button', { name: '원본 보기' }).click();
  await expect(page.getByText('정정된 기록입니다')).toBeVisible();
  await expect(page.getByText('핸드크림 단가를 잘못 읽어 고침')).toBeVisible();
  await expect(page.getByLabel('r2 단가')).toHaveValue('5000'); // 원본 내용은 그대로
  await page.getByRole('button', { name: '정정본 보기' }).click();
  await expect(page.getByLabel('r2 단가')).toHaveValue('10000');

  const stats = await call<{ count: number; net: string }>(page.request, 'GET', '/api/org/trade-documents/stats', { org: store });
  expect(stats).toMatchObject({ count: 1, net: '34000' });
  await page.getByRole('button', { name: '← 거래장 목록' }).click();
  await expect(page.getByRole('table', { name: '거래장 기록' }).getByText('정정됨')).toBeVisible();
  await expect(page.getByRole('table', { name: '거래장 기록' }).getByText('정정본')).toBeVisible();
});

test('정정 초안이 다른 기록과 겹치면 중복으로 남기기 대신 안내하고, 연쇄 정정의 가운데 기록은 목록에서도 정정됨으로 보인다', async ({ page }) => {
  await signUp(page.request, 'ledger-fix2');
  const store = await activeOrg(page.request, admin, 'store', '정정 겹침 매장');
  const rows = (price: string) => [
    { id: 'r1', productName: '수분크림 50ml', quantity: '2', unit: '개', unitPrice: '12000', amount: '24000' },
    { id: 'r2', productName: '핸드크림', quantity: '1', unit: '박스', unitPrice: price, amount: price },
  ];
  const doc = (price: string, total: string) => ({ documentType: 'purchase', sellerName: '겹침 유통', issuedOn: '2026-12-04', statedLineTotal: total, rows: rows(price) });
  const confirmed = async (d: object) => {
    const m = await call<{ id: string; version: number; revision: string }>(page.request, 'POST', '/api/org/trade-documents', { org: store, body: { requestId: randomUUID(), document: d } });
    return call<{ id: string }>(page.request, 'POST', `/api/org/trade-documents/${m.id}/confirm`, { org: store, body: { expectedVersion: m.version, expectedRevision: m.revision, acknowledgeMissingOriginal: true } });
  };
  await confirmed(doc('10000', '34000')); // 이미 확정된 다른 기록 X
  const a = await confirmed(doc('5000', '29000'));
  // 일반 초안은 그대로 두 가지를 고른다
  await call(page.request, 'POST', '/api/org/trade-documents', { org: store, body: { requestId: randomUUID(), document: doc('10000', '34000') } });

  await page.goto(`/?org=${store}`);
  await openWork(page, '거래장');
  await page.getByRole('table', { name: '거래장 기록' }).getByRole('button', { name: /확인하기/ }).click();
  await page.getByLabel('원본 사진 없이 확정합니다').check();
  await page.getByRole('button', { name: '사진과 대조했고 확정합니다' }).click();
  await expect(page.getByText('같은 거래입니다 (중복으로 남김)')).toBeVisible();
  await expect(page.getByText('다른 거래입니다 (새로 확정)')).toBeVisible();
  await page.getByRole('button', { name: '← 거래장 목록' }).click();
  await page.getByRole('table', { name: '거래장 기록' }).getByRole('row', { name: /29,000원/ }).getByRole('button', { name: /보기/ }).click();
  await page.getByRole('button', { name: '정정 초안 만들기' }).click();
  await page.getByLabel('r2 단가').fill('10000');
  await page.getByLabel('r2 금액').fill('10000');
  await page.getByLabel('품목 합계').fill('34000');
  await page.getByRole('button', { name: '고친 내용 저장' }).click();
  await expect(page.getByRole('button', { name: '고친 내용 저장' })).toBeDisabled();
  await page.getByLabel('정정 사유').fill('핸드크림 단가를 잘못 읽어 고침');
  const confirmBtn = page.getByRole('button', { name: '정정해서 확정합니다' });
  await confirmBtn.click();
  // 원본에도 사진이 없어 사진 없이 확정함을 확인받는다
  await page.getByLabel('원본 사진 없이 확정합니다').check();
  await confirmBtn.click();
  // X 와 겹친다: 정정본은 '같은 거래(중복으로 남김)'를 고를 수 없고 할 수 있는 일을 안내한다
  await expect(page.getByText('이미 확정한 기록과 겹칩니다')).toBeVisible();
  await expect(page.getByText('같은 거래입니다 (중복으로 남김)')).toHaveCount(0);
  await expect(page.getByText('정정본은 다른 기록의 중복으로 남길 수 없습니다')).toBeVisible();
  await page.getByLabel('판단 사유').fill('별도 납품분이 맞음');
  await confirmBtn.click();
  await expect(page.getByText('정정해서 확정한 기록입니다')).toBeVisible();

  // B 를 다시 정정해 C 를 만든다(A→B→C)
  const b = await call<{ id: string; correction: { of: { id: string } } }>(page.request, 'GET', `/api/org/trade-documents/${(await call<{ correction: { by: { id: string } } }>(page.request, 'GET', `/api/org/trade-documents/${a.id}`, { org: store })).correction.by.id}`, { org: store });
  const c = await call<{ id: string; version: number; revision: string }>(page.request, 'POST', `/api/org/trade-documents/${b.id}/correction`, { org: store });
  const cEdit = await call<{ id: string; version: number; revision: string }>(page.request, 'POST', '/api/org/trade-documents', { org: store, body: { requestId: randomUUID(), documentId: c.id, expectedVersion: c.version, document: { ...doc('10000', '34000'), sellerName: '겹침 유통 본점' } } });
  await call(page.request, 'POST', `/api/org/trade-documents/${c.id}/confirm`, { org: store, body: { expectedVersion: cEdit.version, expectedRevision: cEdit.revision, acknowledgeMissingOriginal: true, correctionReason: '거래처 이름 정정', duplicateResolution: { decision: 'new', reason: '별도 납품분이 맞음' } } });

  await page.getByRole('button', { name: '← 거래장 목록' }).click();
  const table = page.getByRole('table', { name: '거래장 기록' });
  const bRow = table.getByRole('row').filter({ hasText: '겹침 유통' }).filter({ hasText: '34,000원' }).filter({ hasText: '정정됨' });
  await expect(bRow).toHaveCount(1);
  await expect(bRow.getByText('정정본')).toBeVisible();
  await expect(table.getByText('중복', { exact: true })).toHaveCount(0);
  const stats = await call<{ count: number; net: string }>(page.request, 'GET', '/api/org/trade-documents/stats', { org: store });
  expect(stats).toMatchObject({ count: 2, net: '68000' }); // X + 최종 C
});
