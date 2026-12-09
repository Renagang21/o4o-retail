import { policyPath, spaceLabel, type OrgKind, type PolicyKind, type SpaceKey } from '@o4o-retail/shared';
import { useEffect, useState } from 'react';
import { api, authClient, kindLabel, orgStatusLabel, roleLabel, type Me, type MembershipView } from './api';
import { AdminApp } from './pages/AdminApp';
import { AuthPage } from './pages/AuthPage';
import { CommunityPage } from './pages/Community';
import { ConsentPage } from './pages/Consent';
import { CreatorPage } from './pages/Creator';
import { ResetPasswordPage } from './pages/MailPages';
import { MyHome, isMyPath } from './pages/MyHome';
import { OrgWorkspace } from './pages/OrgWorkspace';
import { PolicyChangeBanner, PolicyGate } from './pages/Policies';
import type { RoleKey } from './public/content';
import { AiGuidePage, HomePage, PartnersPage, PolicyPage, PricingPage, RoleStartPage, SupportPage, WorkFooter } from './public/PublicSite';
import { recordVisit } from './shell/places';
import { TopBar } from './shell/TopBar';
import { apexHref, currentSpace, loginHref, orgHref, spaceHref } from './site';
import { Badge, ConfirmHost, ErrorNote, useLoad } from './ui';

const ORG_KEY = 'o4o-retail.activeOrg';
const CREATOR = 'creator';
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
  isMyPath(path) ||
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

/**
 * 옛 진입 주소(메일·알림·공개 화면 링크)를 새 주소로: 개인 기능은 My Home, 공동 공간은 그 공간 주소.
 * 대표 주소·업무 공간 어디서 와도 같은 곳으로 보낸다. ?org= 는 소속을 알아야 해서 로그인 후 따로 처리한다.
 */
function legacyTarget(space: ReturnType<typeof currentSpace>, path: string): string | null {
  if (path !== '/') return null;
  const q = new URLSearchParams(window.location.search);
  const go = q.get('go');
  if (go === 'account') return apexHref('/my');
  if (go === 'ai') return apexHref('/my/ai');
  const invite = q.get('invite');
  if (invite) return apexHref(`/my/services?invite=${encodeURIComponent(invite)}`);
  if (q.has('apply')) {
    const kind = q.get('apply');
    return apexHref(`/my/services${kind && kind !== '1' ? `?apply=${encodeURIComponent(kind)}` : ''}#apply`);
  }
  if (space === 'apex' && go === 'creator') return spaceHref('campaign', '/');
  if (space === 'apex' && go === 'community') return spaceHref('community', '/');
  return null;
}

function MainApp({ space }: { space: ReturnType<typeof currentSpace> }) {
  const session = authClient.useSession();
  const path = usePath();
  const workSpace = space !== 'apex' && space !== 'single';
  // 업무 공간 주소로 온 안내·로그인·My Home 화면은 대표 주소로 보낸다
  const toApex = workSpace && isApexPath(path);
  useEffect(() => {
    if (toApex) window.location.replace(apexHref(path + window.location.search + window.location.hash));
  }, [toApex, path]);
  const signedIn = !!session.data;
  const legacy = !session.isPending && !toApex ? legacyTarget(space, path) : null;
  useEffect(() => {
    if (!legacy) return;
    // 로그인 전이면 로그인한 뒤 그 주소로 간다
    window.location.replace(signedIn ? legacy : `${apexHref('/login')}?next=${encodeURIComponent(legacy)}`);
  }, [legacy, signedIn]);
  const needLogin = (workSpace || isMyPath(path)) && !session.isPending && !session.data;
  useEffect(() => {
    if (needLogin) window.location.replace(workSpace ? loginHref() : `/login?next=${encodeURIComponent(path + window.location.search)}`);
  }, [needLogin, workSpace, path]);
  // 운영 관리는 admin. 에서만: 대표 주소의 /admin(운영자 알림 메일 링크 등)은 admin. 으로 보낸다
  const toAdmin = space === 'apex' && path === '/admin';
  useEffect(() => {
    if (toAdmin) window.location.replace(spaceHref('admin', `/${window.location.hash}`));
  }, [toAdmin]);
  if (session.isPending || toApex || needLogin || toAdmin || legacy) return <div className="boot">불러오는 중…</div>;

  // 대표 서비스 공개 화면: 로그인 전후 같은 틀(로그인 후에는 상단에 서비스 전환·My Home·계정 메뉴)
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
  if (path === '/signup' && !signedIn) return <AuthPage initial="signup" />;
  if (path === '/signup') return <Redirect to="/my" />;
  if (isMyPath(path)) return <MyHome path={path} />;
  if (path === '/consent' && signedIn) return <ConsentGate />;
  if (!signedIn) return <HomePage signedIn={false} />;
  // 대표 홈: 로그인 후에도 소개·진입 화면. 옛 사업체 주소(?org=)만 그 업무 공간으로 보낸다
  if (space === 'apex') return new URLSearchParams(window.location.search).has('org') ? <OrgRedirect /> : <HomePage signedIn />;
  // 업무 공간(한 주소 방식에서는 / 가 모든 업무 공간을 겸한다: 개발·시험용)
  return <Signed space={space} />;
}

function Redirect({ to }: { to: string }) {
  useEffect(() => window.location.replace(to), [to]);
  return <div className="boot">불러오는 중…</div>;
}

