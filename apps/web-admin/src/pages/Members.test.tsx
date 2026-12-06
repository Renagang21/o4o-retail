import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';

const session = vi.hoisted(() => ({ fetchCurrentUser: vi.fn() }));
vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  ...session,
}));
const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock('@o4o-retail/web-shared/api', () => ({ api }));

const OPERATOR = {
  id: 'op-1',
  email: 'op@example.com',
  roles: ['kcos-store:operator'],
  memberships: [{ serviceKey: 'kcos-store', status: 'active', role: 'operator' }],
};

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

const PENDING_USER = {
  id: 'u1',
  email: 'member@example.com',
  name: '김회원',
  company: null,
  createdAt: '2026-12-06T00:00:00Z',
  memberships: [
    {
      id: 'm-neture',
      serviceKey: 'neture',
      status: 'active',
      role: 'member',
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'm-kcos',
      serviceKey: 'kcos-store',
      status: 'pending',
      role: null,
      rejectionReason: null,
      createdAt: '2026-12-06T00:00:00Z',
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  session.fetchCurrentUser.mockResolvedValue(OPERATOR);
  api.get.mockResolvedValue({
    data: {
      success: true,
      users: [PENDING_USER],
      pagination: { page: 1, totalPages: 1, total: 1 },
    },
  });
  api.patch.mockResolvedValue({ data: { success: true } });
});

describe('회원 이용 신청', () => {
  it('화장품 서비스의 승인 대기 신청을 불러와 승인한다', async () => {
    renderAt('/members');
    expect(await screen.findByText('김회원')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/v1/operator/members', {
      params: { serviceKey: 'kcos-store', status: 'pending', page: 1, limit: 20 },
    });
    fireEvent.click(screen.getByRole('button', { name: 'member@example.com 승인' }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith(
        '/api/v1/operator/members/m-kcos/approve',
        {},
        { params: { serviceKey: 'kcos-store' } },
      ),
    );
  });

  it('반려는 사유를 받아 보낸다', async () => {
    renderAt('/members');
    fireEvent.click(await screen.findByRole('button', { name: 'member@example.com 반려' }));
    const reject = screen.getByRole('button', { name: '반려하기' });
    expect(reject).toBeDisabled();
    fireEvent.change(screen.getByLabelText('반려 사유'), {
      target: { value: '화장품 관련 확인 불가' },
    });
    fireEvent.click(reject);
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith(
        '/api/v1/operator/members/m-kcos/reject',
        { reason: '화장품 관련 확인 불가' },
        { params: { serviceKey: 'kcos-store' } },
      ),
    );
  });

  it('권한이 아직 없으면(403) 안내한다', async () => {
    api.get.mockRejectedValue(
      Object.assign(new Error('forbidden'), {
        isAxiosError: true,
        response: { status: 403, data: { success: false, code: 'INSUFFICIENT_PERMISSIONS' } },
      }),
    );
    renderAt('/members');
    expect(await screen.findByText(/회원 승인 권한이 아직 열리지 않았습니다/)).toBeInTheDocument();
  });
});
