import {
  orgKindLabel,
  startStateLabel,
  storePurposeLabel,
  storePurposes,
  type FirstTask,
  type GettingStarted,
  type StartItem,
  type StartMark,
  type StartOrg,
  type StartState,
  type StorePurpose,
} from '@o4o-retail/shared';
import { useState } from 'react';
import { api, roleLabel, type Me, type MembershipView } from '../api';
import { ChatGptConnect } from '../parts/ChatGptConnect';
import { Link } from '../public/PublicSite';
import { recordVisit } from '../shell/places';
import { apexHref, orgHref } from '../site';
import { Badge, Empty, ErrorNote, useAction, useLoad } from '../ui';

/*
 * 처음 시작하기(최초 사용자 안내). 상태는 서버가 실제 자료로 판단한다(modules/getting-started.ts).
 * - My Home ‘처음 시작하기’: 개인 안내 + 사업체별 안내 + 첫 업무 + ChatGPT 연결. 끝난 안내도 언제든 다시 본다.
 * - My Home 홈 요약 카드·사업체 홈 카드: 끝나거나 접은 안내는 다시 띄우지 않는다(재점검 필요만 알린다).
 */

const stateTone: Record<StartState, 'neutral' | 'ok' | 'warn' | 'bad'> = { todo: 'neutral', doing: 'warn', done: 'ok', later: 'neutral', na: 'neutral', recheck: 'bad' };
const markLabel: Record<'later' | 'na', string> = { later: '나중에', na: '해당 없음' };

/**
 * 사업체 안내를 홈에 띄울지: 접지 않았고, 필수가 남았거나 — 필수 항목이 하나도 없는 역할(예: 매장 직원)이면 —
 * 아직 시작 전·진행 중인 선택 항목이 남아 있을 때. 필수가 없다고 처음부터 '완료'로 숨기지 않는다.
 */
export function startOpen(o: Pick<StartOrg, 'hidden' | 'complete' | 'items'>, items: StartItem[] = o.items): boolean {
  if (o.hidden) return false;
  if (!o.complete) return true;
  return !items.some((i) => !i.optional) && items.some((i) => i.state === 'todo' || i.state === 'doing');
}

/** 안내 표시 저장(나중에·해당 없음·접기). 서버가 새 안내 전체를 돌려준다 */
const saveMark = (scope: string, key: string, mark: StartMark | null) => api<GettingStarted>('/api/me/getting-started/marks', { method: 'POST', body: { scope, key, mark } });

