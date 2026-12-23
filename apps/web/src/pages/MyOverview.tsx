import { useState } from 'react';
import type { AiConnectionStatus } from '@o4o-retail/shared';
import { api, type Me, type MembershipView } from '../api';
import { Badge, ErrorNote, useLoad } from '../ui';
import { go } from '../public/PublicSite';
import { orgHref } from '../site';
import { signalHref } from '../parts/workTarget';
import { PlaceLink } from '../shell/TopBar';
import { menuFor } from '../shell/workspaceMenu';
import { loadPrefs, placesOf, recordVisit, setPinned, type HomePrefs, type Place } from '../shell/places';
import { channelState } from '../parts/HomeConnections';
import { useAiConnectConfig } from '../parts/ChatGptConnect';
import { available, pcAllowed } from './MyNavigation';
import { StartSummaryCard } from './GettingStarted';
import type { HomeSignal } from './Activity';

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

function PlaceCard({ p, pinned, onPin, featured }: { p: Place; pinned: boolean; onPin: () => void; featured?: boolean }) {
  return (
    <div className={featured ? "place-card mh-featured" : "place-card"}>
      <PlaceLink p={p} className="place-link" />
      {featured && <span className="mh-enter">업무 공간으로 →</span>}
      {p.status && <Badge tone={p.status.tone}>{p.status.label}</Badge>}
      <button type="button" className={`pin ${pinned ? 'is-on' : ''}`} aria-pressed={pinned} aria-label={`${p.label} 즐겨찾기${pinned ? ' 해제' : ''}`} title={pinned ? '즐겨찾기 해제' : '즐겨찾기'} onClick={onPin}>
        {pinned ? '★' : '☆'}
      </button>
    </div>
  );
}


function PersonalMessages() {
  type Thread = { store: { name: string }; status: string; storeReplied: boolean };
  const messages = useLoad(() => api<{ items: Thread[] }>('/api/me/store-messages'), []);
  const thread = messages.data?.items.find((t) => t.status !== 'closed');
  return (
    <section className="card">
      <header className="card-head"><h2>내 문의</h2><a href="/my/messages" onClick={go('/my/messages')}>전체 보기</a></header>
      {thread ? (
        <a className="mh-featured" href="/my/messages" onClick={go('/my/messages')}>
          <span>{thread.storeReplied ? '답변 도착' : '답변 대기'}</span>
          <strong>{thread.store.name}</strong>
          <span className="mh-enter">문의 내역 보기 →</span>
        </a>
      ) : <p className="muted">{messages.loading ? '확인 중…' : messages.error ? '문의 내역을 확인하지 못했습니다.' : '매장 홈페이지에서 남긴 문의와 답변을 여기에서 확인하세요.'}</p>}
    </section>
  );
}

function WorkSummary({ m }: { m: MembershipView }) {
  const result = useLoad(() => api<{ signals: HomeSignal[] }>('/api/org/home', { org: m.orgId }), [m.orgId]);
  const items = menuFor(m).items;
  const tasks = result.data?.signals.filter((s) => items.some((i) => i.id === s.tab)) ?? [];
  const shortcuts = items.filter((i) => ['orders', 'customer-messages', 'supplier-orders', 'offers', 'coop-members', 'coop-proposals'].includes(i.id));
  const href = (item: string) => orgHref(m.kind, m.orgId) + '&item=' + encodeURIComponent(item);
  return (
    <>
      {shortcuts.length > 0 && <div className="row-actions">{shortcuts.map((i) =>
        <a key={i.id} className="btn" href={href(i.id)}>{i.label}</a>)}</div>}
      {result.loading ? <p role="status">처리할 일 확인 중…</p> : result.error ? <ErrorNote error={result.error} loads={[result]} />
        : tasks.length ? tasks.map((s) => (
          <a className="mh-row" key={s.key} href={orgHref(m.kind, m.orgId) + signalHref(s)}>
            <span>{s.label}</span>{s.key !== 'sales.stale' && <b>{s.count}건</b>}
          </a>
        )) : <p className="muted">지금 처리할 일이 없습니다.</p>}
    </>
  );
}

/** 알림 미리보기는 읽음 처리를 하지 않는다. 상세 목록은 각 업무 공간에서 연다. */
function OrgNotice({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<{ unread: number }>('/api/org/notifications', { org: m.orgId }), [m.orgId]);
  return (
    <a className="mh-row" href={orgHref(m.kind, m.orgId)} onClick={() => recordVisit('org:' + m.orgId)}>
      <span>{m.name}</span><b>{list.data ? list.data.unread + '건' : list.error ? '미확인' : '확인 중'}</b>
    </a>
  );
}

