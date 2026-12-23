import { expect, test } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import { BASE, PASSWORD, mailLink, signIn, signUp } from './helpers';

/**
 * 외부 AI(ChatGPT·Claude) 연결 동의 화면(V2 W1): 연결할 계정이 보이고, 다른 계정으로 바꿀 수 있고,
 * 요청 범위(갱신 토큰 포함)가 사람이 읽는 설명으로 보인다.
 */
test('동의 화면: 연결 계정·범위 설명·다른 계정으로 로그인', async ({ page }) => {
  const me = await signUp(page.request, 'consent');
  await signIn(page.request, me.email, PASSWORD);
  const reg = await page.request.post('/api/auth/oauth2/register', {
    headers: { origin: BASE },
    data: {
      redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      client_name: 'ChatGPT',
    },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  const clientId = (await reg.json()).client_id as string;
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
    scope: 'retail:read retail:write offline_access',
    state: 'st',
    code_challenge: createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url'),
    code_challenge_method: 'S256',
  });
  await page.goto(`/api/auth/oauth2/authorize?${q}`);
  await expect(page).toHaveURL(/\/consent\?/);
  await expect(page.getByRole('heading', { name: '‘ChatGPT’ 연결 요청' })).toBeVisible();
  await expect(page.getByText('chatgpt.com', { exact: true })).toBeVisible();
  const account = page.locator('.consent-account');
  await expect(account).toContainText('연결할 O4O Retail 계정');
  await expect(account).toContainText(me.email);
  // 범위는 코드 이름이 아니라 설명으로 보인다
  const scopes = page.locator('.scope-list li');
  await expect(scopes).toHaveCount(3);
  for (const text of await scopes.allTextContents()) expect(text).not.toMatch(/^(retail:|offline_access)/);
  await expect(page.getByRole('button', { name: '허용' })).toBeEnabled();
  // 카카오 제3자 제공 고지는 PlayMCP 연결에만 보인다
  await expect(page.getByRole('note', { name: '개인정보 제3자 제공 안내' })).toHaveCount(0);

  if (process.env.E2E_CAPTURE_DIR) {
    for (const [w, h, n] of [[1280, 900, 'pc'], [390, 844, 'phone']] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/consent-${n}.png`, fullPage: true });
    }
  }

  // 다른 계정으로 로그인: 로그아웃 후 같은 연결 요청 값으로 로그인 화면
  await page.getByRole('button', { name: '다른 계정으로 로그인' }).click();
  await expect(page).toHaveURL(new RegExp(`/login\\?.*client_id=${clientId}`));
  const after = await page.request.get('/api/me');
  expect(after.status()).toBe(401);
  // AI 연결 중 로그인: 이메일 칸이 처음부터 펼쳐져 있고 영어 보조 표기가 있다(R1-11, 심사자용)
  await expect(page.getByText('Sign in with your O4O Retail account')).toBeVisible();
  await expect(page.getByLabel(/이메일 \(Email\)/)).toBeVisible();
  await expect(page.getByLabel(/비밀번호 \(Password\)/)).toBeVisible();
  await expect(page.getByRole('button', { name: '로그인 (Sign in)' })).toBeVisible();
  if (process.env.E2E_CAPTURE_DIR) {
    for (const [w, h, n] of [[1280, 900, 'pc'], [390, 844, 'phone']] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/login-oauth-${n}.png`, fullPage: true });
    }
  }
});

/**
 * R2-12: 처음 쓰는 사용자가 AI 연결 도중 이메일로 가입하면 동의 화면으로 돌아온다(연결 요청 값을 잃지 않음).
 * 로그인하지 않은 상태로 인가 주소를 열면 로그인 화면 → 회원가입 탭 → 가입 → 동의 화면 → 허용 → ChatGPT 복귀 주소(code·state).
 */
