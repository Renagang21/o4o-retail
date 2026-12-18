import { MANUAL_BODY_MAX, manualSensitiveFindings, type ProgramManualView } from '@o4o-retail/shared';
import { Fragment, useState } from 'react';
import { api, type MembershipView } from '../api';
import { DetailDrawer } from '../parts/DetailDrawer';
import { Badge, DataTable, ErrorNote, Field, ListWorkspace, Section, confirmDialog, formatDate, listState, useAction, useLoad } from '../ui';

/*
 * 매장 PC 화면의 보조 부분: 연결 점검과 업무 프로그램 매뉴얼.
 * 연결 점검은 기존 PC API(/api/org/pc, /api/org/pc/jobs)만 읽는다. PC 서버·정기 작업·연결 프로그램 통신 계약은 바꾸지 않는다.
 *  - 연결 상태: 등록 기록이 아니라 마지막 통신 시각으로 판단한다(서버 online = 45초 안 통신).
 *  - 응답 없는 업무: 임대 시간(2분)이 지난 실행 중 업무는 정기 작업·PC 연결 확인이 정리한다(최대 10분 늦을 수 있다).
 */

interface CheckDevice {
  id: string;
  name: string;
  status: 'active' | 'revoked';
  online: boolean;
  lastSeenAt: string | null;
  mine: boolean;
  designated: boolean;
}
interface CheckJob {
  id: string;
  status: string;
  startedAt?: string | null;
  createdAt: string;
  reviewedAt?: string | null;
}

/** 실패·확인 필요 업무를 점검 요약에 올리는 기간 */
const RECENT_FAIL_MS = 24 * 60 * 60 * 1000;

/** 서버 기준과 같은 값(modules/pc.ts PC_LEASE_MS·getting-started PC_STALE_MS) */
const LEASE_MS = 120_000;
const STALE_MS = 7 * 24 * 60 * 60 * 1000;

type Health = { tone: 'ok' | 'warn' | 'bad' | 'neutral'; label: string; text: string };

export function deviceHealth(d: CheckDevice, now = Date.now()): Health {
  if (d.status === 'revoked') return { tone: 'neutral', label: '해제됨', text: '연결을 해제한 PC 입니다.' };
  if (d.online) return { tone: 'ok', label: '연결됨', text: `방금 통신했습니다${d.lastSeenAt ? ` (${formatDate(d.lastSeenAt)})` : ''}.` };
  if (!d.lastSeenAt) return { tone: 'warn', label: '통신 기록 없음', text: '등록했지만 연결 프로그램이 아직 통신하지 않았습니다. PC 에서 연결 프로그램을 실행하세요.' };
  const age = now - new Date(d.lastSeenAt).getTime();
  if (age > STALE_MS) return { tone: 'bad', label: '재점검 필요', text: `마지막 통신 ${formatDate(d.lastSeenAt)}. 7일 넘게 통신이 없습니다.` };
  return { tone: 'warn', label: '꺼짐', text: `마지막 통신 ${formatDate(d.lastSeenAt)}. PC 가 꺼져 있거나 연결 프로그램이 멈춰 있습니다.` };
}

const troubles: { when: string; fix: string }[] = [
  { when: '‘통신 기록 없음’·‘꺼짐’', fix: 'PC 를 켜고 Windows 에 로그인하면 연결 프로그램이 자동으로 켜집니다. 그래도 안 되면 설치 파일을 다시 실행하세요(연결은 그대로 유지됩니다).' },
  { when: '연결 코드가 맞지 않음(PC_CODE_INVALID)', fix: '연결 코드는 2분 동안 한 번만 씁니다. ‘새 코드 받기’로 새 코드를 받아 바로 입력하세요.' },
  { when: '화면이 자동으로 연결하지 못함', fix: '브라우저가 이 PC 의 다른 프로그램 접근을 물으면 ‘허용’을 누르세요. 막혀 있으면 주소창 왼쪽 사이트 정보에서 ‘로컬 네트워크 접근’을 허용하거나, 화면의 연결 코드를 설치 창에 넣으면 됩니다.' },
  { when: '연결한 사람의 권한이 없음(PC_ACCESS_ENDED)', fix: 'PC 를 연결한 구성원이 사업체에서 해제되었거나 역할이 바뀌었습니다. 지금 쓰는 사람이 새로 연결하세요.' },
  { when: '회사 망·백신이 막음', fix: 'PC 에서 서비스 주소(https)로 나가는 연결을 허용해야 합니다. 프록시·백신 예외를 확인하세요.' },
  { when: '업데이트 실패', fix: '실패한 새 판은 자동으로 이전 판으로 되돌아가 업무는 계속됩니다. 6시간 뒤 다시 시도하고, 계속 실패하면 ‘PC 연결’에서 설치 파일을 새로 받아 실행하세요(연결은 그대로 유지됩니다).' },
  { when: 'PC 를 바꿈', fix: '새 PC 를 연결하고 ‘지정 PC 로’를 누른 뒤, 옛 PC 는 ‘연결 해제’하세요. 저장한 작업 절차는 그대로 씁니다.' },
];

