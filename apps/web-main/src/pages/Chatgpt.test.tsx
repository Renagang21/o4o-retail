import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';
import { safeRedirect } from '@/lib/chatgpt';

const auth = vi.hoisted(() => ({ fetchCurrentUser: vi.fn() }));
vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  ...auth,
}));
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('@o4o-retail/web-shared/api', () => ({ api: http }));
const leave = vi.hoisted(() => ({ leaveTo: vi.fn() }));
vi.mock('@/lib/leave', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/leave')>()),
  ...leave,
}));

const USER = {
  id: 'u1',
  email: 'owner@example.com',
  displayName: '김매장',
  roles: [],
  memberships: [],
};

function notFound() {
  return Object.assign(new Error('not found'), {
    isAxiosError: true,
    response: { status: 404, data: {} },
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

beforeEach(() => {
  vi.clearAllMocks();
  auth.fetchCurrentUser.mockResolvedValue(USER);
  http.get.mockImplementation(async (url: string) => {
    if (url === '/api/kcos-ai/consent')
      return {
        data: {
          success: true,
          data: { clientName: 'ChatGPT', existingConnections: 1, roles: ['store_owner'] },
        },
      };
    if (url === '/api/kcos-ai/connections') return { data: { success: true, data: [] } };
    return { data: { success: true, data: null } };
  });
  http.post.mockResolvedValue({
    data: { success: true, data: { redirectUrl: 'https://chatgpt.com/connector/callback?code=x' } },
  });
});

describe('ChatGPT 연결 동의', () => {
  it('로그인하지 않았으면 요청을 들고 로그인으로 보낸다', async () => {
    auth.fetchCurrentUser.mockResolvedValue(null);
    renderAt('/chatgpt/connect?request=r1');
    expect(await screen.findByRole('heading', { name: '로그인' })).toBeInTheDocument();
  });

  it('역할을 보이고 허용하면 ChatGPT 로 돌아간다(기존 연결 바꾸기 선택)', async () => {
    renderAt('/chatgpt/connect?request=r1');
    expect(await screen.findByText('매장 경영자')).toBeInTheDocument();
    expect(http.get).toHaveBeenCalledWith('/api/kcos-ai/consent', { params: { request: 'r1' } });
    fireEvent.click(screen.getByLabelText(/이미 연결한 1건을 끊고/));
    fireEvent.click(screen.getByRole('button', { name: '허용' }));
    await waitFor(() =>
      expect(leave.leaveTo).toHaveBeenCalledWith('https://chatgpt.com/connector/callback?code=x'),
    );
    expect(http.post).toHaveBeenCalledWith('/api/kcos-ai/consent', {
      request: 'r1',
      replaceExisting: true,
    });
  });

  it('거부도 ChatGPT 로 돌려보낸다', async () => {
    renderAt('/chatgpt/connect?request=r1');
    fireEvent.click(await screen.findByRole('button', { name: '거부' }));
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith('/api/kcos-ai/consent/deny', { request: 'r1' }),
    );
    expect(leave.leaveTo).toHaveBeenCalledTimes(1);
  });

  it('서버가 아직 없으면(404) 준비 중으로 안내한다', async () => {
    http.get.mockRejectedValue(notFound());
    renderAt('/chatgpt/connect?request=r1');
    expect(await screen.findByText('ChatGPT 화장품 연결은 준비 중입니다.')).toBeInTheDocument();
  });

  it('요청이 없으면 안내만 한다', async () => {
    renderAt('/chatgpt/connect');
    expect(await screen.findByText(/연결 요청이 없습니다/)).toBeInTheDocument();
  });

  it('돌아갈 주소는 https 만', () => {
    expect(safeRedirect('https://chatgpt.com/x')).toBe('https://chatgpt.com/x');
    expect(safeRedirect('javascript:alert(1)')).toBeNull();
    expect(safeRedirect('http://chatgpt.com/x')).toBeNull();
  });
});

describe('내 계정 ChatGPT 연결', () => {
  it('연결 목록을 보이고 끊는다', async () => {
    http.get.mockImplementation(async (url: string) =>
      url === '/api/kcos-ai/connections'
        ? {
            data: {
              success: true,
              data: [
                {
                  id: 'c1',
                  clientName: 'ChatGPT',
                  createdAt: '2026-12-06T00:00:00Z',
                  expiresAt: '2027-01-06T00:00:00Z',
                },
              ],
            },
          }
        : { data: { success: true, data: null } },
    );
    http.delete.mockResolvedValue({ data: { success: true } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAt('/account');
    fireEvent.click(await screen.findByRole('button', { name: 'ChatGPT 연결 끊기' }));
    await waitFor(() => expect(http.delete).toHaveBeenCalledWith('/api/kcos-ai/connections/c1'));
  });

  it('연결이 없거나 서버가 아직 없으면 안내 링크를 보인다', async () => {
    http.get.mockRejectedValue(notFound());
    renderAt('/account');
    expect(await screen.findByRole('link', { name: 'ChatGPT 로 쓰는 방법' })).toHaveAttribute(
      'href',
      '/guide#chatgpt',
    );
  });
});

describe('이용 안내 ChatGPT', () => {
  it('역할별 할 수 있는 일과 화장품 연결 주소를 보인다', async () => {
    auth.fetchCurrentUser.mockResolvedValue(null);
    renderAt('/guide');
    expect(await screen.findByRole('heading', { name: 'ChatGPT 로 쓰기' })).toBeInTheDocument();
    expect(screen.getByText('POP 문구 만들기')).toBeInTheDocument();
    expect(screen.getByText('https://api.cosmecare.co.kr/api/kcos-ai/mcp')).toBeInTheDocument();
  });
});
