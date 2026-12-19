import type { PaymentStatus, SubscriptionStatus } from '@o4o-retail/shared';
import { Fragment, useEffect, useRef, useState } from 'react';
import { api, can, type MembershipView } from '../api';
import { Badge, confirmDialog, DataTable, ErrorNote, ListWorkspace, Section, useAction, useLoad } from '../ui';

interface BillingView {
  configured: boolean;
  clientKey: string | null;
  priceWon: number | null;
  nextCharge: { at: string; amountWon: number | null; noticeDays: number } | null;
  /** 이용료 인상·무료→유료 전환 동의가 필요한 다음 결제. 결제일 전 30일 안에만 답할 수 있다 */
  priceConsent: {
    chargeAt: string;
    amountWon: number;
    previousWon: number | null;
    opensAt: string;
    open: boolean;
    decision: 'accepted' | 'rejected' | null;
    decidedAt: string | null;
  } | null;
  subscription: {
    status: SubscriptionStatus;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    cardSummary: string | null;
    hasPaymentMethod: boolean;
    customerKey: string | null;
  };
  payments: {
    id: string;
    status: PaymentStatus;
    amountWon: number;
    periodStart: string;
    periodEnd: string;
    failureMessage: string | null;
    receiptUrl: string | null;
  }[];
  subsidies: { id: string; programName: string; startsOn: string; endsOn: string }[];
}

const statusView: Record<SubscriptionStatus, { label: string; tone: 'ok' | 'warn' | 'bad' | 'neutral' }> = {
  pending: { label: '결제수단 등록 전', tone: 'warn' },
  active: { label: '이용 중', tone: 'ok' },
  past_due: { label: '결제 실패', tone: 'bad' },
  canceled: { label: '해지 예약', tone: 'neutral' },
  expired: { label: '기간 종료', tone: 'bad' },
};
const paymentLabel: Record<PaymentStatus, string> = {
  pending: '처리 중',
  done: '결제 완료',
  failed: '실패',
  canceled: '취소(환불)',
  partial_canceled: '부분 환불',
  subsidized: '지원사업 부담',
};
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString('ko-KR') : '—');

/** 토스 결제창 SDK v2. 결제창을 열 때만 불러온다. */
function loadToss(): Promise<(clientKey: string) => any> {
  const w = window as unknown as { TossPayments?: (k: string) => any };
  if (w.TossPayments) return Promise.resolve(w.TossPayments);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://js.tosspayments.com/v2/standard';
    s.onload = () => (w.TossPayments ? resolve(w.TossPayments) : reject(new Error('결제창을 불러오지 못했습니다.')));
    s.onerror = () => reject(new Error('결제창을 불러오지 못했습니다. 네트워크를 확인하세요.'));
    document.head.appendChild(s);
  });
}

/**
 * 매장 구독·결제 (단일 기본 상품, ADR-0001).
 * 카드 등록창이 successUrl 로 돌려준 authKey 를 서버에 넘기면 서버가 빌링키를 발급·암호화 저장하고 첫 결제를 한다.
 */