test('AI 연결 중 이메일 가입 → 동의 화면으로 복귀 → 허용하면 ChatGPT 로 돌아간다', async ({ page }) => {
  const reg = await page.request.post('/api/auth/oauth2/register', {
    headers: { origin: BASE },
    data: {
      redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      client_name: 'ChatGPT',
    },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  const clientId = (await reg.json()).client_id as string;
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
    scope: 'retail:read offline_access',
    state: 'r2-12',
    code_challenge: createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url'),
    code_challenge_method: 'S256',
  });
  await page.goto(`/api/auth/oauth2/authorize?${q}`);
  await expect(page).toHaveURL(new RegExp(`/login\\?.*client_id=${clientId}`));

  await page.getByRole('tab', { name: '회원가입' }).click();
  const email = `r2-12-${randomBytes(4).toString('hex')}@example.test`;
  await page.getByLabel(/이름 \(Name\)/).fill('가입 시험');
  await page.getByLabel(/이메일 \(Email\)/).fill(email);
  await page.getByLabel(/비밀번호 \(Password\)/).fill(PASSWORD);
  for (const box of await page.locator('#email-auth input[type="checkbox"]').all()) await box.check();
  await page.getByRole('button', { name: '가입하기 (Sign up)' }).click();
  await expect(page.getByText(/인증 메일을 보냈습니다/)).toBeVisible();

  // 인증 메일의 링크를 누르면 같은 연결 요청으로 돌아가, 만 14세 이상 확인 뒤 동의 화면이 나온다
  const link = await mailLink(email);
  expect(link).toBeTruthy();
  await page.goto(new URL(link!).pathname + new URL(link!).search);
  await expect(page).toHaveURL(new RegExp(`/consent\\?.*client_id=${clientId}`));
  await page.getByRole('checkbox', { name: /만 14세 이상/ }).check();
  await page.getByRole('button', { name: '동의하고 계속' }).click();
  await expect(page.getByRole('heading', { name: '‘ChatGPT’ 연결 요청' })).toBeVisible();
  await expect(page.locator('.consent-account')).toContainText(email);
  const policies = await page.request.get('/api/me/policies');
  expect(policies.status()).toBe(200);
  expect((await policies.json()).ageConfirmRequired).toBe(false);

  // 허용하면 ChatGPT 복귀 주소로 code·state 를 들고 간다(외부 주소라 요청만 가로채 확인)
  const back = page.waitForRequest((r) => r.url().startsWith('https://chatgpt.com/connector_platform_oauth_redirect'));
  await page.route('https://chatgpt.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' }));
  await page.getByRole('button', { name: '허용' }).click();
  const url = new URL((await back).url());
  expect(url.searchParams.get('code')).toBeTruthy();
  expect(url.searchParams.get('state')).toBe('r2-12');
});

/** R6: PlayMCP(카카오) 콜백으로 들어온 동의 화면에는 개인정보 제3자 제공 고지가 보이고, 허용 버튼이 그대로 동의다 */
test('동의 화면: PlayMCP 연결이면 카카오 제3자 제공 고지를 보인다', async ({ page }) => {
  const me = await signUp(page.request, 'consent-kakao');
  await signIn(page.request, me.email, PASSWORD);
  const redirect = 'https://playmcp.kakao.com/api/v1/applied-mcps/e2e-mcp/authorize/oauth:callback';
  const reg = await page.request.post('/api/auth/oauth2/register', {
    headers: { origin: BASE },
    data: { redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_name: 'PlayMCP' },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: (await reg.json()).client_id as string,
    redirect_uri: redirect,
    scope: 'retail:read retail:write offline_access',
    state: 'st',
    code_challenge: createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url'),
    code_challenge_method: 'S256',
  });
  await page.goto(`/api/auth/oauth2/authorize?${q}`);
  await expect(page).toHaveURL(/\/consent\?/);
  const note = page.getByRole('note', { name: '개인정보 제3자 제공 안내' });
  await expect(note).toContainText('주식회사 카카오(PlayMCP)');
  await expect(note).toContainText('이메일·전화번호·회원 ID 는 보내지 않습니다');
  await expect(note).toContainText('My Home → AI 연결');
  // 잘 알려진 AI 주소로 보아 강한 경고는 없다
  await expect(page.locator('.consent-target.is-unknown')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '허용' })).toBeEnabled();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    if (process.env.E2E_CAPTURE_DIR) await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/consent-playmcp-${width}.png`, fullPage: true });
  }
});

/**
 * AI 연결 로그인 화면은 연 뒤 10분이 지나면 서명이 만료된다. 그때 로그인하면 '처리하지 못했습니다' 대신
 * 만료 안내와 '연결 다시 시작' 단추가 보이고, 단추를 누르면 새 서명의 로그인 화면으로 돌아와 로그인이 이어진다.
 */
test('AI 연결 로그인 화면이 만료되면 안내하고 다시 시작할 수 있다', async ({ page }) => {
  const me = await signUp(page.request, 'expired');
  await page.context().clearCookies();
  const reg = await page.request.post('/api/auth/oauth2/register', {
    headers: { origin: BASE },
    data: {
      redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      client_name: 'ChatGPT',
    },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  const clientId = (await reg.json()).client_id as string;
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
    scope: 'retail:read offline_access',
    state: 'expired',
    code_challenge: createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url'),
    code_challenge_method: 'S256',
  });
  await page.goto(`/api/auth/oauth2/authorize?${q}`);
  await expect(page).toHaveURL(new RegExp(`/login\\?.*client_id=${clientId}`));
  // 10분이 지난 화면처럼 만료 시각을 과거로 돌린다(서명이 맞지 않아도 서버는 같은 invalid_signature 로 거절한다)
  const stale = new URL(page.url());
  stale.searchParams.set('exp', String(Math.floor(Date.now() / 1000) - 60));
  await page.goto(stale.pathname + stale.search);

  await page.getByLabel(/이메일 \(Email\)/).fill(me.email);
  await page.getByLabel(/비밀번호 \(Password\)/).fill(PASSWORD);
  await page.getByRole('button', { name: '로그인 (Sign in)' }).click();
  await expect(page.getByRole('alert')).toContainText('로그인 화면이 열린 지 10분이 지나 만료되었습니다');
  if (process.env.E2E_CAPTURE_DIR) {
    for (const [w, h, n] of [[1280, 900, 'pc'], [390, 844, 'phone']] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/login-expired-${n}.png`, fullPage: true });
    }
  }

  await page.getByRole('link', { name: '연결 다시 시작 (Restart)' }).click();
  await expect(page).toHaveURL(new RegExp(`/login\\?.*client_id=${clientId}`));
  expect(Number(new URL(page.url()).searchParams.get('exp'))).toBeGreaterThan(Date.now() / 1000);
  await page.getByLabel(/이메일 \(Email\)/).fill(me.email);
  await page.getByLabel(/비밀번호 \(Password\)/).fill(PASSWORD);
  await page.getByRole('button', { name: '로그인 (Sign in)' }).click();
  await expect(page).toHaveURL(new RegExp(`/consent\\?.*client_id=${clientId}`));
});

