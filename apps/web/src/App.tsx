import { policyKindLabel, policyPath, type PolicyKind } from '@o4o-retail/shared';
import { useEffect, useState } from 'react';
import { AiGuidePage, HomePage, PolicyPage, PricingPage, RoleStartPage, SupportPage } from './public/PublicSite';
import type { RoleKey } from './public/content';
import { api, authClient, kindLabel, orgStatusLabel, policyHref, roleLabel, type Me, type MembershipView } from './api';
import { PolicyChangeBanner } from './pages/Policies';
import { AccountPage } from './pages/Account';
import { AdminPage } from './pages/AdminPage';
import { AiConnections } from './pages/AiConnections';
import { AuthPage } from './pages/AuthPage';
import { ResetPasswordPage } from './pages/MailPages';
import { ConsentPage } from './pages/Consent';
import { CreatorPage } from './pages/Creator';
import { InviteAccept } from './pages/InviteAccept';
import { NewOrgForm } from './pages/NewOrgForm';
import { OrgWorkspace } from './pages/OrgWorkspace';
import { Badge, ErrorNote, useLoad, ConfirmHost } from './ui';

const ORG_KEY = 'o4o-retail.activeOrg';
const ADMIN = 'admin';
const AI = 'ai';
const CREATOR = 'creator';
const ACCOUNT = 'account';

const roleKeys: RoleKey[] = ['store', 'supplier', 'cooperative', 'creator'];

/** 주소 바뀜(공개 화면 안의 이동)을 따라간다 */
function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return path;
}

export function App() {
  const session = authClient.useSession();
  const path = usePath();
  if (session.isPending) return <div className="boot">불러오는 중…</div>;
  const signedIn = !!session.data;

  // 대표 서비스 공개 화면: 로그인 여부와 관계없이 볼 수 있다
  if (path === '/about') return <HomePage signedIn={signedIn} />;
  if (path === '/ai') return <AiGuidePage signedIn={signedIn} />;
  const policy = (Object.keys(policyPath) as PolicyKind[]).find((k) => policyPath[k] === path);
  if (policy) return <PolicyPage key={policy} kind={policy} signedIn={signedIn} />;
  if (path === '/pricing') return <PricingPage signedIn={signedIn} />;
  if (path === '/support') return <SupportPage signedIn={signedIn} />;
  const start = path.match(/^\/start\/([a-z]+)$/)?.[1] as RoleKey | undefined;
  if (start && roleKeys.includes(start)) return <RoleStartPage role={start} signedIn={signedIn} />;

  // 외부 AI 연결: 로그인 → 동의 화면. 로그인 후에는 서버가 동의 화면으로 이어 보낸다.
  if (path === '/login') return <AuthPage />;
  if (path === '/reset-password') return <ResetPasswordPage />;
  if (path === '/signup') return signedIn ? <Signed /> : <AuthPage initial="signup" />;
  if (!signedIn) return <HomePage signedIn={false} />;
  if (path === '/consent') return <ConsentGate />;
  return <Signed />;
}

/** 외부 AI 연결 동의 전에도, 소셜로 막 가입한 회원처럼 약관 동의가 없는 회원은 먼저 동의를 받는다 */
function ConsentGate() {
  const me = useLoad(() => api<Me>('/api/me'), []);
  if (me.loading && !me.data) return <div className="boot">불러오는 중…</div>;
  if (me.data?.pendingPolicies?.length) return <PolicyGate pending={me.data.pendingPolicies} onDone={me.reload} />;
  return <ConsentPage />;
}

