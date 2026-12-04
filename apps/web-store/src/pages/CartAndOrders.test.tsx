import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';

vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  fetchCurrentUser: vi.fn().mockResolvedValue({
    id: 'u1',
    email: 'store@example.com',
    roles: [],
    memberships: [{ serviceKey: 'kcos-store', status: 'active', role: 'store_owner' }],
  }),
}));

const cart = vi.hoisted(() => ({
  getCartGroups: vi.fn(),
  updateCartQuantity: vi.fn(),
  removeCartItem: vi.fn(),
  confirmCheckout: vi.fn(),
  startPayment: vi.fn(),
  confirmPayment: vi.fn(),
}));
vi.mock('@/lib/cart', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/cart')>()),
  ...cart,
}));

const orders = vi.hoisted(() => ({
  listStoreOrders: vi.fn(),
  getStoreOrder: vi.fn(),
  cancelStoreOrder: vi.fn(),
}));
vi.mock('@/lib/orders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/orders')>()),
  ...orders,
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

const GROUP = {
  supplierId: 's1',
  supplierName: '뷰티랩',
  items: [
    {
      id: 'c1',
      supplierId: 's1',
      supplierProductOfferId: 'o1',
      productName: '수분 크림',
      quantity: 2,
      priceSnapshot: 12000,
    },
  ],
  itemCount: 1,
  totalQuantity: 2,
  displaySubtotal: 24000,
  shipping: {
    shippingFee: 3000,
    freeShippingApplied: false,
    freeShippingThreshold: 50000,
    remainingForFreeShipping: 26000,
    remoteAreaShippingFee: null,
    regionLabel: null,
    postalCodeRequired: false,
  },
  displayTotal: 27000,
};

beforeEach(() => vi.clearAllMocks());

describe('장바구니', () => {
  it('공급자별 합계 · 배송비를 보이고 수량을 바꾼다', async () => {
    cart.getCartGroups.mockResolvedValue([GROUP]);
    cart.updateCartQuantity.mockResolvedValue(undefined);
    renderAt('/cart');
    expect(await screen.findByText('수분 크림')).toBeInTheDocument();
    expect(screen.getByText('3,000원')).toBeInTheDocument();
    expect(screen.getByText('26,000원 더 담으면 무료 배송')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '수분 크림 하나 더' }));
    await vi.waitFor(() => expect(cart.updateCartQuantity).toHaveBeenCalledWith('c1', 3));
  });

  it('발주를 확정하면 만든 주문과 빠진 상품을 보이고 묶어서 결제한다', async () => {
    cart.getCartGroups.mockResolvedValueOnce([GROUP]).mockResolvedValue([]);
    cart.confirmCheckout.mockResolvedValue({
      paymentGroupId: 'pg_1',
      groupTotalAmount: 27000,
      createdOrders: [
        {
          orderId: 'ord-1',
          orderNumber: 'N-001',
          supplierId: 's1',
          totalAmount: 27000,
          itemCount: 1,
        },
      ],
      failedItems: [{ itemId: 'c9', productName: '단종 상품', reason: 'x', code: 'MISSING_OFFER' }],
    });
    cart.startPayment.mockResolvedValue(undefined);
    renderAt('/cart');
    fireEvent.change(await screen.findByLabelText('요청 사항(선택)'), {
      target: { value: ' 오전 배송 ' },
    });
    fireEvent.click(screen.getByRole('button', { name: '발주 확정' }));
    expect(await screen.findByText('발주를 만들었습니다')).toBeInTheDocument();
    expect(cart.confirmCheckout).toHaveBeenCalledWith('오전 배송');
    expect(screen.getByText(/단종 상품 — 더 이상 공급되지 않는 상품/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '결제하기' }));
    await vi.waitFor(() =>
      expect(cart.startPayment).toHaveBeenCalledWith(
        { paymentGroupId: 'pg_1' },
        'K-Cosmetics 발주 1건',
      ),
    );
  });
});

describe('결제 결과', () => {
  it('성공 주소로 돌아오면 결제를 확정한다', async () => {
    cart.confirmPayment.mockResolvedValue({ status: 'PAID', paidAmount: 27000 });
    renderAt(
      '/payment/success?paymentId=pay-1&paymentGroupId=pg_1&paymentKey=pk_1&orderId=pg_1&amount=27000',
    );
    expect(await screen.findByText('결제를 마쳤습니다')).toBeInTheDocument();
    expect(cart.confirmPayment).toHaveBeenCalledWith({
      paymentId: 'pay-1',
      paymentKey: 'pk_1',
      target: { paymentGroupId: 'pg_1' },
    });
  });

  it('결제 정보가 빠지면 확정하지 않는다', async () => {
    renderAt('/payment/success?paymentId=pay-1');
    expect(await screen.findByText(/결제 정보가 빠졌습니다/)).toBeInTheDocument();
    expect(cart.confirmPayment).not.toHaveBeenCalled();
  });
});

describe('주문 내역', () => {
  const row = {
    id: 'ord-1',
    orderNumber: 'N-001',
    status: 'pending_payment',
    paymentStatus: 'pending',
    totalAmount: 27000,
    itemCount: 1,
    createdAt: '2026-12-04T01:00:00Z',
    placedByMe: true,
  };

  it('결제 대기 주문은 다시 결제하거나 취소한다', async () => {
    orders.listStoreOrders.mockResolvedValue({
      items: [row, { ...row, id: 'ord-2', orderNumber: 'N-002', status: 'paid' }],
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
    });
    orders.cancelStoreOrder.mockResolvedValue(undefined);
    cart.startPayment.mockResolvedValue(undefined);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAt('/orders');
    expect(await screen.findByText('주문 N-001')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '결제하기' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '결제하기' }));
    await vi.waitFor(() =>
      expect(cart.startPayment).toHaveBeenCalledWith(
        { orderId: 'ord-1' },
        'K-Cosmetics 발주 N-001',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await vi.waitFor(() => expect(orders.cancelStoreOrder).toHaveBeenCalledWith('ord-1'));
  });

  it('상태로 거른다', async () => {
    orders.listStoreOrders.mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
    });
    renderAt('/orders');
    fireEvent.click(await screen.findByRole('button', { name: '결제 완료' }));
    await vi.waitFor(() =>
      expect(orders.listStoreOrders).toHaveBeenLastCalledWith({ page: 1, status: 'paid' }),
    );
  });
});