export function Billing({ m }: { m: MembershipView }) {
  const data = useLoad(() => api<BillingView>('/api/org/billing', { org: m.orgId }), [m.orgId]);
  const action = useAction();
  const isOwner = can(m, 'billing.manage');
  const handled = useRef(false);
  const [agree, setAgree] = useState(false);

  // 카드 등록창에서 돌아온 경우
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (handled.current || q.get('billing') === null) return;
    handled.current = true;
    const clean = () => window.history.replaceState(null, '', '/');
    if (q.get('billing') === 'fail') {
      clean();
      void action.run(async () => {
        throw new Error(q.get('message') ?? '카드 등록을 완료하지 못했습니다.');
      });
      return;
    }
    const authKey = q.get('authKey');
    const customerKey = q.get('customerKey');
    clean();
    if (!authKey || !customerKey) return;
    void action.run(async () => {
      // 카드 등록창은 정기결제 안내 동의를 받은 뒤에만 열린다.
      await api('/api/org/billing/card', { method: 'POST', org: m.orgId, body: { authKey, customerKey, agreeRecurring: true } });
      await data.reload();
    });
  }, []);

  const registerCard = () =>
    action.run(async () => {
      const v = data.data;
      if (!v?.clientKey || !v.subscription.customerKey) throw new Error('결제 설정이 준비되지 않았습니다.');
      if (!agree) throw new Error('정기결제 안내를 확인하고 동의해 주세요.');
      const TossPayments = await loadToss();
      const back = (r: string) => `${window.location.origin}/?billing=${r}&org=${m.orgId}`;
      await TossPayments(v.clientKey)
        .payment({ customerKey: v.subscription.customerKey })
        .requestBillingAuth({ method: 'CARD', successUrl: back('success'), failUrl: back('fail') });
    });

  const setCancel = (cancel: boolean) =>
    action.run(async () => {
      await api(`/api/org/billing/${cancel ? 'cancel' : 'resume'}`, { method: 'POST', org: m.orgId });
      await data.reload();
    });

  const decidePrice = (decision: 'accepted' | 'rejected') =>
    action.run(async () => {
      const pc = data.data!.priceConsent!;
      await api('/api/org/billing/price-consent', { method: 'POST', org: m.orgId, body: { chargeAt: pc.chargeAt, amountWon: pc.amountWon, decision } });
      await data.reload();
    });

  const v = data.data;
  if (!v) return <ErrorNote error={data.error} loads={[data]} />;
  const sub = v.subscription;
  const st = statusView[sub.status];
  const pc = v.priceConsent;

  return (
    <div className="stack">
      <ErrorNote error={action.error ?? data.error} loads={[data]} />
      {pc && (
        <Section
          title="이용료 변경 동의"
          aside={
            <Badge tone={pc.decision === 'accepted' ? 'ok' : pc.decision === 'rejected' ? 'bad' : 'warn'}>
              {pc.decision === 'accepted' ? '동의함' : pc.decision === 'rejected' ? '동의하지 않음' : '응답 필요'}
            </Badge>
          }
        >
          <dl className="facts">
            <dt>지금 금액</dt>
            <dd>{pc.previousWon === null ? '무료(지원사업 등)' : `월 ${won(pc.previousWon)}(부가세 포함)`}</dd>
            <dt>바뀐 금액</dt>
            <dd>월 {won(pc.amountWon)}(부가세 포함)</dd>
            <dt>처음 결제되는 날</dt>
            <dd>{day(pc.chargeAt)}</dd>
            <dt>결제 방법</dt>
            <dd>{sub.cardSummary ? `등록된 카드(${sub.cardSummary})로 자동결제` : '등록한 카드로 자동결제'}</dd>
          </dl>
          <ul className="small">
            <li>동의하지 않으면 바뀐 금액은 결제되지 않고 {day(pc.chargeAt)}에 구독이 끝납니다. 자료는 그대로 남고, 언제든 다시 구독할 수 있습니다.</li>
            <li>답하지 않아도 동의하지 않은 것으로 봅니다.</li>
            <li>동의한 뒤에도 ‘기간 종료 후 해지’로 언제든 해지할 수 있습니다.</li>
          </ul>
          {!pc.open ? (
            <p className="muted">{day(pc.opensAt)}부터 결제일 전까지 동의할 수 있습니다.</p>
          ) : isOwner ? (
            <div className="actions-left">
              {/* 두 선택지는 같은 모양으로 보인다(소비자보호 지침 13.나·15.나) */}
              <button className="btn" aria-pressed={pc.decision === 'accepted'} disabled={action.busy} onClick={() => decidePrice('accepted')}>
                동의합니다
              </button>
              <button className="btn" aria-pressed={pc.decision === 'rejected'} disabled={action.busy} onClick={() => decidePrice('rejected')}>
                동의하지 않습니다
              </button>
            </div>
          ) : (
            <p className="muted">이용료 변경 동의는 경영자만 할 수 있습니다.</p>
          )}
          {pc.decidedAt && <p className="small muted">{new Date(pc.decidedAt).toLocaleString('ko-KR')}에 답했습니다. 결제일 전까지 바꿀 수 있습니다.</p>}
        </Section>
      )}
      <Section title="구독" aside={<Badge tone={st.tone}>{st.label}</Badge>}>
        <dl className="facts">
          <dt>월 이용료</dt>
          <dd>{v.priceWon === null ? '가격 미정' : won(v.priceWon)}</dd>
          <dt>이용기간</dt>
          <dd>
            {day(sub.currentPeriodStart)} ~ {day(sub.currentPeriodEnd)}
            {sub.cancelAtPeriodEnd && <span className="muted"> · 기간 종료 후 해지</span>}
          </dd>
          <dt>결제수단</dt>
          <dd>{sub.cardSummary ?? (sub.hasPaymentMethod ? '등록됨' : '없음')}</dd>
          {v.nextCharge && (
            <>
              <dt>다음 자동결제</dt>
              <dd>
                {day(v.nextCharge.at)} · {v.nextCharge.amountWon === null ? '가격 미정' : won(v.nextCharge.amountWon)}
                <span className="small muted"> · 결제 {v.nextCharge.noticeDays}일 전에 알림·메일로 다시 안내합니다</span>
              </dd>
            </>
          )}
        </dl>
        {!v.configured && <p className="muted">결제 연동 설정 전입니다. 운영자에게 문의하세요.</p>}
        {isOwner && v.configured && (
          <div className="notice">
            <strong>정기결제 안내</strong>
            <ul className="small">
              <li>
                월 이용료 {v.priceWon === null ? '(가격 미정)' : `${won(v.priceWon)}(부가세 포함)`}이 등록한 카드로 매월 자동결제됩니다.
              </li>
              {sub.status !== 'active' && sub.status !== 'canceled' && <li>카드를 등록하면 바로 첫 1개월 이용료가 결제됩니다.</li>}
              <li>다음 결제는 이용기간이 끝나는 날 이뤄지며, 결제 7일 전에 결제일·금액을 알림과 메일로 미리 알려 드립니다. ‘기간 종료 후 해지’를 누르면 다음 결제가 일어나지 않습니다.</li>
              <li>이용료를 올릴 때는 올린 금액이 처음 결제되기 전 30일 안에 알려 드리고 동의를 다시 받습니다. 동의하지 않으시면 올린 금액은 결제되지 않고, 이미 결제한 기간이 끝나면 구독이 끝납니다.</li>
              <li>‘기간 종료 후 해지’는 자동결제만 멈춥니다. O4O Retail 이용을 끝내려면 ‘계약·해지’에서 이용계약 해지를 신청하세요.</li>
              <li>
                환불 기준은{' '}
                <a href="/refund" target="_blank" rel="noopener">
                  해지·환불 정책
                </a>
                을 따릅니다.
              </li>
            </ul>
            <label className="check">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> 위 정기결제 내용을 확인했고 자동결제에 동의합니다.
            </label>
          </div>
        )}
        {isOwner ? (
          <div className="actions-left">
            <button className="btn btn-primary" disabled={action.busy || !v.configured || !agree} onClick={registerCard}>
              {sub.hasPaymentMethod ? '카드 변경' : '카드 등록'}
            </button>
            {sub.hasPaymentMethod &&
              (sub.cancelAtPeriodEnd || sub.status === 'active' || sub.status === 'past_due') &&
              (sub.cancelAtPeriodEnd ? (
                <button className="btn" disabled={action.busy} onClick={() => setCancel(false)}>
                  해지 예약 취소
                </button>
              ) : sub.status === 'past_due' ? (
                <button
                  className="btn"
                  disabled={action.busy}
                  onClick={async () => {
                    if (await confirmDialog('결제되지 않은 기간이라 지금 바로 구독이 끝나고 다시 결제하지 않습니다. 자료는 그대로 남고, 카드를 등록하면 다시 이용할 수 있습니다.', { confirmLabel: '해지', danger: true })) setCancel(true);
                  }}
                >
                  지금 해지(재시도 중단)
                </button>
              ) : (
                <button className="btn" disabled={action.busy} onClick={() => setCancel(true)}>
                  기간 종료 후 해지
                </button>
              ))}
          </div>
        ) : (
          <p className="muted">결제수단 등록·해지는 경영자만 할 수 있습니다.</p>
        )}
      </Section>
      {v.subsidies.length > 0 && (
        <Section title="지원사업 기간">
          <dl className="kv">
            {v.subsidies.map((s) => (
              <Fragment key={s.id}>
                <dt>{s.programName}</dt>
                <dd>
                  {s.startsOn} ~ {s.endsOn}
                </dd>
              </Fragment>
            ))}
          </dl>
        </Section>
      )}
      <ListWorkspace title="결제 내역" isEmpty={v.payments.length === 0} emptyMessage="결제 내역이 없습니다.">
        <DataTable
          caption="결제 내역"
          rows={v.payments}
          rowKey={(p) => p.id}
          columns={[
            {
              key: 'period',
              header: '이용 기간',
              cell: (p) => (
                <>
                  {day(p.periodStart)} ~ {day(p.periodEnd)}
                </>
              ),
            },
            { key: 'amount', header: '금액', className: 'num', cell: (p) => won(p.amountWon) },
            {
              key: 'status',
              header: '상태',
              cell: (p) => (
                <>
                  <Badge tone={p.status === 'done' || p.status === 'subsidized' ? 'ok' : p.status === 'failed' ? 'bad' : 'neutral'}>{paymentLabel[p.status]}</Badge>
                  {p.failureMessage && <span className="muted"> {p.failureMessage}</span>}
                </>
              ),
            },
            {
              key: 'receipt',
              header: '영수증',
              cell: (p) =>
                p.receiptUrl && (
                  <a href={p.receiptUrl} target="_blank" rel="noopener noreferrer">
                    카드 영수증 ↗
                  </a>
                ),
            },
          ]}
        />
      </ListWorkspace>
      <p className="small muted">세금계산서 발행은 준비 중입니다. 필요하면 고객센터 문의함으로 요청해 주세요.</p>
    </div>
  );
}
