import { FULL_REFUND_DAYS, PRICE_CONSENT_WINDOW_DAYS, RENEWAL_NOTICE_DAYS } from '@o4o-retail/shared';
import { and, desc, eq, gt, gte, inArray, lte, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { audit } from '../audit.js';
import type { Db } from '../db/client.js';
import { paymentRefunds, payments, subscriptionPriceConsents, subscriptionPrices, subscriptions, subsidyRecords } from '../db/schema/index.js';
import { AppError, badRequest, conflict, notFound } from '../http/errors.js';
import { notify } from '../notify.js';
import type { SecretBox } from './crypto.js';
import { TossError, type TossClient, type TossPayment } from './toss.js';
import { kstDate } from '../time.js';

export interface BillingDeps {
  db: Db;
  toss: TossClient | null;
  box: SecretBox | null;
  now?: () => Date;
}

type Subscription = typeof subscriptions.$inferSelect;
type Payment = typeof payments.$inferSelect;

/** 갱신 결제 실패를 몇 번까지 다시 시도할지. 넘으면 이용기간 종료(expired). 계약 종료·자료 파기와는 다르다. */
/** 자동결제가 실패하면 7일 동안 매일 다시 시도하고 안내한다. 그래도 안 되면 구독이 만료된다(대표자 결정 2026-12-09) */
export const RETRY_DAYS = 7;
const ORDER_NAME = 'O4O Retail 기본 이용료';

export const notConfigured = () =>
  new AppError(503, 'BILLING_NOT_CONFIGURED', '결제 설정이 아직 준비되지 않았습니다.', '운영자에게 문의하세요.');

/** 한 달 뒤 같은 날. 말일은 다음 달 말일로 맞춘다 (1/31 → 2/28). */
export function addMonth(d: Date): Date {
  const r = new Date(d);
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + 1);
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return r;
}

/** 기간·시도마다 다른 토스 orderId (6~64자, 영문·숫자·-·_) */
export function orderIdFor(subscriptionId: string, periodStart: Date, attempt = 1) {
  const stamp = periodStart.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  return `rt_${subscriptionId.replace(/-/g, '').slice(0, 24)}_${stamp}_${attempt}`;
}

/** 영수증 주소는 토스 https 주소만 받는다(응답이 바뀌어도 엉뚱한 링크를 보이지 않게) */
export function safeReceipt(res: TossPayment): string | null {
  const url = res.receipt?.url;
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'tosspayments.com' || u.hostname.endsWith('.tosspayments.com')) ? url : null;
  } catch {
    return null;
  }
}


