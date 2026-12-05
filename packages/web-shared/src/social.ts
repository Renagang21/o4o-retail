/**
 * Google · 카카오 로그인 — o4o-약국 공통 계정 경로(`/api/v1/auth/google/*` · `/api/v1/auth/social/kakao/*`).
 * o4o-약국 `packages/auth-client`(google-identity · social-redirect · client)를 참고해 필요한 것만 새로 썼다.
 *
 * - Google: 화면이 Google 버튼으로 ID token 을 받아 서버에 넘긴다. 검증 · 세션은 서버가 한다.
 *   미가입이면 `GOOGLE_SIGNUP_REQUIRED` → 약관 동의 → 가입. Google 콘솔 「승인된 JavaScript 원본」에 이 앱 주소가 있어야 한다.
 * - 카카오: 서버가 준 카카오 인증 주소로 이동 → 서버 콜백이 `{이 앱}/login#social_kind=…` 로 돌려보낸다 → 완료 요청.
 *   미가입이면 가입 티켓 → 약관 동의 → 가입.
 * - 세션은 HttpOnly 쿠키뿐이다. 토큰을 JS 저장소에 두지 않는다(카카오 진행 표시만 sessionStorage 에 잠깐 둔다).
 */
import { api } from './api';
import type { SignupTerms } from './auth';

const AUTH = '/api/v1/auth';

function dataOf<T>(body: unknown): T {
  return ((body as { data?: T } | undefined)?.data ?? {}) as T;
}

/** 약관 동의 — 계정 약관(Neture) 게시본 참조를 함께 보낸다. */
export function signupConsents(terms: SignupTerms, marketing: boolean) {
  return {
    terms: true,
    privacy: true,
    marketing,
    termsPolicy: { policyDocumentId: terms.policyDocumentId, version: terms.version },
    ...(terms.privacyPolicy && {
      privacyPolicy: {
        policyDocumentId: terms.privacyPolicy.policyDocumentId,
        version: terms.privacyPolicy.version,
      },
    }),
  };
}

// ── Google ─────────────────────────────────────────────

export async function getGoogleConfig(): Promise<{ enabled: boolean; clientId: string | null }> {
  try {
    const { data } = await api.get(`${AUTH}/google/config`);
    const cfg = dataOf<{ enabled?: boolean; clientId?: string | null }>(data);
    return { enabled: Boolean(cfg.enabled && cfg.clientId), clientId: cfg.clientId ?? null };
  } catch {
    return { enabled: false, clientId: null };
  }
}

export async function loginWithGoogle(idToken: string): Promise<void> {
  await api.post(`${AUTH}/google/login`, { idToken });
}

export async function signupWithGoogle(idToken: string, terms: SignupTerms, marketing: boolean) {
  await api.post(`${AUTH}/google/signup`, { idToken, consents: signupConsents(terms, marketing) });
}

interface GoogleId {
  initialize(config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    itp_support?: boolean;
  }): void;
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
}

const GIS_SRC = 'https://accounts.google.com/gsi/client';
let gisLoading: Promise<GoogleId> | null = null;

function googleId(): GoogleId | undefined {
  return (window as unknown as { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id;
}

/** Google Identity Services 스크립트를 한 번만 불러온다. */
export function loadGoogleIdentity(): Promise<GoogleId> {
  const ready = googleId();
  if (ready) return Promise.resolve(ready);
  gisLoading ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SRC;
    script.async = true;
    script.onload = () => {
      const id = googleId();
      if (id) resolve(id);
      else reject(new Error('Google 로그인을 불러오지 못했습니다.'));
    };
    script.onerror = () => {
      gisLoading = null;
      reject(new Error('Google 로그인을 불러오지 못했습니다.'));
    };
    document.head.appendChild(script);
  });
  return gisLoading;
}

/** Google 버튼 — 계정 이름 · 이메일을 버튼에 보이지 않는 기본 모양(o4o-약국과 같다). */
export async function renderGoogleButton(
  container: HTMLElement,
  clientId: string,
  onCredential: (idToken: string) => void,
) {
  const id = await loadGoogleIdentity();
  id.initialize({
    client_id: clientId,
    callback: (response) => {
      if (response.credential) onCredential(response.credential);
    },
    auto_select: false,
    cancel_on_tap_outside: true,
    itp_support: true,
  });
  container.innerHTML = '';
  id.renderButton(container, {
    type: 'standard',
    theme: 'outline',
    size: 'medium',
    text: 'continue_with',
    shape: 'rectangular',
    logo_alignment: 'left',
    locale: 'ko',
  });
}

// ── 카카오 ─────────────────────────────────────────────

const KAKAO_PENDING = 'kcos-kakao-pending';
const KAKAO_TTL_MS = 5 * 60 * 1000;

