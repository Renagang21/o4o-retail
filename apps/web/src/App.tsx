import { kindSpace, orgKindLabel, policyPath, spaceLabel, type BrandSpace, type OrgKind, type PolicyKind, type SpaceKey } from '@o4o-retail/shared';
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
import { needsPolicyGate, PolicyChangeBanner, PolicyGate } from './pages/Policies';
import type { RoleKey } from './public/content';
import { AiGuidePage, GuideVideosPage, HomePage, PartnersPage, PolicyPage, PricingPage, RoleStartPage, SupportPage, WorkFooter, roleShown } from './public/PublicSite';
import { FindStoresPage } from './public/FindStores';
import { recordVisit } from './shell/places';
import { Dropdown, TopBar, signOutToHome } from './shell/TopBar';
import { useTabBrand, useTabBrandFirst } from './tabBrand';
import { HomeConnections } from './parts/HomeConnections';
import { serviceKey, adminOnly, apexHref, currentSpace, loginHref, orgHref, safeNext, spaceHref, spaceOff, spacesOn, subscriptionOffered } from './site';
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
  ['/about', '/ai', '/pricing', '/support', '/partners', '/find', '/login', '/signup', '/reset-password', '/consent'].includes(path) ||
  path.startsWith('/start/') ||
  (Object.values(policyPath) as string[]).includes(path);

/** 운영 관리 화면 주소(전체 관리자 /admin…, 업무 운영 /operations…) */
const isAdminPath = (p: string) => p === '/admin' || p.startsWith('/admin/') || p === '/operations' || p.startsWith('/operations/');

/**
 * 운영 관리 화면은 admin. 의 AdminApp 하나뿐이다(관리자 전용 Google 로그인).
 * 대표 주소·업무 공간에는 운영 관리 화면이 없고, 대표 주소의 /admin 은 admin. 으로 보낸다.
 * 한 주소 방식(SPACES_ENABLED 끔)은 개발·시험용이며, 그때만 같은 화면을 /admin 경로로 낸다(운영 배포는 이 방식을 거부한다).
 */
export function App() {
  const space = currentSpace();
  if (space === 'admin' || (space === 'single' && !spacesOn() && isAdminPath(window.location.pathname))) return <AdminApp />;
  return <MainApp space={space} />;
}

/**
 * 옛 진입 주소(메일·알림·공개 화면 링크)를 새 주소로: 개인 기능은 My Home, 공동 공간은 그 공간 주소.
 * 대표 주소·업무 공간 어디서 와도 같은 곳으로 보낸다. ?org= 는 소속을 알아야 해서 로그인 후 따로 처리한다.
 */