export function createBilling(deps: BillingDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());

  async function currentPrice(at = now()) {
    const row = await db.query.subscriptionPrices.findFirst({
      where: lte(subscriptionPrices.effectiveFrom, at),
      orderBy: desc(subscriptionPrices.effectiveFrom),
    });
    return row ?? null;
  }

  async function ensureSubscription(orgId: string): Promise<Subscription> {
    await db.insert(subscriptions).values({ orgId, customerKey: `ck_${randomUUID()}` }).onConflictDoNothing();
    const sub = await db.query.subscriptions.findFirst({ where: eq(subscriptions.orgId, orgId) });
    if (!sub) throw new Error('subscription upsert failed');
    return sub;
  }

  async function subsidyCovering(orgId: string, at: Date) {
    const day = kstDate(at);
    return db.query.subsidyRecords.findFirst({
      where: and(eq(subsidyRecords.orgId, orgId), lte(subsidyRecords.startsOn, day), gte(subsidyRecords.endsOn, day)),
    });
  }

  async function applyPaid(sub: Subscription, p: Payment) {
    await db
      .update(subscriptions)
      .set({
        status: 'active',
        currentPeriodStart: p.periodStart,
        currentPeriodEnd: p.periodEnd,
        failedAttempts: 0,
        // 실제로 결제된 금액이 다음 인상 판단의 기준이 된다. 지원사업(0원) 기간은 기준을 바꾸지 않는다
        ...(p.status === 'done' && p.amountWon > 0 ? { agreedAmountWon: p.amountWon } : {}),
        updatedAt: now(),
      })
      .where(eq(subscriptions.id, sub.id));
  }

  const DAY = 86_400_000;
  /**
   * 그 결제 시각에 별도 동의가 필요한 인상·유료 전환인지.
   * 결제 금액이 마지막 동의 금액(없으면 0)보다 크면 필요하다. 지원사업 기간이면 결제하지 않으니 필요 없다.
   */
  async function priceConsentNeed(sub: Subscription, chargeAt: Date) {
    if (await subsidyCovering(sub.orgId, chargeAt)) return null;
    const price = await currentPrice(chargeAt);
    if (!price || price.amountWon <= (sub.agreedAmountWon ?? 0)) return null;
    return { chargeAt, amountWon: price.amountWon, previousWon: sub.agreedAmountWon, opensAt: new Date(chargeAt.getTime() - PRICE_CONSENT_WINDOW_DAYS * DAY) };
  }

  /** 그 결제에 대한 마지막 응답. 결제 전 30일 안에, 같은 금액에 대해 받은 것만 인정한다 */
  async function priceConsentDecision(sub: Subscription, need: { chargeAt: Date; amountWon: number; opensAt: Date }) {
    const [row] = await db
      .select()
      .from(subscriptionPriceConsents)
      .where(
        and(
          eq(subscriptionPriceConsents.subscriptionId, sub.id),
          eq(subscriptionPriceConsents.chargeAt, need.chargeAt),
          eq(subscriptionPriceConsents.amountWon, need.amountWon),
          gte(subscriptionPriceConsents.decidedAt, need.opensAt),
          sql`${subscriptionPriceConsents.decidedAt} < ${need.chargeAt}`,
        ),
      )
      .orderBy(desc(subscriptionPriceConsents.decidedAt), desc(subscriptionPriceConsents.id))
      .limit(1);
    return row ?? null;
  }

  async function priceConsentState(sub: Subscription) {
    if (sub.status !== 'active' || sub.cancelAtPeriodEnd || !sub.currentPeriodEnd) return null;
    const need = await priceConsentNeed(sub, sub.currentPeriodEnd);
    if (!need) return null;
    const last = await priceConsentDecision(sub, need);
    const at = now();
    return {
      chargeAt: need.chargeAt,
      amountWon: need.amountWon,
      previousWon: need.previousWon,
      opensAt: need.opensAt,
      open: at >= need.opensAt && at < need.chargeAt,
      decision: last?.decision ?? null,
      decidedAt: last?.decidedAt ?? null,
    };
  }

  /**
   * 한 이용기간을 청구한다. 같은 기간을 여러 번 호출해도 결제는 한 번만 일어난다.
   * - orderId가 기간마다 고정이고 payments.order_id 가 유일하다.
   * - 토스 호출에는 결제 행에 저장된 Idempotency-Key 를 쓴다(재시도 시 같은 키).
   * - 응답을 받지 못한 경우(네트워크 오류)에는 pending 으로 두고 다음 실행에서 같은 키로 재시도한다.
   */
  async function chargePeriod(sub: Subscription, periodStart: Date, actorUserId: string | null): Promise<Payment> {
    const periodEnd = addMonth(periodStart);
    const subsidy = await subsidyCovering(sub.orgId, periodStart);
    const price = await currentPrice(periodStart);
    if (!subsidy && !price) {
      throw new AppError(503, 'PRICE_NOT_SET', '이용료가 아직 정해지지 않았습니다.', '운영자에게 문의하세요.');
    }

    await db
      .insert(payments)
      .values({
        subscriptionId: sub.id,
        orgId: sub.orgId,
        orderId: orderIdFor(sub.id, periodStart),
        amountWon: subsidy ? 0 : price!.amountWon,
        periodStart,
        periodEnd,
        status: subsidy ? 'subsidized' : 'pending',
        subsidyRecordId: subsidy?.id ?? null,
      })
      .onConflictDoNothing({ target: [payments.subscriptionId, payments.periodStart] });
    let p = (await db.query.payments.findFirst({
      where: and(eq(payments.subscriptionId, sub.id), eq(payments.periodStart, periodStart)),
    }))!;

    if (p.status === 'done' || p.status === 'subsidized') {
      await applyPaid(sub, p);
      return p;
    }
    if (p.status === 'canceled') return p;

    // 무료 가격이면 결제 없이 기간을 연다.
    if (p.amountWon === 0) {
      [p] = (await db
        .update(payments)
        .set({ status: 'done', approvedAt: now(), updatedAt: now() })
        .where(eq(payments.id, p.id))
        .returning()) as [Payment];
      await applyPaid(sub, p);
      return p;
    }

    if (!deps.toss || !deps.box) throw notConfigured();
    if (!sub.billingKeyEnc) {
      throw badRequest('NO_PAYMENT_METHOD', '등록된 결제수단이 없습니다.', '경영자가 결제 카드를 등록하세요.');
    }

    // 지난 실행에서 응답을 받지 못한 결제: 먼저 주문번호로 결과를 확인한다(이미 승인됐으면 다시 청구하지 않음)
    if (deps.toss.getPaymentByOrderId && p.createdAt.getTime() < now().getTime() - 60_000) {
      const known = await deps.toss.getPaymentByOrderId(p.orderId).catch((e) => (e instanceof TossError && e.httpStatus === 404 ? null : Promise.reject(e)));
      if (known?.status === 'DONE' && known.totalAmount === p.amountWon) {
        [p] = (await db
          .update(payments)
          .set({ status: 'done', paymentKey: known.paymentKey, receiptUrl: safeReceipt(known), approvedAt: known.approvedAt ? new Date(known.approvedAt) : now(), updatedAt: now() })
          .where(eq(payments.id, p.id))
          .returning()) as [Payment];
        await applyPaid(sub, p);
        await audit(db, { actorUserId, orgId: sub.orgId, action: 'billing.reconciled', targetType: 'payment', targetId: p.id, detail: { amountWon: p.amountWon } });
        return p;
      }
    }

    try {
      const res = await deps.toss.chargeBillingKey({
        billingKey: deps.box.open(sub.billingKeyEnc),
        customerKey: sub.customerKey,
        amount: p.amountWon,
        orderId: p.orderId,
        orderName: ORDER_NAME,
        idempotencyKey: p.idempotencyKey,
      });
      if (res.status !== 'DONE' || res.totalAmount !== p.amountWon) {
        throw new TossError(200, 'UNEXPECTED_STATUS', `결제 상태 ${res.status}, 금액 ${res.totalAmount}`);
      }
      [p] = (await db
        .update(payments)
        .set({
          status: 'done',
          paymentKey: res.paymentKey,
          receiptUrl: safeReceipt(res),
          approvedAt: res.approvedAt ? new Date(res.approvedAt) : now(),
          failureCode: null,
          failureMessage: null,
          updatedAt: now(),
        })
        .where(eq(payments.id, p.id))
        .returning()) as [Payment];
      await applyPaid(sub, p);
      await audit(db, {
        actorUserId,
        orgId: sub.orgId,
        action: 'billing.charge',
        targetType: 'payment',
        targetId: p.id,
        detail: { amountWon: p.amountWon },
      });
      return p;
    } catch (err) {
      if (!(err instanceof TossError)) throw err; // 결과를 모름: pending 유지, 같은 키로 재시도
      [p] = (await db
        .update(payments)
        .set({ status: 'failed', failureCode: err.code, failureMessage: err.message.slice(0, 300), updatedAt: now() })
        .where(eq(payments.id, p.id))
        .returning()) as [Payment];
      const attempts = sub.failedAttempts + 1;
      const renewing = sub.status === 'active' || sub.status === 'past_due';
      // 기간이 시작된 지 7일이 지나도록 결제가 안 되면 만료한다(첫 결제 실패는 구독 전이라 상태를 바꾸지 않는다)
      const overdue = renewing && now().getTime() - periodStart.getTime() >= RETRY_DAYS * 86_400_000;
      const next = renewing ? (overdue ? 'expired' : 'past_due') : sub.status;
      await db.transaction(async (tx) => {
        await tx.update(subscriptions).set({ status: next, failedAttempts: attempts, updatedAt: now() }).where(eq(subscriptions.id, sub.id));
        if (!renewing) return;
        const until = kstDate(new Date(periodStart.getTime() + RETRY_DAYS * 86_400_000));
        await notify(tx, {
          orgId: sub.orgId,
          kind: next === 'expired' ? 'billing.expired' : 'billing.failed',
          audience: 'managers',
          message:
            next === 'expired'
              ? '자동결제가 7일 동안 되지 않아 구독이 만료되었습니다. 업무 이용이 제한되며 자료는 그대로 보관됩니다. ‘구독·결제’에서 결제수단을 등록하면 다시 이용할 수 있습니다.'
              : `자동결제가 되지 않았습니다(${err.message.slice(0, 80)}). ${until}까지 매일 다시 시도합니다. 카드를 확인하거나 ‘구독·결제’에서 결제수단을 바꿔 주세요.`,
          targetType: 'subscription',
          targetId: sub.id,
        });
      });
      return p;
    }
  }

  /** 실패한 기간을 다시 청구할 수 있게 한다: 같은 행에서 시도 회차를 올리고 새 orderId·멱등키를 쓴다. */
  async function resetFailed(subscriptionId: string, periodStart: Date) {
    await db
      .update(payments)
      .set({
        status: 'pending',
        attempt: sql`${payments.attempt} + 1`,
        orderId: sql`regexp_replace(${payments.orderId}, '_[0-9]+$', '') || '_' || (${payments.attempt} + 1)`,
        idempotencyKey: randomUUID(),
        updatedAt: now(),
      })
      .where(
        and(
          eq(payments.subscriptionId, subscriptionId),
          eq(payments.periodStart, periodStart),
          eq(payments.status, 'failed'),
        ),
      );
  }

  /** 다음 청구 기간의 시작 시각 */
  function nextPeriodStart(sub: Subscription) {
    if ((sub.status === 'active' || sub.status === 'past_due' || sub.status === 'canceled') && sub.currentPeriodEnd) {
      return sub.currentPeriodEnd;
    }
    return now();
  }

  /** 지금 가격 다음에 적용될 예정 가격(있으면) */
  async function nextPrice(at = now()) {
    const row = await db.query.subscriptionPrices.findFirst({
      where: gt(subscriptionPrices.effectiveFrom, at),
      orderBy: subscriptionPrices.effectiveFrom,
    });
    return row ?? null;
  }


  /** 환불 금액 계산: 남은 이용일수 일할(원 단위 내림), 결제 후 7일 이내면 전액 대상 */
  async function refundQuote(paymentId: string) {
    const p = await db.query.payments.findFirst({ where: eq(payments.id, paymentId) });
    if (!p) throw notFound('결제');
    const day = 86_400_000;
    const at = now();
    const totalDays = Math.max(1, Math.round((p.periodEnd.getTime() - p.periodStart.getTime()) / day));
    const usedDays = Math.min(totalDays, Math.max(0, Math.ceil((at.getTime() - p.periodStart.getTime()) / day)));
    const refundable = Math.max(0, p.amountWon - p.refundedWon);
    const prorated = Math.min(refundable, Math.floor((p.amountWon * (totalDays - usedDays)) / totalDays));
    const fullEligible = !!p.approvedAt && at.getTime() - p.approvedAt.getTime() <= FULL_REFUND_DAYS * day;
    return {
      paymentId: p.id,
      orgId: p.orgId,
      status: p.status,
      amountWon: p.amountWon,
      refundedWon: p.refundedWon,
      refundableWon: ['done', 'partial_canceled'].includes(p.status) && p.paymentKey ? refundable : 0,
      totalDays,
      usedDays,
      proratedWon: prorated,
      fullEligible,
      fullRefundDays: FULL_REFUND_DAYS,
    };
  }

  /**
   * 운영자 환불 실행(토스 결제 취소). 한 결제에 진행 중 환불은 하나뿐이고,
   * 응답을 받지 못하면 pending 으로 남겨 다시 실행할 때 같은 Idempotency-Key 를 쓴다(이중 환불 방지).
   */
  async function refund(
    paymentId: string,
    actorUserId: string,
    input: { basis: 'full' | 'prorated' | 'custom'; amountWon?: number | undefined; reason: string; endSubscription: boolean },
  ) {
    if (!deps.toss?.cancelPayment) throw notConfigured();
    const quote = await refundQuote(paymentId);
    const p = (await db.query.payments.findFirst({ where: eq(payments.id, paymentId) }))!;
    if (!quote.refundableWon) throw conflict('NOT_REFUNDABLE', '환불할 수 있는 결제가 아닙니다(결제 완료 건만, 남은 금액 없음).');
    const amount = input.basis === 'full' ? quote.refundableWon : input.basis === 'prorated' ? quote.proratedWon : (input.amountWon ?? 0);
    if (amount <= 0 || amount > quote.refundableWon) {
      throw badRequest('REFUND_AMOUNT', `환불 금액은 1원 이상 ${quote.refundableWon.toLocaleString('ko-KR')}원 이하여야 합니다.`);
    }
    let r = await db.query.paymentRefunds.findFirst({ where: and(eq(paymentRefunds.paymentId, paymentId), eq(paymentRefunds.status, 'pending')) });
    if (r && r.amountWon !== amount) {
      throw conflict('REFUND_PENDING', `확인되지 않은 환불(${r.amountWon.toLocaleString('ko-KR')}원)이 있습니다. 같은 금액으로 다시 실행해 결과를 확인하세요.`);
    }
    if (!r) {
      [r] = await db
        .insert(paymentRefunds)
        .values({ paymentId, orgId: p.orgId, amountWon: amount, basis: input.basis, reason: input.reason, endSubscription: input.endSubscription, requestedBy: actorUserId })
        .returning();
    }
    const row = r!;
    let res: TossPayment;
    try {
      res = await deps.toss.cancelPayment({
        paymentKey: p.paymentKey!,
        cancelReason: input.reason,
        ...(amount < p.amountWon ? { cancelAmount: amount } : {}),
        idempotencyKey: row.idempotencyKey,
      });
    } catch (err) {
      if (!(err instanceof TossError)) throw err; // 결과를 모름: pending 유지, 다시 실행하면 같은 키
      await db
        .update(paymentRefunds)
        .set({ status: 'failed', failureCode: err.code, failureMessage: err.message.slice(0, 300), completedAt: now() })
        .where(eq(paymentRefunds.id, row.id));
      throw new AppError(502, 'REFUND_FAILED', `환불하지 못했습니다: ${err.message}`, '토스 상점관리자에서 결제 상태를 확인하세요.');
    }
    const refunded = p.refundedWon + amount;
    await db.transaction(async (tx) => {
      await tx.update(paymentRefunds).set({ status: 'done', completedAt: now() }).where(eq(paymentRefunds.id, row.id));
      await tx
        .update(payments)
        .set({ refundedWon: refunded, status: refunded >= p.amountWon || res.status === 'CANCELED' ? 'canceled' : 'partial_canceled', updatedAt: now() })
        .where(eq(payments.id, p.id));
      if (input.endSubscription) {
        await tx
          .update(subscriptions)
          .set({ status: 'expired', cancelAtPeriodEnd: true, currentPeriodEnd: now(), updatedAt: now() })
          .where(eq(subscriptions.id, p.subscriptionId));
      }
      await notify(tx, {
        orgId: p.orgId,
        kind: 'billing.refund',
        audience: 'managers',
        message: `이용료 ${amount.toLocaleString('ko-KR')}원을 환불(결제 취소)했습니다.${input.endSubscription ? ' 구독은 오늘로 끝났습니다.' : ''} 카드사 반영까지 며칠 걸릴 수 있습니다.`,
        targetType: 'payment',
        targetId: p.id,
      });
      await audit(tx, {
        actorUserId,
        orgId: p.orgId,
        action: 'billing.refund',
        targetType: 'payment',
        targetId: p.id,
        detail: { amountWon: amount, basis: input.basis, endSubscription: input.endSubscription },
      });
    });
    return { ...(await refundQuote(paymentId)), refundId: row.id, refundedNow: amount };
  }

  async function adminPayments(orgId?: string) {
    return db
      .select({
        id: payments.id,
        orgId: payments.orgId,
        amountWon: payments.amountWon,
        refundedWon: payments.refundedWon,
        status: payments.status,
        periodStart: payments.periodStart,
        periodEnd: payments.periodEnd,
        approvedAt: payments.approvedAt,
        failureMessage: payments.failureMessage,
        pendingRefund: sql<boolean>`exists (select 1 from payment_refunds r where r.payment_id = "payments"."id" and r.status = 'pending')`,
        orgName: sql<string>`(select o.name from organizations o where o.id = "payments"."org_id")`,
      })
      .from(payments)
      .where(orgId ? eq(payments.orgId, orgId) : undefined)
      .orderBy(desc(payments.createdAt))
      .limit(200);
  }

  return {
    refundQuote,
    refund,
    adminPayments,
    /** 토스 시크릿 키·빌링키 암호화 키가 설정됐는지 */
    configured: Boolean(deps.toss && deps.box),
    currentPrice,
    nextPrice,
    ensureSubscription,

    async overview(orgId: string) {
      const sub = await ensureSubscription(orgId);
      const [price, recent, subsidies] = await Promise.all([
        currentPrice(),
        db.query.payments.findMany({ where: eq(payments.orgId, orgId), orderBy: desc(payments.periodStart), limit: 24 }),
        db.query.subsidyRecords.findMany({ where: eq(subsidyRecords.orgId, orgId), orderBy: desc(subsidyRecords.startsOn) }),
      ]);
      return {
        configured: Boolean(deps.toss && deps.box),
        subscription: {
          status: sub.status,
          currentPeriodStart: sub.currentPeriodStart,
          currentPeriodEnd: sub.currentPeriodEnd,
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          cardSummary: sub.cardSummary,
          hasPaymentMethod: Boolean(sub.billingKeyEnc),
          customerKey: sub.customerKey,
        },
        priceWon: price?.amountWon ?? null,
        // 이용료 인상·유료 전환 동의가 필요한 다음 결제(필요 없으면 null)
        priceConsent: await priceConsentState(sub),
        // 다음 자동결제 예정(해지 예약이면 없음). 결제일 기준 가격을 보여 준다(예정된 가격 변경 반영)
        nextCharge:
          sub.status === 'active' && !sub.cancelAtPeriodEnd && sub.currentPeriodEnd
            ? {
                at: sub.currentPeriodEnd,
                amountWon: (await subsidyCovering(orgId, sub.currentPeriodEnd)) ? 0 : ((await currentPrice(sub.currentPeriodEnd))?.amountWon ?? null),
                noticeDays: RENEWAL_NOTICE_DAYS,
              }
            : null,
        payments: recent.map((p) => ({
          id: p.id,
          status: p.status,
          amountWon: p.amountWon,
          periodStart: p.periodStart,
          periodEnd: p.periodEnd,
          approvedAt: p.approvedAt,
          failureMessage: p.failureMessage,
          receiptUrl: p.receiptUrl,
        })),
        subsidies: subsidies.map((s) => ({ id: s.id, programName: s.programName, startsOn: s.startsOn, endsOn: s.endsOn })),
      };
    },

    /** 카드 등록(빌링키 발급). 이용 중이 아니면 바로 첫 기간을 청구한다. 결제 실패 상태면 밀린 기간을 다시 청구한다. */
    async registerCard(orgId: string, actorUserId: string, input: { authKey: string; customerKey: string; agreeRecurring?: true }) {
      if (!deps.toss || !deps.box) throw notConfigured();
      let sub = await ensureSubscription(orgId);
      if (input.customerKey !== sub.customerKey) {
        throw badRequest('CUSTOMER_KEY_MISMATCH', '이 매장의 결제 등록 요청이 아닙니다.', '결제 화면에서 다시 카드를 등록하세요.');
      }
      let issued;
      try {
        issued = await deps.toss.issueBillingKey({ authKey: input.authKey, customerKey: input.customerKey });
      } catch (err) {
        if (err instanceof TossError) throw badRequest(`TOSS_${err.code}`, err.message, '카드 정보를 확인한 뒤 다시 등록하세요.');
        throw err;
      }
      const cardSummary = [issued.cardCompany, issued.card?.number ? `끝자리 ${issued.card.number.slice(-4).replace(/\*/g, '')}` : null]
        .filter(Boolean)
        .join(' ');
      [sub] = (await db
        .update(subscriptions)
        .set({ billingKeyEnc: deps.box.seal(issued.billingKey), cardSummary: cardSummary || null, updatedAt: now() })
        .where(eq(subscriptions.id, sub.id))
        .returning()) as [Subscription];
      // 정기결제 동의 기록: 동의 시점에 안내된 월 이용료를 함께 남긴다.
      const price = await currentPrice();
      await audit(db, {
        actorUserId,
        orgId,
        action: 'billing.card_register',
        targetType: 'subscription',
        targetId: sub.id,
        detail: { agreeRecurring: input.agreeRecurring === true, priceWon: price?.amountWon ?? null },
      });

      if (sub.status === 'active' || sub.status === 'canceled') return { subscription: sub, payment: null };
      // 결과를 모르는(pending) 첫 결제가 있으면 새 기간을 만들지 않고 그 결제를 확인·재시도한다(이중 청구 방지)
      const unsettled = await db.query.payments.findFirst({
        where: and(eq(payments.subscriptionId, sub.id), eq(payments.status, 'pending')),
        orderBy: desc(payments.periodStart),
      });
      const start = unsettled?.periodStart ?? nextPeriodStart(sub);
      await resetFailed(sub.id, start);
      if (sub.status === 'past_due') {
        [sub] = (await db.update(subscriptions).set({ failedAttempts: 0 }).where(eq(subscriptions.id, sub.id)).returning()) as [Subscription];
      }
      const payment = await chargePeriod(sub, start, actorUserId);
      return { subscription: sub, payment };
    },

    async setCancelAtPeriodEnd(orgId: string, actorUserId: string, cancel: boolean) {
      const sub = await ensureSubscription(orgId);
      // 결제 실패(재시도 중)에 해지하면 결제되지 않은 기간이므로 바로 끝내고 재시도를 멈춘다(해지·환불 정책 제4조)
      if (cancel && sub.status === 'past_due') {
        await db.update(subscriptions).set({ status: 'expired', cancelAtPeriodEnd: false, updatedAt: now() }).where(eq(subscriptions.id, sub.id));
        await audit(db, { actorUserId, orgId, action: 'billing.cancel', targetType: 'subscription', targetId: sub.id, detail: { from: 'past_due' } });
        return;
      }
      if (cancel && sub.status !== 'active') throw badRequest('INVALID_STATE', '이용 중인 구독만 해지 예약할 수 있습니다.');
      if (!cancel && sub.status !== 'canceled') throw badRequest('INVALID_STATE', '해지 예약된 구독이 아닙니다.');
      await db
        .update(subscriptions)
        .set({ status: cancel ? 'canceled' : 'active', cancelAtPeriodEnd: cancel, updatedAt: now() })
        .where(eq(subscriptions.id, sub.id));
      await audit(db, {
        actorUserId,
        orgId,
        action: cancel ? 'billing.cancel' : 'billing.resume',
        targetType: 'subscription',
        targetId: sub.id,
      });
    },

    /** 지원사업 기간 등록. 구독이 시작 전·종료 상태이고 오늘이 지원기간이면 바로 이용기간을 연다. */
    async addSubsidy(actorUserId: string, input: { orgId: string; programName: string; startsOn: string; endsOn: string; note?: string | undefined }) {
      const [row] = await db
        .insert(subsidyRecords)
        .values({ ...input, note: input.note ?? null, createdBy: actorUserId })
        .returning();
      await audit(db, { actorUserId, orgId: input.orgId, action: 'billing.subsidy_add', targetType: 'subsidy', targetId: row!.id });
      const sub = await ensureSubscription(input.orgId);
      if ((sub.status === 'pending' || sub.status === 'expired') && (await subsidyCovering(input.orgId, now()))) {
        await chargePeriod(sub, now(), actorUserId);
      }
      return row!;
    },

    /**
     * 이용료 인상·유료 전환에 대한 경영자의 동의·거부(경영자 전용). 마지막 응답을 쓴다.
     * 동의 화면에 보인 결제 시각·금액이 지금과 다르면 409, 결제 전 30일 기간 밖이면 거절한다.
     */
    async decidePriceConsent(
      orgId: string,
      actorUserId: string,
      input: { chargeAt: string; amountWon: number; decision: 'accepted' | 'rejected' },
    ) {
      const sub = await ensureSubscription(orgId);
      const state = await priceConsentState(sub);
      if (!state || state.chargeAt.getTime() !== new Date(input.chargeAt).getTime() || state.amountWon !== input.amountWon) {
        throw conflict('PRICE_CONSENT_CHANGED', '동의할 이용료 변경 내용이 바뀌었습니다.', '화면을 새로 불러와 다시 확인하세요.');
      }
      if (!state.open) {
        throw badRequest('PRICE_CONSENT_NOT_OPEN', `이용료 변경 동의는 ${kstDate(state.opensAt)}부터 결제일 전까지 할 수 있습니다.`);
      }
      await db.transaction(async (tx) => {
        await tx.insert(subscriptionPriceConsents).values({
          subscriptionId: sub.id,
          orgId,
          chargeAt: state.chargeAt,
          previousWon: state.previousWon,
          amountWon: state.amountWon,
          decision: input.decision,
          decidedBy: actorUserId,
          decidedAt: now(),
        });
        await audit(tx, {
          actorUserId,
          orgId,
          action: input.decision === 'accepted' ? 'billing.price_consent' : 'billing.price_reject',
          targetType: 'subscription',
          targetId: sub.id,
          detail: { chargeAt: state.chargeAt.toISOString(), amountWon: state.amountWon, previousWon: state.previousWon },
        });
      });
      return priceConsentState((await db.query.subscriptions.findFirst({ where: eq(subscriptions.id, sub.id) }))!);
    },

    /**
     * 이용료 인상·유료 전환 동의 요청 (하루 한 번). 다음 결제가 30일 안으로 들어온 구독 중 동의가 필요한 곳에
     * 한 번만 알린다(거부한 회원에게 다시 묻지 않음). 메일은 수신 설정과 관계없이 보낸다.
     */
    async runPriceConsentRequests() {
      const at = now();
      const until = new Date(at.getTime() + PRICE_CONSENT_WINDOW_DAYS * DAY);
      const due = await db.query.subscriptions.findMany({
        where: and(
          eq(subscriptions.status, 'active'),
          eq(subscriptions.cancelAtPeriodEnd, false),
          gt(subscriptions.currentPeriodEnd, at),
          lte(subscriptions.currentPeriodEnd, until),
          sql`${subscriptions.priceConsentRequestedFor} is distinct from ${subscriptions.currentPeriodEnd}`,
        ),
      });
      let requested = 0;
      for (const sub of due) {
        const need = await priceConsentNeed(sub, sub.currentPeriodEnd!);
        if (!need) continue;
        const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
        const before = need.previousWon ? `월 ${won(need.previousWon)}에서 ` : '무료 이용에서 ';
        await db.transaction(async (tx) => {
          await notify(tx, {
            orgId: sub.orgId,
            kind: 'billing.price_change',
            audience: 'managers',
            message: `${kstDate(need.chargeAt)} 결제분부터 이용료가 ${before}월 ${won(need.amountWon)}(부가세 포함)으로 바뀝니다. 경영자가 ‘구독·결제’에서 동의해야 이 금액으로 결제됩니다. 동의하지 않으면 결제되지 않고 ${kstDate(need.chargeAt)}에 구독이 끝납니다(자료는 남습니다).`,
            targetType: 'subscription',
            targetId: sub.id,
          });
          await tx.update(subscriptions).set({ priceConsentRequestedFor: need.chargeAt }).where(eq(subscriptions.id, sub.id));
        });
        requested++;
      }
      return { requested };
    },

    /**
     * 자동결제 사전 안내 (하루 한 번, 갱신 작업 전에 실행). 다음 결제일 7일 전부터 한 번 알린다.
     * 결제 예정일·금액·카드·해지 방법을 경영자·관리자에게 알리고, 메일은 수신 설정과 관계없이 보낸다.
     */
    async runRenewalNotices() {
      const at = now();
      const until = new Date(at.getTime() + RENEWAL_NOTICE_DAYS * 86_400_000);
      const due = await db.query.subscriptions.findMany({
        where: and(
          eq(subscriptions.status, 'active'),
          eq(subscriptions.cancelAtPeriodEnd, false),
          gt(subscriptions.currentPeriodEnd, at),
          lte(subscriptions.currentPeriodEnd, until),
          sql`${subscriptions.renewalNoticeFor} is distinct from ${subscriptions.currentPeriodEnd}`,
        ),
      });
      let noticed = 0;
      for (const sub of due) {
        const chargeAt = sub.currentPeriodEnd!;
        const [price, subsidy] = await Promise.all([currentPrice(chargeAt), subsidyCovering(sub.orgId, chargeAt)]);
        const amount = subsidy ? '지원사업 기간으로 0원' : price ? `${price.amountWon.toLocaleString('ko-KR')}원(부가세 포함)` : '운영자가 정한 이용료';
        const card = sub.cardSummary ? `등록 카드(${sub.cardSummary})` : '등록 카드';
        const need = await priceConsentNeed(sub, chargeAt);
        const consented = need ? (await priceConsentDecision(sub, need))?.decision === 'accepted' : true;
        const message = consented
          ? `${kstDate(chargeAt)}에 다음 1개월 이용료 ${amount}이 ${card}로 자동결제됩니다. 원하지 않으면 그 전에 ‘구독·결제’에서 해지를 예약하세요.`
          : `${kstDate(chargeAt)} 결제분부터 이용료가 ${amount}으로 바뀝니다. 경영자가 그 전에 ‘구독·결제’에서 동의하지 않으면 결제되지 않고 ${kstDate(chargeAt)}에 구독이 끝납니다.`;
        await db.transaction(async (tx) => {
          await notify(tx, {
            orgId: sub.orgId,
            kind: 'billing.renewal',
            audience: 'managers',
            message,
            targetType: 'subscription',
            targetId: sub.id,
          });
          await tx.update(subscriptions).set({ renewalNoticeFor: chargeAt }).where(eq(subscriptions.id, sub.id));
        });
        noticed++;
      }
      return { noticed };
    },

    /**
     * 갱신 작업 (하루 한 번 실행). 이용기간이 끝난 구독을 다음 기간으로 청구하거나 종료한다.
     * 여러 번 실행해도 기간별 orderId 때문에 이중 청구되지 않는다.
     */
    async runRenewals() {
      const due = await db.query.subscriptions.findMany({
        where: and(
          inArray(subscriptions.status, ['active', 'past_due', 'canceled']),
          lte(subscriptions.currentPeriodEnd, now()),
        ),
      });
      const result = { renewed: 0, failed: 0, expired: 0, pending: 0 };
      for (const sub of due) {
        if (sub.cancelAtPeriodEnd || sub.status === 'canceled') {
          // 해지 예약한 구독은 기간이 끝나면 만료(자료는 지우지 않는다)
          await db.update(subscriptions).set({ status: 'expired', updatedAt: now() }).where(eq(subscriptions.id, sub.id));
          result.expired++;
          continue;
        }
        const start = sub.currentPeriodEnd!;
        // 인상·유료 전환 금액은 결제 전 30일 안에 받은 동의가 있을 때만 결제한다. 없으면 결제하지 않고 끝낸다.
        // (이미 만들어진 결제 행 = 실패 후 재시도는 그 금액이 이미 정해진 것이므로 다시 묻지 않는다)
        const existing = await db.query.payments.findFirst({ where: and(eq(payments.subscriptionId, sub.id), eq(payments.periodStart, start)) });
        if (!existing) {
          const need = await priceConsentNeed(sub, start);
          if (need && (await priceConsentDecision(sub, need))?.decision !== 'accepted') {
            await db.transaction(async (tx) => {
              await tx.update(subscriptions).set({ status: 'expired', updatedAt: now() }).where(eq(subscriptions.id, sub.id));
              await notify(tx, {
                orgId: sub.orgId,
                kind: 'billing.expired',
                audience: 'managers',
                message: `이용료 변경(월 ${need.amountWon.toLocaleString('ko-KR')}원)에 동의하지 않아 결제하지 않았고 구독이 끝났습니다. 자료는 그대로 남아 있으며, ‘구독·결제’에서 언제든 다시 구독할 수 있습니다.`,
                targetType: 'subscription',
                targetId: sub.id,
              });
            });
            result.expired++;
            continue;
          }
        }
        if (sub.status === 'past_due') await resetFailed(sub.id, start);
        try {
          const p = await chargePeriod(sub, start, null);
          if (p.status === 'done' || p.status === 'subsidized') result.renewed++;
          else result.failed++;
        } catch (err) {
          if (err instanceof AppError && err.code === 'NO_PAYMENT_METHOD') {
            const subsidy = await subsidyCovering(sub.orgId, start);
            if (!subsidy) {
              await db
                .update(subscriptions)
                .set({ status: 'expired', updatedAt: now() })
                .where(eq(subscriptions.id, sub.id));
              result.expired++;
              continue;
            }
          }
          result.pending++;
        }
      }
      return result;
    },

    /**
     * 토스 웹훅. 본문은 믿지 않고 결제 조회 API로 상태를 다시 확인한다.
     * 자동결제 승인은 응답으로 확정되므로 웹훅은 주로 대시보드 취소 반영에 쓴다.
     */
    async handleWebhook(body: unknown) {
      const data = (body as { eventType?: string; data?: { paymentKey?: string } } | null) ?? null;
      if (data?.eventType !== 'PAYMENT_STATUS_CHANGED' || !data.data?.paymentKey) return { handled: false };
      const row = await db.query.payments.findFirst({ where: eq(payments.paymentKey, data.data.paymentKey) });
      if (!row) return { handled: false };
      if (!deps.toss) throw notConfigured();
      const fresh = await deps.toss.getPayment(row.paymentKey!);
      if (fresh.orderId !== row.orderId) return { handled: false };
      // 상점관리자에서 취소·부분 취소한 경우도 반영한다
      if (fresh.status === 'CANCELED' || fresh.status === 'PARTIAL_CANCELED') {
        const refunded = fresh.status === 'CANCELED' ? row.amountWon : Math.max(0, row.amountWon - (fresh.balanceAmount ?? row.amountWon));
        if (refunded !== row.refundedWon || (fresh.status === 'CANCELED') !== (row.status === 'canceled')) {
          await db
            .update(payments)
            .set({ status: fresh.status === 'CANCELED' ? 'canceled' : 'partial_canceled', refundedWon: refunded, updatedAt: now() })
            .where(eq(payments.id, row.id));
        }
      }
      return { handled: true, status: fresh.status };
    },

    async adminSubscriptions() {
      return db.execute<{
        org_id: string;
        name: string;
        status: string;
        current_period_end: string | null;
        card: boolean;
        last_payment_status: string | null;
      }>(sql`
        select s.org_id, o.name, s.status, s.current_period_end, (s.billing_key_enc is not null) as card,
          (select p.status from payments p where p.subscription_id = s.id order by p.period_start desc limit 1) as last_payment_status
        from subscriptions s join organizations o on o.id = s.org_id
        order by o.name`);
    },
  };
}

export type Billing = ReturnType<typeof createBilling>;
