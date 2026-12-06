import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';
import { canManageOperators } from '@/lib/staff';

const session = vi.hoisted(() => ({ fetchCurrentUser: vi.fn() }));
vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  ...session,
}));
const staff = vi.hoisted(() => ({
  getStaff: vi.fn(),
  inviteOperator: vi.fn(),
  removeOperator: vi.fn(),
  manageInvitation: vi.fn(),
}));
vi.mock('@/lib/staff', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/staff')>()),
  ...staff,
}));
const prop = vi.hoisted(() => ({
  listProposals: vi.fn(),
  approveProposal: vi.fn(),
  rejectProposal: vi.fn(),
}));
vi.mock('@/lib/proposals', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/proposals')>()),
  ...prop,
}));

const membership = [{ serviceKey: 'kcos-store', status: 'active', role: 'operator' }];
const ADMIN = {
  id: 'admin-1',
  email: 'admin@example.com',
  roles: ['kcos-store:admin'],
  memberships: membership,
};
const OPERATOR = {
  id: 'op-1',
  email: 'op@example.com',
  roles: ['kcos-store:operator'],
  memberships: membership,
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

const PROPOSAL = {
  id: 'pr1',
  productMasterId: 'm1',
  productName: '수분 토너',
  supplierId: 's1',
  supplierName: '뷰티랩',
  payload: { skinTypes: ['dry', 'sensitive'], functionalTypes: ['whitening'], shelfLifeMonths: 24 },
  status: 'pending',
  reviewNote: null,
  reviewedAt: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  revision: '1733011200000000',
};

beforeEach(() => {
  vi.clearAllMocks();
  session.fetchCurrentUser.mockResolvedValue(ADMIN);
  staff.getStaff.mockResolvedValue({
    operators: [
      {
        userId: 'op-1',
        name: '운영 담당',
        email: 'op@example.com',
        membershipStatus: 'active',
        assignedAt: '2026-12-01T00:00:00Z',
        effective: true,
      },
    ],
    invitations: [
      {
        id: 'inv-1',
        invited_email: 'wait@example.com',
        role: 'kcos-store:operator',
        status: 'pending',
        expires_at: '2026-12-10T00:00:00Z',
      },
    ],
    candidates: [],
    truncated: false,
  });
  prop.listProposals.mockResolvedValue({
    items: [PROPOSAL],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
  });
});

describe('운영자 관리', () => {
  it('Admin · 플랫폼 관리자만 메뉴를 쓴다', () => {
    expect(canManageOperators(ADMIN as never)).toBe(true);
    expect(canManageOperators(OPERATOR as never)).toBe(false);
    expect(
      canManageOperators({
        id: 'p',
        email: 'p@example.com',
        roles: ['platform:super_admin'],
      } as never),
    ).toBe(true);
  });

  it('운영자에게는 메뉴 · 화면을 열지 않는다', async () => {
    session.fetchCurrentUser.mockResolvedValue(OPERATOR);
    renderAt('/staff');
    expect(
      await screen.findByText('화장품 Admin 만 운영자를 관리할 수 있습니다.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '운영자 관리' })).toBeNull();
    expect(staff.getStaff).not.toHaveBeenCalled();
  });

  it('회원을 찾아 초대하고, 대기 초대를 다시 보내고, 운영자를 해제한다', async () => {
    staff.getStaff.mockImplementation(async (q: string) => ({
      operators: [
        {
          userId: 'op-1',
          name: '운영 담당',
          email: 'op@example.com',
          membershipStatus: 'active',
          assignedAt: null,
          effective: true,
        },
        {
          userId: 'admin-1',
          name: '나',
          email: 'admin@example.com',
          membershipStatus: 'active',
          assignedAt: null,
          effective: true,
        },
      ],
      invitations: [
        {
          id: 'inv-1',
          invited_email: 'wait@example.com',
          role: 'kcos-store:operator',
          status: 'pending',
          expires_at: '2026-12-10T00:00:00Z',
        },
      ],
      candidates: q
        ? [
            { userId: 'u-2', name: '새 담당', email: 'new@example.com' },
            { userId: 'op-1', name: '운영 담당', email: 'op@example.com' },
          ]
        : [],
      truncated: false,
    }));
    staff.inviteOperator.mockResolvedValue(undefined);
    staff.manageInvitation.mockResolvedValue(undefined);
    staff.removeOperator.mockResolvedValue(undefined);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAt('/staff');

    expect(await screen.findByRole('link', { name: '운영자 관리' })).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('회원 검색'), { target: { value: ' 담당 ' } });
    fireEvent.click(screen.getByRole('button', { name: '검색' }));
    await waitFor(() => expect(staff.getStaff).toHaveBeenLastCalledWith('담당'));
    // 이미 운영자인 사람은 후보에서 뺀다
    expect(screen.queryByRole('button', { name: '운영 담당 · op@example.com 초대' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: '새 담당 · new@example.com 초대' }));
    await waitFor(() => expect(staff.inviteOperator).toHaveBeenCalledWith('u-2'));
    expect(await screen.findByText(/초대를 보냈습니다/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'wait@example.com 초대 다시 보내기' }));
    await waitFor(() => expect(staff.manageInvitation).toHaveBeenCalledWith('inv-1', 'resend'));

    // 나는 해제할 수 없다
    expect(screen.queryByRole('button', { name: '나 · admin@example.com 운영자 해제' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '운영 담당 · op@example.com 운영자 해제' }));
    await waitFor(() => expect(staff.removeOperator).toHaveBeenCalledWith('op-1'));
  });
});

describe('상품 정보 제안', () => {
  it('제안 내용을 보이고 검토한 판(revision)으로 적용한다', async () => {
    session.fetchCurrentUser.mockResolvedValue(OPERATOR);
    prop.approveProposal.mockResolvedValue(undefined);
    renderAt('/proposals');
    expect(await screen.findByText('건성 · 민감성')).toBeInTheDocument();
    expect(screen.getByText('미백')).toBeInTheDocument();
    expect(screen.getByText('24개월')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '수분 토너 제안 적용' }));
    await waitFor(() =>
      expect(prop.approveProposal).toHaveBeenCalledWith('pr1', '1733011200000000', ''),
    );
  });

  it('반려는 사유가 있어야 보낸다', async () => {
    prop.rejectProposal.mockResolvedValue(undefined);
    renderAt('/proposals');
    fireEvent.click(await screen.findByRole('button', { name: '수분 토너 제안 반려' }));
    fireEvent.click(screen.getByRole('button', { name: '반려 확정' }));
    expect(await screen.findByText('반려 사유를 입력해 주세요.')).toBeInTheDocument();
    expect(prop.rejectProposal).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('반려 사유'), {
      target: { value: ' 전성분 출처 필요 ' },
    });
    fireEvent.click(screen.getByRole('button', { name: '반려 확정' }));
    await waitFor(() =>
      expect(prop.rejectProposal).toHaveBeenCalledWith('pr1', '전성분 출처 필요'),
    );
  });

  it('상태를 바꿔 처리한 제안을 본다', async () => {
    renderAt('/proposals');
    await screen.findByText('수분 토너');
    fireEvent.click(screen.getByRole('button', { name: '적용' }));
    await waitFor(() =>
      expect(prop.listProposals).toHaveBeenLastCalledWith({ status: 'approved', page: 1 }),
    );
  });
});