/** 처음 이용하는 회원(동의 기록이 없는 회원)만 작업공간 전에 동의를 받는다. 약관 개정은 막지 않고 안내 띠로 알린다 */
function PolicyGate({ pending, onDone }: { pending: Me['pendingPolicies']; onDone: () => Promise<void> }) {
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <div className="auth">
      <div className="auth-panel">
        <h1>약관 동의</h1>
        <p className="auth-sub">O4O Retail 을 이용하려면 아래 문서를 확인하고 동의해 주세요.</p>
        <ul>
          {pending.map((p) => (
            <li key={p.id}>
              <a href={policyHref(p)} target="_blank" rel="noopener">
                {policyKindLabel[p.kind]} 제{p.version}판
              </a>{' '}
              <small className="muted">{p.phase === 'scheduled' ? `${p.effectiveDate} 시행 예정` : `시행 ${p.effectiveDate}`}</small>
            </li>
          ))}
        </ul>
        <label className="check">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          위 문서를 확인했고 동의합니다
        </label>
        <ErrorNote error={error} />
        <button
          className="btn btn-primary"
          disabled={!agreed}
          onClick={async () => {
            try {
              await api('/api/me/policy-acceptances', { method: 'POST', body: { documentIds: pending.map((p) => p.id) } });
              await onDone();
            } catch (e) {
              setError(e);
            }
          }}
        >
          동의하고 계속
        </button>
        <button className="link" onClick={() => void authClient.signOut().then(() => (window.location.href = '/about'))}>
          동의하지 않고 로그아웃
        </button>
      </div>
    </div>
  );
}

function Signed() {
  const me = useLoad(() => api<Me>('/api/me'), []);
  // 결제창 등에서 돌아올 때는 주소의 org 를 우선한다.
  const [active, setActive] = useState<string | null>(() => {
    const q = new URLSearchParams(window.location.search);
    // 공개 화면에서 넘어온 진입: 크리에이터·AI 연결·사업 참여 신청
    if (q.get('go') === 'creator') return CREATOR;
    if (q.get('go') === 'ai') return AI;
    if (q.has('apply')) return null;
    return q.get('org') ?? localStorage.getItem(ORG_KEY);
  });
  const inviteToken = new URLSearchParams(window.location.search).get('invite');

  const memberships = me.data?.memberships ?? [];
  const current = memberships.find((m) => m.orgId === active) ?? null;

  useEffect(() => {
    if (!me.data) return;
    if (active === null && new URLSearchParams(window.location.search).has('apply')) return;
    if (active === AI || active === CREATOR || active === ACCOUNT || (active === ADMIN && me.data.isPlatformAdmin)) return;
    if (!current) {
      const first = memberships.find((m) => m.memberStatus === 'active') ?? memberships[0] ?? null;
      setActive(first?.orgId ?? null);
    }
  }, [me.data]);

  useEffect(() => {
    if (active) localStorage.setItem(ORG_KEY, active);
    else localStorage.removeItem(ORG_KEY);
  }, [active]);

  // 승인·정지 같은 상태 변화가 바로 보이도록 사업체를 고를 때마다 소속 정보를 다시 읽는다.
  const choose = (id: string | null) => {
    setActive(id);
    void me.reload();
  };

  const signOut = async () => {
    await authClient.signOut();
    localStorage.removeItem(ORG_KEY);
    window.location.href = '/about';
  };

  if (me.data?.pendingPolicies?.length) return <PolicyGate pending={me.data.pendingPolicies} onDone={me.reload} />;

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          O4O <span>Retail</span>
        </div>
        <nav className="org-list" aria-label="사업체">
          {memberships.map((m) => (
            <OrgButton key={m.orgId} m={m} active={m.orgId === active} onClick={() => choose(m.orgId)} />
          ))}
          {me.data?.isPlatformAdmin && (
            <button className={`org-btn ${active === ADMIN ? 'is-active' : ''}`} onClick={() => choose(ADMIN)}>
              <span className="org-name">운영 관리</span>
              <span className="org-meta">플랫폼 운영자</span>
            </button>
          )}
          <button className={`org-btn ${active === AI ? 'is-active' : ''}`} onClick={() => choose(AI)}>
            <span className="org-name">AI 연결</span>
            <span className="org-meta">Claude·ChatGPT 등</span>
          </button>
          <button className={`org-btn ${active === CREATOR ? 'is-active' : ''}`} onClick={() => choose(CREATOR)}>
            <span className="org-name">크리에이터</span>
            <span className="org-meta">캠페인 지원·납품</span>
          </button>
          <button className={`org-btn ${active === ACCOUNT ? 'is-active' : ''}`} onClick={() => choose(ACCOUNT)}>
            <span className="org-name">내 계정 · 문의</span>
            <span className="org-meta">
              {me.data?.noticesUnread ? `새 알림 ${me.data.noticesUnread} · ` : ''}문의·개선 요청·탈퇴
            </span>
          </button>
          <button className={`org-btn org-new ${active === null ? 'is-active' : ''}`} onClick={() => choose(null)}>
            + 사업체 신청
          </button>
        </nav>
        <nav className="side-links">
          <a href="/about">서비스 안내</a>
          <a href="/pricing">이용요금</a>
          <a href="/terms">이용약관</a>
          <a href="/privacy">개인정보처리방침</a>
          <a href="/refund">해지·환불 정책</a>
          <a href="/participation">사업 참여 약관</a>
          <a href="/support">고객센터</a>
        </nav>
        <div className="side-foot">
          <span title={me.data?.user.email}>{me.data?.user.name}</span>
          <button className="link" onClick={signOut}>
            로그아웃
          </button>
        </div>
      </aside>
      <main className="main">
        <ConfirmHost />
        <ErrorNote error={me.error} loads={[me]} />
        {me.data && <PolicyChangeBanner changes={me.data.policyChanges ?? []} onDone={me.reload} />}
        {inviteToken && <InviteAccept token={inviteToken} onDone={(orgId) => choose(orgId)} />}
        {active === CREATOR ? (
          <CreatorPage />
        ) : active === ACCOUNT && me.data ? (
          <AccountPage memberships={memberships} user={me.data.user} onNoticesRead={me.reload} />
        ) : active === AI && me.data ? (
          <AiConnections mcpUrl={me.data.mcpUrl} />
        ) : active === ADMIN && me.data?.isPlatformAdmin ? (
          <AdminPage />
        ) : current ? (
          <OrgView m={current} />
        ) : (
          <NewOrgForm
            onCreated={async (id) => {
              await me.reload();
              setActive(id);
            }}
          />
        )}
      </main>
    </div>
  );
}

