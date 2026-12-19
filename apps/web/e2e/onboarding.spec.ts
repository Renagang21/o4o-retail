import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import { ADMIN, BASE, activeOrg, call, openWork, signIn, signUp } from './helpers';

/*
 * 처음 시작하기·ChatGPT 연결 안내·PC 연결 점검·매뉴얼(WO-O4O-RETAIL-USER-ONBOARDING-AND-CONNECTION-V1)
 *  - 일반 회원: 사업 참여·AI 연결 안내, 해당 없음은 서버에 저장되어 다시 열어도 그대로
 *  - 매장 경영자: 사업체 안내·첫 업무, 사업체 홈 카드 접기는 새로 고쳐도 유지
 *  - ChatGPT 안내: 공개 전에는 앱 목록에서 찾을 수 있다고 하지 않는다, 확인 못 한 연결을 정상이라 하지 않는다
 *  - 매장 PC: 연결 점검(연결 PC 없음 안내)·매뉴얼 등록(민감정보는 저장 단추가 막힘). 매뉴얼은 처음 시작하기 항목이 아니다(2026-12-14)
 */
let admin: APIRequestContext;
test.beforeAll(async () => {
  admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
});
test.afterAll(async () => {
  await admin.dispose();
});

test('일반 회원: 처음 시작하기와 공개 전 ChatGPT 안내', async ({ page }) => {
  await signUp(page.request, 'ob-member');
  await page.goto('/my');
  const summary = page.getByRole('region', { name: '처음 시작하기 요약' });
  await expect(summary).toBeVisible();
  await summary.getByRole('link', { name: '안내 보기' }).click();
  await expect(page).toHaveURL(/\/my\/start$/);
  const mine = page.getByRole('region', { name: '내 계정 안내' });
  await expect(mine.getByText('사업 참여(매장·공급자·협업체)')).toBeVisible();
  await expect(mine.locator('.start-item').first().getByText('시작 전')).toBeVisible();
  // 해당 없음 → 서버 저장(새로 고쳐도 유지) → 다시 안내 받기
  await mine.locator('.start-item', { hasText: '사업 참여' }).getByRole('button', { name: '해당 없음' }).click();
  await expect(mine.locator('.start-item', { hasText: '사업 참여' }).getByText('해당 없음')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('region', { name: '내 계정 안내' }).locator('.start-item', { hasText: '사업 참여' }).getByRole('button', { name: '다시 안내 받기' })).toBeVisible();

  // ChatGPT: 공개 전(시험 서버에는 앱 주소 없음) 안내, 계정 미연결
  const gpt = page.getByRole('region', { name: 'ChatGPT 연결' });
  await expect(gpt.getByText('ChatGPT 앱 심사·공개 전')).toBeVisible();
  await expect(gpt.getByText('아직 ChatGPT 앱 목록에서 찾을 수 없습니다', { exact: false })).toBeVisible();
  await expect(gpt.getByText('O4O 계정 미연결')).toBeVisible();
  await expect(gpt.getByRole('link', { name: 'ChatGPT 에서 O4O Retail 열기' })).toHaveCount(0);
  // 시험 연결은 접혀 있다
  await expect(gpt.getByText('공개 전 시험 연결(개발자 모드, 시험용)')).toBeVisible();
  await expect(gpt.locator('details code.copy')).toBeHidden();
});

