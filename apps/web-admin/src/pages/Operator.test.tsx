import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';
import { operatorAccessOf } from '@/lib/operator';

const session = vi.hoisted(() => ({ fetchCurrentUser: vi.fn() }));
vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  ...session,
}));

const op = vi.hoisted(() => ({
  listStoreApplications: vi.fn(),
  getStoreApplication: vi.fn(),
  fetchApplicationDocument: vi.fn(),
  approveStoreApplication: vi.fn(),
  rejectStoreApplication: vi.fn(),
  listOfferApprovals: vi.fn(),
  getOfferApprovalStats: vi.fn(),
  decideOfferApproval: vi.fn(),
  listOperatorOrders: vi.fn(),
}));
vi.mock('@/lib/operator', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/operator')>()),
  ...op,
}));

const OPERATOR = {
  id: 'u1',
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

const APPLICATION = {
  id: 'a1',
  status: 'pending',
  fields: {
    businessName: '꽃잎 화장품',
    businessNumber: '1234567890',
    businessRegistrationDocumentId: 'doc-1',
  },
  organizationId: null,
  reviewReason: null,
  reviewedAt: null,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
};

const OFFER = {
  id: 'p1',
  offerId: 'o1',
  approvalStatus: 'pending',
  reason: null,
  decidedAt: null,
  createdAt: '2026-11-01T00:00:00Z',
  productName: '수분 크림',
  supplierName: '뷰티랩',
  brandName: '라벨',
  regulatoryType: null,
  offerApprovalStatus: 'APPROVED',
  priceGeneral: 12000,
  imageUrl: null,
  completenessScore: 80,
  priority: null,
};

const EMPTY_ORDERS = {
  items: [],
  stats: { total: 3, paid: 2, pending: 1, cancelled: 0, totalAmount: 54000 },
  pagination: { page: 1, limit: 1, total: 3, totalPages: 3 },
};

beforeEach(() => {
  vi.clearAllMocks();
  session.fetchCurrentUser.mockResolvedValue(OPERATOR);
  op.listStoreApplications.mockResolvedValue({ items: [APPLICATION], total: 1 });
  op.getStoreApplication.mockResolvedValue(APPLICATION);
  op.listOfferApprovals.mockResolvedValue({
    items: [OFFER],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
  });
  op.getOfferApprovalStats.mockResolvedValue({
    pending: 4,
    approved: 0,
    rejected: 0,
    total: 4,
    todayPending: 1,
  });
  op.listOperatorOrders.mockResolvedValue(EMPTY_ORDERS);
});

describe('운영자 권한', () => {
  it('역할 · 멤버십으로 판정한다', () => {
    expect(operatorAccessOf(null)).toBe('no-role');
    expect(operatorAccessOf({ ...OPERATOR, roles: [] } as never)).toBe('no-role');
    expect(operatorAccessOf({ ...OPERATOR, memberships: [] } as never)).toBe('no-membership');
    expect(operatorAccessOf(OPERATOR as never)).toBe('ok');
    expect(
      operatorAccessOf({ ...OPERATOR, roles: ['platform:super_admin'], memberships: [] } as never),
    ).toBe('ok');
  });

  it('역할이 없으면 화면 대신 안내를 보인다', async () => {
    session.fetchCurrentUser.mockResolvedValue({ ...OPERATOR, roles: [] });
    renderAt('/');
    expect(await screen.findByText(/화장품 운영자 권한이 없습니다/)).toBeInTheDocument();
    expect(op.listStoreApplications).not.toHaveBeenCalled();
  });

  it('멤버십이 활성이 아니면 다시 로그인을 안내한다', async () => {
    session.fetchCurrentUser.mockResolvedValue({ ...OPERATOR, memberships: [] });
    renderAt('/');
    expect(await screen.findByText(/다시 로그인해 주세요/)).toBeInTheDocument();
  });
});

describe('현황', () => {
  it('처리할 일과 주문 합계를 보인다', async () => {
    renderAt('/');
    expect(
      await screen.findByRole('link', { name: '매장 가입 검토 대기 1건' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: '공급 상품 승인 대기 4건' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: '전체 주문 3건' })).toBeInTheDocument();
  });
});

describe('매장 가입 심사', () => {
  it('목록에서 상세로 간다', async () => {
    renderAt('/store-applications');
    expect(await screen.findByRole('link', { name: /꽃잎 화장품/ })).toHaveAttribute(
      'href',
      '/store-applications/a1',
    );
    expect(op.listStoreApplications).toHaveBeenCalledWith({ status: 'pending', page: 1 });
  });

  it('승인한다', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    op.approveStoreApplication.mockResolvedValue(undefined);
    renderAt('/store-applications/a1');
    fireEvent.click(await screen.findByRole('button', { name: '승인' }));
    await waitFor(() => expect(op.approveStoreApplication).toHaveBeenCalledWith('a1'));
  });

  it('반려 사유가 없으면 보내지 않는다', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    op.rejectStoreApplication.mockResolvedValue(undefined);
    renderAt('/store-applications/a1');
    fireEvent.click(await screen.findByRole('button', { name: '반려' }));
    expect(await screen.findByText('반려 사유를 입력해 주세요.')).toBeInTheDocument();
    expect(op.rejectStoreApplication).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('반려 사유'), { target: { value: '서류 불명확' } });
    fireEvent.click(screen.getByRole('button', { name: '반려' }));
    await waitFor(() =>
      expect(op.rejectStoreApplication).toHaveBeenCalledWith('a1', '서류 불명확'),
    );
  });
});

describe('공급 상품 승인', () => {
  it('승인한다', async () => {
    op.decideOfferApproval.mockResolvedValue(undefined);
    renderAt('/offer-approvals');
    fireEvent.click(await screen.findByRole('button', { name: '수분 크림 승인' }));
    await waitFor(() => expect(op.decideOfferApproval).toHaveBeenCalledWith('p1', 'approve', ''));
  });

  it('사유를 붙여 반려한다', async () => {
    op.decideOfferApproval.mockResolvedValue(undefined);
    renderAt('/offer-approvals');
    fireEvent.click(await screen.findByRole('button', { name: '수분 크림 반려' }));
    fireEvent.change(screen.getByLabelText('반려 사유(선택)'), {
      target: { value: ' 정보 부족 ' },
    });
    fireEvent.click(screen.getByRole('button', { name: '반려 확정' }));
    await waitFor(() =>
      expect(op.decideOfferApproval).toHaveBeenCalledWith('p1', 'reject', '정보 부족'),
    );
  });
});

describe('주문 현황', () => {
  it('주문 번호로 찾는다', async () => {
    op.listOperatorOrders.mockResolvedValue({
      ...EMPTY_ORDERS,
      items: [
        {
          id: 'r1',
          orderNumber: 'ORD-1',
          status: 'paid',
          paymentStatus: 'paid',
          totalAmount: 27000,
          itemCount: 1,
          storeName: '꽃잎 화장품',
          createdAt: '2026-11-02T00:00:00Z',
        },
      ],
    });
    renderAt('/orders');
    expect(await screen.findByText('ORD-1')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('주문 번호 검색'), { target: { value: 'ORD-1' } });
    fireEvent.click(screen.getByRole('button', { name: '검색' }));
    await waitFor(() =>
      expect(op.listOperatorOrders).toHaveBeenLastCalledWith({
        page: 1,
        status: '',
        search: 'ORD-1',
      }),
    );
  });
});