/** 대표 주소로 온 사업체 주소(알림 메일 ?org=)는 그 사업체의 업무 공간으로, 소속이 아니면 My Home 으로 */
function OrgRedirect() {
  const me = useLoad(() => api<Me>('/api/me'), []);
  useEffect(() => {
    if (!me.data && !me.error) return;
    const id = new URLSearchParams(window.location.search).get('org');
    const m = me.data?.memberships.find((x) => x.orgId === id);
    window.location.replace(m ? orgHref(m.kind, m.orgId) : '/my');
  }, [me.data, me.error]);
  return <div className="boot">불러오는 중…</div>;
}

/** 외부 AI 연결 동의 전에도, 소셜로 막 가입한 회원처럼 약관 동의가 없는 회원은 먼저 동의를 받는다 */
function ConsentGate() {
  const me = useLoad(() => api<Me>('/api/me'), []);
  if (me.loading && !me.data) return <div className="boot">불러오는 중…</div>;
  if (me.data?.pendingPolicies?.length) return <PolicyGate pending={me.data.pendingPolicies} onDone={me.reload} />;
  return <ConsentPage />;
}

/** 공간별로 다루는 사업체 종류 */
const spaceKinds: Record<string, OrgKind[]> = {
  single: ['store', 'supplier', 'cooperative'],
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

/**
 * 업무 공간 화면(store.·supplier.·coop.·community.·funding.·campaign.): 상단 공통 바 + 이 공간의 사업체 목록 + 업무.
 * 개인 기능(내 정보·알림·AI 연결·문의·사업 참여 신청)은 My Home 에서 한다. 다른 공간으로는 상단 ‘서비스’에서 간다.
 */
function Signed({ space }: { space: ReturnType<typeof currentSpace> }) {
  const me = useLoad(() => api<Me>('/api/me'), []);
  const single = space === 'single';
  // 결제창 등에서 돌아올 때는 주소의 org 를 우선한다.
  const [active, setActive] = useState<string | null>(() => {
    const q = new URLSearchParams(window.location.search);
    if (space === 'campaign' && !q.get('org')) return CREATOR;
    if (single && q.get('go') === 'creator') return CREATOR;
    if (space === 'community' || (single && q.get('go') === 'community')) return COMMUNITY;
    return q.get('org') ?? localStorage.getItem(ORG_KEY);
  });

  const all = me.data?.memberships ?? [];
  const kinds = spaceKinds[space] ?? [];
  const memberships = all.filter((m) => kinds.includes(m.kind) && m.memberStatus !== 'revoked');
  const current = memberships.find((m) => m.orgId === active) ?? null;
  const personal = (id: string | null) => id === COMMUNITY || id === CREATOR;

  useEffect(() => {
    if (!me.data || personal(active) || current) return;
    const first = memberships.find((m) => m.memberStatus === 'active') ?? memberships[0] ?? null;
    setActive(first?.orgId ?? null);
  }, [me.data]);

  useEffect(() => {
    if (active && !personal(active)) localStorage.setItem(ORG_KEY, active);
  }, [active]);

  // 승인·정지 같은 상태 변화가 바로 보이도록 사업체를 고를 때마다 소속 정보를 다시 읽는다.
  const choose = (id: string | null) => {
    setActive(id);
    if (id && !personal(id)) recordVisit(`org:${id}`);
    void me.reload();
  };

  if (me.data?.pendingPolicies?.length) return <PolicyGate pending={me.data.pendingPolicies} onDone={me.reload} />;
  const tabsFor = spaceTabs[space] ?? {};
  const spaceName = single ? '업무(개발용 한 주소)' : spaceLabel[space as SpaceKey];

  return (
    <div className="work">
      <TopBar me={me.data} spaceName={spaceName} />
      <div className="shell">
        <aside className="side">
          <nav className="org-list" aria-label="사업체">
            {memberships.map((m) => (
              <OrgButton key={m.orgId} m={m} active={m.orgId === active} onClick={() => choose(m.orgId)} />
            ))}
            {(space === 'campaign' || single) && (
              <button className={`org-btn ${active === CREATOR ? 'is-active' : ''}`} onClick={() => choose(CREATOR)}>
                <span className="org-name">크리에이터</span>
                <span className="org-meta">캠페인 지원·납품</span>
              </button>
            )}
            {(single || space === 'community') && (
              <button className={`org-btn ${active === COMMUNITY ? 'is-active' : ''}`} onClick={() => choose(COMMUNITY)}>
                <span className="org-name">커뮤니티</span>
                <span className="org-meta">포럼·공지·자료</span>
              </button>
            )}
            {kinds.length > 0 && (
              <a className="org-btn org-new" href={apexHref('/my/services#apply')}>
                + 사업 참여 신청
              </a>
            )}
          </nav>
        </aside>
        <main className="main">
          <ConfirmHost />
          <ErrorNote error={me.error} loads={[me]} />
          {me.data && <PolicyChangeBanner changes={me.data.policyChanges ?? []} onDone={me.reload} />}
          {active === COMMUNITY ? (
            <CommunityPage />
          ) : active === CREATOR ? (
            <CreatorPage />
          ) : current ? (
            <OrgView m={current} tabs={tabsFor} />
          ) : me.data ? (
            <EmptySpace name={spaceName} />
          ) : null}
          <WorkFooter />
        </main>
      </div>
    </div>
  );
}

function EmptySpace({ name }: { name: string }) {
  return (
    <div className="page">
      <header className="page-head">
        <h1>{name}</h1>
      </header>
      <p className="lead">이 공간에서 이용할 사업체가 아직 없습니다. My Home 의 ‘서비스 이용·신청’에서 사업 참여를 신청하거나, 경영자의 초대를 받아 시작하세요.</p>
      <div>
        <a className="btn btn-primary" href={apexHref('/my/services#apply')}>
          사업 참여 신청
        </a>
      </div>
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