/** 연결 점검: 지정 PC·내 PC 의 실제 통신 상태, 대기·응답 없는 업무, 해결 방법 */
export function PcCheck({ devices, jobs, onRecheck, busy }: { devices: CheckDevice[] | undefined; jobs: CheckJob[] | undefined; onRecheck: () => Promise<unknown>; busy: boolean }) {
  const [checkedAt, setCheckedAt] = useState(() => Date.now());
  if (!devices) return null;
  const active = devices.filter((d) => d.status === 'active');
  const target = active.find((d) => d.designated) ?? active.find((d) => d.mine) ?? active[0];
  const h = target ? deviceHealth(target, checkedAt) : null;
  const running = (jobs ?? []).filter((j) => j.status === 'running');
  const stuck = running.filter((j) => j.startedAt && checkedAt - new Date(j.startedAt).getTime() > LEASE_MS);
  const queued = (jobs ?? []).filter((j) => j.status === 'queued');
  const failed = (jobs ?? []).filter((j) => j.status === 'failed' && checkedAt - new Date(j.createdAt).getTime() < RECENT_FAIL_MS);
  const review = (jobs ?? []).filter((j) => j.status === 'needs_review' && !j.reviewedAt);
  const revoked = devices.filter((d) => d.status === 'revoked').length;
  return (
    <Section
      title="연결 점검"
      aside={
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={() => void onRecheck().then(() => setCheckedAt(Date.now()))}
        >
          다시 확인
        </button>
      }
    >
      {!target ? (
        <div className="note note-info" role="note">
          <p>연결한 PC 가 없습니다. PC 연결은 선택입니다. PC 에 있는 POS·거래처 엑셀을 바로 읽거나 반복 작업을 맡기려면 아래 순서로 연결하세요.</p>
          <ol>
            <li>업무에 쓸 매장 PC(Windows)에서 아래 ‘PC 연결’을 누릅니다.</li>
            <li>설치 파일을 받아 한 번 실행합니다(필요한 프로그램이 함께 들어 있습니다).</li>
            <li>설치가 끝나면 화면이 알아서 연결합니다. 자동 연결이 안 되면 화면의 연결 코드를 설치 창에 넣습니다.</li>
          </ol>
        </div>
      ) : (
        <div className="stack-sm">
          <p>
            <strong>{target.name}</strong> {target.designated && <Badge tone="ok">지정 PC</Badge>} <Badge tone={h!.tone}>{h!.label}</Badge>
          </p>
          <p className="small">{h!.text}</p>
          {active.length > 1 && <p className="small muted">연결된 PC {active.length}대 중 지정 PC 기준입니다. 각 PC 상태는 아래 목록에서 봅니다.</p>}
        </div>
      )}
      {!target && revoked > 0 && <p className="small muted">연결을 해제한 PC {revoked}대는 더 이상 업무를 받지 않습니다. PC 를 바꿨다면 새 PC 를 연결하세요. 저장한 작업 절차·매뉴얼은 그대로 씁니다.</p>}
      {(queued.length > 0 || running.length > 0 || failed.length > 0 || review.length > 0) && (
        <ul className="plain small">
          {queued.length > 0 && <li>대기 중인 업무 {queued.length}건: {h?.tone === 'ok' ? '곧 처리됩니다.' : 'PC 가 연결되면 처리됩니다. 다른 PC 로 넘기지 않습니다.'}</li>}
          {running.length - stuck.length > 0 && <li>실행 중인 업무 {running.length - stuck.length}건</li>}
          {stuck.length > 0 && (
            <li>
              <Badge tone="warn">응답 없음 {stuck.length}건</Badge> PC 가 2분 넘게 결과를 보내지 않았습니다. 정기 정리가 최대 10분 안에 ‘실패’ 또는 ‘확인 필요’로 바꿉니다. 바뀐 뒤 아래 PC 업무에서 다시 요청하세요.
            </li>
          )}
          {failed.length > 0 && (
            <li>
              <Badge tone="bad">실패 {failed.length}건(24시간)</Badge> 아래 PC 업무에서 사유를 확인하세요. 연결 상태가 ‘연결됨’이면 같은 업무를 다시 요청하면 됩니다. PC 연결 문제와 업무 실패는 따로 봅니다.
            </li>
          )}
          {review.length > 0 && (
            <li>
              <Badge tone="warn">확인 필요 {review.length}건</Badge> PC 에서 끝까지 실행됐는지 알 수 없는 업무입니다. PC 화면을 직접 보고 ‘PC 에서 확인함’을 누른 뒤 필요하면 다시 요청하세요.
            </li>
          )}
        </ul>
      )}
      <p className="small muted">마지막 확인 {formatDate(new Date(checkedAt).toISOString())}. 연결 프로그램은 몇 초마다 통신하고, 45초 넘게 통신이 없으면 ‘꺼짐’으로 봅니다.</p>
      <details className="small">
        <summary>연결이 안 될 때</summary>
        <dl className="kv">
          {troubles.map((t) => (
            <Fragment key={t.when}>
              <dt>{t.when}</dt>
              <dd>{t.fix}</dd>
            </Fragment>
          ))}
        </dl>
      </details>
    </Section>
  );
}

