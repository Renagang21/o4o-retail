import type { AiConnectionSummary } from '@o4o-retail/shared';
import { Fragment, useState } from 'react';
import { api, orgStatusLabel } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, noticeDialog, promptDialog, useAction, useLoad } from '../ui';
import { subscriptionOffered } from '../site';

interface SystemView {
  checkedAt: string;
  database: { ok: boolean; responseMs: number; version: string | null; serverTime: string | null };
  migrations: { applied: number; lastAppliedAt: string | null } | null;
  alerts: { total: number; items: { key: string; level: string; message: string; count: number | null; path: string }[] };
  mail7d: Record<string, number>;
  organizations: Record<string, number>;
  users: { n: number; withdrawn: number };
  staff: Record<string, number>;
  config: { mail: boolean; fileStorage: 'cloud' | 'database'; payments: boolean; ai: boolean; kakaoLogin: boolean; adminGoogleOnly: boolean } | null;
  kakaoAlerts: boolean;
}

const onOff = (v: boolean, on = '켜짐', off = '꺼짐') => <Badge tone={v ? 'ok' : 'warn'}>{v ? on : off}</Badge>;
const staffLabel: Record<string, string> = { admin: '전체 관리자', operator: '업무 운영자' };
const mailLabel: Record<string, string> = { pending: '대기', sent: '보냄', failed: '실패', skipped: '건너뜀' };
const counts = (r: Record<string, number>, labels: Record<string, string>) =>
  Object.entries(r)
    .map(([k, n]) => `${labels[k] ?? k} ${n}`)
    .join(' · ') || '없음';

/** drizzle 기록의 created_at 은 밀리초 숫자다 */
const migratedAt = (v: string | null) => {
  const ms = Number(v);
  return v && Number.isFinite(ms) ? ` · 마지막 ${formatDate(new Date(ms).toISOString())}` : '';
};