function legacyTarget(space: ReturnType<typeof currentSpace>, path: string): string | null {
  // 관리자만 나누던 때(retailtok)의 업무 주소 /work?org=… 는 공간 주소를 나눈 뒤 대표 주소의 같은 진입 값으로 받는다
  if (path === '/work' && space === 'apex') return `/${window.location.search}`;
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
  if (space === 'apex' && go === 'creator') return spaceOff('campaign') ? apexHref('/my') : spaceHref('campaign', '/');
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
  // 대표 주소 하나에서 업무를 하는 체계(retailtok·개발용 한 주소)의 업무 진입 값(?go=·?org=·?item=)은 로그인 뒤 그 업무로 이어 간다
  const workQuery = space === 'single' && path === '/' && /[?&](go=(community|creator)|org=|item=)/.test(window.location.search);
  // retailtok(관리자만 나눈 체계)은 로그인 뒤에도 / 가 대표 홈이고 업무 화면은 /work 다. 옛 업무 주소(/?org= 등)는 /work 로 옮겨 그대로 연다
  const rtMain = space === 'single' && adminOnly();
  const singleWork = workQuery || (space === 'single' && path === '/work');
  useEffect(() => {
    if (rtMain && workQuery && session.data) window.history.replaceState(null, '', `/work${window.location.search}${window.location.hash}`);
  }, [rtMain, workQuery, !!session.data]);
  const needLogin = (workSpace || singleWork || isMyPath(path)) && !session.isPending && !session.data;
  useEffect(() => {
    if (needLogin) window.location.replace(workSpace ? loginHref() : `/login?next=${encodeURIComponent(path + window.location.search)}`);
  }, [needLogin, workSpace, path]);
  // 운영 관리는 admin. 에서만: 대표 주소의 /admin(운영자 알림 메일 링크 등)은 admin. 으로 보낸다
  const toAdmin = (space === 'apex' || (space === 'single' && spacesOn())) && isAdminPath(path);
  useEffect(() => {
    if (toAdmin) window.location.replace(spaceHref('admin', `${path}${window.location.search}${window.location.hash}`));
  }, [toAdmin]);
  // 탭 아이콘·제목: 업무 공간(Signed)은 그 안에서 정한다
  // (My Home 은 화면별 제목을 MyHome 이 정한다)
  const tab: [BrandSpace | null, string?] = isMyPath(path)
    ? [null]
    : ['/login', '/signup', '/reset-password', '/consent'].includes(path)
      ? ['retailtok']
      : isApexPath(path) || !signedIn || space === 'apex'
        ? ['pub']
        : [null];
  useTabBrand(...tab);
  if (session.isPending || toApex || needLogin || toAdmin || legacy) return <div className="boot">불러오는 중…</div>;

  // 대표 서비스 공개 화면: 로그인 전후 같은 틀(로그인 후에는 상단에 서비스 전환·My Home·계정 메뉴)
  if (path === '/about') return <HomePage signedIn={signedIn} />;
  if (path === '/ai') return <AiGuidePage signedIn={signedIn} />;
  const policy = (Object.keys(policyPath) as PolicyKind[]).find((k) => policyPath[k] === path);
  if (policy) return <PolicyPage key={policy} kind={policy} signedIn={signedIn} />;
  // 구독이 없는 서비스(retailtok)에는 이용요금 화면이 없다
  if (path === '/pricing') return subscriptionOffered() ? <PricingPage signedIn={signedIn} /> : <Redirect to="/about" />;
  if (path === '/support') return <SupportPage signedIn={signedIn} />;
  if (path === '/partners') return <PartnersPage signedIn={signedIn} />;
  if (path === '/find') return <FindStoresPage signedIn={signedIn} />;
  if (path === '/guide/videos') return <GuideVideosPage signedIn={signedIn} />;
  const start = path.match(/^\/start\/([a-z]+)$/)?.[1] as RoleKey | undefined;
  // 끈 업무 공간의 역할(retailtok 의 크리에이터)은 시작 화면 대신 서비스 소개로
  if (start && roleKeys.includes(start)) return roleShown(start) ? <RoleStartPage role={start} signedIn={signedIn} /> : <Redirect to="/about" />;

  // 외부 AI 연결: 로그인 → 동의 화면. 로그인 후에는 서버가 동의 화면으로 이어 보낸다.
  if (path === '/login') return <AuthPage />;
  if (path === '/reset-password') return <ResetPasswordPage />;
  if (path === '/signup' && !signedIn) return <AuthPage initial="signup" />;
  // 이미 로그인했으면 가입 대신 가려던 곳으로(예: /ai 의 '회원가입하고 연결 준비하기' → /my/ai)
  if (path === '/signup') return <Redirect to={safeNext(new URLSearchParams(window.location.search).get('next') ?? '/my', '/my')} />;
  if (isMyPath(path)) return <MyHome path={path} />;
  if (path === '/consent' && signedIn) return <ConsentGate />;
  if (!signedIn) return <HomePage signedIn={false} />;
  // 대표 홈: 로그인 후에도 소개·진입 화면. 옛 사업체 주소(?org=)만 그 업무 공간으로 보낸다
  if (space === 'apex') return new URLSearchParams(window.location.search).has('org') ? <OrgRedirect /> : <HomePage signedIn />;
  if (rtMain && path === '/' && !workQuery) return <HomePage signedIn />;
  // 업무 공간(한 주소 방식에서는 / 가 모든 업무 공간을 겸한다: 개발·시험용. retailtok 은 /work)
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
  if (needsPolicyGate(me.data)) return <PolicyGate pending={me.data!.pendingPolicies} ageRequired={me.data!.ageConfirmRequired} onDone={me.reload} />;
  return <ConsentPage account={me.data?.user} />;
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
/**
 * 업무 공간 화면(store.·supplier.·coop.·community.·funding.·campaign.): 상단 공통 바 + 사업체 업무(왼쪽 메뉴 없음).
 * 같은 공간에 사업체가 여럿이면 사업체 이름 옆 ‘다른 사업체’ 선택으로 바꾼다(하나면 보이지 않는다).
 * 개인 기능(내 정보·알림·AI 연결·문의·사업 참여 신청)은 My Home 에서 한다. 다른 공간으로는 상단 ‘서비스’에서 간다.
 */
function Signed({ space }: { space: ReturnType<typeof currentSpace> }) {
  const me = useLoad(() => api<Me>('/api/me'), []);
  const single = space === 'single';
  // 결제창 등에서 돌아올 때는 주소의 org 를 우선한다.
  const [active, setActive] = useState<string | null>(() => {
    const q = new URLSearchParams(window.location.search);
    if (space === 'campaign' && !q.get('org')) return CREATOR;
    // 캠페인을 끈 서비스(retailtok)에서는 크리에이터 공간을 열지 않는다
    if (single && q.get('go') === 'creator' && !spaceOff('campaign')) return CREATOR;
    if (space === 'community' || (single && q.get('go') === 'community')) return COMMUNITY;
    return q.get('org') ?? localStorage.getItem(ORG_KEY);
  });

  // 소속 정보가 바뀌는 저장(예: 협업체 제공 기능) 뒤에 메뉴를 다시 그린다
  useEffect(() => {
    const reload = () => void me.reload();
    window.addEventListener('o4o:me', reload);
    return () => window.removeEventListener('o4o:me', reload);
  }, []);

  const all = me.data?.memberships ?? [];
  const kinds = spaceKinds[space] ?? [];
  const memberships = all.filter((m) => kinds.includes(m.kind) && m.memberStatus !== 'revoked');
  const current = memberships.find((m) => m.orgId === active) ?? null;
  const personal = (id: string | null) => id === COMMUNITY || id === CREATOR;
  // 주소로 받은 사업체(?org=). 이 계정·이 공간의 사업체가 아니면 조용히 다른 곳을 열지 않고 알린다.
  const [requested, setRequested] = useState(() => new URLSearchParams(window.location.search).get('org'));
  const missingOrg = me.data && requested && !personal(requested) && !memberships.some((m) => m.orgId === requested) ? requested : null;
  // 다른 종류의 사업체(예: 공급자 주소로 매장을 연 경우)면 그 공간으로 보낸다. 권한은 그대로 서버가 판단한다.
  const elsewhere = missingOrg && !single ? all.find((m) => m.orgId === missingOrg && m.memberStatus !== 'revoked') : undefined;
  useEffect(() => {
    if (elsewhere) window.location.replace(orgHref(elsewhere.kind, elsewhere.orgId));
  }, [elsewhere?.orgId]);

  useEffect(() => {
    if (!me.data || personal(active) || current) return;
    const first = memberships.find((m) => m.memberStatus === 'active') ?? memberships[0] ?? null;
    setActive(first?.orgId ?? null);
  }, [me.data]);

  useEffect(() => {
    if (active && !personal(active)) localStorage.setItem(ORG_KEY, active);
  }, [active]);

  // 사업체를 바꾸면 그 사업체의 홈부터 연다. 승인·정지 같은 상태 변화가 바로 보이도록 소속 정보를 다시 읽는다.
  const choose = (id: string) => {
    if (id === active) return;
    setRequested(null);
    const q = new URLSearchParams();
    if (!personal(id)) q.set('org', id);
    window.history.replaceState(null, '', `${window.location.pathname}${q.size ? `?${q.toString()}` : ''}`);
    setActive(id);
    if (!personal(id)) recordVisit(`org:${id}`);
    void me.reload();
  };

  // 탭 아이콘·제목: 커뮤니티·크리에이터·사업체 종류(사업체 안의 상품 런칭·캠페인 업무는 OrgWorkspace 가 덮어쓴다)
  useTabBrandFirst(active === COMMUNITY ? 'community' : active === CREATOR ? 'campaign' : current ? kindSpace[current.kind] : space === 'single' || space === 'apex' ? 'retailtok' : space);
  if (needsPolicyGate(me.data)) return <PolicyGate pending={me.data!.pendingPolicies} ageRequired={me.data!.ageConfirmRequired} onDone={me.reload} />;
  const spaceName = single ? '업무 공간' : spaceLabel[space as SpaceKey];
  // 이 공간에서 고를 수 있는 곳: 사업체 + (캠페인 공간·개발용) 크리에이터 + (커뮤니티·개발용) 커뮤니티
  const choices = [
    ...memberships.map((m) => ({ id: m.orgId, label: m.name, meta: orgMeta(m) })),
    ...(space === 'campaign' || (single && !spaceOff('campaign')) ? [{ id: CREATOR, label: '크리에이터', meta: '캠페인 지원·납품' }] : []),
    ...(single ? [{ id: COMMUNITY, label: '커뮤니티', meta: '포럼·공지·자료' }] : []),
  ];
  // 이름: 같은 종류만 있으면 ‘다른 매장’처럼, 섞여 있으면 ‘다른 사업체’
  const sameKind = new Set(memberships.map((m) => m.kind));
  const pickLabel = choices.length === memberships.length && sameKind.size === 1 ? `다른 ${orgKindLabel[[...sameKind][0]!]}` : '다른 사업체';
  const picker = choices.length > 1 ? <OrgPicker label={pickLabel} choices={choices} active={active} onChoose={choose} canApply={kinds.length > 0} /> : null;

  return (
    <div className="work">
      <TopBar me={me.data} spaceName={spaceName} />
      <main className="main work-main">
        <ConfirmHost />
        {missingOrg && !elsewhere && me.data && <OrgNotMine email={me.data.user.email} />}
        <ErrorNote error={me.error} loads={[me]} />
        {me.data && <PolicyChangeBanner changes={me.data.policyChanges ?? []} onDone={me.reload} />}
        {single && serviceKey() === 'retailtok' && me.data && !memberships.length && !personal(active) && <HomeConnections signedIn me={me.data} />}
        {active === COMMUNITY ? (
          <CommunityPage />
        ) : active === CREATOR ? (
          <>
            {picker && <div className="org-head-solo">{picker}</div>}
            <CreatorPage />
          </>
        ) : current ? (
          <OrgView key={current.orgId} m={current} space={space} picker={picker} />
        ) : me.data ? (
          elsewhere ? null : <EmptySpace name={spaceName} email={me.data.user.email} />
        ) : null}
        <WorkFooter />
      </main>
    </div>
  );
}

const orgMeta = (m: MembershipView) =>
  `${kindLabel[m.kind]} · ${roleLabel[m.role]}${m.orgStatus !== 'active' ? ` · ${orgStatusLabel[m.orgStatus]}` : ''}${m.memberStatus === 'pending_approval' ? ' · 승인 대기' : ''}`;

/** 같은 공간의 다른 사업체로 바꾼다(사업체 이름 옆). 사업체가 하나뿐이면 내지 않는다 */

function OrgPicker({ label, choices, active, onChoose, canApply }: { label: string; choices: { id: string; label: string; meta: string }[]; active: string | null; onChoose: (id: string) => void; canApply: boolean }) {
  return (
    <Dropdown label={<>{label} ▾</>} title="사업체 선택" className="dd-org">
      {choices.map((c) => (
        <button key={c.id} type="button" role="menuitem" className="dd-item" aria-current={c.id === active ? 'true' : undefined} onClick={() => onChoose(c.id)}>
          <span className="dd-item-label">
            {c.id === active ? '✓ ' : ''}
            {c.label}
          </span>
          <span className="dd-item-meta">{c.meta}</span>
        </button>
      ))}
      {canApply && (
        <a role="menuitem" className="dd-item dd-foot" href={apexHref('/my/services#apply')}>
          + 사업 참여 신청
        </a>
      )}
    </Dropdown>
  );
}

/** 주소의 사업체가 이 계정의 것이 아닐 때. 다른 계정으로 신청·승인받은 경우가 많아 로그인한 계정을 함께 보인다 */
function OrgNotMine({ email }: { email: string }) {
  return (
    <div className="notice-band warn" role="alert">
      요청한 사업체는 지금 로그인한 계정(<b>{email}</b>)으로 이용할 수 있는 사업체가 아닙니다. 다른 계정으로 신청·승인받았다면 로그아웃한 뒤 그 계정으로 다시 로그인하세요.{' '}
      <button type="button" className="btn btn-sm" onClick={() => void signOutToHome()}>
        로그아웃
      </button>
    </div>
  );
}

function EmptySpace({ name, email }: { name: string; email: string }) {
  return (
    <div className="page">
      <header className="page-head">
        <h1>{name}</h1>
      </header>
      <p className="lead">이 공간에서 이용할 사업체가 아직 없습니다. My Home 의 ‘서비스 이용·신청’에서 사업 참여를 신청하거나, 경영자의 초대를 받아 시작하세요.</p>
      <p className="muted">로그인한 계정: {email}</p>
      <div>
        <a className="btn btn-primary" href={apexHref('/my/services#apply')}>
          사업 참여 신청
        </a>
      </div>
    </div>
  );
}

function OrgView({ m, space, picker }: { m: MembershipView; space: ReturnType<typeof currentSpace>; picker: React.ReactNode }) {
  if (m.memberStatus !== 'active') {
    return (
      <Blocked title={m.name} tone="warn" label="최종 승인 대기" picker={picker}>
        초대를 수락했습니다. 사업체 경영자가 최종 승인하면 업무를 시작할 수 있습니다.
      </Blocked>
    );
  }
  if (m.orgStatus !== 'active') {
    return (
      <Blocked title={m.name} tone={m.orgStatus === 'pending' ? 'warn' : 'bad'} label={orgStatusLabel[m.orgStatus]} picker={picker}>
        {m.orgStatus === 'pending' ? (
          <>
            사업 참여 신청이 접수되었습니다. 운영자 승인 후 업무를 시작할 수 있습니다. 운영자가 보완을 요청하면{' '}
            <a href={apexHref('/my')}>My Home</a> 첫 화면에서 요청 내용을 보고 답할 수 있습니다.
          </>
        ) : m.orgStatus === 'closed' ? (
          <>
            이 사업체는 이용이 끝났습니다. 신청이 반려되었다면 사유는 <a href={apexHref('/my/notifications')}>내 알림</a>에서 볼 수 있고,{' '}
            <a href={apexHref('/my/services#apply')}>사업 참여 신청</a>에서 다시 신청할 수 있습니다.
          </>
        ) : (
          '현재 이 사업체의 업무를 이용할 수 없습니다. 운영자에게 문의하세요.'
        )}
      </Blocked>
    );
  }
  return <OrgWorkspace m={m} space={space} picker={picker} />;
}

function Blocked({
  title,
  label,
  tone,
  picker,
  children,
}: {
  title: string;
  label: string;
  tone: 'warn' | 'bad';
  picker?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="page">
      <header className="page-head org-head">
        <h1>{title}</h1>
        <Badge tone={tone}>{label}</Badge>
        {picker}
      </header>
      <p className="lead">{children}</p>
    </div>
  );
}
