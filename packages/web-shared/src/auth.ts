/**
 * 계정 API — o4o-약국 API 서버의 공통 계정 경로(`/api/v1/auth/*`)를 쿠키 세션으로 부른다.
 *
 * 출처: o4o-약국 `packages/auth-client/src/client.ts` @ 0471cc5f 의 이메일 경로 부분(필요한 것만).
 * - 운영에서는 `api.k-cosmetics.site`(같은 사이트) 를 불러 로그인 쿠키가 `Domain=.k-cosmetics.site` 로 발급된다.
 * - 가입은 공통 계정(Neture 계정 약관)을 만든다. 화장품 서비스 가입 · 매장 신청은 따로다(기획 D2).
 * - 토큰을 JS 저장소에 두지 않는다(HttpOnly 쿠키만).
 */
import axios from 'axios';
import { api } from './api';

export interface ServiceMembership {
  serviceKey: string;
  status: string;
  role?: string | null;
}

export interface AuthUser {
  id: string;
  email: string | null;
  displayName?: string | null;
  nickname?: string | null;
  roles: string[];
  memberships?: ServiceMembership[];
  pendingPolicyAcceptances?: unknown[];
}

export interface SignupTermsReference {
  policyDocumentId: string;
  version: number;
}

export interface SignupTerms extends SignupTermsReference {
  title: string;
  termsHref: string;
  privacyHref?: string;
  privacyPolicy?: SignupTermsReference & { title: string };
}

export interface EmailAuthNotice {
  message?: string;
  maskedEmail?: string | null;
  mailSent?: boolean;
}

export interface EmailSignupInput {
  email: string;
  password: string;
  nickname: string;
  terms: SignupTerms;
  marketing: boolean;
}

/** 이 서비스의 내부 구분값(o4o-약국 service-catalog `kcos-store`). */
export const SERVICE_KEY = 'kcos-store';

const AUTH = '/api/v1/auth';

function dataOf<T>(body: unknown): T {
  return ((body as { data?: T } | undefined)?.data ?? {}) as T;
}

/**
 * 서버 오류 → 화면 문구 · 코드. 서버가 보낸 한국어 문구를 그대로 쓴다.
 * 응답 모양 세 가지를 모두 읽는다: `{code, error:'문구'}` · `{error:{code, message}}` · `{error:'CODE'}`(문구 없음).
 * 문구가 없는 코드는 `messages` 에서 찾고, 없으면 일반 안내.
 */
export function authErrorOf(
  error: unknown,
  messages: Readonly<Record<string, string>> = {},
): { code: string | null; message: string } {
  const fallback = '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  if (!axios.isAxiosError(error)) return { code: null, message: fallback };
  if (!error.response)
    return { code: 'NETWORK', message: '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.' };
  const body = error.response.data as
    | { code?: string; error?: string | { code?: string; message?: string }; message?: string }
    | undefined;
  let code = body?.code ?? null;
  let message: string | undefined;
  if (body?.error && typeof body.error === 'object') {
    code = body.error.code ?? code;
    message = body.error.message;
  } else if (typeof body?.error === 'string') {
    if (/^[A-Z][A-Z0-9_]+$/.test(body.error)) code = code ?? body.error;
    else message = body.error;
  }
  message = (code && messages[code]) || message || body?.message;
  if (message) return { code, message };
  if (error.response.status === 429)
    return {
      code: code ?? 'RATE_LIMITED',
      message: '요청이 많습니다. 잠시 후 다시 시도해 주세요.',
    };
  return { code, message: fallback };
}

export async function getSignupTerms(): Promise<SignupTerms> {
  const { data } = await api.get(`${AUTH}/signup/terms`);
  return dataOf<SignupTerms>(data);
}

/** 계정 생성 + 확인 메일. 세션을 열지 않는다. */
export async function signupWithEmail(input: EmailSignupInput): Promise<EmailAuthNotice> {
  const { terms } = input;
  const { data } = await api.post(`${AUTH}/email/signup`, {
    email: input.email,
    password: input.password,
    nickname: input.nickname,
    consents: {
      terms: true,
      privacy: true,
      marketing: input.marketing,
      termsPolicy: { policyDocumentId: terms.policyDocumentId, version: terms.version },
      ...(terms.privacyPolicy && {
        privacyPolicy: {
          policyDocumentId: terms.privacyPolicy.policyDocumentId,
          version: terms.privacyPolicy.version,
        },
      }),
    },
  });
  return dataOf<EmailAuthNotice>(data);
}

export async function verifyEmail(token: string): Promise<EmailAuthNotice> {
  const { data } = await api.post(`${AUTH}/email/verify`, { token });
  return dataOf<EmailAuthNotice>(data);
}

export async function resendVerificationEmail(email: string): Promise<EmailAuthNotice> {
  const { data } = await api.post(`${AUTH}/email/resend`, { email });
  return dataOf<EmailAuthNotice>(data);
}

export async function loginWithEmail(email: string, password: string): Promise<void> {
  await api.post(`${AUTH}/email/login`, { email, password });
}

export async function requestPasswordReset(email: string): Promise<EmailAuthNotice> {
  const { data } = await api.post(`${AUTH}/password/forgot`, { email });
  return dataOf<EmailAuthNotice>(data);
}

export async function resetPassword(token: string, newPassword: string): Promise<EmailAuthNotice> {
  const { data } = await api.post(`${AUTH}/password/reset`, { token, newPassword });
  return dataOf<EmailAuthNotice>(data);
}

export async function logout(): Promise<void> {
  await api.post(`${AUTH}/logout`, {});
}

async function readMe(): Promise<AuthUser> {
  const { data } = await api.get(`${AUTH}/me`);
  return dataOf<{ user: AuthUser }>(data).user;
}

/**
 * 지금 로그인한 사용자. 로그인하지 않았으면 null.
 * access 쿠키가 만료됐으면 refresh 쿠키로 한 번만 새로 받고 다시 읽는다.
 */
export async function fetchCurrentUser(): Promise<AuthUser | null> {
  try {
    return await readMe();
  } catch (error) {
    if (!axios.isAxiosError(error) || error.response?.status !== 401) throw error;
  }
  try {
    await api.post(`${AUTH}/refresh`, {});
  } catch (error) {
    if (axios.isAxiosError(error) && error.response && error.response.status < 500) return null;
    throw error;
  }
  try {
    return await readMe();
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 401) return null;
    throw error;
  }
}

/** 이 서비스(kcos-store) 가입 상태. 없으면 null. */
export function serviceMembershipOf(user: AuthUser | null | undefined): ServiceMembership | null {
  return user?.memberships?.find((m) => m.serviceKey === SERVICE_KEY) ?? null;
}