test('매장 경영자: 사업체 안내·첫 업무, 사업체 홈 카드 접기 유지, PC 점검과 매뉴얼', async ({ page }) => {
  await signUp(page.request, 'ob-owner');
  const store = await activeOrg(page.request, admin, 'store', '시작 안내 매장');
  await page.goto('/my/start');
  const card = page.getByRole('region', { name: '시작 안내 매장 처음 해 둘 일' });
  await expect(card.getByText('사업체 정보 적기')).toBeVisible();
  // 처음 이용 환경 설정은 PC 연결뿐: 업무 프로그램 매뉴얼은 안내 항목이 아니다(매뉴얼은 매장 PC 화면에서 선택)
  await expect(card.getByText('매장 PC 연결').first()).toBeVisible();
  await expect(card.getByText('PC 업무 프로그램 매뉴얼 등록')).toHaveCount(0);
  await expect(card.getByText('발주 초안 만들기')).toBeVisible();
  await expect(card.getByText('ChatGPT 에게: “자주 주문하는 상품으로 발주 초안 만들어 줘”')).toBeVisible();

  // 사업체 홈: 처음 해 둘 일 카드 → 접기 → 새로 고쳐도 다시 뜨지 않는다
  await page.goto(`/?org=${store}`);
  const home = page.getByRole('region', { name: '첫 사용 안내' });
  await expect(home).toBeVisible();
  await expect(page.getByText('ChatGPT 로 업무 묻기')).toBeVisible();
  await home.getByRole('button', { name: '접기' }).click();
  await expect(home).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: '처리할 일' })).toBeVisible();
  await expect(page.getByRole('region', { name: '첫 사용 안내' })).toHaveCount(0);

  // 매장 PC: 연결 점검(연결 PC 없음) + 매뉴얼 등록
  await openWork(page, '매장 PC');
  await expect(page.getByRole('heading', { name: '연결 점검' })).toBeVisible();
  await expect(page.getByText('연결한 PC 가 없습니다. PC 연결은 선택입니다.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: '매뉴얼 등록' }).click();
  await page.getByLabel('프로그램 이름').fill('포스 프로그램');
  await page.getByLabel('제목').fill('하루 마감');
  await page.getByLabel('내용').fill('관리자 비밀번호: abcd1234');
  await expect(page.getByText('넣지 않을 정보가 있습니다', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: '저장' })).toBeDisabled();
  await page.getByLabel('내용').fill('1. 마감 버튼을 누릅니다.\n2. 매출 엑셀을 내보냅니다.');
  await page.getByRole('button', { name: '저장' }).click();
  await expect(page.getByRole('dialog')).toContainText('매출 엑셀을 내보냅니다');
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).click();
  await expect(page.getByRole('cell', { name: '하루 마감' }).first()).toBeVisible();

});

/*
 * 후속 검증(WO-O4O-RETAIL-ONBOARDING-FOLLOWUP-AND-VALIDATION-V1)
 *  - 다른 기기: 접기·해당 없음은 서버 기록이라 새 브라우저(쿠키만 같은 새 기기)에서도 그대로
 *  - 직원: 필수 항목이 없어도 처음 해 둘 일 카드가 사업체 홈에 보이고, 보낼 수 없는 '첫 발주 보내기'는 없다
 *  - 로그인한 뒤 /signup?next= 는 가려던 곳으로 간다
 *  - PC 연결 점검: 연결 프로그램을 흉내 내 등록만·연결됨·업무 실패·해제 안내(실제 Windows PC 시험은 따로)
 */
test('다른 기기에서도 안내 표시가 유지되고, 로그인 상태의 /signup?next= 는 그 주소로 간다', async ({ page, browser }) => {
  await signUp(page.request, 'ob-device');
  await page.goto('/my/start');
  const mine = page.getByRole('region', { name: '내 계정 안내' });
  await mine.locator('.start-item', { hasText: 'ChatGPT 등 외부 AI 연결' }).getByRole('button', { name: '나중에' }).click();
  await expect(mine.locator('.start-item', { hasText: 'ChatGPT 등 외부 AI 연결' }).getByText('나중에 진행')).toBeVisible();
  await expect(mine.getByText('참여 사업체가 없으면 ChatGPT 로 할 수 있는 업무가 없습니다', { exact: false })).toBeVisible();

  // 새 기기: 저장소(localStorage)는 비어 있고 로그인 쿠키만 같다
  const other = await browser.newContext({ storageState: { cookies: (await page.context().storageState()).cookies, origins: [] } });
  const p2 = await other.newPage();
  await p2.goto('/my/start');
  await expect(p2.getByRole('region', { name: '내 계정 안내' }).locator('.start-item', { hasText: 'ChatGPT 등 외부 AI 연결' }).getByText('나중에 진행')).toBeVisible();
  await p2.goto('/signup?next=%2Fmy%2Fai');
  await expect(p2).toHaveURL(/\/my\/ai$/);
  await other.close();
});

