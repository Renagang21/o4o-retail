import { policyKindLabel, policyPath, type PolicyKind } from '@o4o-retail/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { spaceLabel, type OrgKind, type SpaceKey } from '@o4o-retail/shared';
import { AdminApp } from './pages/AdminApp';
import { CommunityPage } from './pages/Community';
import { WorkFooter } from './public/PublicSite';
import { apexHref, currentSpace, loginHref, orgHref, spaceHref } from './site';
import { AiGuidePage, HomePage, PartnersPage, PolicyPage, PricingPage, RoleStartPage, SupportPage } from './public/PublicSite';
import type { RoleKey } from './public/content';
import { api, authClient, kindLabel, orgStatusLabel, policyHref, roleLabel, type Me, type MembershipView } from './api';
import { PolicyChangeBanner } from './pages/Policies';
import { AccountPage } from './pages/Account';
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
const AI = 'ai';
const CREATOR = 'creator';
const ACCOUNT = 'account';
const COMMUNITY = 'community';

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

/** 대표 주소에서만 내는 화면 경로 */
const isApexPath = (path: string) =>
  ['/about', '/ai', '/pricing', '/support', '/partners', '/login', '/signup', '/reset-password', '/consent'].includes(path) ||
  path.startsWith('/start/') ||
  (Object.values(policyPath) as string[]).includes(path);

/**
 * 운영 관리 화면은 admin. 의 AdminApp 하나뿐이다(관리자 전용 Google 로그인).
 * 대표 주소·업무 공간에는 운영 관리 화면이 없고, 대표 주소의 /admin 은 admin. 으로 보낸다.
 * 한 주소 방식(SPACES_ENABLED 끔)은 개발·시험용이며, 그때만 같은 화면을 /admin 경로로 낸다(운영 배포는 이 방식을 거부한다).
 */
export function App() {
  const space = currentSpace();
  if (space === 'admin' || (space === 'single' && window.location.pathname === '/admin')) return <AdminApp />;
  return <MainApp space={space} />;
}

