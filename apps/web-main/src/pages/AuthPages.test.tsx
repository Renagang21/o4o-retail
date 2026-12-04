import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';

const auth = vi.hoisted(() => ({
  fetchCurrentUser: vi.fn(),
  getSignupTerms: vi.fn(),
  signupWithEmail: vi.fn(),
  loginWithEmail: vi.fn(),
  resendVerificationEmail: vi.fn(),
  verifyEmail: vi.fn(),
  logout: vi.fn(),
}));

vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@o4o-retail/web-shared/auth')>();
  return { ...actual, ...auth };
});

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
});

describe('대표 진입', () => {
  it('로그인하지 않았으면 가입 · 로그인을 보여 준다', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('매장에서 바로');
    expect(screen.getAllByRole('link', { name: '회원가입' }).length).toBeGreaterThan(0);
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

describe('로그인', () => {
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
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByText('이메일 확인이 아직 끝나지 않았습니다.')).toBeInTheDocument();
    expect(auth.loginWithEmail).toHaveBeenCalledWith('me@example.com', 'abcd123!');
    fireEvent.click(screen.getByRole('button', { name: '확인 메일 다시 받기' }));
    expect(await screen.findByText('확인 메일을 다시 보냈습니다.')).toBeInTheDocument();
    expect(auth.resendVerificationEmail).toHaveBeenCalledWith('me@example.com');
  });
});

describe('회원가입', () => {
  async function fillForm() {
    fireEvent.change(await screen.findByLabelText('이메일(로그인 아이디)'), {
      target: { value: 'New@Example.com' },
    });
    fireEvent.change(screen.getByLabelText('닉네임'), { target: { value: '뷰티매장' } });
    fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'abcd123!' } });
    fireEvent.change(screen.getByLabelText('비밀번호 확인'), { target: { value: 'abcd123!' } });
    await screen.findByText('Neture 이용약관');
  }

  it('필수 동의 없이는 보내지 않는다', async () => {
    renderAt('/signup');
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: '가입하기' }));
    expect(await screen.findByText('필수 항목에 동의해 주세요.')).toBeInTheDocument();
    expect(auth.signupWithEmail).not.toHaveBeenCalled();
  });

  it('보여 준 약관 판으로 가입하고 확인 메일 안내로 바뀐다', async () => {
    auth.signupWithEmail.mockResolvedValue({ maskedEmail: 'n***@e***.com', mailSent: true });
    renderAt('/signup');
    await fillForm();
    const [terms, privacy] = screen.getAllByRole('checkbox');
    fireEvent.click(terms);
    fireEvent.click(privacy);
    fireEvent.click(screen.getByRole('button', { name: '가입하기' }));
    expect(
      await screen.findByRole('heading', { name: '확인 메일을 보냈습니다' }),
    ).toBeInTheDocument();
    expect(auth.signupWithEmail).toHaveBeenCalledWith({
      email: 'new@example.com',
      password: 'abcd123!',
      nickname: '뷰티매장',
      terms: TERMS,
      marketing: false,
    });
  });

  it('이미 가입된 이메일이면 로그인 · 비밀번호 찾기로 안내한다', async () => {
    auth.signupWithEmail.mockRejectedValue(
      serverError(409, 'EMAIL_IN_USE', '이미 가입된 이메일입니다.'),
    );
    renderAt('/signup');
    await fillForm();
    const [terms, privacy] = screen.getAllByRole('checkbox');
    fireEvent.click(terms);
    fireEvent.click(privacy);
    fireEvent.click(screen.getByRole('button', { name: '가입하기' }));
    expect(await screen.findByText('이미 가입된 이메일입니다.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '로그인으로 가기' })).toBeInTheDocument();
  });
});

describe('이메일 확인', () => {
  it('fragment 토큰을 한 번만 보내고 주소창에서 지운다', async () => {
    window.history.replaceState(null, '', '/verify-email#token=tok-1');
    auth.verifyEmail.mockResolvedValue({ message: '이메일 확인을 마쳤습니다.' });
    renderAt('/verify-email');
    expect(await screen.findByText('이메일 확인을 마쳤습니다.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).toBe(''));
    expect(auth.verifyEmail).toHaveBeenCalledTimes(1);
    expect(auth.verifyEmail).toHaveBeenCalledWith('tok-1');
  });
});
