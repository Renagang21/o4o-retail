import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('./api', () => ({ api: http }));

import {
  completeKakaoLogin,
  getGoogleConfig,
  signupConsents,
  startKakaoLogin,
  takeKakaoCallback,
} from './social';

const PENDING = 'kcos-kakao-pending';
const NOW = 1_800_000_000_000;

function arrive(hash: string) {
  window.history.replaceState(null, '', `/login?returnTo=%2Fproducts${hash}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe('카카오 결과 읽기', () => {
  it('시작한 토큰과 같으면 proof 를 주고, 주소 · 저장소에서 지운다', () => {
    window.sessionStorage.setItem(PENDING, JSON.stringify({ token: 'tk', at: NOW - 1000 }));
    arrive('#social_kind=kakao-login&token=tk&code=c1');
    expect(takeKakaoCallback(NOW)).toEqual({ kind: 'proof', token: 'tk', code: 'c1' });
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?returnTo=%2Fproducts');
    expect(window.sessionStorage.getItem(PENDING)).toBeNull();
  });

  it('카카오 결과가 아니면 아무것도 건드리지 않는다', () => {
    window.sessionStorage.setItem(PENDING, JSON.stringify({ token: 'tk', at: NOW }));
    arrive('#other=1');
    expect(takeKakaoCallback(NOW)).toBeNull();
    expect(window.sessionStorage.getItem(PENDING)).not.toBeNull();
  });

  it('취소는 cancelled', () => {
    window.sessionStorage.setItem(PENDING, JSON.stringify({ token: 'tk', at: NOW }));
    arrive('#social_kind=kakao-login&token=tk&error=access_denied');
    expect(takeKakaoCallback(NOW)).toEqual({ kind: 'cancelled' });
  });

  it('다른 토큰 · 시작 기록 없음 · 5분 지남은 invalid', () => {
    window.sessionStorage.setItem(PENDING, JSON.stringify({ token: 'mine', at: NOW }));
    arrive('#social_kind=kakao-login&token=other&code=c');
    expect(takeKakaoCallback(NOW)).toEqual({ kind: 'invalid' });

    arrive('#social_kind=kakao-login&token=tk&code=c');
    expect(takeKakaoCallback(NOW)).toEqual({ kind: 'invalid' });

    window.sessionStorage.setItem(
      PENDING,
      JSON.stringify({ token: 'tk', at: NOW - 5 * 60_000 - 1 }),
    );
    arrive('#social_kind=kakao-login&token=tk&code=c');
    expect(takeKakaoCallback(NOW)).toEqual({ kind: 'invalid' });
  });
});

describe('카카오 시작', () => {
  it('카카오 인증 주소가 아니면 이동하지 않는다', async () => {
    http.post.mockResolvedValue({
      data: {
        data: { token: 'tk', authorizationUrl: 'https://evil.example/oauth/authorize?state=tk' },
      },
    });
    await expect(startKakaoLogin('/products')).rejects.toThrow(
      '카카오 인증 주소가 올바르지 않습니다.',
    );
    expect(window.sessionStorage.getItem(PENDING)).toBeNull();
  });

  it('state 가 토큰과 다르면 이동하지 않는다', async () => {
    http.post.mockResolvedValue({
      data: {
        data: { token: 'tk', authorizationUrl: 'https://kauth.kakao.com/oauth/authorize?state=x' },
      },
    });
    await expect(startKakaoLogin('/products')).rejects.toThrow();
    expect(http.post).toHaveBeenCalledWith('/api/v1/auth/social/kakao/start', {
      returnTo: '/products',
    });
  });
});

describe('서버 응답 해석', () => {
  it('signupTicket 이 오면 가입 단계', async () => {
    http.post.mockResolvedValue({ data: { data: { nextStep: 'signup', signupTicket: 'st' } } });
    await expect(completeKakaoLogin('tk', 'c')).resolves.toEqual({ kind: 'signup', ticket: 'st' });
  });

  it('Google 설정을 못 읽으면 꺼진 것으로 본다', async () => {
    http.get.mockRejectedValue(new Error('net'));
    await expect(getGoogleConfig()).resolves.toEqual({ enabled: false, clientId: null });
  });
});

describe('가입 동의', () => {
  it('보여 준 약관 · 개인정보 판을 동의 근거로 보낸다', () => {
    expect(
      signupConsents(
        {
          policyDocumentId: 't',
          version: 1,
          title: 'T',
          termsHref: '/t',
          privacyPolicy: { policyDocumentId: 'p', version: 2, title: 'P' },
        },
        true,
      ),
    ).toEqual({
      terms: true,
      privacy: true,
      marketing: true,
      termsPolicy: { policyDocumentId: 't', version: 1 },
      privacyPolicy: { policyDocumentId: 'p', version: 2 },
    });
  });
});