function StartList({ items, scope, onChanged, onOpen, orgLink }: { items: StartItem[]; scope: string; onChanged: () => Promise<unknown>; onOpen?: ((tab: string) => void) | undefined; orgLink?: string | undefined }) {
  const action = useAction();
  const mark = (key: string, m: StartMark | null) =>
    action.run(async () => {
      await saveMark(scope, key, m);
      await onChanged();
    });
  return (
    <>
      <ErrorNote error={action.error} />
      <ol className="start-list">
        {items.map((i) => {
          const go = i.tab && onOpen ? () => onOpen(i.tab!) : null;
          const href = i.href ? apexHref(i.href) : i.tab && orgLink ? `${orgLink}&item=${i.tab}` : null;
          return (
            <li key={i.key} className={`start-item is-${i.state}`}>
              <div className="start-head">
                <Badge tone={stateTone[i.state]}>{startStateLabel[i.state]}</Badge>
                {go ? (
                  <button type="button" className="link" onClick={go}>
                    {i.label}
                  </button>
                ) : href ? (
                  <a href={href}>{i.label}</a>
                ) : (
                  <strong>{i.label}</strong>
                )}
                {i.optional && <span className="small muted">(선택)</span>}
              </div>
              {i.state !== 'done' && <div className="small muted">{i.hint}</div>}
              {i.detail && <div className="small">{i.detail}</div>}
              {((i.marks.length > 0 && (i.state === 'todo' || i.state === 'doing')) || i.state === 'later' || i.state === 'na') && (
                <div className="row-actions">
                  {i.state === 'later' || i.state === 'na' ? (
                    <button type="button" className="btn btn-sm" disabled={action.busy} onClick={() => void mark(i.key, null)}>
                      다시 안내 받기
                    </button>
                  ) : (
                    i.marks.map((m) => (
                      <button key={m} type="button" className="btn btn-sm" disabled={action.busy} onClick={() => void mark(i.key, m)}>
                        {markLabel[m]}
                      </button>
                    ))
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** 사업체별 첫 업무: ChatGPT 에서 조회·초안까지, 웹에서 마무리 */
export function FirstTasks({ tasks, onOpen, orgLink }: { tasks: FirstTask[]; onOpen?: ((tab: string) => void) | undefined; orgLink?: string | undefined }) {
  if (!tasks.length) return null;
  return (
    <div className="first-tasks">
      {tasks.map((t) => (
        <div key={t.key} className="first-task">
          <div className="start-head">
            {t.tab && onOpen ? (
              <button type="button" className="link" onClick={() => onOpen(t.tab!)}>
                {t.label}
              </button>
            ) : t.tab && orgLink ? (
              <a href={`${orgLink}&item=${t.tab}`}>{t.label}</a>
            ) : (
              <strong>{t.label}</strong>
            )}
            <Badge tone={t.how === 'both' ? 'ok' : 'neutral'}>{t.how === 'both' ? 'ChatGPT · 웹' : '웹에서'}</Badge>
          </div>
          {t.ask && <div className="small">ChatGPT 에게: “{t.ask}”</div>}
          <div className="small muted">{t.finish}</div>
        </div>
      ))}
    </div>
  );
}

function OrgStart({ o, reload }: { o: StartOrg; reload: () => Promise<unknown> }) {
  const done = o.items.filter((i) => i.state === 'done' || i.state === 'na').length;
  const link = orgHref(o.kind, o.orgId);
  return (
    <section className="card" aria-label={`${o.name} 처음 해 둘 일`}>
      <header className="card-head">
        <h2>
          {o.name} <span className="small muted">· {orgKindLabel[o.kind]} · {roleLabel[o.role]}</span>
        </h2>
        <span className="row-actions">
          <Badge tone={o.recheck ? 'bad' : o.complete ? 'ok' : 'neutral'}>{o.recheck ? `재점검 ${o.recheck}건` : o.complete ? '필수 완료' : `${done} / ${o.items.length}`}</Badge>
          <a className="btn btn-sm" href={link} onClick={() => recordVisit(`org:${o.orgId}`)}>
            업무 공간으로
          </a>
        </span>
      </header>
      {o.items.length ? <StartList items={o.items} scope={o.orgId} onChanged={reload} orgLink={link} /> : <Empty>이 역할로 처음 해 둘 일이 없습니다.</Empty>}
      <h3>처음 해 볼 업무</h3>
      <FirstTasks tasks={o.firstTasks} orgLink={link} />
    </section>
  );
}

/** My Home ‘처음 시작하기’ 화면. 끝난 안내도 모두 보인다(도움말 역할) */
export function GettingStartedPage({ me }: { me: Me }) {
  const gs = useLoad(() => api<GettingStarted>('/api/me/getting-started'), []);
  const d = gs.data;
  return (
    <div className="stack">
      <p className="lead">
        {me.user.name}님에게 필요한 것만 안내합니다. 상태는 실제 설정을 확인해 정하며, 안내를 읽었다고 완료되지 않습니다. 하지 않아도 되는 일은 ‘해당 없음’으로 둘 수 있습니다.
      </p>
      <ErrorNote error={gs.error} loads={[gs]} />
      {d && (
        <>
          <section className="card" aria-label="내 계정 안내">
            <header className="card-head">
              <h2>내 계정</h2>
            </header>
            <StartList items={d.personal} scope="me" onChanged={gs.reload} />
          </section>
          {d.waiting.length > 0 && (
            <div className="note note-warn" role="status">
              {d.waiting.map((w) => (
                <p key={w.orgId}>
                  <strong>{w.name}</strong>({orgKindLabel[w.kind]}): {w.reason}. 승인되면 이곳에 처음 해 둘 일이 나타납니다.
                </p>
              ))}
            </div>
          )}
          {d.orgs.map((o) => (
            <OrgStart key={o.orgId} o={o} reload={gs.reload} />
          ))}
          {!d.orgs.length && !d.waiting.length && (
            <div className="note note-info" role="note">
              <p>
                참여 중인 사업체가 없습니다. 매장·공급자·협업체 업무는 <Link href="/my/services">서비스 이용·신청</Link>에서 사업 참여를 신청하거나 경영자의 초대를 받아 시작합니다. 커뮤니티는 사업체
                없이 씁니다.
              </p>
            </div>
          )}
        </>
      )}
      <ChatGptConnect variant="full" signedIn />
    </div>
  );
}

/** My Home 홈의 요약 카드: 남은 안내가 있을 때만 보이고, 접으면 다시 띄우지 않는다(재점검은 알린다) */
export function StartSummaryCard() {
  const gs = useLoad(() => api<GettingStarted>('/api/me/getting-started'), []);
  const action = useAction();
  const d = gs.data;
  if (!d) return null;
  const open = d.orgs.filter((o) => startOpen(o));
  const recheck = d.orgs.reduce((n, o) => n + o.recheck, 0) + d.personal.filter((i) => i.state === 'recheck').length;
  const personalLeft = !d.personalHidden && !d.personalComplete ? d.personal.filter((i) => i.state === 'todo' || i.state === 'doing') : [];
  if (!open.length && !personalLeft.length && !recheck) return null;
  return (
    <section className="card" aria-label="처음 시작하기 요약">
      <header className="card-head">
        <h2>처음 시작하기</h2>
        <span className="row-actions">
          {recheck > 0 && <Badge tone="bad">재점검 필요 {recheck}건</Badge>}
          <Link href="/my/start" className="btn btn-sm btn-primary">
            안내 보기
          </Link>
          {personalLeft.length > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={action.busy}
              onClick={() => void action.run(async () => { await saveMark('me', '*', 'hidden'); await gs.reload(); })}
            >
              접기
            </button>
          )}
        </span>
      </header>
      <ErrorNote error={action.error} />
      <ul className="plain stack-sm small">
        {personalLeft.map((i) => (
          <li key={i.key}>
            <Badge tone={stateTone[i.state]}>{startStateLabel[i.state]}</Badge> {i.label}
          </li>
        ))}
        {open.map((o) => (
          <li key={o.orgId}>
            <Badge tone={o.recheck ? 'bad' : 'neutral'}>{o.recheck ? '재점검' : '진행 중'}</Badge> {o.name}: 처음 해 둘 일{' '}
            {o.items.filter((i) => i.state === 'done' || i.state === 'na').length} / {o.items.length}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * 사업체 홈 카드(기존 ‘처음 해 둘 일’을 대신한다). 접기는 서버에 저장해 다른 기기에서도 반복되지 않는다.
 * 매장 경영자·관리자는 이용 목적을 먼저 고른다(목적별로 필수 단계가 달라진다).
 */
export function OrgStartCard({ m, onOpen, tabs }: { m: MembershipView; onOpen: (tab: string) => void; tabs: string[] }) {
  const r = useLoad(() => api<StartOrg>('/api/org/getting-started', { org: m.orgId }), [m.orgId]);
  const action = useAction();
  const [picked, setPicked] = useState<StorePurpose[]>([]);
  const o = r.data;
  if (!o) return <ErrorNote error={r.error} loads={[r]} />;
  const items = o.items.filter((i) => !i.tab || tabs.includes(i.tab));
  const askPurpose = m.kind === 'store' && m.role !== 'staff' && o.purposes === null;
  const recheck = items.filter((i) => i.state === 'recheck');
  if (o.hidden || (!askPurpose && !startOpen(o, items))) {
    if (!recheck.length) return null;
    return (
      <div className="note note-warn" role="status">
        {recheck.map((i) => (
          <p key={i.key}>
            <strong>{i.label}</strong>: {i.detail}{' '}
            {i.tab && (
              <button type="button" className="link" onClick={() => onOpen(i.tab!)}>
                확인하기
              </button>
            )}
          </p>
        ))}
      </div>
    );
  }
  const done = items.filter((i) => i.state === 'done' || i.state === 'na').length;
  return (
    <section className="card onboarding" aria-label="첫 사용 안내">
      <div className="row-actions">
        <strong>처음 해 둘 일</strong>
        <span className="small muted">
          {done} / {items.length} 완료
        </span>
        <a className="btn btn-sm start-all" href={apexHref('/my/start')}>
          전체 안내
        </a>
        <button
          type="button"
          className="btn btn-sm"
          disabled={action.busy}
          onClick={() => void action.run(async () => { await saveMark(m.orgId, '*', 'hidden'); await r.reload(); })}
        >
          접기
        </button>
      </div>
      <ErrorNote error={action.error} />
      {askPurpose && (
        <div className="stack-sm">
          <p className="small">이 매장에서 O4O 로 무엇을 하실지 고르면, 그 일에 맞는 순서로 안내합니다(나중에 바꿀 수 있음).</p>
          <div className="row-actions">
            {storePurposes.map((p) => (
              <label key={p} className="check">
                <input type="checkbox" checked={picked.includes(p)} onChange={(e) => setPicked(e.target.checked ? [...picked, p] : picked.filter((x) => x !== p))} /> {storePurposeLabel[p]}
              </label>
            ))}
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={action.busy || picked.length === 0}
              onClick={() =>
                void action.run(async () => {
                  await api('/api/org/onboarding/purposes', { method: 'POST', org: m.orgId, body: { purposes: picked } });
                  await r.reload();
                })
              }
            >
              이렇게 쓰기
            </button>
          </div>
        </div>
      )}
      <StartList items={items} scope={m.orgId} onChanged={r.reload} onOpen={onOpen} />
      <details className="small">
        <summary>처음 해 볼 업무(ChatGPT 와 웹)</summary>
        <FirstTasks tasks={o.firstTasks.filter((t) => !t.tab || tabs.includes(t.tab))} onOpen={onOpen} />
      </details>
    </section>
  );
}
