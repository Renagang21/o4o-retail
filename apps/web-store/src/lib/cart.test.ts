import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addToCart, startPayment } from './cart';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@o4o-retail/web-shared/api', () => ({ api }));

const ITEM = {
  offerId: 'o1',
  supplierId: 's1',
  supplierName: '뷰티랩',
  productName: '수분 크림',
  unitPrice: 12000,
  hasServicePrice: false,
  trackInventory: false,
  availableQuantity: null,
  approvedAt: null,
};

beforeEach(() => vi.clearAllMocks());

describe('담기', () => {
  it('처음 담는 상품은 B2B 공급 상품으로 새로 담는다', async () => {
    api.get.mockResolvedValue({ data: { data: { items: [] } } });
    await addToCart(ITEM);
    expect(api.post).toHaveBeenCalledWith('/api/v1/store/cart/kcos-store/items', {
      sourceType: 'b2b',
      supplierProductOfferId: 'o1',
      supplierId: 's1',
      productName: '수분 크림',
      quantity: 1,
      priceSnapshot: 12000,
      pricingSource: 'regular',
    });
  });

  it('이미 담긴 상품이면 수량만 늘린다(최대 1000)', async () => {
    api.get.mockResolvedValue({
      data: { data: { items: [{ id: 'c1', supplierProductOfferId: 'o1', quantity: 1000 }] } },
    });
    await addToCart(ITEM);
    expect(api.post).not.toHaveBeenCalled();
    expect(api.patch).toHaveBeenCalledWith('/api/v1/store/cart/kcos-store/items/c1', {
      quantity: 1000,
    });
  });
});

describe('결제 시작', () => {
  it('묶음 결제는 paymentGroupId 로 Toss 결제 창을 연다', async () => {
    const requestPayment = vi.fn().mockResolvedValue(undefined);
    const tossPayments = vi.fn().mockReturnValue({ requestPayment });
    (window as unknown as { TossPayments: unknown }).TossPayments = tossPayments;
    api.post.mockResolvedValue({
      data: {
        data: { paymentId: 'pay-1', amount: 25000, clientKey: 'test_ck', isTestMode: true },
      },
    });
    await startPayment({ paymentGroupId: 'pg_1' }, 'K-Cosmetics 발주 2건');

    const origin = window.location.origin;
    expect(api.post).toHaveBeenCalledWith('/api/v1/kcos-store/b2b/payments/prepare', {
      paymentGroupId: 'pg_1',
      successUrl: `${origin}/payment/success`,
      failUrl: `${origin}/payment/fail`,
    });
    expect(tossPayments).toHaveBeenCalledWith('test_ck');
    expect(requestPayment).toHaveBeenCalledWith('카드', {
      amount: 25000,
      orderId: 'pg_1',
      orderName: 'K-Cosmetics 발주 2건',
      successUrl: `${origin}/payment/success?paymentId=pay-1&paymentGroupId=pg_1`,
      failUrl: `${origin}/payment/fail`,
    });
  });

  it('한 건 결제는 주문 번호를 Toss 주문 번호로 쓴다', async () => {
    const requestPayment = vi.fn().mockResolvedValue(undefined);
    (window as unknown as { TossPayments: unknown }).TossPayments = () => ({ requestPayment });
    api.post.mockResolvedValue({
      data: {
        data: {
          paymentId: 'pay-2',
          amount: 12000,
          clientKey: 'test_ck',
          orderId: 'ord-1',
          orderNumber: 'N-001',
        },
      },
    });
    await startPayment({ orderId: 'ord-1' }, 'K-Cosmetics 발주 N-001');
    expect(requestPayment.mock.calls[0][1]).toMatchObject({
      orderId: 'N-001',
      successUrl: `${window.location.origin}/payment/success?paymentId=pay-2&targetOrderId=ord-1`,
    });
  });
});
