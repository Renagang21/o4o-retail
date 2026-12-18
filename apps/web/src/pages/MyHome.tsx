import { StaffInviteAccept } from './StaffInviteAccept';
import { ReviewRequests } from './ReviewRequests';
import { useEffect, useState } from 'react';
import { api, kindLabel, roleLabel, type Me } from '../api';
import { Link, WorkFooter } from '../public/PublicSite';
import { PlaceLink, TopBar } from '../shell/TopBar';
import { liveMemberships, loadPrefs, membershipStatus, placesOf, recordVisit, setPinned, sharedHelp, sharedHref, sharedSpacesFor, type HomePrefs, type Place } from '../shell/places';
import { orgHref, serviceName, spaceHref, splitSpaces } from '../site';
import { setTabIcon } from '../tabBrand';
import { Badge, ConfirmHost, DataTable, ListWorkspace, listState, usePage, Empty, ErrorNote, Section, formatDate, useLoad } from '../ui';
import { AccountInfo, AccountSettings, InquiriesSection, MyNotices } from './Account';
import { AiConnections } from './AiConnections';
import { GettingStartedPage, StartSummaryCard } from './GettingStarted';
import { InviteAccept } from './InviteAccept';
import { MyStoreMessages } from './MyStoreMessages';
import { NewOrgForm } from './NewOrgForm';
import { needsPolicyGate, PolicyChangeBanner, PolicyGate } from './Policies';
import { permissions, spaceLabel } from '@o4o-retail/shared';

/*
 * My Home(대표 주소 /my): 회원 개인 중심 공간(약국 O4O My Home 구성 참고, Retail 기능으로 채움).
 * 홈(모아보기) · 알림 · 내 문의(매장 문의 대화) · 서비스 이용·신청 · 커뮤니티 활동 · 내 정보 · AI 연결 · 계정 설정 · 문의·개선 요청.
 * 사업체 업무는 각 업무 공간에서 하고, 여기서는 들어가는 길과 내 상태만 보인다. 관리자 링크는 없다.
 */

export const MY_VIEWS = [
  { path: '/my', label: '홈' },
  { path: '/my/start', label: '처음 시작하기' },
  { path: '/my/notifications', label: '알림' },
  { path: '/my/messages', label: '내 문의' },
  { path: '/my/services', label: '서비스 이용·신청' },
  { path: '/my/activity', label: '커뮤니티 활동' },
  { path: '/my/profile', label: '내 정보' },
  { path: '/my/ai', label: 'AI 연결' },
  { path: '/my/settings', label: '계정 설정' },
  { path: '/my/support', label: '문의·개선 요청' },
] as const;
export type MyPath = (typeof MY_VIEWS)[number]['path'];
export const isMyPath = (p: string): p is MyPath => MY_VIEWS.some((v) => v.path === p);

export function MyHome({ path }: { path: MyPath }) {
  const me = useLoad(() => api<Me>('/api/me'), []);
  // 운영 관리 초대 링크(/my?staffInvite=…): 어느 My Home 화면에서든 위에 수락 안내를 띄운다
  const [staffInvite, setStaffInvite] = useState(() => new URLSearchParams(window.location.search).get('staffInvite'));
  const title = MY_VIEWS.find((v) => v.path === path)!.label;
  useEffect(() => {
    setTabIcon('retailtok');
    document.title = `${title} · My Home · ${serviceName()}`;
    return () => {
      document.title = serviceName();
    };
  }, [title]);

  if (needsPolicyGate(me.data)) return <PolicyGate pending={me.data!.pendingPolicies} ageRequired={me.data!.ageConfirmRequired} onDone={me.reload} />;
  return (
    <div className="my">
      <TopBar me={me.data} spaceName="My Home" />
      <div className="my-body">
        <nav className="my-nav" aria-label="My Home 메뉴">
          {MY_VIEWS.map((v) => (
            <Link key={v.path} href={v.path} className={`my-nav-item ${v.path === path ? 'is-active' : ''}`}>
              {v.label}
              {v.path === '/my/notifications' && !!me.data?.noticesUnread && <span className="dot-count">{me.data.noticesUnread}</span>}
            </Link>
          ))}
        </nav>
        <main className="my-main">
          <ConfirmHost />
          <header className="page-head">
            <h1>{title}</h1>
          </header>
          <ErrorNote error={me.error} loads={[me]} />
          {me.data && staffInvite && <StaffInviteAccept token={staffInvite} email={me.data.user.email} onClose={() => setStaffInvite(null)} />}
          {me.data && <ReviewRequests />}
          {me.data && <PolicyChangeBanner changes={me.data.policyChanges ?? []} onDone={me.reload} />}
          {me.data && <MyView path={path} me={me.data} reload={me.reload} />}
          {!me.data && me.loading && <p className="muted">불러오는 중…</p>}
        </main>
      </div>
      <WorkFooter />
    </div>
  );
}

