/**
 * 토스페이먼츠 자동결제(빌링) API 클라이언트.
 * 근거: docs.tosspayments.com/guides/v2/billing/integration (2026-12 확인)
 * - POST /v1/billing/authorizations/issue  {authKey, customerKey} → billingKey
 * - POST /v1/billing/{billingKey}          {customerKey, amount, orderId, orderName} → Payment
 * - GET  /v1/payments/{paymentKey}         웹훅 본문을 믿지 않고 다시 조회해 확인
 * - GET  /v1/payments/orders/{orderId}     응답을 못 받은 결제를 주문번호로 다시 조회
 * - POST /v1/payments/{paymentKey}/cancel  {cancelReason, cancelAmount?} 전액·부분 취소(환불)
 * 인증: Basic base64("{secretKey}:"), 재시도에는 Idempotency-Key 헤더.
 */

export interface TossCard {
  issuerCode?: string;
  number?: string;
  cardType?: string;
}

export interface TossPayment {
  paymentKey: string;
  orderId: string;
  status: string; // READY, IN_PROGRESS, DONE, CANCELED, PARTIAL_CANCELED, ABORTED, EXPIRED ...
  totalAmount: number;
  /** 취소하고 남은 금액(부분 취소 뒤) */
  balanceAmount?: number;
  approvedAt: string | null;
  /** 카드 매출전표(영수증) 주소 */
  receipt?: { url?: string | null } | null;
}

export class TossError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface TossClient {
  issueBillingKey(input: { authKey: string; customerKey: string }): Promise<{ billingKey: string; card: TossCard | null; cardCompany: string | null }>;
  chargeBillingKey(input: {
    billingKey: string;
    customerKey: string;
    amount: number;
    orderId: string;
    orderName: string;
    idempotencyKey: string;
  }): Promise<TossPayment>;
  getPayment(paymentKey: string): Promise<TossPayment>;
  /** 주문번호로 조회. 결제가 없으면 TossError(404) */
  getPaymentByOrderId?(orderId: string): Promise<TossPayment>;
  /** 전액(cancelAmount 없음) 또는 부분 취소 */
  cancelPayment?(input: { paymentKey: string; cancelReason: string; cancelAmount?: number; idempotencyKey: string }): Promise<TossPayment>;
}

export function createTossClient(secretKey: string, baseUrl = 'https://api.tosspayments.com'): TossClient {
  const auth = `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`;

  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: auth,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new TossError(res.status, String(data.code ?? 'TOSS_ERROR'), String(data.message ?? `토스 응답 ${res.status}`));
    }
    return data as T;
  }

  return {
    async issueBillingKey({ authKey, customerKey }) {
      const r = await call<{ billingKey: string; card?: TossCard; cardCompany?: string }>(
        'POST',
        '/v1/billing/authorizations/issue',
        { authKey, customerKey },
      );
      return { billingKey: r.billingKey, card: r.card ?? null, cardCompany: r.cardCompany ?? null };
    },
    chargeBillingKey({ billingKey, idempotencyKey, ...body }) {
      return call<TossPayment>('POST', `/v1/billing/${encodeURIComponent(billingKey)}`, body, idempotencyKey);
    },
    getPayment(paymentKey) {
      return call<TossPayment>('GET', `/v1/payments/${encodeURIComponent(paymentKey)}`);
    },
    getPaymentByOrderId(orderId) {
      return call<TossPayment>('GET', `/v1/payments/orders/${encodeURIComponent(orderId)}`);
    },
    cancelPayment({ paymentKey, idempotencyKey, ...body }) {
      return call<TossPayment>('POST', `/v1/payments/${encodeURIComponent(paymentKey)}/cancel`, body, idempotencyKey);
    },
  };
}
