import { StaffInviteAccept } from './StaffInviteAccept';
import { ReviewRequests } from './ReviewRequests';
import { useEffect, useState } from 'react';
import { api, kindLabel, roleLabel, type Me } from '../api';
import { WorkFooter } from '../public/PublicSite';
import { TopBar } from '../shell/TopBar';
import { liveMemberships, membershipStatus, recordVisit, sharedHelp, sharedHref, sharedSpacesFor } from '../shell/places';
import { orgHref, serviceName, spaceHref, splitSpaces } from '../site';
import { setTabIcon } from '../tabBrand';
import { Badge, ConfirmHost, Empty, ErrorNote, Section, formatDate, useLoad } from '../ui';
import { AccountInfo, AccountSettings, InquiriesSection, MyNotices } from './Account';
import { AiConnections } from './AiConnections';
import { GettingStartedPage } from './GettingStarted';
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

import { MyNavigation, MY_VIEWS, type MyPath } from './MyNavigation';
import { Overview } from './MyOverview';
export { isMyPath, MY_VIEWS, type MyPath } from './MyNavigation';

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
        <MyNavigation path={path} me={me.data} />
        <main className="my-main">
          <ConfirmHost />
          <header className="page-head">
            <h1>{path === '/my' ? 'My Home' : title}</h1>
            {path === '/my' && me.data && <span className="muted small">{me.data.user.name}님의 개인 공간</span>}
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
      return <Overview key={me.user.userId} me={me} />;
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

function Services({ me, reload }: { me: Me; reload: () => Promise<void> }) {
  const invite = new URLSearchParams(window.location.search).get('invite');
  const orgs = liveMemberships(me);
  const [created, setCreated] = useState(false);
  const canFund = orgs.some((m) => (permissions['fundings.read'].kinds as readonly string[]).includes(m.kind));
  useEffect(() => {
    if (window.location.hash === '#apply') document.getElementById('apply')?.scrollIntoView();
  }, []);
  return (
    <div className="stack">
      {invite && <InviteAccept token={invite} onDone={() => void reload()} />}
      <Section title="참여 중인 사업체">
        {orgs.length === 0 && <Empty>참여 중인 사업체가 없습니다. 아래에서 사업 참여를 신청하거나, 사업체 경영자에게 초대를 받으세요.</Empty>}
        <ul className="plain notice-list">
          {orgs.map((m) => {
            const st = membershipStatus(m);
            return (
              <li key={m.orgId}>
                <div className="notice-head">
                  <strong>{m.name}</strong>
                  <Badge>{kindLabel[m.kind]}</Badge>
                  <span className="muted small">{roleLabel[m.role]}</span>
                  {st ? <Badge tone={st.tone}>{st.label}</Badge> : <Badge tone="ok">이용 중</Badge>}
                  <a className="btn btn-sm" href={orgHref(m.kind, m.orgId)} onClick={() => recordVisit(`org:${m.orgId}`)}>
                    업무 공간으로
                  </a>
                </div>
                {m.memberStatus === 'pending_approval' && <span className="muted small">초대를 수락했습니다. 경영자가 최종 승인하면 업무를 시작합니다.</span>}
                {m.memberStatus === 'active' && m.orgStatus === 'pending' && <span className="muted small">사업 참여 신청이 접수되었습니다. 운영자 승인 후 업무를 시작합니다.</span>}
              </li>
            );
          })}
        </ul>
      </Section>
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
  return (
    <div className="stack">
      <p className="lead">
        커뮤니티에 내가 쓴 글과 댓글입니다. 글을 쓰고 읽는 것은{' '}
        <a href={sharedHref('community')} onClick={() => recordVisit('space:community')}>
          커뮤니티
        </a>
        에서 합니다.
      </p>
      <ErrorNote error={data.error} loads={[data]} />
      <Section title={`내가 쓴 글${data.data ? ` (${data.data.posts.length})` : ''}`}>
        {data.data?.posts.length === 0 && <Empty>아직 쓴 글이 없습니다.</Empty>}
        <ul className="plain notice-list">
          {data.data?.posts.map((p) => (
            <li key={p.id}>
              <div className="notice-head">
                <a href={postHref(p.id, p.forumSlug)}>
                  <strong>{p.title}</strong>
                </a>
                {p.status === 'hidden' && <Badge tone="warn">운영자가 가림</Badge>}
                {p.status === 'draft' && <Badge>초안(게시 전)</Badge>}
                <span className="muted small">
                  {p.forumName} · 댓글 {p.commentCount} · 좋아요 {p.likeCount} · {formatDate(p.createdAt)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={`내가 쓴 댓글${data.data ? ` (${data.data.comments.length})` : ''}`}>
        {data.data?.comments.length === 0 && <Empty>아직 쓴 댓글이 없습니다.</Empty>}
        <ul className="plain notice-list">
          {data.data?.comments.map((c) => (
            <li key={c.id}>
              <div className="notice-head">
                <a href={postHref(c.postId, c.forumSlug)}>{c.postTitle}</a>
                {c.status === 'hidden' && <Badge tone="warn">운영자가 가림</Badge>}
                <span className="muted small">
                  {c.forumName} · {formatDate(c.createdAt)}
                </span>
              </div>
              <p className="pre">{c.body}</p>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