function MyView({ path, me, reload }: { path: MyPath; me: Me; reload: () => Promise<void> }) {
  switch (path) {
    case '/my':
      return <Overview me={me} />;
    case '/my/start':
      return <GettingStartedPage me={me} />;
    case '/my/notifications':
      return <MyNotices onRead={reload} />;
    case '/my/messages':
      return <MyStoreMessages />;
    case '/my/services':
      return <Services me={me} reload={reload} />;
    case '/my/activity':
      return <Activity />;
    case '/my/profile':
      return <AccountInfo user={me.user} onChanged={reload} />;
    case '/my/ai':
      return <AiConnections mcpUrl={me.mcpUrl} email={me.user.email} />;
    case '/my/settings':
      return <AccountSettings email={me.user.email} />;
    case '/my/support':
      return <InquiriesSection memberships={me.memberships} />;
  }
}

/** 즐겨찾기·최근 이동(서버 저장)을 읽고, 즐겨찾기를 켜고 끈다 */
function usePrefs() {
  const prefs = useLoad(loadPrefs, []);
  const [local, setLocal] = useState<HomePrefs | null>(null);
  const [error, setError] = useState<unknown>(null);
  const now = local ?? prefs.data ?? { pinned: [], recent: [] };
  const toggle = async (key: string) => {
    const on = !now.pinned.includes(key);
    setLocal({ ...now, pinned: on ? [...now.pinned, key] : now.pinned.filter((k) => k !== key) });
    try {
      setLocal(await setPinned(key, on));
      setError(null);
    } catch (e) {
      setLocal(now);
      setError(e);
    }
  };
  return { now, toggle, error: error ?? prefs.error, prefs };
}

function PlaceCard({ p, pinned, onPin }: { p: Place; pinned: boolean; onPin: () => void }) {
  return (
    <div className="place-card">
      <PlaceLink p={p} className="place-link" />
      {p.status && <Badge tone={p.status.tone}>{p.status.label}</Badge>}
      <button type="button" className={`pin ${pinned ? 'is-on' : ''}`} aria-pressed={pinned} aria-label={`${p.label} 즐겨찾기${pinned ? ' 해제' : ''}`} title={pinned ? '즐겨찾기 해제' : '즐겨찾기'} onClick={onPin}>
        {pinned ? '★' : '☆'}
      </button>
    </div>
  );
}