/**
 * 매장 PC 사용은 따로 고르는 선택 동의(기본 꺼짐, 공통 20개 준비 2026-12-19).
 * 고르지 않고 허용하면 PC 범위만 빼고 연결되고, 고르면 PC 범위까지 허용된다.
 */
test('동의 화면: 매장 PC 사용은 따로 체크해야 허용된다', async ({ page }) => {
  const me = await signUp(page.request, 'consent-pc');
  await signIn(page.request, me.email, PASSWORD);
  const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect';
  const reg = await page.request.post('/api/auth/oauth2/register', {
    headers: { origin: BASE },
    data: { redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_name: 'ChatGPT' },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  const clientId = (await reg.json()).client_id as string;
  const authorize = (state: string) =>
    `/api/auth/oauth2/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirect,
      scope: 'retail:read pc:use offline_access',
      state,
      code_challenge: createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url'),
      code_challenge_method: 'S256',
    })}`;
  const scopesNow = async () => ((await (await page.request.get('/api/auth/oauth2/get-consents')).json()) as { clientId: string; scopes: string[] }[]).find((c) => c.clientId === clientId)?.scopes ?? [];
  await page.route('https://chatgpt.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' }));

  await page.goto(authorize('no-pc'));
  await expect(page).toHaveURL(/\/consent\?/);
  const pc = page.getByRole('group', { name: '매장 PC 사용(선택)' });
  await expect(pc).toContainText('최대 100행');
  await expect(pc).toContainText('파일 원본');
  const box = pc.getByRole('checkbox');
  await expect(box).not.toBeChecked();
  // 다른 권한 목록에는 PC 가 없다
  await expect(page.locator('.scope-list').first()).not.toContainText('PC');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    if (process.env.E2E_CAPTURE_DIR) await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/consent-pc-${width}.png`, fullPage: true });
  }
  let back = page.waitForRequest((r) => r.url().startsWith(redirect));
  await page.getByRole('button', { name: '허용' }).click();
  expect(new URL((await back).url()).searchParams.get('code')).toBeTruthy();
  await page.waitForURL(/^https:\/\/chatgpt\.com\//);
  expect((await scopesNow()).sort()).toEqual(['offline_access', 'retail:read']);

  // 다시 연결하면서 PC 사용을 고르면 PC 범위까지 허용
  await page.goto(authorize('with-pc'));
  await expect(page).toHaveURL(/\/consent\?/);
  await page.getByRole('group', { name: '매장 PC 사용(선택)' }).getByRole('checkbox').check();
  back = page.waitForRequest((r) => r.url().startsWith(redirect));
  await page.getByRole('button', { name: '허용' }).click();
  await back;
  expect((await scopesNow()).sort()).toEqual(['offline_access', 'pc:use', 'retail:read']);
});