function Notices({ me, orgs }: { me: Me; orgs: MembershipView[] }) {
  const [limit, setLimit] = useState(3);
  return (
    <section className="card">
      <h2>읽지 않은 알림</h2>
      <a href="/my/notifications" onClick={go('/my/notifications')} className="mh-row"><span>개인 알림</span><b>{me.noticesUnread == null ? '미확인' : me.noticesUnread + '건'}</b></a>
      {orgs.slice(0, limit).map((m) => <OrgNotice m={m} key={m.orgId} />)}
      {orgs.length > limit && <button className="btn" onClick={() => setLimit(limit + 3)}>사업체 더 보기</button>}
    </section>
  );
}

function Connections({ orgs }: { orgs: MembershipView[] }) {
  const cfg = useAiConnectConfig();
  const list = useLoad(() => api<AiConnectionStatus[]>('/api/me/ai-connections'), []);
  const url = cfg.error ? null : cfg.data?.playmcpAppUrl;
  const chat = channelState(list.data, 'chatgpt');
  const play = channelState(list.data, 'play');
  return (
    <section className="card">
      <h2>연결 관리</h2>
      {orgs.filter(pcAllowed).map((m) => (
        <a className="mh-row" key={m.orgId} href={orgHref(m.kind, m.orgId) + '&item=pc'}><span>{m.name}</span><b>PC 연결·설정</b></a>
      ))}
      <a className="mh-row" href="/my/ai" onClick={go('/my/ai')}><span>ChatGPT<small>{list.loading ? '확인 중' : chat.label}</small></span><b>연결 관리</b></a>
      {url ? <a className="mh-row" href={url} target="_blank" rel="noopener noreferrer">
        <span>모두의 AI<small>{list.loading ? '확인 중' : play.label}</small></span><b>{play.connected ? '열기' : '연결'}</b>
      </a> : <div className="mh-row"><span>모두의 AI</span><button className="btn btn-sm" disabled>{cfg.loading ? '확인 중' : cfg.error ? '확인하지 못함' : '승인 요청 중'}</button></div>}
    </section>
  );
}

export function Overview({ me }: { me: Me }) {
  const { now, toggle, error, prefs } = usePrefs();
  const [selected, select] = useState('');
  const places = placesOf(me);
  const pinned = now.pinned.flatMap((k) => places.filter((p) => p.key === k));
  const others = places.filter((p) => !pinned.includes(p));
  const orgs = available(me);
  const primary = pinned.find((p) => p.group === '내 사업체' && !p.status) ?? places.find((p) => p.group === '내 사업체' && !p.status);
  const current = orgs.find((m) => m.orgId === selected) ?? orgs.find((m) => 'org:' + m.orgId === primary?.key);
  const activity = useLoad(() => api<{ posts: unknown[]; comments: unknown[] }>('/api/community/me'), []);
  const recent = now.recent.flatMap((key) => others.filter((p) => p.key === key && p !== primary));
  const group = (title: string, list: Place[]) => list.length > 0 && (
    <div className="place-block">
      <h3>{title}</h3>
      <div className="place-grid">
        {list.map((p) => <PlaceCard key={p.key} p={p} featured={p === primary} pinned={pinned.includes(p)} onPin={() => void toggle(p.key)} />)}
      </div>
    </div>
  );
  return (
    <div className="mh-overview">
      <div className="stack">
        {!current && <PersonalMessages />}
        <section className="card" aria-label="내 업무 공간">
          <header className="card-head"><h2>{current ? '내 업무 공간' : '이용할 서비스'}</h2><a href="/my/services" onClick={go('/my/services')}>서비스 이용·신청</a></header>
          <ErrorNote error={error} loads={[prefs]} />
          {group('즐겨찾기', pinned)}
          {group('내 사업체', others.filter((p) => p.group === '내 사업체'))}
          {current && <section className="mh-work" aria-label="처리할 일">
            <header className="card-head"><h2>처리할 일</h2>
              {orgs.length > 1 && <select aria-label="처리할 사업체" value={current.orgId} onChange={(e) => select(e.target.value)}>
                {orgs.map((m) => <option key={m.orgId} value={m.orgId}>{m.name}</option>)}
              </select>}
            </header>
            <WorkSummary key={current.orgId} m={current} />
          </section>}
          {group('함께 쓰는 공간', others.filter((p) => p.group === '함께 쓰는 공간'))}
          {recent.length > 0 && places.filter((p) => p.group === '내 사업체').length > 1 && (
            <div className="place-block"><h3>최근 이동</h3>
              <div className="chips">{recent.map((p) => <a key={p.key} className="chip" href={p.href} onClick={() => recordVisit(p.key)}>{p.label}</a>)}</div>
            </div>
          )}
        </section>
      </div>
      <div className="stack">
        <Notices me={me} orgs={orgs} />
        <Connections orgs={orgs} />
        <StartSummaryCard />
        <a className="summary-item" href="/my/activity" onClick={go('/my/activity')}><strong>커뮤니티 활동 →</strong>
          <span>{activity.data ? '내 글 ' + activity.data.posts.length + ' · 댓글 ' + activity.data.comments.length : activity.error ? '미확인' : '확인 중…'}</span>
        </a>
      </div>
    </div>
  );
}
