import { useEffect, useState } from 'react';
import { api, authClient, kindLabel, orgStatusLabel, roleLabel, type Me, type MembershipView } from './api';
import { AdminPage } from './pages/AdminPage';
import { AiConnections } from './pages/AiConnections';
import { AuthPage } from './pages/AuthPage';
import { ConsentPage } from './pages/Consent';
import { CreatorPage } from './pages/Creator';
import { InviteAccept } from './pages/InviteAccept';
import { NewOrgForm } from './pages/NewOrgForm';
import { OrgWorkspace } from './pages/OrgWorkspace';
import { Badge, ErrorNote, useLoad } from './ui';

const ORG_KEY = 'o4o-retail.activeOrg';
const ADMIN = 'admin';
const AI = 'ai';
const CREATOR = 'creator';

export function App() {
  const session = authClient.useSession();
  const path = window.location.pathname;
  if (session.isPending) return <div className="boot">불러오는 중…</div>;
  // 외부 AI 연결: 로그인 → 동의 화면. 로그인 후에는 서버가 동의 화면으로 이어 보낸다.
  if (path === '/login') return <AuthPage />;
  if (!session.data) return <AuthPage />;
  if (path === '/consent') return <ConsentPage />;
  return <Signed />;
}

function Signed() {
  const me = useLoad(() => api<Me>('/api/me'), []);
  // 결제창 등에서 돌아올 때는 주소의 org 를 우선한다.
  const [active, setActive] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get('org') ?? localStorage.getItem(ORG_KEY),
  );
  const inviteToken = new URLSearchParams(window.location.search).get('invite');

  const memberships = me.data?.memberships ?? [];
  const current = memberships.find((m) => m.orgId === active) ?? null;

  useEffect(() => {
    if (!me.data) return;
    if (active === AI || active === CREATOR || (active === ADMIN && me.data.isPlatformAdmin)) return;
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
    window.location.href = '/';
  };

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
          <button className={`org-btn org-new ${active === null ? 'is-active' : ''}`} onClick={() => choose(null)}>
            + 사업체 신청
          </button>
        </nav>
        <div className="side-foot">
          <span title={me.data?.user.email}>{me.data?.user.name}</span>
          <button className="link" onClick={signOut}>
            로그아웃
          </button>
        </div>
      </aside>
      <main className="main">
        <ErrorNote error={me.error} />
        {inviteToken && <InviteAccept token={inviteToken} onDone={(orgId) => choose(orgId)} />}
        {active === CREATOR ? (
          <CreatorPage />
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
