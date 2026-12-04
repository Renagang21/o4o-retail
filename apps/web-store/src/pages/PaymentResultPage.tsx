import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { AuthCard, Notice, TextLink } from '@o4o-retail/web-shared/ui';
import { CART_ERROR_MESSAGES, confirmPayment, type PaymentTarget } from '@/lib/cart';
import { won } from '@/lib/format';

/** Toss 결제 창에서 돌아온 뒤 — 성공이면 서버에 결제를 확정한다. */
export function PaymentSuccessPage() {
  const [params] = useSearchParams();
  const paymentId = params.get('paymentId');
  const paymentKey = params.get('paymentKey');
  const groupId = params.get('paymentGroupId');
  const orderId = params.get('targetOrderId');
  const target: PaymentTarget | null = groupId
    ? { paymentGroupId: groupId }
    : orderId
      ? { orderId }
      : null;
  const ready = Boolean(paymentId && paymentKey && target);

  const confirm = useQuery({
    queryKey: ['store', 'payment-confirm', paymentId, paymentKey],
    queryFn: () =>
      confirmPayment({ paymentId: paymentId!, paymentKey: paymentKey!, target: target! }),
    enabled: ready,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  if (!ready) {
    return (
      <AuthCard title="결제 확인">
        <Notice tone="error">
          결제 정보가 빠졌습니다. 주문 내역에서 결제 상태를 확인해 주세요.
        </Notice>
        <p className="mt-4 text-sm">
          <TextLink to="/orders">주문 내역</TextLink>
        </p>
      </AuthCard>
    );
  }
  if (confirm.isPending) {
    return (
      <AuthCard title="결제 확인">
        <p className="text-sm text-gray-700">결제를 확정하고 있습니다…</p>
      </AuthCard>
    );
  }
  if (confirm.isError) {
    return (
      <AuthCard title="결제 확인">
        <Notice tone="error">{authErrorOf(confirm.error, CART_ERROR_MESSAGES).message}</Notice>
        <p className="mt-4 text-sm">
          <TextLink to="/orders">주문 내역</TextLink>
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="결제를 마쳤습니다">
      <div className="space-y-3 text-sm text-gray-800">
        <p>
          {won(confirm.data.paidAmount)} 결제했습니다. 공급자가 주문을 확인하고 상품을 보냅니다.
        </p>
        <p>
          <TextLink to="/orders">주문 내역 보기</TextLink>
        </p>
      </div>
    </AuthCard>
  );
}

export function PaymentFailPage() {
  const [params] = useSearchParams();
  const message = params.get('message');
  const cancelled = params.get('code') === 'PAY_PROCESS_CANCELED';
  return (
    <AuthCard title={cancelled ? '결제를 취소했습니다' : '결제하지 못했습니다'}>
      <div className="space-y-3 text-sm text-gray-800">
        {!cancelled && message && <Notice tone="error">{message}</Notice>}
        <p>
          발주는 그대로 남아 있습니다. <TextLink to="/orders">주문 내역</TextLink>에서 다시 결제할
          수 있습니다.
        </p>
      </div>
    </AuthCard>
  );
}