type Draft = { id: string | null; programName: string; programVersion: string; title: string; body: string; sourceNote: string };
const empty: Draft = { id: null, programName: '', programVersion: '', title: '', body: '', sourceNote: '' };

/** 업무 프로그램 매뉴얼: 등록은 선택. 없으면 건너뛰고 나중에 추가한다 */
export function ProgramManuals({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<ProgramManualView[]>('/api/org/program-manuals', { org: m.orgId }), [m.orgId]);
  const action = useAction();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState<ProgramManualView | null>(null);
  const warn = draft ? manualSensitiveFindings(`${draft.title}\n${draft.body}\n${draft.sourceNote}`) : [];

  const view = (id: string) =>
    action.run(async () => {
      setOpen(await api<ProgramManualView>(`/api/org/program-manuals/${id}`, { org: m.orgId }));
    });
  const save = () =>
    action.run(async () => {
      const { id, ...body } = draft!;
      const saved = await api<ProgramManualView>(id ? `/api/org/program-manuals/${id}` : '/api/org/program-manuals', { method: 'POST', org: m.orgId, body });
      setDraft(null);
      setOpen(saved);
      await list.reload();
    });
  const archive = (x: ProgramManualView) =>
    action.run(async () => {
      if (!(await confirmDialog(`‘${x.title}’ 매뉴얼을 지웁니다. 목록에서 사라지며, 사업체 자료 묶음 내보내기에는 기록이 남습니다.`, { confirmLabel: '지우기', danger: true }))) return;
      await api(`/api/org/program-manuals/${x.id}/archive`, { method: 'POST', org: m.orgId });
      setOpen(null);
      await list.reload();
    });
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft!, [k]: e.target.value });

  const intro = 'PC 에서 쓰는 POS·회계·재고 프로그램의 매뉴얼이 있으면 등록해 두세요. 구성원이 같은 순서로 일하고, 작업 절차를 만들 때 참고합니다. 매뉴얼이 없으면 건너뛰어도 되며 언제든 추가할 수 있습니다.';
  const rows = list.data ?? [];

  return (
    <>
      {draft && (
        <Section title={draft.id ? '매뉴얼 고치기' : '새 매뉴얼'}>
          <div className="note note-warn" role="note">
            <p>계정·비밀번호, 공인인증서·개인 키, 고객·환자 정보는 넣지 마세요. 비밀번호·주민등록번호·카드번호처럼 보이는 값은 저장되지 않습니다.</p>
          </div>
          <ErrorNote error={action.error} />
          <div className="grid-2">
            <Field label="프로그램 이름" required>
              <input value={draft.programName} maxLength={80} onChange={set('programName')} placeholder="예: 포스 프로그램" />
            </Field>
            <Field label="버전" hint="모르면 비워 두세요.">
              <input value={draft.programVersion} maxLength={40} onChange={set('programVersion')} placeholder="예: 5.2" />
            </Field>
          </div>
          <Field label="제목" required>
            <input value={draft.title} maxLength={120} onChange={set('title')} placeholder="예: 하루 마감과 매출 엑셀 내보내기" />
          </Field>
          <Field label="내용" required hint={`매뉴얼의 필요한 부분을 붙여 넣거나 요약해 적습니다(${MANUAL_BODY_MAX.toLocaleString('ko-KR')}자까지). ${draft.body.length.toLocaleString('ko-KR')}자`}>
            <textarea rows={10} value={draft.body} maxLength={MANUAL_BODY_MAX} onChange={set('body')} />
          </Field>
          <Field label="원본 위치 메모" hint="예: 제조사 누리집 주소, PC 의 폴더 이름. 파일은 올리지 않습니다.">
            <input value={draft.sourceNote} maxLength={300} onChange={set('sourceNote')} />
          </Field>
          {warn.length > 0 && (
            <div className="note note-error" role="alert">
              <p>넣지 않을 정보가 있습니다: {warn.join(', ')}. 지운 뒤 저장하세요.</p>
            </div>
          )}
          <div className="row-actions">
            <button type="button" className="btn btn-primary" disabled={action.busy || warn.length > 0 || !draft.programName.trim() || !draft.title.trim() || !draft.body.trim()} onClick={() => void save()}>
              저장
            </button>
            <button type="button" className="btn" onClick={() => setDraft(null)}>
              취소
            </button>
          </div>
        </Section>
      )}
      <ListWorkspace
        title="업무 프로그램 매뉴얼"
        actions={
          !draft && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setDraft(empty)}>
              매뉴얼 등록
            </button>
          )
        }
        {...listState(list)}
        isEmpty={!rows.length}
        emptyMessage="등록한 매뉴얼이 없습니다."
      >
        <p className="small muted">{intro}</p>
        {!draft && <ErrorNote error={action.error} />}
        <DataTable
          caption="업무 프로그램 매뉴얼"
          rows={rows}
          rowKey={(x) => x.id}
          columns={[
            {
              key: 'program',
              header: '프로그램',
              cell: (x) => (
                <>
                  {x.programName}
                  {x.programVersion && <span className="small muted"> v{x.programVersion}</span>}
                </>
              ),
            },
            { key: 'title', header: '제목', cell: (x) => x.title },
            { key: 'updatedAt', header: '고친 때', className: 'small', cell: (x) => formatDate(x.updatedAt) },
          ]}
          menu={(x) => ({ name: x.title, inline: { label: '보기', onClick: () => view(x.id) }, actions: [] })}
        />
      </ListWorkspace>
      {open && (
        <DetailDrawer
          title={open.title}
          subtitle={`${open.programName}${open.programVersion ? ` v${open.programVersion}` : ''} · ${open.createdByName} · ${formatDate(open.updatedAt)}`}
          onClose={() => setOpen(null)}
          footer={
            open.canEdit ? (
              <div className="row-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setDraft({ id: open.id, programName: open.programName, programVersion: open.programVersion, title: open.title, body: open.body ?? '', sourceNote: open.sourceNote });
                    setOpen(null);
                  }}
                >
                  고치기
                </button>
                <button type="button" className="btn" disabled={action.busy} onClick={() => void archive(open)}>
                  지우기
                </button>
              </div>
            ) : undefined
          }
        >
          <p className="pre">{open.body}</p>
          {open.sourceNote && <p className="small muted">원본 위치: {open.sourceNote}</p>}
        </DetailDrawer>
      )}
    </>
  );
}
