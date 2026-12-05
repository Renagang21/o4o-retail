import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';

const auth = vi.hoisted(() => ({
  fetchCurrentUser: vi.fn(),
  getSignupTerms: vi.fn(),
  loginWithEmail: vi.fn(),
  resendVerificationEmail: vi.fn(),
  logout: vi.fn(),
}));
const social = vi.hoisted(() => ({
  getGoogleConfig: vi.fn(),
  renderGoogleButton: vi.fn(),
  loginWithGoogle: vi.fn(),
  signupWithGoogle: vi.fn(),
  getKakaoEnabled: vi.fn(),
  startKakaoLogin: vi.fn(),
  takeKakaoCallback: vi.fn(),
  completeKakaoLogin: vi.fn(),
  signupWithKakao: vi.fn(),
}));
const leave = vi.hoisted(() => ({ leaveTo: vi.fn() }));

vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@o4o-retail/web-shared/auth')>();
  return { ...actual, ...auth };
});

vi.mock('@o4o-retail/web-shared/social', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@o4o-retail/web-shared/social')>();
  return { ...actual, ...social };
});
vi.mock('@/lib/leave', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/leave')>()),
  ...leave,
}));

function serverError(status: number, code: string, error: string) {
  return Object.assign(new Error(error), {
    isAxiosError: true,
    response: { status, data: { success: false, code, error } },
  });
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const TERMS = {
  policyDocumentId: '11111111-1111-4111-8111-111111111111',
  version: 3,
  title: 'Neture 이용약관',
  termsHref: 'https://neture.co.kr/terms',
  privacyHref: 'https://neture.co.kr/privacy',
  privacyPolicy: {
    policyDocumentId: '22222222-2222-4222-8222-222222222222',
    version: 2,
    title: '개인정보 처리방침',
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.fetchCurrentUser.mockResolvedValue(null);
  auth.getSignupTerms.mockResolvedValue(TERMS);
  social.getGoogleConfig.mockResolvedValue({ enabled: false, clientId: null });
  social.getKakaoEnabled.mockResolvedValue(false);
  social.takeKakaoCallback.mockReturnValue(null);
});

const ME = { id: 'u1', email: 'me@example.com', roles: [], memberships: [] };

/** Google 버튼이 그려지면 콜백을 잡아 둔다. */
async function googleCredential() {
  let send: (idToken: string) => void = () => undefined;
  social.getGoogleConfig.mockResolvedValue({ enabled: true, clientId: 'client-1' });
  social.renderGoogleButton.mockImplementation(
    async (_el: unknown, _id: string, cb: typeof send) => {
      send = cb;
    },
  );
  return { send: (t: string) => send(t) };
}

async function agreeRequired() {
  await screen.findByRole('button', { name: '동의하고 가입하기' });
  await waitFor(() => expect(screen.getAllByRole('checkbox')[0]).toBeEnabled());
  const [terms, privacy] = screen.getAllByRole('checkbox');
  fireEvent.click(terms);
  fireEvent.click(privacy);
}

describe('대표 진입', () => {
  it('로그인하지 않았으면 가입(계정 센터) · 로그인을 보여 준다', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('매장에서 바로');
    for (const link of screen.getAllByRole('link', { name: '회원가입' })) {
      expect(link).toHaveAttribute('href', 'https://neture.co.kr/signup');
    }
  });

  it('로그인했으면 내 계정에 K-Cosmetics 이용 상태를 보여 준다', async () => {
    auth.fetchCurrentUser.mockResolvedValue({
      id: 'u1',
      email: 'owner@example.com',
      displayName: '홍매장',
      roles: [],
      memberships: [{ serviceKey: 'kcos-store', status: 'pending' }],
    });
    renderAt('/account');
    expect(await screen.findByText('홍매장')).toBeInTheDocument();
    expect(screen.getByText('승인 대기')).toBeInTheDocument();
  });

  it('로그인하지 않고 내 계정에 오면 로그인으로 보낸다', async () => {
    renderAt('/account');
    expect(await screen.findByRole('heading', { name: '로그인' })).toBeInTheDocument();
  });
});

