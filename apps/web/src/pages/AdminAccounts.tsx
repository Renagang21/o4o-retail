import { useCan } from './adminNav';
import { useState } from 'react';
import { api } from '../api';
import { Badge, DataTable, Empty, ErrorNote, Section, formatDate, useAction, useListQuery, useLoad } from '../ui';

interface AdminUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: string;
  withdrawnAt: string | null;
  isAdmin: boolean;
  orgs: number;
  logins: string[];
}

const loginLabel: Record<string, string> = { credential: '이메일', kakao: '카카오', google: 'Google' };
interface WithdrawnRow {
  userId: string;
  email: string;
  name: string;
  reason: string;
  processedBy: string;
  withdrawnAt: string;
  retainUntil: string;
}

/**
 * 운영자: 회원 찾기·탈퇴 처리·탈퇴 회원 보존 정보 조회.
 * 탈퇴는 익명화(행은 남김)이고, 보존 정보 조회는 감사 기록에 남는다.
 */
export function AdminUsers() {
  const can = useCan();
  // 검색어·탈퇴 회원 조건은 주소(?users.q=·users.withdrawn=)에 남는다
  const [filter, setFilter] = useListQuery('users', { q: '', withdrawn: 'exclude' });
  const [q, setQ] = useState(filter.q);
  const query = filter.q;
  const withdrawn = filter.withdrawn as 'exclude' | 'only' | 'include';
  const list = useLoad(() => api<AdminUser[]>(`/api/admin/users?withdrawn=${withdrawn}${query ? `&q=${encodeURIComponent(query)}` : ''}`), [query, withdrawn]);
  const [target, setTarget] = useState<AdminUser | null>(null);
  const [reason, setReason] = useState('');
  const [lookup, setLookup] = useState('');
  const [found, setFound] = useState<WithdrawnRow[] | null>(null);
  const action = useAction();

  return (
    <Section title="회원 관리" aside={<span className="muted">최근 100명</span>}>
      <form
        className="form-inline"
        onSubmit={(e) => {
          e.preventDefault();
          setFilter({ q: q.trim() });
        }}
      >
        <input placeholder="이메일·이름 일부" value={q} onChange={(e) => setQ(e.target.value)} aria-label="회원 검색" />
        <select value={withdrawn} onChange={(e) => setFilter({ withdrawn: e.target.value })} aria-label="탈퇴 회원 포함">
          <option value="exclude">이용 중 회원</option>
          <option value="only">탈퇴 회원만</option>
          <option value="include">모두</option>
        </select>
        <button className="btn btn-sm">찾기</button>
      </form>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {list.data && (
        <DataTable
          caption="회원 목록"
          rows={list.data}
          rowKey={(u) => u.id}
          empty={<Empty>찾는 회원이 없습니다.</Empty>}
          columns={[
            {
              key: 'name',
              header: '이름',
              sort: (u) => u.name,
              cell: (u) => (
                <>
                  {u.name} {u.isAdmin && <Badge>운영자</Badge>} {u.withdrawnAt && <Badge tone="warn">탈퇴 {formatDate(u.withdrawnAt)}</Badge>}
                </>
              ),
            },
            {
              key: 'email',
              header: '이메일',
              sort: (u) => u.email,
              className: 'small',
              cell: (u) => (
                <>
                  {u.email} {!u.emailVerified && !u.withdrawnAt && <span className="muted">(미인증)</span>}
                </>
              ),
            },
            { key: 'logins', header: '로그인 수단', className: 'small', cell: (u) => (u.logins.length ? u.logins.map((l) => loginLabel[l] ?? l).join(' · ') : <span className="muted">없음</span>) },
            { key: 'orgs', header: '사업체', num: true, sort: (u) => u.orgs, cell: (u) => u.orgs },
            { key: 'createdAt', header: '가입일', sort: (u) => u.createdAt, className: 'muted', cell: (u) => formatDate(u.createdAt) },
            {
              key: 'actions',
              header: '',
              className: 'actions',
              cell: (u) =>
                can('admin.users.withdraw') &&
                !u.withdrawnAt &&
                !u.isAdmin && (
                  <button className="btn btn-sm btn-danger" onClick={() => setTarget(u)}>
                    탈퇴 처리
                  </button>
                ),
            },
          ]}
        />
      )}
      {target && (
        <form
          className="stack-sm note note-warn"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await action.run(() => api(`/api/admin/users/${target.id}/withdraw`, { method: 'POST', body: { reason } }));
            if (ok) {
              setTarget(null);
              setReason('');
              await list.reload();
            }
          }}
        >
          <strong>
            {target.name} ({target.email}) 탈퇴 처리
          </strong>
          <span>로그인·세션·외부 AI 연결이 끊기고 이름·이메일이 익명으로 바뀝니다. 되돌릴 수 없습니다. 혼자 경영자인 사업체가 있으면 거절됩니다.</span>
          <input placeholder="처리 사유(예: 문의함 탈퇴 요청 확인)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required aria-label="탈퇴 처리 사유" />
          <div className="form-inline">
            <button className="btn btn-danger" disabled={action.busy || !reason.trim()}>
              탈퇴 처리
            </button>
            <button type="button" className="btn" onClick={() => setTarget(null)}>
              취소
            </button>
          </div>
        </form>
      )}
      {can('admin.users.withdrawn') && (
      <form
        className="form-inline"
        onSubmit={async (e) => {
          e.preventDefault();
          await action.run(async () => setFound(await api<WithdrawnRow[]>(`/api/admin/withdrawn-accounts?email=${encodeURIComponent(lookup.trim())}`)));
        }}
      >
        <input placeholder="탈퇴 회원 원래 이메일(분쟁·법적 요청 때만)" value={lookup} onChange={(e) => setLookup(e.target.value)} minLength={3} aria-label="탈퇴 회원 보존 정보 조회" />
        <button className="btn btn-sm">보존 정보 조회</button>
        <span className="muted small">조회 기록이 남습니다.</span>
      </form>
      )}
      {found && found.length === 0 && <Empty>보존 중인 탈퇴 회원이 없습니다.</Empty>}
      {!!found?.length && (
        <table className="table table-stack">
          <tbody>
            {found.map((w) => (
              <tr key={w.userId}>
                <td>{w.name}</td>
                <td className="small">{w.email}</td>
                <td className="muted">탈퇴 {formatDate(w.withdrawnAt)}</td>
                <td className="muted">보존 {w.retainUntil}까지</td>
                <td className="small">{w.processedBy === 'self' ? '본인' : '운영자'}</td>
                <td className="small">{w.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

interface AdminPayment {
  id: string;
  orgId: string;
  orgName: string | null;
  amountWon: number;
  refundedWon: number;
  status: string;
  periodStart: string;
  periodEnd: string;
  approvedAt: string | null;
  failureMessage: string | null;
  pendingRefund: boolean;
}
interface RefundQuote {
  paymentId: string;
  amountWon: number;
  refundedWon: number;
  refundableWon: number;
  totalDays: number;
  usedDays: number;
  proratedWon: number;
  fullEligible: boolean;
  fullRefundDays: number;
}
const payLabel: Record<string, string> = {
  pending: '처리 중',
  done: '결제 완료',
  failed: '실패',
  canceled: '전액 취소',
  partial_canceled: '부분 취소',
  subsidized: '지원사업',
};
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

/**
 * 운영자: 이용료 결제 내역과 환불(토스 결제 취소).
 * 환불 정책: 결제 후 7일 이내 전액, 그 뒤 중도 해지는 남은 기간 일할, 위약금 없음. 고객센터 요청을 확인한 뒤 실행한다.
 */
export function AdminPayments() {
  const can = useCan();
  const list = useLoad(() => api<AdminPayment[]>('/api/admin/billing/payments'), []);
  const [quote, setQuote] = useState<RefundQuote | null>(null);
  const [basis, setBasis] = useState<'full' | 'prorated' | 'custom'>('prorated');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [endSubscription, setEnd] = useState(true);
  const action = useAction();

  const open = (id: string) =>
    action.run(async () => {
      const q = await api<RefundQuote>(`/api/admin/payments/${id}/refund-quote`);
      setQuote(q);
      setBasis(q.fullEligible ? 'full' : 'prorated');
      setAmount('');
      setReason('');
    });
  const planned = !quote ? 0 : basis === 'full' ? quote.refundableWon : basis === 'prorated' ? quote.proratedWon : Number(amount) || 0;

  return (
    <Section title="결제 내역 · 환불" aside={<span className="muted">최근 200건</span>}>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {list.data?.length === 0 && <Empty>결제 내역이 없습니다.</Empty>}
      {!!list.data?.length && (
        <table className="table table-cards">
          <thead>
            <tr>
              <th>사업체</th>
              <th>이용기간</th>
              <th>금액</th>
              <th>상태</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.data.map((p) => (
              <tr key={p.id}>
                <td>{p.orgName ?? '—'}</td>
                <td className="small">
                  {formatDate(p.periodStart)} ~ {formatDate(p.periodEnd)}
                </td>
                <td>
                  {won(p.amountWon)}
                  {p.refundedWon > 0 && <span className="muted small"> (환불 {won(p.refundedWon)})</span>}
                </td>
                <td>
                  <Badge tone={p.status === 'failed' ? 'bad' : p.status === 'done' ? 'ok' : undefined}>{payLabel[p.status] ?? p.status}</Badge>
                  {p.pendingRefund && <Badge tone="warn">환불 확인 필요</Badge>}
                </td>
                <td className="actions">
                  {can('admin.billing.refund') && ['done', 'partial_canceled'].includes(p.status) && (
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => void open(p.id)}>
                      환불
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {quote && (
        <form
          className="stack-sm note note-warn"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await action.run(() =>
              api(`/api/admin/payments/${quote.paymentId}/refund`, {
                method: 'POST',
                body: { basis, reason, endSubscription, ...(basis === 'custom' ? { amountWon: Number(amount) } : {}) },
              }),
            );
            if (ok) {
              setQuote(null);
              await list.reload();
            }
          }}
        >
          <strong>환불 금액 정하기</strong>
          <span>
            결제 {won(quote.amountWon)} · 이미 환불 {won(quote.refundedWon)} · 환불 가능 {won(quote.refundableWon)}
          </span>
          <span>
            이용 {quote.usedDays}일 / {quote.totalDays}일 · 일할 환불 {won(quote.proratedWon)} ·{' '}
            {quote.fullEligible ? `결제 후 ${quote.fullRefundDays}일 이내라 전액 환불 대상입니다.` : `결제 후 ${quote.fullRefundDays}일이 지났습니다(일할 환불 기준).`}
          </span>
          <div className="form-inline">
            <select value={basis} onChange={(e) => setBasis(e.target.value as typeof basis)} aria-label="환불 기준">
              <option value="full">남은 금액 전액</option>
              <option value="prorated">일할 금액</option>
              <option value="custom">직접 입력</option>
            </select>
            {basis === 'custom' && (
              <input type="number" min={1} max={quote.refundableWon} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="금액(원)" aria-label="환불 금액" />
            )}
            <label className="small">
              <input type="checkbox" checked={endSubscription} onChange={(e) => setEnd(e.target.checked)} /> 구독을 오늘로 끝내기
            </label>
          </div>
          <input placeholder="환불 사유(고객센터 요청 내용)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} required aria-label="환불 사유" />
          <div className="form-inline">
            <button className="btn btn-danger" disabled={action.busy || planned <= 0 || !reason.trim()}>
              {won(planned)} 환불 실행
            </button>
            <button type="button" className="btn" onClick={() => setQuote(null)}>
              닫기
            </button>
          </div>
          <span className="small">
            토스 결제 취소로 처리됩니다. 결과를 받지 못하면 ‘환불 확인 필요’로 남고, 같은 금액으로 다시 실행하면 한 번만 취소됩니다.
          </span>
        </form>
      )}
    </Section>
  );
}

interface AuthEvent {
  id: string;
  at: string;
  action: string;
  detail: Record<string, unknown> | null;
  userId: string;
  name: string;
  email: string;
}

const referrerLabel: Record<string, string> = {
  ACCOUNT_DELETE: '카카오계정 탈퇴',
  FORCED_ACCOUNT_DELETE: '카카오계정 강제 탈퇴',
  UNLINK_FROM_ADMIN: '카카오 고객센터 처리',
  UNLINK_FROM_APPS: '카카오계정에서 연결 끊기',
  INCOMPLETE_SIGN_UP: '가입 미완료',
};

function describeAuthEvent(e: AuthEvent) {
  const d = e.detail ?? {};
  const provider = loginLabel[String(d.provider)] ?? String(d.provider ?? '');
  switch (e.action) {
    case 'auth.social_linked':
      return `${provider} 연결`;
    case 'auth.social_unlinked':
      return `${provider} 해제(내 계정)`;
    case 'auth.kakao_unlinked':
      return `카카오 연결 해제 웹훅 수신 · ${referrerLabel[String(d.referrerType)] ?? '경로 미상'}${d.sessionsEnded ? ' · 로그인 수단이 없어 로그아웃' : ''}`;
    case 'auth.kakao_unlink_api':
      return `카카오 쪽 연결 끊기 ${d.ok ? '완료' : `실패(${String(d.status)})`} · ${d.reason === 'withdraw' ? '회원 탈퇴' : '내 계정에서 해제'}`;
    default:
      return e.action;
  }
}

/** 운영자: 최근 로그인 연결 기록(카카오 연결 해제 웹훅이 실제로 들어왔는지 확인) */
export function AdminAuthEvents() {
  const list = useLoad(() => api<AuthEvent[]>('/api/admin/auth-events'), []);
  return (
    <Section title="로그인 연결 기록" aside={<span className="muted">최근 50건</span>}>
      <ErrorNote error={list.error} loads={[list]} />
      {list.data?.length === 0 && <Empty>기록이 없습니다.</Empty>}
      {!!list.data?.length && (
        <table className="table table-stack">
          <tbody>
            {list.data.map((e) => (
              <tr key={e.id}>
                <td className="muted small">{new Date(e.at).toLocaleString('ko-KR')}</td>
                <td>
                  {e.name} <span className="muted small">{e.email}</span>
                </td>
                <td>{describeAuthEvent(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}