test('매장 직원: 사업체 홈에 처음 해 둘 일이 보이고, 발주 보내기는 안내하지 않는다', async ({ page }) => {
  const owner = await request.newContext({ baseURL: BASE });
  await signUp(owner, 'ob-st-owner');
  const store = await activeOrg(owner, admin, 'store', '직원 안내 매장');
  const staff = await signUp(page.request, 'ob-st-staff');
  const inv = await call<{ token: string }>(owner, 'POST', '/api/org/invitations', { org: store, body: { email: staff.email, role: 'staff' } });
  const acc = await call<{ membershipId: string }>(page.request, 'POST', '/api/invitations/accept', { body: { token: inv.token } });
  await call(owner, 'POST', `/api/org/members/${acc.membershipId}/approve`, { org: store });

  await page.goto(`/?org=${store}`);
  const home = page.getByRole('region', { name: '첫 사용 안내' });
  await expect(home.locator('.start-item', { hasText: '매장 PC 연결' })).toBeVisible();
  await expect(home.locator('.start-item', { hasText: '첫 발주 보내기' })).toHaveCount(0);
  await home.getByText('처음 해 볼 업무(ChatGPT 와 웹)').click();
  await expect(home.getByText('ChatGPT 에게: “자주 주문하는 상품으로 발주 초안 만들어 줘”')).toBeVisible();
  // 접으면 다른 기기에서도 다시 뜨지 않는다
  await home.getByRole('button', { name: '접기' }).click();
  await expect(home).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: '처리할 일' })).toBeVisible();
  await expect(page.getByRole('region', { name: '첫 사용 안내' })).toHaveCount(0);
  await owner.dispose();
});

test('PC 연결 점검: 등록만·연결됨·업무 실패·연결 해제를 구분해 안내한다(연결 프로그램 흉내)', async ({ page }) => {
  await signUp(page.request, 'ob-pc');
  const sup = await activeOrg(page.request, admin, 'supplier', 'PC 점검 공급자');
  const agent = await request.newContext({ baseURL: BASE });
  const { code } = await call<{ code: string }>(page.request, 'POST', '/api/org/pc/pairing-codes', { org: sup });
  const paired = await agent.post('/api/pc-agent/pair', { data: { code, name: '카운터 PC', platform: 'windows', agentVersion: '1.0.0' } });
  expect(paired.status(), await paired.text()).toBe(200);
  const { deviceId, credential } = (await paired.json()) as { deviceId: string; credential: string };
  const auth = { authorization: `Bearer ${credential}` };
  const check = page.locator('section.card', { has: page.getByRole('heading', { name: '연결 점검' }) });

  // 등록만 → 통신 기록 없음
  await page.goto(`/?org=${sup}&item=pc`);
  await expect(check.locator('.badge', { hasText: '통신 기록 없음' })).toBeVisible();

  // 통신 → 연결됨
  const hb = await agent.post('/api/pc-agent/heartbeat', { headers: auth, data: { agentVersion: '1.0.0', folders: ['거래처'] } });
  expect(hb.status(), await hb.text()).toBe(200);
  await check.getByRole('button', { name: '다시 확인' }).click();
  await expect(check.locator('.badge', { hasText: '연결됨' })).toBeVisible();

  // 업무 실패: 연결 상태와 따로 알린다
  await call(page.request, 'POST', '/api/org/pc/jobs', { org: sup, body: { requestId: crypto.randomUUID(), kind: 'files.list', input: { folder: '거래처' } } });
  const claim = (await (await agent.post('/api/pc-agent/heartbeat', { headers: auth, data: { agentVersion: '1.0.0', folders: ['거래처'] } })).json()) as { job: { id: string } | null };
  expect(claim.job).not.toBeNull();
  const done = await agent.post(`/api/pc-agent/jobs/${claim.job!.id}/result`, { headers: auth, data: { status: 'failed', error: { code: 'PC_FOLDER_MISSING', message: '폴더를 찾지 못했습니다.' } } });
  expect(done.status(), await done.text()).toBe(200);
  await check.getByRole('button', { name: '다시 확인' }).click();
  await expect(check.locator('.badge', { hasText: '실패 1건(24시간)' })).toBeVisible();
  await expect(check.getByText('PC 연결 문제와 업무 실패는 따로 봅니다', { exact: false })).toBeVisible();

  // PC 교체·연결 해제 → 연결한 PC 없음 + 해제 안내
  await call(page.request, 'POST', `/api/org/pc/devices/${deviceId}/revoke`, { org: sup });
  await check.getByRole('button', { name: '다시 확인' }).click();
  await expect(check.getByText('연결한 PC 가 없습니다', { exact: false })).toBeVisible();
  await expect(check.getByText('연결을 해제한 PC 1대', { exact: false })).toBeVisible();
  await agent.dispose();
});