function OrgButton({ m, active, onClick }: { m: MembershipView; active: boolean; onClick: () => void }) {
  return (
    <button className={`org-btn ${active ? 'is-active' : ''}`} onClick={onClick}>
      <span className="org-name">{m.name}</span>
      <span className="org-meta">
        {kindLabel[m.kind]} · {roleLabel[m.role]}
        {m.orgStatus !== 'active' && ` · ${orgStatusLabel[m.orgStatus]}`}
        {m.memberStatus === 'pending_approval' && ' · 승인 대기'}
      </span>
    </button>
  );
}

function OrgView({ m }: { m: MembershipView }) {
  if (m.memberStatus !== 'active') {
    return (
      <Blocked title={m.name} tone="warn" label="최종 승인 대기">
        초대를 수락했습니다. 사업체 경영자가 최종 승인하면 업무를 시작할 수 있습니다.
      </Blocked>
    );
  }
  if (m.orgStatus !== 'active') {
    return (
      <Blocked title={m.name} tone={m.orgStatus === 'pending' ? 'warn' : 'bad'} label={orgStatusLabel[m.orgStatus]}>
        {m.orgStatus === 'pending'
          ? '사업 참여 신청이 접수되었습니다. 운영자 승인 후 업무를 시작할 수 있습니다.'
          : '현재 이 사업체의 업무를 이용할 수 없습니다. 운영자에게 문의하세요.'}
      </Blocked>
    );
  }
  return <OrgWorkspace key={m.orgId} m={m} />;
}

function Blocked({
  title,
  label,
  tone,
  children,
}: {
  title: string;
  label: string;
  tone: 'warn' | 'bad';
  children: React.ReactNode;
}) {
  return (
    <div className="page">
      <header className="page-head">
        <h1>{title}</h1>
        <Badge tone={tone}>{label}</Badge>
      </header>
      <p className="lead">{children}</p>
    </div>
  );
}
