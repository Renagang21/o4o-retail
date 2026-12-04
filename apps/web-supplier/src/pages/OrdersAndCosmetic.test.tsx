import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';

vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  fetchCurrentUser: vi.fn().mockResolvedValue({ id: 'u1', email: 'a@b.co', roles: [] }),
}));
vi.mock('@/lib/supplier', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supplier')>()),
  fetchSupplierState: vi.fn().mockResolvedValue({
    kind: 'supplier',
    profile: { id: 'sup-1', name: '뷰티랩', slug: 'beauty-lab', status: 'ACTIVE' },
  }),
}));

const orders = vi.hoisted(() => ({
  listKcosOrders: vi.fn(),
  getOrder: vi.fn(),
  getShipment: vi.fn(),
  registerShipment: vi.fn(),
  updateOrderStatus: vi.fn(),
}));
vi.mock('@/lib/orders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/orders')>()),
  ...orders,
}));

const cosmetic = vi.hoisted(() => ({
  getCosmeticInfo: vi.fn(),
  proposeCosmeticInfo: vi.fn(),
  withdrawCosmeticProposal: vi.fn(),
}));
vi.mock('@/lib/cosmetic', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/cosmetic')>()),
  ...cosmetic,
}));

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

const ORDER = {
  id: '11111111-1111-4111-8111-111111111111',
  order_number: 'N-001',
  status: 'preparing',
  total_amount: 20000,
  shipping_fee: 0,
  final_amount: 20000,
  shipping: { recipient_name: '김매장', phone: '010', postal_code: '04524', address: '서울' },
  orderer_name: '김매장',
  orderer_phone: '010',
  note: null,
  created_at: '2026-12-04T01:00:00.000Z',
  items: [
    {
      id: 'i1',
      product_name: '수분 크림',
      quantity: 2,
      unit_price: 10000,
      total_price: 20000,
      supplier_id: 'sup-1',
    },
    {
      id: 'i2',
      product_name: '남의 상품',
      quantity: 1,
      unit_price: 5000,
      total_price: 5000,
      supplier_id: 'sup-2',
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  orders.getShipment.mockResolvedValue(null);
});

describe('주문', () => {
  it('화장품 매장 주문 목록', async () => {
    orders.listKcosOrders.mockResolvedValue({
      items: [
        {
          id: ORDER.id,
          order_number: 'N-001',
          status: 'paid',
          final_amount: 20000,
          created_at: ORDER.created_at,
          service_key: 'kcos-store',
          buyer_organization_name: '강남 뷰티',
          test_payment: false,
          item_count: 1,
        },
      ],
      meta: { page: 1, total: 1, totalPages: 1 },
    });
    renderAt('/orders');
    expect(await screen.findByText('강남 뷰티 · N-001')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /결제 완료/ })).toBeInTheDocument();
  });

  it('상세는 내 상품만 보이고, 준비 중이면 송장을 등록한다', async () => {
    orders.getOrder.mockResolvedValue(ORDER);
    orders.registerShipment.mockResolvedValue(undefined);
    renderAt(`/orders/${ORDER.id}`);
    expect(await screen.findByText(/수분 크림/)).toBeInTheDocument();
    expect(screen.queryByText(/남의 상품/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('송장 번호'), { target: { value: ' 1234 ' } });
    fireEvent.click(screen.getByRole('button', { name: '송장 등록 · 발송' }));
    await vi.waitFor(() => expect(orders.registerShipment).toHaveBeenCalled());
    expect(orders.registerShipment.mock.calls[0]).toEqual([
      ORDER.id,
      { carrier_code: 'cj', carrier_name: 'CJ대한통운', tracking_number: '1234' },
    ]);
  });

  it('결제 완료면 상품 준비를 시작한다', async () => {
    orders.getOrder.mockResolvedValue({ ...ORDER, status: 'paid' });
    orders.updateOrderStatus.mockResolvedValue(undefined);
    renderAt(`/orders/${ORDER.id}`);
    fireEvent.click(await screen.findByRole('button', { name: '상품 준비 시작' }));
    await vi.waitFor(() =>
      expect(orders.updateOrderStatus).toHaveBeenCalledWith(ORDER.id, 'preparing'),
    );
  });
});

describe('화장품 상품 정보 제안', () => {
  it('지금 적용된 정보로 채우고, 고쳐서 제안한다', async () => {
    cosmetic.getCosmeticInfo.mockResolvedValue({
      extension: {
        fullIngredients: '정제수',
        skinTypes: ['dry'],
        functionalTypes: [],
        shelfLifeMonths: 30,
      },
      proposals: [],
    });
    cosmetic.proposeCosmeticInfo.mockResolvedValue({ id: 'p1', status: 'pending' });
    renderAt('/products/cosmetic/master-1?name=%EC%88%98%EB%B6%84');
    const ingredients = await screen.findByLabelText('전성분');
    expect(ingredients).toHaveValue('정제수');
    fireEvent.click(screen.getByLabelText('민감성'));
    fireEvent.change(screen.getByLabelText('개봉 후 사용기간(개월)'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: '제안 보내기' }));
    await vi.waitFor(() => expect(cosmetic.proposeCosmeticInfo).toHaveBeenCalled());
    expect(cosmetic.proposeCosmeticInfo.mock.calls[0]).toEqual([
      'master-1',
      {
        fullIngredients: '정제수',
        skinTypes: ['dry', 'sensitive'],
        functionalTypes: [],
        shelfLifeMonths: 30,
        periodAfterOpeningMonths: 12,
        usageInstructions: null,
        cautions: null,
      },
    ]);
  });

  it('개월 수가 범위를 벗어나면 보내지 않는다', async () => {
    cosmetic.getCosmeticInfo.mockResolvedValue({ extension: null, proposals: [] });
    renderAt('/products/cosmetic/master-1');
    fireEvent.change(await screen.findByLabelText('사용기한(제조 후 개월)'), {
      target: { value: '200' },
    });
    fireEvent.click(screen.getByRole('button', { name: '제안 보내기' }));
    expect(
      await screen.findByText('1~120 사이 개월 수를 숫자로 입력해 주세요.'),
    ).toBeInTheDocument();
    expect(cosmetic.proposeCosmeticInfo).not.toHaveBeenCalled();
  });

  it('검토 대기 제안이 있으면 그 내용을 보이고 철회할 수 있다', async () => {
    cosmetic.getCosmeticInfo.mockResolvedValue({
      extension: null,
      proposals: [
        {
          id: 'p9',
          status: 'pending',
          payload: { fullIngredients: '제안한 전성분' },
          reviewNote: null,
          reviewedAt: null,
          createdAt: '2026-12-04T00:00:00Z',
          updatedAt: '2026-12-04T00:00:00Z',
        },
      ],
    });
    cosmetic.withdrawCosmeticProposal.mockResolvedValue(undefined);
    renderAt('/products/cosmetic/master-1');
    expect(await screen.findByLabelText('전성분')).toHaveValue('제안한 전성분');
    fireEvent.click(screen.getByRole('button', { name: '제안 철회' }));
    await vi.waitFor(() => expect(cosmetic.withdrawCosmeticProposal).toHaveBeenCalled());
    expect(cosmetic.withdrawCosmeticProposal.mock.calls[0][0]).toBe('p9');
  });
});