test('AI 연결 화면: 연결 직후는 실제 이용 미확인으로 보이고(정상이라 하지 않음), 해제하면 미연결로 돌아간다', async ({ page }) => {
  await signUp(page.request, 'ob-ai');
  const reg = await page.request.post('/api/auth/oauth2/register', {
    headers: { origin: BASE },
    data: { redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_name: 'ChatGPT' },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: (await reg.json()).client_id as string,
    redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
    scope: 'retail:read retail:write offline_access',
    state: 'ob',
    code_challenge: createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url'),
    code_challenge_method: 'S256',
  });
  await page.route('https://chatgpt.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' }));
  await page.goto(`/api/auth/oauth2/authorize?${q}`);
  await page.getByRole('button', { name: '허용' }).click();
  await page.waitForURL(/^https:\/\/chatgpt\.com\//);

  await page.goto('/my/ai');
  const row = page.locator('tr', { hasText: 'ob-ai-' });
  await expect(row.locator('.badge', { hasText: '연결됨' })).toBeVisible();
  await expect(row.locator('.badge', { hasText: '이용 미확인' })).toBeVisible();
  await expect(row.locator('.badge', { hasText: '최근 정상 이용' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'ChatGPT 연결' }).getByText('O4O 계정 연결함')).toBeVisible();
  await row.getByRole('button', { name: /업무$/ }).click();
  await page.getByRole('menuitem', { name: '연결 해제' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '해제' }).click();
  await expect(page.getByText('연결된 AI 가 없습니다', { exact: false })).toBeVisible();
  await expect(page.getByRole('region', { name: 'ChatGPT 연결' }).getByText('O4O 계정 미연결')).toBeVisible();
});