export async function getKakaoEnabled(): Promise<boolean> {
  try {
    const { data } = await api.get(`${AUTH}/social/kakao/config`);
    return dataOf<{ enabled?: boolean }>(data).enabled === true;
  } catch {
    return false;
  }
}

/** 카카오 인증 시작 — 서버가 준 주소가 카카오 인증 주소일 때만 이동한다. */
export async function startKakaoLogin(returnTo: string) {
  const { data } = await api.post(`${AUTH}/social/kakao/start`, { returnTo });
  const grant = dataOf<{ token?: string; authorizationUrl?: string }>(data);
  const url = new URL(grant.authorizationUrl ?? '', 'https://invalid.invalid');
  if (
    !grant.token ||
    url.origin !== 'https://kauth.kakao.com' ||
    url.pathname !== '/oauth/authorize' ||
    url.searchParams.get('state') !== grant.token
  ) {
    throw new Error('카카오 인증 주소가 올바르지 않습니다.');
  }
  window.sessionStorage.setItem(
    KAKAO_PENDING,
    JSON.stringify({ token: grant.token, at: Date.now() }),
  );
  window.location.assign(url.href);
}

export type KakaoCallback =
  | { kind: 'proof'; token: string; code: string }
  | { kind: 'cancelled' }
  | { kind: 'invalid' };

/** 로그인 화면에 돌아온 카카오 결과를 한 번만 읽고 주소 · 저장소에서 지운다. 카카오 결과가 아니면 null. */
export function takeKakaoCallback(now = Date.now()): KakaoCallback | null {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  if (hash.get('social_kind') !== 'kakao-login') return null;
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + window.location.search,
  );
  const raw = window.sessionStorage.getItem(KAKAO_PENDING);
  window.sessionStorage.removeItem(KAKAO_PENDING);
  let pending: { token?: string; at?: number } = {};
  try {
    pending = JSON.parse(raw ?? '{}') as typeof pending;
  } catch {
    return { kind: 'invalid' };
  }
  const token = hash.get('token');
  if (!token || pending.token !== token || typeof pending.at !== 'number')
    return { kind: 'invalid' };
  if (now - pending.at > KAKAO_TTL_MS || pending.at > now) return { kind: 'invalid' };
  if (hash.has('error')) return { kind: 'cancelled' };
  return { kind: 'proof', token, code: hash.get('code') ?? '' };
}

export type KakaoResult =
  | { kind: 'session' }
  | { kind: 'signup'; ticket: string }
  | { kind: 'verify-email'; mailSent: boolean };

function kakaoResultOf(body: unknown): KakaoResult {
  const d = dataOf<{ nextStep?: string; signupTicket?: string; mailSent?: boolean }>(body);
  if (d.nextStep === 'signup' && d.signupTicket) return { kind: 'signup', ticket: d.signupTicket };
  if (d.nextStep === 'verify-email') return { kind: 'verify-email', mailSent: Boolean(d.mailSent) };
  return { kind: 'session' };
}

export async function completeKakaoLogin(token: string, code: string): Promise<KakaoResult> {
  const { data } = await api.post(`${AUTH}/social/kakao/complete`, { token, code });
  return kakaoResultOf(data);
}

export async function signupWithKakao(
  ticket: string,
  terms: SignupTerms,
  marketing: boolean,
): Promise<KakaoResult> {
  const { data } = await api.post(`${AUTH}/social/kakao/signup`, {
    token: ticket,
    consents: signupConsents(terms, marketing),
  });
  return kakaoResultOf(data);
}

/** 소셜 로그인 오류 코드 → 안내(o4o-약국 문구 기준). */
export const SOCIAL_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  EMAIL_IN_USE:
    '이미 가입된 이메일입니다. 기존 방법으로 로그인한 뒤 Neture 계정 설정에서 연결해 주세요.',
  SOCIAL_IDENTITY_CONFLICT:
    '이미 가입된 이메일입니다. 기존 방법으로 로그인한 뒤 Neture 계정 설정에서 연결해 주세요.',
  GOOGLE_ALREADY_REGISTERED: '이미 가입된 Google 계정입니다. Google 버튼으로 다시 로그인해 주세요.',
  GOOGLE_ID_TOKEN_INVALID: 'Google 인증이 만료되었습니다. Google 버튼을 다시 눌러 주세요.',
  SOCIAL_FLOW_INVALID: '인증 시간이 지났습니다. 처음부터 다시 시작해 주세요.',
  POLICY_VERSION_MISMATCH: '약관이 바뀌었습니다. 최신 내용을 확인하고 다시 동의해 주세요.',
  POLICY_UNAVAILABLE: '약관을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  ACCOUNT_NOT_ACTIVE: '계정이 아직 활성 상태가 아닙니다. Neture 계정 센터에서 확인해 주세요.',
};
