import { describe, expect, it } from 'vitest';
import { orderStatusText } from './orders';

describe('주문 상태 표시', () => {
  it('결제 완료 뒤에는 공급자 처리 단계를 보인다', () => {
    expect(orderStatusText({ status: 'paid', fulfillmentStatus: 'shipped' })).toBe('배송 중');
    expect(orderStatusText({ status: 'paid', fulfillmentStatus: 'delivered' })).toBe('배송 완료');
    expect(orderStatusText({ status: 'paid', fulfillmentStatus: 'paid' })).toBe('결제 완료');
    expect(orderStatusText({ status: 'paid' })).toBe('결제 완료');
  });

  it('취소 · 환불 · 결제 전은 처리 단계보다 주문 상태가 먼저', () => {
    expect(orderStatusText({ status: 'refunded', fulfillmentStatus: 'shipped' })).toBe('환불');
    expect(orderStatusText({ status: 'pending_payment', fulfillmentStatus: null })).toBe(
      '결제 대기',
    );
    expect(orderStatusText({ status: 'mystery' })).toBe('mystery');
  });
});