test('AI 연결 화면: 연결 상태(지금)와 마지막 이용 기록을 나눠 6가지 상태를 보인다(PC·휴대폰)', async ({ page }) => {
  await signUp(page.request, 'ob-ai6');
  const at = '2026-12-12T01:00:00.000Z';
  const base = { channel: 'chatgpt', scopes: ['retail:read', 'offline_access'], connectedAt: at, clientDisabled: false, tokenState: 'active', lastTokenAt: at, lastCallAt: null, lastCallOk: null, lastErrorCode: null, lastErrorKind: null, lastSuccessAt: null };
  const cases = [
    { id: 'c1', name: '이용 미확인 AI', s: {}, conn: '연결됨', use: '이용 미확인' },
    { id: 'c2', name: '정상 AI', s: { lastCallAt: at, lastCallOk: true, lastSuccessAt: at }, conn: '연결됨', use: '최근 정상 이용' },
    { id: 'c3', name: '오류 AI', s: { lastCallAt: at, lastCallOk: false, lastErrorCode: 'FORBIDDEN', lastErrorKind: 'access' }, conn: '연결됨', use: '최근 오류 · 권한·구독·동의 (FORBIDDEN)' },
    { id: 'c4', name: '만료 AI', s: { tokenState: 'expired' }, conn: '토큰 만료', use: '이용 미확인' },
    { id: 'c5', name: '해제 AI', s: { tokenState: 'revoked', lastCallAt: at, lastCallOk: true, lastSuccessAt: at }, conn: '연결 해제됨', use: '최근 정상 이용' },
    { id: 'c6', name: '차단 AI', s: { clientDisabled: true }, conn: '사용 불가(차단됨)', use: '이용 미확인' },
  ];
  await page.route('**/api/auth/oauth2/get-consents', (r) => r.fulfill({ json: cases.map((c) => ({ id: c.id, clientId: `cl-${c.id}`, scopes: base.scopes, createdAt: at })) }));
  await page.route('**/api/auth/oauth2/public-client?*', (r) => {
    const id = new URL(r.request().url()).searchParams.get('client_id')!.slice(3);
    return r.fulfill({ json: { client_name: cases.find((c) => c.id === id)!.name } });
  });
  await page.route('**/api/me/ai-connections', (r) => r.fulfill({ json: cases.map((c) => ({ ...base, consentId: c.id, clientName: c.name, ...c.s })) }));
  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await page.goto('/my/ai');
    for (const c of cases) {
      const row = page.locator('tr', { hasText: c.name });
      await expect(row.locator('.badge', { hasText: c.conn }).first()).toBeVisible();
      await expect(row.locator('.badge').nth(1)).toHaveText(c.use);
    }
    await expect(page.getByText('일부가 빠지거나 최대 1분 늦게', { exact: false })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});

test('My Home 메뉴·바로가기는 화면을 새로 읽지 않고 이동한다', async ({ page }) => {
  await signUp(page.request, 'mh-nav');
  await page.goto('/my');
  await page.evaluate(() => ((window as unknown as { mhMark: number }).mhMark = 1));
  await page.getByRole('navigation', { name: 'My Home 메뉴' }).first().getByRole('link', { name: '알림' }).click();
  await expect(page).toHaveURL(/\/my\/notifications$/);
  await page.getByRole('navigation', { name: 'My Home 메뉴' }).first().getByRole('link', { name: '내 홈' }).click();
  await expect(page).toHaveURL(/\/my$/);
  expect(await page.evaluate(() => (window as unknown as { mhMark?: number }).mhMark)).toBe(1);
  if (process.env.E2E_CAPTURE_DIR) {
    for (const [w, h, n] of [[1280, 900, 'pc'], [390, 844, 'phone']] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/myhome-${n}.png`, fullPage: true });
    }
  }
});

test('AI 연결 화면의 업무별 예시는 지금 ChatGPT 도구 목록을 따른다(공통 20개 전환 준비)', async ({ page }) => {
  await signUp(page.request, 'ob-ai-tools');
  const section = page.locator('section.card', { has: page.getByRole('heading', { name: '업무별로 이렇게 쓰세요' }) });
  // 지금(legacy 55개): 공급자 예시가 있고, ChatGPT 에 없는 고객 문의 예시는 없다
  await page.goto('/my/ai');
  await expect(section.getByText('공급자 업무')).toBeVisible();
  await expect(section.getByText('고객 문의', { exact: true })).toHaveCount(0);
  // PC 예시는 늘 보이고, 지금 ChatGPT 연결에 없다는 것을 제목에 적는다
  await expect(section.getByText('매장 PC 업무(Claude 등, 지금 ChatGPT 연결에는 없음)')).toBeVisible();
  // 전환 뒤(공통 20개 = 17개 + PC 3개)를 흉내: 공급자·협업체 예시는 빠지고 고객 문의·매장 찾기·PC 업무가 보인다
  await page.route('**/api/public/ai-connect', async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    const common = ['workspace', 'get_today_tasks', 'search_products', 'list_listings', 'add_listings', 'update_listing_price', 'list_orders', 'create_order_draft', 'prepare_trade_document', 'list_customer_messages', 'reply_customer_message', 'save_content_draft', 'find_stores', 'get_store_homepage', 'search_public_products', 'send_store_message', 'list_my_store_messages', 'get_pc_connection', 'request_pc_task', 'get_pc_task'];
    await r.fulfill({ response: res, json: { ...body, chatgptTools: common } });
  });
  await page.reload();
  await expect(section.getByText('고객 문의', { exact: true })).toBeVisible();
  await expect(section.getByText('매장 찾기·문의')).toBeVisible();
  await expect(section.getByText('공급자 업무')).toHaveCount(0);
  await expect(section.getByText('협업체 운영')).toHaveCount(0);
  await expect(section.getByText('매장 PC 업무', { exact: true })).toBeVisible();
  await expect(section.getByText('“이번 달 거래처별 매입 순위 알려 줘”')).toHaveCount(0);
});
