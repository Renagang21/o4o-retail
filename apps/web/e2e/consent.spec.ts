import { expect, test } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import { BASE, PASSWORD, signIn, signUp } from './helpers';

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