/** 시스템 상태(전체 관리자, A4): DB·마이그레이션·설정 켜짐·회원·사업체·발송 요약. 비밀값은 보이지 않는다 */
export function AdminSystem() {
  const sys = useLoad(() => api<SystemView>('/api/admin/system'), []);
  const s = sys.data;
  const mailTest = useAction();
  const sendTestMail = async () => {
    let to = '';
    const ok = await mailTest.run(async () => {
      const r = await api<{ sent: boolean; to: string }>('/api/admin/system/test-mail', { method: 'POST' });
      if (!r.sent) throw new Error('메일을 보내지 못했습니다. 발신 계정·앱 비밀번호를 확인하세요(메일 7일 집계의 실패에 남습니다).');
      to = r.to;
    });
    if (ok) {
      await noticeDialog(`${to} 로 시험 메일을 보냈습니다. 받은편지함(스팸함 포함)을 확인하세요.`);
      await sys.reload();
    }
  };
  return (
    <Section title="시스템 상태" aside={s && <span className="muted small">확인 {formatDate(s.checkedAt)}</span>}>
      <ErrorNote error={sys.error} loads={[sys]} />
      {s && (
        <div className="stack">
          <dl className="kv">
            <dt>데이터베이스</dt>
            <dd>
              {onOff(s.database.ok, '응답', '응답 없음')} {s.database.responseMs}ms · PostgreSQL {s.database.version ?? '—'}
            </dd>
            <dt>마이그레이션</dt>
            <dd>{s.migrations ? `${s.migrations.applied}개 적용${migratedAt(s.migrations.lastAppliedAt)}` : '기록을 읽지 못했습니다'}</dd>
            <dt>사업체</dt>
            <dd>{counts(s.organizations, orgStatusLabel)}</dd>
            <dt>회원</dt>
            <dd>
              {s.users.n}명 (탈퇴 {s.users.withdrawn})
            </dd>
            <dt>관리자</dt>
            <dd>{counts(s.staff, staffLabel)}</dd>
            <dt>메일(7일)</dt>
            <dd>{counts(s.mail7d, mailLabel)}</dd>
          </dl>
          {s.config && (
            <dl className="kv">
              <dt>메일 발송</dt>
              <dd>
                {onOff(s.config.mail)}{' '}
                {s.config.mail && (
                  <button type="button" className="btn btn-sm" disabled={mailTest.busy} onClick={() => void sendTestMail()}>
                    시험 메일 보내기
                  </button>
                )}
                <ErrorNote error={mailTest.error} />
              </dd>
              <dt>파일 저장</dt>
              <dd>{s.config.fileStorage === 'cloud' ? <Badge tone="ok">클라우드</Badge> : <Badge tone="warn">DB 임시 저장</Badge>}</dd>
              {subscriptionOffered() && (
                <>
                  <dt>결제(토스)</dt>
                  <dd>{onOff(s.config.payments)}</dd>
                </>
              )}
              <dt>내장 AI</dt>
              <dd>{onOff(s.config.ai)}</dd>
              <dt>카카오 로그인</dt>
              <dd>{onOff(s.config.kakaoLogin)}</dd>
              <dt>관리자 Google 전용</dt>
              <dd>{onOff(s.config.adminGoogleOnly)}</dd>
              <dt>카카오톡 알림</dt>
              <dd>{onOff(s.kakaoAlerts)}</dd>
            </dl>
          )}
          <div className="note note-info">메일·로그인·파일 저장 같은 연동 설정은 서버 배포 설정(비밀값)에서 바꿉니다. 이 화면에서는 켜짐 여부를 보고 메일은 시험으로 보내 확인합니다.</div>
          <h3>확인할 알림 {s.alerts.total}건</h3>
          {s.alerts.items.length === 0 ? (
            <Empty>확인할 알림이 없습니다.</Empty>
          ) : (
            <ul className="list">
              {s.alerts.items.map((a) => (
                <li key={a.key}>
                  <Badge tone={a.level === 'error' ? 'bad' : 'warn'}>{a.level === 'error' ? '오류' : '주의'}</Badge> {a.message}
                  {a.count != null && ` (${a.count})`}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}

interface ConnectionsView {
  checkedAt: string;
  ai: { users: number; connections: number; blocked: number; callStatus: AiConnectionSummary | null };
  pc: { active: number; neverSeen: number; seen24h: number; stale7d: number };
  manuals: number;
  start: { noOrg: number; orgsPending: number; membersPending: number; marked: { key: string; mark: string; n: number }[] };
}
/** 작은 수(1~4)는 서버가 null 로 숨긴다 */
const few = (n: number | null) => (n === null ? '1~4' : `${n}`);
const startKeyLabel: Record<string, string> = { join: '사업 참여', ai: '외부 AI 연결', pc: 'PC 연결', manual: 'PC 매뉴얼', members: '구성원 초대' };

/**
 * 사용자 연결 현황(건수만): 외부 AI 연결·PC 통신·처음 이용이 멈추는 곳. 개인정보·토큰·PC 내부 자료는 보이지 않는다.
 * 외부 AI 이용 상태(callStatus)는 시험·심사용 사업체 회원을 빼고 세며, 1~4 는 숨긴다(사람을 알아보지 않게).
 */
export function AdminConnections() {
  const v = useLoad(() => api<ConnectionsView>('/api/admin/connections'), []);
  const c = v.data;
  return (
    <Section title="사용자 연결 현황" aside={c && <span className="muted small">확인 {formatDate(c.checkedAt)}</span>}>
      <ErrorNote error={v.error} loads={[v]} />
      {c && (
        <dl className="kv">
          <dt>외부 AI 연결</dt>
          <dd>
            회원 {c.ai.users}명 · 연결 {c.ai.connections}개{c.ai.blocked ? ` · 차단 ${c.ai.blocked}` : ''}
          </dd>
          <dt>외부 AI 이용 상태</dt>
          <dd>
            {c.ai.callStatus ? (
              <>
                ChatGPT {few(c.ai.callStatus.connections.chatgpt)} · 카카오 PlayMCP {few(c.ai.callStatus.connections.play)} · 그 밖의 AI {few(c.ai.callStatus.connections.general)} · 7일 안 이용 {few(c.ai.callStatus.called7d)} · 7일 안 마지막 이용 실패{' '}
                {few(c.ai.callStatus.failing7d)} · 다시 연결 필요(토큰 없음·만료) {few(c.ai.callStatus.tokenUnusable)}
                <div className="small muted">시험·심사용 사업체 회원 제외. 사람을 알아보지 않게 1~{c.ai.callStatus.minGroup - 1}건은 정확한 수를 보이지 않습니다.</div>
              </>
            ) : (
              '집계 없음'
            )}
          </dd>
          <dt>PC 연결</dt>
          <dd>
            등록 {c.pc.active}대 · 24시간 안 통신 {c.pc.seen24h} · 통신 기록 없음 {c.pc.neverSeen} · 7일 넘게 통신 없음 {c.pc.stale7d}
          </dd>
          <dt>PC 프로그램 매뉴얼</dt>
          <dd>{c.manuals}건</dd>
          <dt>처음 이용</dt>
          <dd>
            사업체 없는 회원 {c.start.noOrg}명 · 승인 대기 사업체 {c.start.orgsPending} · 최종 승인 대기 구성원 {c.start.membersPending}
          </dd>
          <dt>나중에·해당 없음</dt>
          <dd>{c.start.marked.length ? c.start.marked.map((m) => `${startKeyLabel[m.key] ?? m.key} ${m.mark === 'later' ? '나중에' : '해당 없음'} ${m.n}`).join(' · ') : '없음'}</dd>
        </dl>
      )}
    </Section>
  );
}

interface PurgeView {
  sandbox: { orgs: { id: string; name: string; kind: string }[]; rows: Record<string, number>; products: number; blocks: { message: string }[]; oauthClients: number; deletable: number };
  closed: { orgs: { id: string; name: string }[]; rows: Record<string, number>; blocks: { orgId: string; message: string }[]; deletable: number };
  keeps: { item: string; why: string }[];
  confirmText: string;
}

const purgeTitles = {
  sandbox: '시험·심사용 자료',
  closed: '해지 사업체 자료',
} as const;
type PurgeCategory = keyof typeof purgeTitles;

const rowsText = (r: Record<string, number>) =>
  Object.entries(r)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${k} ${n}`)
    .join(' · ') || '지울 행 없음';

/** 최종 삭제(전체 관리자 전용 D7, A4): 세 가지로 나눠 영향을 미리 보고, 사유와 확인 글을 받아 실행한다 */
export function AdminPurge() {
  const view = useLoad(() => api<PurgeView>('/api/admin/purge'), []);
  const action = useAction();
  const [last, setLast] = useState<string | null>(null);
  const run = async (category: PurgeCategory, deletable: number) => {
    const v = view.data!;
    const reason = await promptDialog(`${purgeTitles[category]} ${deletable}건을 최종 삭제합니다. 되돌릴 수 없습니다. 사유를 적어 주세요.`, {
      label: '삭제 사유',
      required: true,
      minLength: 2,
      multiline: true,
      danger: true,
      confirmLabel: '다음',
    });
    if (!reason) return;
    const typed = await promptDialog(`마지막 확인입니다. 아래 칸에 '${v.confirmText}'를 그대로 적어 주세요.`, { label: '확인 글', required: true, danger: true, confirmLabel: '최종 삭제', placeholder: v.confirmText });
    if (typed == null) return;
    const ok = await action.run(async () => {
      const r = await api<{ deleted: number }>(`/api/admin/purge/${category}`, { method: 'POST', body: { confirm: deletable, confirmText: typed, reason } });
      setLast(`${purgeTitles[category]} ${r.deleted}건을 지웠습니다.`);
      await view.reload();
    });
    if (ok) await noticeDialog(`${purgeTitles[category]} 삭제를 마쳤습니다. 감사 기록에 남았습니다.`);
  };
  const v = view.data;
  return (
    <div className="stack">
      <ErrorNote error={action.error ?? view.error} loads={[view]} />
      <div className="note note-warn">최종 삭제는 되돌릴 수 없습니다. 미리 보기 숫자가 실행 직전과 다르면 서버가 거절하니 다시 불러온 뒤 실행하세요.</div>
      {last && <p className="small muted">{last}</p>}
      {v && (
        <>
          <Section title={purgeTitles.sandbox} aside={<span className="muted small">사업체 {v.sandbox.orgs.length}곳</span>}>
            <p className="small">{v.sandbox.orgs.map((o) => o.name).join(', ') || '시험용 사업체가 없습니다.'}</p>
            <p className="small muted">
              {rowsText(v.sandbox.rows)} · 공통 상품 {v.sandbox.products}개 · OAuth 연결 설정 {v.sandbox.oauthClients}개는 남김
            </p>
            {v.sandbox.blocks.map((b) => (
              <div key={b.message} className="note note-error">
                {b.message}
              </div>
            ))}
            <button className="btn btn-danger" disabled={action.busy || v.sandbox.deletable === 0} onClick={() => void run('sandbox', v.sandbox.deletable)}>
              {v.sandbox.deletable}곳 삭제
            </button>
          </Section>
          <Section title={purgeTitles.closed} aside={<span className="muted small">파기 예정일이 지난 해지 사업체</span>}>
            <p className="small">{v.closed.orgs.map((o) => o.name).join(', ') || '대상이 없습니다.'}</p>
            <p className="small muted">{rowsText(v.closed.rows)}</p>
            {v.closed.blocks.map((b) => (
              <div key={`${b.orgId}-${b.message}`} className="note note-warn">
                {v.closed.orgs.find((o) => o.id === b.orgId)?.name ?? b.orgId}: {b.message}
              </div>
            ))}
            <button className="btn btn-danger" disabled={action.busy || v.closed.deletable === 0} onClick={() => void run('closed', v.closed.deletable)}>
              {v.closed.deletable}곳 삭제
            </button>
          </Section>
          <Section title="어떤 삭제에서도 남기는 것">
            <dl className="kv">
              {v.keeps.map((k) => (
                <Fragment key={k.item}>
                  <dt>{k.item}</dt>
                  <dd>{k.why}</dd>
                </Fragment>
              ))}
            </dl>
          </Section>
        </>
      )}
    </div>
  );
}