function Overview({ me }: { me: Me }) {
  const places = placesOf(me);
  const byKey = new Map(places.map((p) => [p.key, p]));
  const { now, toggle, error, prefs } = usePrefs();
  const pinned = now.pinned.map((k) => byKey.get(k)).filter((p): p is Place => !!p);
  const recent = now.recent.map((k) => byKey.get(k)).filter((p): p is Place => !!p);
  const orgs = liveMemberships(me);
  const waiting = orgs.filter((m) => membershipStatus(m)).length;
  const activity = useLoad(() => api<{ posts: unknown[]; comments: unknown[] }>('/api/community/me'), []);

  return (
    <div className="stack">
      <p className="lead">{me.user.name}님의 개인 공간입니다. 필요한 업무 공간으로 이동하고 내 소식을 확인하세요.</p>
      <StartSummaryCard />
      <section className="card" aria-label="내 업무 공간">
        <header className="card-head">
          <h2>내 업무 공간</h2>
          <span className="muted small">☆ 를 누르면 즐겨찾기에 올라갑니다. 다른 PC·휴대폰에서도 같습니다.</span>
        </header>
        <ErrorNote error={error} loads={[prefs]} />
        {pinned.length > 0 && (
          <div className="place-block">
            <h3>즐겨찾기</h3>
            <div className="place-grid">
              {pinned.map((p) => (
                <PlaceCard key={p.key} p={p} pinned onPin={() => void toggle(p.key)} />
              ))}
            </div>
          </div>
        )}
        {recent.length > 0 && (
          <div className="place-block">
            <h3>최근 이동</h3>
            <div className="chips">
              {recent.map((p) => (
                <a key={p.key} className="chip" href={p.href} onClick={() => recordVisit(p.key)}>
                  {p.label}
                </a>
              ))}
            </div>
          </div>
        )}
        {(['내 사업체', '함께 쓰는 공간'] as const).map((g) => {
          const list = places.filter((p) => p.group === g);
          return (
            <div key={g} className="place-block">
              <h3>{g}</h3>
              {list.length ? (
                <div className="place-grid">
                  {list.map((p) => (
                    <PlaceCard key={p.key} p={p} pinned={now.pinned.includes(p.key)} onPin={() => void toggle(p.key)} />
                  ))}
                </div>
              ) : (
                <Empty>
                  참여 중인 사업체가 없습니다. <Link href="/my/services">서비스 이용·신청</Link>에서 사업 참여를 신청하거나 초대를 받아 시작하세요. 커뮤니티와 크리에이터 캠페인은
                  사업체 없이도 씁니다.
                </Empty>
              )}
            </div>
          );
        })}
      </section>
      <nav className="card" aria-label="내 현황 요약">
        <h2>내 현황 요약</h2>
        <div className="summary-grid">
          <Link href="/my/notifications" className="summary-item">
            <span className="summary-title">알림 →</span>
            <span>{me.noticesUnread ? `새 알림 ${me.noticesUnread}건` : '새 알림 없음'}</span>
          </Link>
          <Link href="/my/services" className="summary-item">
            <span className="summary-title">서비스 이용·신청 →</span>
            <span>{orgs.length ? `참여 사업체 ${orgs.length}곳${waiting ? ` · 확인 필요 ${waiting}곳` : ''}` : '참여 사업체 없음'}</span>
          </Link>
          <Link href="/my/activity" className="summary-item">
            <span className="summary-title">커뮤니티 활동 →</span>
            <span>{activity.data ? `내 글 ${activity.data.posts.length} · 댓글 ${activity.data.comments.length}` : activity.error ? '불러오지 못했습니다' : '확인 중…'}</span>
          </Link>
        </div>
      </nav>
    </div>
  );
}

function Services({ me, reload }: { me: Me; reload: () => Promise<void> }) {
  const invite = new URLSearchParams(window.location.search).get('invite');
  const orgs = liveMemberships(me);
  const page = usePage(orgs, me.user.userId);
  const openOrg = (m: (typeof orgs)[number]) => (
    <a className="btn btn-sm" href={orgHref(m.kind, m.orgId)} onClick={() => recordVisit(`org:${m.orgId}`)}>업무 공간으로</a>
  );
  const [created, setCreated] = useState(false);
  const canFund = orgs.some((m) => (permissions['fundings.read'].kinds as readonly string[]).includes(m.kind));
  useEffect(() => {
    if (window.location.hash === '#apply') document.getElementById('apply')?.scrollIntoView();
  }, []);
  return (
    <div className="stack">
      {invite && <InviteAccept token={invite} onDone={() => void reload()} />}
      <ListWorkspace title="참여 중인 사업체" isEmpty={!orgs.length} pagination={page.pagination}
        emptyMessage="참여 중인 사업체가 없습니다. 아래에서 사업 참여를 신청하거나, 사업체 경영자에게 초대를 받으세요.">
        <DataTable caption="참여 중인 사업체" rows={page.rows} rowKey={(m) => m.orgId} itemName={(m) => m.name}
          selectedAction={openOrg} columns={[
            { key: 'name', header: '사업체', cell: (m) => <strong>{m.name}</strong> },
            { key: 'kind', header: '구분', cell: (m) => kindLabel[m.kind] },
            { key: 'role', header: '권한', cell: (m) => roleLabel[m.role] },
            { key: 'status', header: '상태', cell: (m) => {
              const st = membershipStatus(m);
              return st ? <Badge tone={st.tone}>{st.label}</Badge> : <Badge tone="ok">이용 중</Badge>;
            } },
            { key: 'open', header: '이동', cell: openOrg },
          ]}
          expand={(m) => m.memberStatus === 'pending_approval' ? '초대를 수락했습니다. 경영자가 최종 승인하면 업무를 시작합니다.'
            : m.memberStatus === 'active' && m.orgStatus === 'pending' ? '사업 참여 신청이 접수되었습니다. 운영자 승인 후 업무를 시작합니다.' : null}
        />
      </ListWorkspace>
      <Section title="함께 쓰는 서비스">
        <div className="place-grid">
          {sharedSpacesFor(canFund).map((s) => (
            <a key={s} className="place-card place-link" href={sharedHref(s, orgs)} onClick={() => recordVisit(`space:${s}`)}>
              <span className="dd-item-label">{spaceLabel[s]}</span>
              <span className="dd-item-meta">{sharedHelp[s]}</span>
            </a>
          ))}
        </div>
      </Section>
      <div id="apply">
        {created ? (
          <Section title="사업 참여 신청">
            <p>신청이 접수되었습니다. 운영자가 승인하면 위 ‘참여 중인 사업체’에서 업무 공간으로 들어갈 수 있습니다.</p>
            <div>
              <button className="btn btn-sm" onClick={() => setCreated(false)}>
                다른 사업체 신청
              </button>
            </div>
          </Section>
        ) : (
          <NewOrgForm
            onCreated={async () => {
              await reload();
              setCreated(true);
            }}
          />
        )}
      </div>
    </div>
  );
}

