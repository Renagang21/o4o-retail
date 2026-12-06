import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';
import { SiteFooter } from '@o4o-retail/web-shared/SiteFooter';
import { toSiteInfo } from '@o4o-retail/web-shared/siteInfo';

const auth = vi.hoisted(() => ({ fetchCurrentUser: vi.fn() }));
vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  ...auth,
}));
const membership = vi.hoisted(() => ({ requestServiceJoin: vi.fn() }));
vi.mock('@/lib/membership', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/membership')>()),
  ...membership,
}));

vi.unmock('@o4o-retail/web-shared/SiteFooter');
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@o4o-retail/web-shared/api', () => ({ api: http }));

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

const USER = { id: 'u1', email: 'member@example.com', displayName: '김회원', roles: [] };

beforeEach(() => {
  vi.clearAllMocks();
  auth.fetchCurrentUser.mockResolvedValue(null);
  http.get.mockResolvedValue({ data: { success: true, data: null } });
});

describe('이용 안내 · 소개', () => {
  it('소개 화면에 시작 단계와 이용 안내 링크가 있다', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { name: '이렇게 시작합니다' })).toBeInTheDocument();
    expect(screen.getByText('운영자 승인')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '역할별 안내 · 자주 묻는 질문 보기' })).toHaveAttribute(
      'href',
      '/guide',
    );
  });

  it('이용 안내는 로그인 없이 역할별 순서 · 자주 묻는 질문 · 문의를 보인다', async () => {
    renderAt('/guide');
    expect(await screen.findByRole('heading', { name: '이용 안내', level: 1 })).toBeInTheDocument();
    const start = within(screen.getByRole('region', { name: '이렇게 시작합니다' }));
    expect(start.getByRole('heading', { name: '매장 경영자' })).toBeInTheDocument();
    expect(start.getByRole('heading', { name: '공급자' })).toBeInTheDocument();
    expect(start.getByRole('heading', { name: '화장품 관련자(일반 회원)' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '매장 화면으로' })).toHaveAttribute(
      'href',
      'https://store.cosmecare.co.kr',
    );
    expect(screen.getByText('배송지는 어디로 가나요?')).toBeInTheDocument();
    // 사이트 정보가 없으면 고객센터는 준비 중
    expect(screen.getByText('고객센터 안내는 준비 중입니다.')).toBeInTheDocument();
  });
});

describe('사이트 정보 읽기', () => {
  it('이용 안내 · 바닥글이 화장품 서비스 법정정보를 읽어 고객센터를 보인다', async () => {
    http.get.mockResolvedValue({
      data: {
        success: true,
        data: { customerServicePhone: '02-000-0000', companyName: '예시 상호' },
      },
    });
    renderAt('/guide');
    expect(await screen.findAllByRole('link', { name: '02-000-0000' })).toHaveLength(2);
    expect(http.get).toHaveBeenCalledWith('/api/v1/public/services/kcos-store/footer-legal');
    expect(screen.getByText('상호 예시 상호')).toBeInTheDocument();
  });
});

describe('바닥글', () => {
  it('값이 없으면 문의 · 사업자 줄을 숨긴다', () => {
    render(<SiteFooter info={toSiteInfo(null)} />);
    expect(screen.getByRole('link', { name: '이용약관' })).toHaveAttribute(
      'href',
      'https://neture.co.kr/terms',
    );
    expect(screen.queryByText('고객센터')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('사업자 정보')).not.toBeInTheDocument();
  });

  it('사이트 정보가 있으면 고객센터 · 사업자 정보를 보인다', () => {
    render(
      <SiteFooter
        info={toSiteInfo({
          customerServiceEmail: 'help@example.com',
          customerServicePhone: '02-000-0000',
          companyName: '예시 상호',
          businessRegistrationNumber: '000-00-00000',
        })}
      />,
    );
    expect(screen.getByRole('link', { name: 'help@example.com' })).toHaveAttribute(
      'href',
      'mailto:help@example.com',
    );
    expect(screen.getByRole('link', { name: '02-000-0000' })).toHaveAttribute(
      'href',
      'tel:020000000',
    );
    const biz = screen.getByLabelText('사업자 정보');
    expect(within(biz).getByText('상호 예시 상호')).toBeInTheDocument();
    expect(within(biz).getByText('사업자등록번호 000-00-00000')).toBeInTheDocument();
  });
});

describe('일반 회원 이용 신청', () => {
  it('신청하지 않았으면 버튼으로 신청하고 결과를 보인다', async () => {
    auth.fetchCurrentUser.mockResolvedValue({ ...USER, memberships: [] });
    membership.requestServiceJoin.mockResolvedValue({
      status: 'pending',
      message: '가입 신청이 접수되었습니다.',
    });
    renderAt('/account');
    fireEvent.click(await screen.findByRole('button', { name: 'K-Cosmetics 이용 신청' }));
    expect(await screen.findByText('가입 신청이 접수되었습니다.')).toBeInTheDocument();
    expect(membership.requestServiceJoin).toHaveBeenCalledTimes(1);
  });

  it('아직 열리지 않았으면(JOIN_DISABLED) 안내한다', async () => {
    auth.fetchCurrentUser.mockResolvedValue({ ...USER, memberships: [] });
    membership.requestServiceJoin.mockRejectedValue(
      serverError(400, 'JOIN_DISABLED', 'This service does not accept new memberships'),
    );
    renderAt('/account');
    fireEvent.click(await screen.findByRole('button', { name: 'K-Cosmetics 이용 신청' }));
    expect(await screen.findByText(/정식 공개 때 열립니다/)).toBeInTheDocument();
  });

  it('승인 대기 · 이용 중이면 버튼이 없고, 반려면 다시 신청한다', async () => {
    auth.fetchCurrentUser.mockResolvedValue({
      ...USER,
      memberships: [{ serviceKey: 'kcos-store', status: 'pending' }],
    });
    const first = renderAt('/account');
    expect(await screen.findByText('승인 대기')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /이용 신청/ })).not.toBeInTheDocument();
    first.unmount();

    auth.fetchCurrentUser.mockResolvedValue({
      ...USER,
      memberships: [{ serviceKey: 'kcos-store', status: 'rejected' }],
    });
    renderAt('/account');
    expect(await screen.findByRole('button', { name: '다시 이용 신청' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('반려')).toBeInTheDocument());
  });
});
