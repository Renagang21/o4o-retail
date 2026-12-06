import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';
import { emptyForm, formProblems } from '@/lib/siteSettings';

const session = vi.hoisted(() => ({ fetchCurrentUser: vi.fn() }));
vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  ...session,
}));
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock('@o4o-retail/web-shared/api', () => ({ api }));

const membership = [{ serviceKey: 'kcos-store', status: 'active', role: 'admin' }];
const ADMIN = {
  id: 'a1',
  email: 'admin@example.com',
  roles: ['kcos-store:admin'],
  memberships: membership,
};
const OPERATOR = { ...ADMIN, roles: ['kcos-store:operator'] };
const URL = '/api/v1/admin/services/kcos-store/legal-profile';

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
  session.fetchCurrentUser.mockResolvedValue(ADMIN);
  api.get.mockImplementation(async (url: string) =>
    url === URL
      ? { data: { success: true, data: { companyName: '예시 상호', customerServicePhone: null } } }
      : { data: { success: true, data: [] } },
  );
  api.put.mockImplementation(async (_url: string, body: object) => ({
    data: { success: true, data: body },
  }));
});

describe('사이트 정보', () => {
  it('화장품 Admin 은 불러온 값을 고쳐 화장품 서비스 몫으로 저장한다', async () => {
    renderAt('/site-settings');
    const name = await screen.findByLabelText('상호');
    expect(name).toHaveValue('예시 상호');
    fireEvent.change(screen.getAllByLabelText('전화')[0], { target: { value: '02-000-0000' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const [url, body] = api.put.mock.calls[0];
    expect(url).toBe(URL);
    expect(body).toMatchObject({
      companyName: '예시 상호',
      customerServicePhone: '02-000-0000',
      representativeName: '',
      isActive: true,
    });
    expect(await screen.findByText(/저장했습니다/)).toBeInTheDocument();
  });

  it('꼴이 틀린 메일이면 저장하지 않는다', async () => {
    renderAt('/site-settings');
    await screen.findByLabelText('상호');
    fireEvent.change(screen.getAllByLabelText('메일')[0], { target: { value: 'not-mail' } });
    expect(screen.getByText('메일 주소 꼴을 확인해 주세요.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
  });

  it('운영자는 보기만 한다', async () => {
    session.fetchCurrentUser.mockResolvedValue(OPERATOR);
    renderAt('/site-settings');
    expect(await screen.findByLabelText('상호')).toBeDisabled();
    expect(screen.queryByRole('button', { name: '저장' })).not.toBeInTheDocument();
  });

  it('formProblems — https 아닌 확인 링크 · 전화 꼴', () => {
    const form = {
      ...emptyForm(),
      businessInfoVerificationUrl: 'http://x',
      customerServicePhone: 'abc',
    };
    expect(formProblems(form)).toEqual([
      '전화번호는 숫자 · - · ( ) · + 만 씁니다.',
      '사업자 정보 확인 링크는 https 주소여야 합니다.',
    ]);
  });
});