interface MyActivity {
  posts: { id: string; title: string; status: string; commentCount: number; likeCount: number; createdAt: string; forumSlug: string; forumName: string }[];
  comments: { id: string; body: string; status: string; createdAt: string; postId: string; postTitle: string; forumSlug: string; forumName: string }[];
}

/** 커뮤니티의 그 글로 바로 간다 */
const postHref = (id: string, forum: string) => {
  const q = `post=${encodeURIComponent(id)}&forum=${encodeURIComponent(forum)}`;
  return splitSpaces() ? spaceHref('community', `/?${q}`) : `/?go=community&${q}`;
};

function Activity() {
  const data = useLoad(() => api<MyActivity>('/api/community/me'), []);
  const posts = usePage(data.data?.posts);
  const comments = usePage(data.data?.comments);
  return (
    <div className="stack">
      <p className="lead">
        커뮤니티에 내가 쓴 글과 댓글입니다. 글을 쓰고 읽는 것은{' '}
        <a href={sharedHref('community')} onClick={() => recordVisit('space:community')}>
          커뮤니티
        </a>
        에서 합니다.
      </p>
      <ListWorkspace title="내가 쓴 글" aside={data.data && `${data.data.posts.length}건`} {...listState(data)}
        isEmpty={!posts.rows.length} emptyMessage="아직 쓴 글이 없습니다." pagination={posts.pagination}>
        <DataTable caption="내가 쓴 글" rows={posts.rows} rowKey={(p) => p.id} itemName={(p) => p.title}
          selectedAction={(p) => <a className="btn btn-sm" href={postHref(p.id, p.forumSlug)}>글 열기</a>}
          columns={[
            { key: 'title', header: '제목', cell: (p) => <>
              <a href={postHref(p.id, p.forumSlug)}>{p.title}</a>{' '}
              {p.status === 'hidden' && <Badge tone="warn">운영자가 가림</Badge>}
              {p.status === 'draft' && <Badge>초안(게시 전)</Badge>}
            </> },
            { key: 'forum', header: '포럼', cell: (p) => p.forumName },
            { key: 'comments', header: '댓글', num: true, cell: (p) => p.commentCount },
            { key: 'likes', header: '좋아요', num: true, cell: (p) => p.likeCount },
            { key: 'created', header: '작성일', cell: (p) => formatDate(p.createdAt) },
          ]} />
      </ListWorkspace>
      {!data.error && <ListWorkspace title="내가 쓴 댓글" aside={data.data && `${data.data.comments.length}건`}
        {...listState(data)} isEmpty={!comments.rows.length}
        emptyMessage="아직 쓴 댓글이 없습니다." pagination={comments.pagination}>
        <DataTable caption="내가 쓴 댓글" rows={comments.rows} rowKey={(c) => c.id} itemName={(c) => c.postTitle + ' 댓글'}
          selectedAction={(c) => <a className="btn btn-sm" href={postHref(c.postId, c.forumSlug)}>원문 열기</a>}
          columns={[
            { key: 'title', header: '원문', cell: (c) => <a href={postHref(c.postId, c.forumSlug)}>{c.postTitle}</a> },
            { key: 'body', header: '댓글', cell: (c) => <div className="pre">{c.body} {c.status === 'hidden' && <Badge tone="warn">운영자가 가림</Badge>}</div> },
            { key: 'forum', header: '포럼', cell: (c) => c.forumName },
            { key: 'created', header: '작성일', cell: (c) => formatDate(c.createdAt) },
          ]} />
      </ListWorkspace>}
    </div>
  );
}