function MainApp({ space }: { space: ReturnType<typeof currentSpace> }) {
  const session = authClient.useSession();
  const path = usePath();
  const workSpace = space !== 'apex' && space !== 'single';
  // 업무 공간 주소로 온 안내·로그인 화면은 대표 주소로 보낸다
  const toApex = workSpace && isApexPath(path);
  useEffect(() => {
    if (toApex) window.location.replace(apexHref(path + window.location.search));
  }, [toApex, path]);
  const needLogin = workSpace && !session.isPending && !session.data;
  useEffect(() => {
    if (needLogin) window.location.replace(loginHref());
  }, [needLogin]);
  // 운영 관리는 admin. 에서만: 대표 주소의 /admin(운영자 알림 메일 링크 등)은 admin. 으로 보낸다
  const toAdmin = space === 'apex' && path === '/admin';
  useEffect(() => {
    if (toAdmin) window.location.replace(spaceHref('admin', `/${window.location.hash}`));
  }, [toAdmin]);
  if (session.isPending || toApex || needLogin || toAdmin) return <div className="boot">불러오는 중…</div>;
  const signedIn = !!session.data;

  // 대표 서비스 공개 화면: 로그인 여부와 관계없이 볼 수 있다
  if (path === '/about') return <HomePage signedIn={signedIn} />;
  if (path === '/ai') return <AiGuidePage signedIn={signedIn} />;
  const policy = (Object.keys(policyPath) as PolicyKind[]).find((k) => policyPath[k] === path);
  if (policy) return <PolicyPage key={policy} kind={policy} signedIn={signedIn} />;
  if (path === '/pricing') return <PricingPage signedIn={signedIn} />;
  if (path === '/support') return <SupportPage signedIn={signedIn} />;
  if (path === '/partners') return <PartnersPage signedIn={signedIn} />;
  const start = path.match(/^\/start\/([a-z]+)$/)?.[1] as RoleKey | undefined;
  if (start && roleKeys.includes(start)) return <RoleStartPage role={start} signedIn={signedIn} />;

  // 외부 AI 연결: 로그인 → 동의 화면. 로그인 후에는 서버가 동의 화면으로 이어 보낸다.
  if (path === '/login') return <AuthPage />;
  if (path === '/reset-password') return <ResetPasswordPage />;
  if (path === '/signup') return signedIn ? <Signed space={space} /> : <AuthPage initial="signup" />;
  if (!signedIn) return <HomePage signedIn={false} />;
  if (path === '/consent') return <ConsentGate />;
  return <Signed space={space} />;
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

/** 공간별로 다루는 사업체 종류 */
const spaceKinds: Record<string, OrgKind[]> = {
  single: ['store', 'supplier', 'cooperative'],
  apex: [],
  store: ['store'],
  supplier: ['supplier'],
  coop: ['cooperative'],
  community: [],
  funding: ['store', 'supplier'],
  campaign: ['supplier'],
};
/** 공간별로 보이는 업무 탭(없으면 전체). 펀딩·캠페인은 자기 공간에서 다룬다 */
const spaceTabs: Record<string, { only?: string[]; exclude?: string[] }> = {
  store: { exclude: ['fundings'] },
  supplier: { exclude: ['supplier-fundings', 'campaigns'] },
  funding: { only: ['fundings', 'supplier-fundings'] },
  campaign: { only: ['campaigns'] },
};

function Signed({ space }: { space: ReturnType<typeof currentSpace> }) {
  const me = useLoad(() => api<Me>('/api/me'), []);
  const single = space === 'single';
  const apex = space === 'apex';
  // 결제창 등에서 돌아올 때는 주소의 org 를 우선한다.
  const [active, setActive] = useState<string | null>(() => {
    const q = new URLSearchParams(window.location.search);
    // 공개 화면에서 넘어온 진입: 크리에이터·AI 연결·계정·사업 참여 신청
    if (q.get('go') === 'creator') return single ? CREATOR : null;
    if (q.get('go') === 'ai') return AI;
    if (q.get('go') === 'account') return ACCOUNT;
    if (q.has('apply')) return null;
    if (space === 'campaign' && !q.get('org')) return CREATOR;
    if (space === 'community' || (single && q.get('go') === 'community')) return COMMUNITY;
    return q.get('org') ?? localStorage.getItem(ORG_KEY);
  });
  // 크리에이터 화면은 캠페인 공간, 커뮤니티는 커뮤니티 공간에서 연다
  useEffect(() => {
    const go = new URLSearchParams(window.location.search).get('go');
    if (apex && go === 'creator') window.location.replace(spaceHref('campaign', '/'));
    if (apex && go === 'community') window.location.replace(spaceHref('community', '/'));
  }, [apex]);
  const inviteToken = new URLSearchParams(window.location.search).get('invite');

  const all = me.data?.memberships ?? [];
  const kinds = spaceKinds[space] ?? [];
  const memberships = all.filter((m) => kinds.includes(m.kind));
  const elsewhere = all.filter((m) => !kinds.includes(m.kind));
  const current = memberships.find((m) => m.orgId === active) ?? null;
  const personal = (id: string | null) => id === COMMUNITY || id === AI || id === CREATOR || id === ACCOUNT;

  useEffect(() => {
    if (!me.data) return;
    // 내 홈(대표 주소)으로 온 사업체 주소(알림 메일 ?org=)는 그 사업체의 업무 공간으로 보낸다
    const orgParam = new URLSearchParams(window.location.search).get('org');
    const target = apex && orgParam ? all.find((m) => m.orgId === orgParam) : undefined;
    if (target) {
      window.location.replace(orgHref(target.kind, target.orgId));
      return;
    }
    if (active === null && new URLSearchParams(window.location.search).has('apply')) return;
    if (personal(active)) return;
    if (!current) {
      const first = memberships.find((m) => m.memberStatus === 'active') ?? memberships[0] ?? null;
      setActive(first?.orgId ?? (apex ? ACCOUNT : null));
    }
  }, [me.data]);

  useEffect(() => {
    if (active) localStorage.setItem(ORG_KEY, active);
  }, [active]);

  // 승인·정지 같은 상태 변화가 바로 보이도록 사업체를 고를 때마다 소속 정보를 다시 읽는다.
  const choose = (id: string | null) => {
    setActive(id);
    void me.reload();
  };

  const signOut = async () => {
    await authClient.signOut();
    localStorage.removeItem(ORG_KEY);
    window.location.href = apexHref('/about');
  };

  if (me.data?.pendingPolicies?.length) return <PolicyGate pending={me.data.pendingPolicies} onDone={me.reload} />;

  // 업무 공간에서는 계정·AI 연결·사업체 신청을 대표 주소(내 홈)로 보낸다
  const personalLink = (id: string, label: string, meta: ReactNode, go: string) =>
    single || apex ? (
      <button className={`org-btn ${active === id ? 'is-active' : ''}`} onClick={() => choose(id)}>
        <span className="org-name">{label}</span>
        <span className="org-meta">{meta}</span>
      </button>
    ) : (
      <a className="org-btn" href={apexHref(go)}>
        <span className="org-name">{label}</span>
        <span className="org-meta">{meta}</span>
      </a>
    );
  const tabsFor = spaceTabs[space] ?? {};

  return (
    <div className="shell">
      <aside className="side">
        <a className="brand" href={apexHref('/')}>
          O4O <span>Retail</span>
          {!single && !apex && <small className="space-name">{spaceLabel[space as SpaceKey]}</small>}
        </a>
        <nav className="org-list" aria-label="사업체">
          {memberships.map((m) => (
            <OrgButton key={m.orgId} m={m} active={m.orgId === active} onClick={() => choose(m.orgId)} />
          ))}
          {space === 'campaign' && (
            <button className={`org-btn ${active === CREATOR ? 'is-active' : ''}`} onClick={() => choose(CREATOR)}>
              <span className="org-name">크리에이터</span>
              <span className="org-meta">캠페인 지원·납품</span>
            </button>
          )}
          {single && me.data?.isPlatformAdmin && (
            <a className="org-btn" href="/admin">
              <span className="org-name">운영 관리</span>
              <span className="org-meta">플랫폼 운영자 · 개발용 한 주소 방식</span>
            </a>
          )}
          {(single || space === 'community') && (
            <button className={`org-btn ${active === COMMUNITY ? 'is-active' : ''}`} onClick={() => choose(COMMUNITY)}>
              <span className="org-name">커뮤니티</span>
              <span className="org-meta">포럼·공지·자료</span>
            </button>
          )}
          {personalLink(AI, 'AI 연결', 'Claude·ChatGPT 등', '/?go=ai')}
          {single && (
            <button className={`org-btn ${active === CREATOR ? 'is-active' : ''}`} onClick={() => choose(CREATOR)}>
              <span className="org-name">크리에이터</span>
              <span className="org-meta">캠페인 지원·납품</span>
            </button>
          )}
          {personalLink(
            ACCOUNT,
            '내 계정 · 문의',
            <>{me.data?.noticesUnread ? `새 알림 ${me.data.noticesUnread} · ` : ''}문의·개선 요청·탈퇴</>,
            '/?go=account',
          )}
          {single || apex ? (
            <button className={`org-btn org-new ${active === null ? 'is-active' : ''}`} onClick={() => choose(null)}>
              + 사업체 신청
            </button>
          ) : (
            <a className="org-btn org-new" href={apexHref('/?apply=1')}>
              + 사업체 신청
            </a>
          )}
        </nav>
        {!single && <SpaceLinks space={space} elsewhere={elsewhere} admin={!!me.data?.isPlatformAdmin} />}
        <nav className="side-links">
          <a href={apexHref('/about')}>서비스 안내</a>
          <a href={apexHref('/pricing')}>이용요금</a>
          <a href={apexHref('/terms')}>이용약관</a>
          <a href={apexHref('/privacy')}>개인정보처리방침</a>
          <a href={apexHref('/refund')}>해지·환불 정책</a>
          <a href={apexHref('/participation')}>사업 참여 약관</a>
          <a href={apexHref('/support')}>고객센터</a>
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
        {active === COMMUNITY ? (
          <CommunityPage />
        ) : active === CREATOR ? (
          <CreatorPage />
        ) : active === ACCOUNT && me.data ? (
          <AccountPage memberships={all} user={me.data.user} onChanged={me.reload} />
        ) : active === AI && me.data ? (
          <AiConnections mcpUrl={me.data.mcpUrl} />
        ) : current ? (
          <OrgView m={current} tabs={tabsFor} />
        ) : single || apex ? (
          <NewOrgForm
            onCreated={async (id) => {
              await me.reload();
              setActive(id);
            }}
          />
        ) : me.data ? (
          <EmptySpace space={space as SpaceKey} />
        ) : null}
        <WorkFooter />
      </main>
    </div>
  );
}

/** 다른 공간으로 가는 길(내 홈·다른 사업체·커뮤니티·펀딩·캠페인·운영 관리) */
function SpaceLinks({ space, elsewhere, admin }: { space: string; elsewhere: MembershipView[]; admin: boolean }) {
  const shared: SpaceKey[] = ['community', 'funding', 'campaign'];
  return (
    <nav className="side-links space-links" aria-label="다른 공간">
      {space !== 'apex' && <a href={apexHref('/')}>내 홈</a>}
      {elsewhere.map((m) => (
        <a key={m.orgId} href={orgHref(m.kind, m.orgId)}>
          {m.name} <small className="muted">{kindLabel[m.kind]}</small>
        </a>
      ))}
      {shared
        .filter((k) => k !== space)
        .map((k) => (
          <a key={k} href={spaceHref(k, '/')}>
            {spaceLabel[k]}
          </a>
        ))}
      {admin && <a href={spaceHref('admin', '/')}>운영 관리</a>}
    </nav>
  );
}

function EmptySpace({ space }: { space: SpaceKey }) {
  return (
    <div className="page">
      <header className="page-head">
        <h1>{spaceLabel[space]}</h1>
      </header>
      <p className="lead">이 공간에서 이용할 사업체가 아직 없습니다. 내 홈에서 사업 참여를 신청하거나 초대를 받아 시작하세요.</p>
      <a className="btn btn-primary" href={apexHref('/?apply=1')}>
        사업 참여 신청
      </a>
    </div>
  );
}

function OrgButton({ m, active, onClick }: { m: MembershipView; active: boolean; onClick: () => void }) {
  // 내 홈(대표 주소)에서는 사업체를 고르면 그 업무 공간으로 간다
  if (currentSpace() === 'apex') {
    return (
      <a className="org-btn" href={orgHref(m.kind, m.orgId)}>
        <span className="org-name">{m.name}</span>
        <span className="org-meta">
          {kindLabel[m.kind]} · {roleLabel[m.role]}
          {m.orgStatus !== 'active' && ` · ${orgStatusLabel[m.orgStatus]}`}
          {m.memberStatus === 'pending_approval' && ' · 승인 대기'}
        </span>
      </a>
    );
  }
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

function OrgView({ m, tabs }: { m: MembershipView; tabs: { only?: string[]; exclude?: string[] } }) {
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
  return <OrgWorkspace key={m.orgId} m={m} only={tabs.only} exclude={tabs.exclude} />;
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