describe('로그인 — 이메일', () => {
  it('서버 거절 문구를 그대로 보여 주고, 메일 미확인이면 다시 받기를 연다', async () => {
    auth.loginWithEmail.mockRejectedValue(
      serverError(403, 'EMAIL_NOT_VERIFIED', '이메일 확인이 아직 끝나지 않았습니다.'),
    );
    auth.resendVerificationEmail.mockResolvedValue({ message: '확인 메일을 다시 보냈습니다.' });
    renderAt('/login');
    fireEvent.change(await screen.findByLabelText('이메일'), {
      target: { value: ' Me@Example.com ' },
    });
    fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'abcd123!' } });
    fireEvent.click(screen.getByRole('button', { name: '이메일로 로그인' }));
    expect(await screen.findByText('이메일 확인이 아직 끝나지 않았습니다.')).toBeInTheDocument();
    expect(auth.loginWithEmail).toHaveBeenCalledWith('me@example.com', 'abcd123!');
    fireEvent.click(screen.getByRole('button', { name: '확인 메일 다시 받기' }));
    expect(await screen.findByText('확인 메일을 다시 보냈습니다.')).toBeInTheDocument();
    expect(auth.resendVerificationEmail).toHaveBeenCalledWith('me@example.com');
  });

  it('계정 만들기 · 아이디 찾기 · 비밀번호 찾기는 Neture 계정 센터로', async () => {
    renderAt('/login');
    expect(await screen.findByRole('link', { name: '계정 만들기' })).toHaveAttribute(
      'href',
      'https://neture.co.kr/signup',
    );
    expect(screen.getByRole('link', { name: '아이디 찾기' })).toHaveAttribute(
      'href',
      'https://neture.co.kr/find-id',
    );
    expect(screen.getByRole('link', { name: '비밀번호 찾기' })).toHaveAttribute(
      'href',
      'https://neture.co.kr/forgot-password',
    );
    expect(await screen.findByText('Google 로그인은 준비 중입니다.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '카카오로 계속하기' })).not.toBeInTheDocument();
  });
});

describe('로그인 — Google', () => {
  it('처음 오는 계정이면 약관 동의 후 가입하고 돌아갈 곳으로 간다', async () => {
    const google = await googleCredential();
    social.loginWithGoogle.mockRejectedValue(
      serverError(404, 'GOOGLE_SIGNUP_REQUIRED', '가입이 필요합니다.'),
    );
    social.signupWithGoogle.mockImplementation(async () => {
      auth.fetchCurrentUser.mockResolvedValue(ME);
    });
    renderAt('/login');
    await waitFor(() => expect(social.renderGoogleButton).toHaveBeenCalled());
    google.send('id-token-1');
    await agreeRequired();
    fireEvent.click(screen.getByRole('button', { name: '동의하고 가입하기' }));
    expect(await screen.findByRole('heading', { name: '내 계정' })).toBeInTheDocument();
    expect(social.signupWithGoogle).toHaveBeenCalledWith('id-token-1', TERMS, false);
  });

  it('필수 동의 전에는 가입할 수 없고, 취소하면 로그인 화면으로', async () => {
    const google = await googleCredential();
    social.loginWithGoogle.mockRejectedValue(
      serverError(404, 'GOOGLE_SIGNUP_REQUIRED', '가입이 필요합니다.'),
    );
    renderAt('/login');
    await waitFor(() => expect(social.renderGoogleButton).toHaveBeenCalled());
    google.send('id-token-1');
    expect(await screen.findByRole('button', { name: '동의하고 가입하기' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(await screen.findByRole('heading', { name: '로그인' })).toBeInTheDocument();
    expect(social.signupWithGoogle).not.toHaveBeenCalled();
  });
});

describe('로그인 — 카카오', () => {
  it('켜져 있으면 버튼을 보여 주고 돌아갈 곳을 넘긴다', async () => {
    social.getKakaoEnabled.mockResolvedValue(true);
    social.startKakaoLogin.mockResolvedValue(undefined);
    renderAt('/login?returnTo=%2Faccount');
    fireEvent.click(await screen.findByRole('button', { name: '카카오로 계속하기' }));
    await waitFor(() => expect(social.startKakaoLogin).toHaveBeenCalledWith('/account'));
  });

  it('돌아온 결과가 가입 단계면 약관 동의 후 가입 티켓으로 가입한다', async () => {
    social.takeKakaoCallback.mockReturnValue({ kind: 'proof', token: 'tk', code: 'c1' });
    social.completeKakaoLogin.mockResolvedValue({ kind: 'signup', ticket: 'ticket-1' });
    social.signupWithKakao.mockResolvedValue({ kind: 'verify-email', mailSent: true });
    renderAt('/login');
    await agreeRequired();
    fireEvent.click(screen.getByRole('button', { name: '동의하고 가입하기' }));
    expect(await screen.findByText(/확인 메일을 보냈습니다/)).toBeInTheDocument();
    expect(social.completeKakaoLogin).toHaveBeenCalledTimes(1);
    expect(social.completeKakaoLogin).toHaveBeenCalledWith('tk', 'c1');
    expect(social.signupWithKakao).toHaveBeenCalledWith('ticket-1', TERMS, false);
  });

  it('만료되거나 다른 곳에서 시작한 결과는 다시 시작하라고 안내한다', async () => {
    social.takeKakaoCallback.mockReturnValue({ kind: 'invalid' });
    renderAt('/login');
    expect(await screen.findByText(/카카오 인증이 만료되었거나/)).toBeInTheDocument();
    expect(social.completeKakaoLogin).not.toHaveBeenCalled();
  });
});

describe('예전 계정 주소', () => {
  it.each(['/signup', '/forgot-password', '/verify-email', '/reset-password'])(
    '%s 는 Neture 계정 센터 같은 경로로 넘긴다',
    async (path) => {
      renderAt(path);
      await waitFor(() =>
        expect(leave.leaveTo).toHaveBeenCalledWith(
          expect.stringMatching(`^https://neture.co.kr${path}`),
        ),
      );
    },
  );
});
