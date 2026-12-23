import { PC_EXCEL_ROWS_MAX, pcJobStatusLabel, pcRunStatusLabel, type PcJobStatus, type PcRunStatus, type PcTaskKind } from '@o4o-retail/shared';
import { useEffect, useRef, useState } from 'react';
import { api, type MembershipView } from '../api';
import { pairLocalAgent, probeLocalAgent } from '../pcAgent';
import { download, handOffPcSheet, type Cell } from '../sheet';
import { Badge, DataTable, Empty, ErrorNote, ListWorkspace, Section, confirmDialog, formatDate, listState, useAction, useLoad } from '../ui';
import { PcCheck, ProgramManuals } from './PcSupport';

interface Device {
  id: string;
  name: string;
  platform: string;
  agentVersion: string;
  status: 'active' | 'revoked';
  online: boolean;
  lastSeenAt: string | null;
  mine: boolean;
  designated: boolean;
  folders: string[];
  updateError: { version: string; message: string; rolledBack: boolean | null; at: string } | null;
}
interface Overview {
  designated: Device | null;
  devices: Device[];
  tasks: { kind: PcTaskKind; label: string; risk: 'read' | 'confirm'; guide: string }[];
  guide: string;
  latestAgentVersion: string | null;
  agentDownloadUrl: string | null;
  /** 한 번 실행하는 설치 파일(.cmd). 0.6.0 부터 */
  agentSetupUrl: string | null;
}

/** a 가 b 보다 옛 버전인가 (x.y.z) */
const olderThan = (a: string, b: string) => {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
};
interface Job {
  id: string;
  kind: PcTaskKind;
  label: string;
  risk: 'read' | 'confirm';
  input: Record<string, unknown>;
  note: string;
  status: PcJobStatus;
  channel: string;
  deviceName?: string;
  procedureId: string | null;
  createdAt: string;
  finishedAt: string | null;
  reviewedAt: string | null;
  error: { code: string; message: string } | null;
  nextAction?: string;
  hasResult?: boolean;
  result?: unknown;
}
interface Step {
  kind: PcTaskKind;
  label: string;
  risk: 'read' | 'confirm';
  input: Record<string, unknown>;
  note: string;
}
interface Procedure {
  id: string;
  name: string;
  description: string;
  steps: Step[];
  risk: 'read' | 'confirm';
  followUp: string;
  useCount: number;
}
interface Run {
  id: string;
  name: string;
  status: PcRunStatus;
  channel: string;
  currentStep: number;
  stepCount: number;
  steps: (Step & { index: number; job: { id: string; status: PcJobStatus; error: { message: string } | null; hasResult: boolean; result?: unknown } | null })[];
  error: { code: string; message: string } | null;
  createdAt: string;
  resumable?: boolean;
  nextAction?: string;
}
/** 실행 중인 프로그램(작업표시줄). 창 이름은 같은 프로그램 창이 여럿일 때만 온다 */
interface RunningProgram {
  program: string;
  process: string;
  windows: { window: string; minimized: boolean; foreground: boolean; title?: string }[];
}
type DraftStep = { kind: PcTaskKind; input: Record<string, unknown>; label: string; note?: string };

const runTone = (s: PcRunStatus) => (s === 'completed' ? 'ok' : s === 'failed' || s === 'needs_review' ? 'bad' : s === 'waiting_for_user' ? 'warn' : 'neutral');
const statusTone = (s: PcJobStatus) => (s === 'completed' ? 'ok' : s === 'failed' || s === 'needs_review' ? 'bad' : s === 'waiting_for_user' ? 'warn' : 'neutral');
const channelLabel = (c: string) => (c === 'web' ? '화면' : c === 'ai' ? '내장 AI' : c.startsWith('mcp') ? '외부 AI' : c);
const inputText = (j: { kind: string; input: Record<string, unknown> }) =>
  Object.entries(j.input)
    .map(
      ([k, v]) =>
        `${{ folder: '폴더', file: '파일', url: '주소', program: '프로그램', window: '창', extension: '종류', sheet: '시트', maxRows: '줄', waitSeconds: '기다림(초)', action: '동작', x: '가로', y: '세로', text: '글자', key: '키' }[k] ?? k} ${
          k === 'action' ? ({ click: '클릭', type: '입력', key: '키' }[String(v)] ?? String(v)) : String(v)
        }`,
    )
    .join(' · ');

/** 매장 PC: 연결·지정 PC·업무 요청·확인·결과·절차 */
export function PcWork({ m }: { m: MembershipView }) {
  const ov = useLoad(() => api<Overview>('/api/org/pc', { org: m.orgId }), [m.orgId]);
  const jobs = useLoad(() => api<Job[]>('/api/org/pc/jobs', { org: m.orgId }), [m.orgId]);
  const procs = useLoad(() => api<Procedure[]>('/api/org/pc/procedures', { org: m.orgId }), [m.orgId]);
  const runs = useLoad(() => api<Run[]>('/api/org/pc/runs', { org: m.orgId }), [m.orgId]);
  const action = useAction();
  const [draft, setDraft] = useState<DraftStep[]>([]);
  const [draftName, setDraftName] = useState('');
  // 고치는 중인 절차(없으면 새 절차). 설명·다음 단계는 그대로 이어 저장한다
  const [editing, setEditing] = useState<{ id: string; description: string; followUp: string } | null>(null);
  const reload = () => Promise.all([ov.reload(), jobs.reload(), procs.reload(), runs.reload()]).then(() => undefined);

  // 처리 중인 업무가 있으면 자주 새로 본다
  const busy = jobs.data?.some((j) => j.status === 'queued' || j.status === 'running') || runs.data?.some((r) => r.status === 'running');
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void Promise.all([jobs.reload(), runs.reload()]), 3000);
    return () => clearInterval(t);
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const runProcedure = (p: Procedure) =>
    action.run(async () => {
      await api(`/api/org/pc/procedures/${p.id}/run`, { method: 'POST', org: m.orgId, body: { requestId: crypto.randomUUID() } });
      await Promise.all([runs.reload(), procs.reload(), jobs.reload()]);
    });
  const saveDraft = () =>
    action.run(async () => {
      const body = { name: draftName, steps: draft.map((d) => ({ kind: d.kind, input: d.input, ...(d.note ? { note: d.note } : {}) })), ...(editing ? { description: editing.description, followUp: editing.followUp } : {}) };
      await api(editing ? `/api/org/pc/procedures/${editing.id}` : '/api/org/pc/procedures', { method: 'POST', org: m.orgId, body });
      setDraft([]);
      setDraftName('');
      setEditing(null);
      await procs.reload();
    });

  const request = (kind: PcTaskKind, input: Record<string, unknown>, extra: { note?: string; procedureId?: string } = {}) =>
    action.run(async () => {
      await api('/api/org/pc/jobs', { method: 'POST', org: m.orgId, body: { requestId: crypto.randomUUID(), kind, input, ...extra } });
      await jobs.reload();
    });

  return (
    <div className="stack">
      <PcCheck devices={ov.data?.devices} jobs={jobs.data ?? undefined} onRecheck={() => Promise.all([ov.reload(), jobs.reload()])} busy={ov.loading} />
      <Connection m={m} ov={ov.data} reload={reload} />
      <ErrorNote error={ov.error ?? jobs.error ?? action.error} loads={[ov, jobs]} />
      {ov.data?.designated && (
        <NewJob
          device={ov.data.designated}
          tasks={ov.data.tasks}
          busy={action.busy}
          onRequest={request}
          onAddStep={draft.length < 10 ? (step) => setDraft([...draft, step]) : undefined}
        />
      )}
      {!!draft.length && (
        <Section title={editing ? '작업 절차 고치기' : '새 작업 절차 만들기'}>
          <p className="lead">위 ‘업무 요청’ 칸에서 ‘절차에 단계 추가’로 단계를 순서대로 넣습니다. 실행할 때 위험 단계가 있으면 한 번 확인하면 끝까지 차례로 진행되고, 한 단계라도 막히면 멈춥니다. 멈춘 단계는 PC 에서 직접 처리한 뒤 이어 할 수 있습니다. 절차는 실행을 누를 때만 돌고, 정해진 시각에 저절로 돌지 않습니다.</p>
          <p className="small muted">
            입력할 글자나 파일 이름에 <code>{'{어제}'}</code>·<code>{'{오늘}'}</code>·<code>{'{이번 달 첫날}'}</code>·<code>{'{지난달 첫날}'}</code>·<code>{'{지난달 끝날}'}</code> 을 넣으면 실행할 때 그날 날짜(2026-12-19 꼴)로 바뀝니다. 다른 모양이 필요하면 뒤에 형식을 붙입니다: <code>{'{어제 YYYYMMDD}'}</code> → 20261219, <code>{'{지난달 첫날 YYYY.MM.DD}'}</code>.
          </p>
          <ol className="small">
            {draft.map((d, i) => (
              <li key={i}>
                {d.label} · {inputText(d)}{' '}
                {i > 0 && (
                  <button className="btn btn-sm" aria-label={`${i + 1}단계 위로`} onClick={() => setDraft(draft.map((x, k) => (k === i - 1 ? draft[i]! : k === i ? draft[i - 1]! : x)))}>
                    ↑
                  </button>
                )}{' '}
                <button className="btn btn-sm" onClick={() => setDraft(draft.filter((_, k) => k !== i))}>
                  빼기
                </button>
              </li>
            ))}
          </ol>
          <div className="row-actions">
            <input aria-label="절차 이름 (예: 포스에서 상품 찾기)" placeholder="절차 이름 (예: 포스에서 상품 찾기)" value={draftName} maxLength={80} onChange={(e) => setDraftName(e.target.value)} />
            <button className="btn btn-primary btn-sm" disabled={action.busy || !draftName.trim()} onClick={() => void saveDraft()}>
              절차 저장
            </button>
            {editing && (
              <input
                aria-label="다음 단계 안내"
                placeholder="다음 단계 안내 (선택)"
                value={editing.followUp}
                maxLength={1000}
                onChange={(e) => setEditing({ ...editing, followUp: e.target.value })}
              />
            )}
            <button
              className="btn btn-sm"
              onClick={() => {
                setDraft([]);
                setEditing(null);
                setDraftName('');
              }}
            >
              {editing ? '고치기 그만' : '비우기'}
            </button>
          </div>
        </Section>
      )}
      {!!runs.data?.length && (
        <Section title="절차 실행" aside={<button className="btn btn-sm" onClick={() => void runs.reload()}>새로 보기</button>}>
          <div className="stack">
            {runs.data.map((r) => (
              <RunRow key={r.id} m={m} run={r} onChange={reload} />
            ))}
          </div>
        </Section>
      )}
      <Section title="PC 업무" aside={<button className="btn btn-sm" onClick={() => void jobs.reload()}>새로 보기</button>}>
        <p className="lead">화면·내장 AI·외부 AI 가 요청한 업무가 모두 여기에 보입니다. 웹 열기·창 조작은 여기서 확인해야 PC 에서 실행됩니다. 업무 프로그램은 사용자가 PC 에서 직접 실행해 두고, 서버는 실행 중인 프로그램에서 일합니다.</p>
        {jobs.data && !jobs.data.length && <Empty>요청한 업무가 없습니다.</Empty>}
        <div className="stack">
          {jobs.data?.map((j) => (
            <JobRow key={j.id} m={m} job={j} onChange={reload} onRequest={request} />
          ))}
        </div>
      </Section>
      <ListWorkspace
        title="저장한 작업 절차"
        {...listState(procs)}
        isEmpty={!procs.data?.length}
        emptyMessage="저장한 절차가 없습니다. 완료한 업무에서 ‘절차로 저장’을 누르거나, 업무 요청 칸에서 단계를 추가하세요."
      >
        <p className="lead">자주 하는 PC 업무를 순서대로 묶어 저장해 두면 다음에 한 번에 실행할 수 있고, 내장·외부 AI 도 같은 절차를 씁니다.</p>
        <DataTable
          caption="저장한 작업 절차"
          rows={procs.data ?? []}
          rowKey={(p) => p.id}
          columns={[
            {
              key: 'name',
              header: '절차',
              cell: (p) => (
                <>
                  <strong>{p.name}</strong>
                  <ol className="small muted">
                    {p.steps.map((st, i) => (
                      <li key={i}>
                        {st.label} · {inputText(st)}
                      </li>
                    ))}
                  </ol>
                  {p.followUp && <div className="small">다음 단계: {p.followUp}</div>}
                </>
              ),
            },
            { key: 'meta', header: '단계·실행', className: 'small muted', cell: (p) => `${p.steps.length}단계 · ${p.useCount}회` },
            { key: 'risk', header: '실행 전 확인', cell: (p) => (p.risk === 'confirm' ? <Badge tone="warn">확인 필요</Badge> : null) },
          ]}
          menu={(p) => ({
            name: p.name,
            inline: { label: '실행', hidden: !ov.data?.designated, onClick: () => runProcedure(p) },
            actions: [
              {
                label: '고치기',
                onClick: () => {
                  setDraft(p.steps.map((st) => ({ kind: st.kind as PcTaskKind, input: st.input, label: st.label, note: st.note })));
                  setDraftName(p.name);
                  setEditing({ id: p.id, description: p.description ?? '', followUp: p.followUp ?? '' });
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                },
              },
              {
                label: '보관',
                onClick: () =>
                  action.run(async () => {
                    await api(`/api/org/pc/procedures/${p.id}/archive`, { method: 'POST', org: m.orgId });
                    await procs.reload();
                  }),
              },
            ],
          })}
        />
      </ListWorkspace>
      <ProgramManuals m={m} />
    </div>
  );
}

/** 설치를 기다리며 이 PC 연결 프로그램을 찾는 시간·간격(약국 방식: 2초마다, 10분까지) */
const WAIT_MS = 10 * 60_000;
const WAIT_EVERY_MS = 2000;
const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}분 ${String(sec % 60).padStart(2, '0')}초`;

/** 남은 초. 1초마다 다시 그린다 */
function useSecondsLeft(until: string | number | null) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (until === null) return;
    const end = new Date(until).getTime();
    const tick = () => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [until]);
  return left;
}

type Phase = 'idle' | 'checking' | 'install' | 'pairing' | 'done' | 'already';

/**
 * PC 연결: [PC 연결] → (이 PC 에 연결 프로그램이 있으면 바로 연결) → 없으면 설치 파일 받기 → 한 번 실행 → 화면이 알아서 연결 → 완료.
 * 자동 연결이 안 될 때(브라우저가 막음·다른 PC 에서 설치)는 화면의 연결 코드를 설치 창에 넣는다.
 */
function Connection({ m, ov, reload }: { m: MembershipView; ov: Overview | null | undefined; reload: () => Promise<void> }) {
  const action = useAction();
  const [phase, setPhase] = useState<Phase>('idle');
  const [blocked, setBlocked] = useState(false);
  const [autoFailed, setAutoFailed] = useState(false);
  const [autoError, setAutoError] = useState<unknown>(null);
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const codeLeft = useSecondsLeft(code?.expiresAt ?? null);
  const waitLeft = useSecondsLeft(waitUntil);
  const known = useRef<Set<string>>(new Set());
  const busy = useRef(false);

  const newCode = async () => {
    setCopied(null);
    setCode(await api('/api/org/pc/pairing-codes', { method: 'POST', org: m.orgId }));
  };
  /** 이 사업체에 내가 새로 연결한 PC 가 생겼는가(설치 창에 코드를 넣은 경우 포함) */
  const newDeviceAppeared = async () => {
    const now = await api<Overview>('/api/org/pc', { org: m.orgId });
    return now.devices.some((d) => d.mine && d.status === 'active' && !known.current.has(d.id));
  };
  const finish = async (p: Phase) => {
    setPhase(p);
    setWaitUntil(null);
    setCode(null);
    await reload();
  };
  /** 한 번 살펴본다: 프로그램이 있으면 연결, 없으면 그대로 기다린다 */
  const look = async (first: boolean) => {
    const p = await probeLocalAgent();
    // 로컬 네트워크 접근 권한은 https 화면에서만 묻는다(개발·시험 http 화면에서는 안내하지 않음)
    setBlocked(p.state === 'blocked' && window.location.protocol === 'https:');
    if (p.state === 'found') {
      const id = p.health.deviceId;
      if (id && (ov?.devices.some((d) => d.id === id && d.status === 'active') || (await newDeviceAppeared()))) return finish(first ? 'already' : 'done');
      if (!autoFailed) {
        setPhase('pairing');
        try {
          await pairLocalAgent(m.orgId, p.health.nonce);
          return finish('done');
        } catch (e) {
          // 한 번 실패하면 다시 건네지 않고, 설치 창에 코드를 넣어 연결되기를 기다린다
          setAutoError(e);
          setAutoFailed(true);
          setPhase('install');
          return null;
        }
      }
    }
    if (!first && (await newDeviceAppeared())) return finish('done');
    return null;
  };

  const start = () =>
    void action.run(async () => {
      known.current = new Set((ov?.devices ?? []).map((d) => d.id));
      setAutoFailed(false);
      setAutoError(null);
      setPhase('checking');
      if ((await look(true)) !== null) return;
      setPhase('install');
      setWaitUntil(Date.now() + WAIT_MS);
      await newCode();
    });

  // 설치를 기다리는 동안 2초마다 살핀다(10분까지)
  useEffect(() => {
    if (phase !== 'install' || waitUntil === null) return;
    const t = setInterval(() => {
      if (busy.current) return;
      if (Date.now() > waitUntil) return setWaitUntil(null);
      busy.current = true;
      // 잠깐 끊긴 조회는 다음 차례에 다시 본다
      void look(false)
        .catch(() => null)
        .finally(() => (busy.current = false));
    }, WAIT_EVERY_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, waitUntil, autoFailed]);

  const setupUrl = ov?.agentSetupUrl ?? null;
  const zipUrl = ov?.agentDownloadUrl ?? null;
  const open = phase === 'install' || phase === 'pairing';
  return (
    <>
      <Section
        title="매장 PC 연결"
        aside={
          !open && (
            <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={start}>
              PC 연결
            </button>
          )
        }
      >
        <p className="lead">{ov?.guide ?? '불러오는 중…'}</p>
        {phase === 'checking' && <p className="small muted">이 PC 의 연결 프로그램을 찾고 있습니다…</p>}
        {phase === 'done' && <div className="note note-ok">이 PC 를 연결했습니다. 아래 ‘연결한 PC’에서 확인하세요.</div>}
        {phase === 'already' && <div className="note note-ok">이 PC 는 이미 이 사업체에 연결되어 있습니다.</div>}
        {open && (
          <div className="review pc-connect">
            <h3>PC 연결을 진행하고 있습니다</h3>
            <ol className="steps pc-steps">
              <li>
                <strong>설치 파일 받기</strong>
                {setupUrl ? (
                  <a className="btn btn-sm btn-primary" href={setupUrl} download>
                    설치 파일 받기(v{ov?.latestAgentVersion})
                  </a>
                ) : zipUrl ? (
                  <span className="small">
                    <a href={zipUrl} download>
                      설치 파일(v{ov?.latestAgentVersion}, 압축 파일)
                    </a>{' '}
                    을 받아 압축을 풀고 <code className="mono">install.cmd</code> 를 실행합니다.
                  </span>
                ) : (
                  <div className="note note-warn">설치 파일을 준비하고 있습니다. 잠시 뒤 다시 열거나 고객 문의로 알려 주세요.</div>
                )}
              </li>
              <li>
                <strong>받은 파일을 한 번 실행</strong>
                <span className="small muted">
                  매장 PC(Windows)에서 실행합니다. ‘Windows의 PC 보호’ 창이 뜨면 ‘추가 정보 → 실행’을, 브라우저가 이 PC 의 다른 프로그램 접근을 물으면 ‘허용’을 누릅니다. 필요한 프로그램이 모두 들어 있어 따로 설치할 것이 없습니다.
                </span>
              </li>
              <li>
                <strong>자동 연결</strong>
                <span className="small muted">
                  {phase === 'pairing'
                    ? 'PC 를 연결하고 있습니다…'
                    : waitUntil !== null
                      ? `설치가 끝나면 이 화면이 자동으로 연결합니다(확인 중 · ${mmss(waitLeft)} 남음).`
                      : '자동 확인을 멈췄습니다.'}
                </span>
                {phase === 'install' && waitUntil === null && (
                  <button className="btn btn-sm" disabled={action.busy} onClick={start}>
                    다시 확인
                  </button>
                )}
              </li>
            </ol>
            <ErrorNote error={autoError} />
            {blocked && (
              <div className="note note-warn">
                브라우저가 이 PC 의 연결 프로그램 접근을 막고 있습니다. 주소창 왼쪽의 사이트 정보에서 ‘로컬 네트워크 접근’을 허용하거나, 아래 연결 코드를 설치 창에 넣으세요.
              </div>
            )}
            {code && (
              <div className="pc-code-box">
                {codeLeft > 0 ? (
                  <>
                    <div className="pc-code-row">
                      <span>연결 코드</span>
                      <strong className="mono pc-code">{`${code.code.slice(0, 4)} ${code.code.slice(4)}`}</strong>
                      <button
                        className="btn btn-sm"
                        onClick={() =>
                          navigator.clipboard
                            .writeText(code.code)
                            .then(() => setCopied('ok'))
                            .catch(() => setCopied('fail'))
                        }
                      >
                        코드 복사
                      </button>
                      {copied === 'ok' && <span className="small muted">복사했습니다</span>}
                      {copied === 'fail' && <span className="small muted">복사하지 못했습니다. 직접 적어 두세요</span>}
                    </div>
                    <p className="small muted">자동 연결이 되지 않을 때 설치 창에 넣을 수 있도록 연결 코드를 복사하여 별도로 잠시 보관하세요. 한 번만 쓸 수 있습니다.</p>
                  </>
                ) : (
                  <p className="small muted">연결 코드 시간이 지났습니다. 필요하면 새 코드를 받으세요.</p>
                )}
                <div className="pc-code-row small">
                  {codeLeft > 0 && <span className="muted">남은 시간 {mmss(codeLeft)}</span>}
                  <button className="btn btn-sm" disabled={action.busy} onClick={() => void action.run(newCode)}>
                    새 코드 받기
                  </button>
                </div>
              </div>
            )}
            <p className="small muted">
              연결 뒤 엑셀 자료를 읽을 폴더는 PC 에서 등록합니다: <code className="mono">%LOCALAPPDATA%\O4ORetailAgent\o4o-agent.cmd folder add 거래처엑셀 "C:\…\폴더"</code>. 서버와 AI 는 폴더 별칭만 쓰고, 업무 프로그램은 PC 에서 실행 중인 것을 이름으로 찾아 씁니다(O4O 와 AI 는 프로그램을 실행하지 않습니다).
            </p>
          </div>
        )}
        <ErrorNote error={action.error} />
      </Section>
      <ListWorkspace title="연결한 PC" loading={!ov} isEmpty={!ov?.devices.length} emptyMessage="연결한 PC 가 없습니다.">
        <DataTable
          caption="연결한 PC"
          rows={ov?.devices ?? []}
          rowKey={(d) => d.id}
          columns={[
            {
              key: 'name',
              header: 'PC',
              cell: (d) => (
                <>
                  <strong>{d.name}</strong> {d.designated && <Badge tone="ok">지정 PC</Badge>}
                  <div className="small muted">
                    {d.platform} · v{d.agentVersion}
                    {d.status === 'active' && ov?.latestAgentVersion && olderThan(d.agentVersion, ov.latestAgentVersion) && (
                      <>
                        {' '}
                        <Badge tone="warn">새 버전 v{ov.latestAgentVersion}</Badge>
                      </>
                    )}
                    {!d.mine && ' · 다른 구성원의 PC'}
                  </div>
                  {d.status === 'active' && (
                    <div className="small">
                      등록 폴더: {d.folders.join(', ') || '없음'}
                    </div>
                  )}
                </>
              ),
            },
            {
              key: 'status',
              header: '상태',
              cell: (d) => (
                <>
                  {d.status === 'revoked' ? <Badge tone="bad">해제됨</Badge> : d.online ? <Badge tone="ok">연결됨</Badge> : <Badge>꺼짐</Badge>}
                  {d.status === 'active' && d.updateError && (
                    <div className="small">
                      <Badge tone={d.updateError.rolledBack === false ? 'bad' : 'warn'}>
                        업데이트 실패 v{d.updateError.version}
                        {d.updateError.rolledBack === true ? ' · 이전 판으로 되돌림' : d.updateError.rolledBack === false ? ' · 되돌리지 못함' : ''}
                      </Badge>{' '}
                      <span className="muted">
                        {formatDate(d.updateError.at)} — {d.updateError.rolledBack === false ? '설치 파일을 새로 받아 설치하세요.' : '6시간 뒤 다시 시도합니다.'}
                      </span>
                    </div>
                  )}
                </>
              ),
            },
            { key: 'lastSeen', header: '마지막 연결', className: 'small', cell: (d) => (d.lastSeenAt ? formatDate(d.lastSeenAt) : '없음') },
          ]}
          menu={(d) => ({
            name: d.name,
            inline: {
              label: '지정 PC 로',
              hidden: !(d.status === 'active' && d.mine && !d.designated),
              onClick: () =>
                action.run(async () => {
                  await api(`/api/org/pc/devices/${d.id}/designate`, { method: 'POST', org: m.orgId });
                  await reload();
                }),
            },
            actions: [
              {
                label: '연결 해제',
                danger: true,
                hidden: d.status !== 'active',
                confirm: `${d.name} 연결을 해제합니다. 대기 중인 업무는 취소되고 PC 는 즉시 접속할 수 없습니다.`,
                onClick: () =>
                  action.run(async () => {
                    await api(`/api/org/pc/devices/${d.id}/revoke`, { method: 'POST', org: m.orgId });
                    await reload();
                  }),
              },
            ],
          })}
        />
      </ListWorkspace>
    </>
  );
}

function NewJob({
  device,
  tasks,
  busy,
  onRequest,
  onAddStep,
}: {
  device: Device;
  tasks: Overview['tasks'];
  busy: boolean;
  onRequest: (k: PcTaskKind, i: Record<string, unknown>, e?: { note?: string }) => Promise<unknown>;
  onAddStep?: (s: DraftStep) => void;
}) {
  const [kind, setKind] = useState<PcTaskKind>('files.list');
  const [folder, setFolder] = useState(device.folders[0] ?? '');
  const [file, setFile] = useState('');
  const [url, setUrl] = useState('https://');
  const [program, setProgram] = useState('');
  const [winId, setWinId] = useState('');
  // ‘실행 중인 프로그램 확인’ 결과에서 고른 프로그램·창을 받는다
  useEffect(() => {
    const pick = (e: Event) => {
      const d = (e as CustomEvent<{ program: string; window?: string; kind?: PcTaskKind }>).detail;
      setProgram(d.program);
      setWinId(d.window ?? '');
      if (d.kind) setKind(d.kind);
    };
    window.addEventListener('o4o:pc-pick', pick);
    return () => window.removeEventListener('o4o:pc-pick', pick);
  }, []);
  const [note, setNote] = useState('');
  const [wait, setWait] = useState(0);
  const [act, setAct] = useState<'click' | 'type' | 'key'>('click');
  const [x, setX] = useState(0.5);
  const [y, setY] = useState(0.5);
  const [text, setText] = useState('');
  const [key, setKey] = useState<'ENTER' | 'TAB' | 'ESC'>('ENTER');
  const [elName, setElName] = useState('');
  const [elAct, setElAct] = useState<'invoke' | 'set'>('invoke');
  const task = tasks.find((t) => t.kind === kind);
  const windowKind = kind.startsWith('window.');
  const target = { program: program.trim(), ...(/^\d{1,19}$/.test(winId) ? { window: winId } : {}) };
  const input: Record<string, unknown> =
    kind === 'files.list'
      ? { folder }
      : kind === 'excel.read'
        ? { folder, file }
        : kind === 'web.open'
          ? { url }
          : kind === 'window.check'
            ? { ...(program.trim() ? { program: program.trim() } : {}), ...(wait ? { waitSeconds: wait } : {}) }
            : kind === 'window.focus'
              ? { ...target, ...(wait ? { waitSeconds: wait } : {}) }
              : kind === 'window.input'
                ? act === 'click'
                  ? { ...target, action: 'click', x, y }
                  : act === 'type'
                    ? { ...target, action: 'type', text }
                    : { ...target, action: 'key', key }
                : kind === 'window.elements'
                  ? target
                  : kind === 'window.invoke'
                    ? { ...target, name: elName.trim(), action: elAct, ...(elAct === 'set' ? { text } : {}) }
                    : {};
  const ready =
    kind === 'system.info' ||
    (kind === 'files.list' && folder) ||
    (kind === 'excel.read' && folder && file.trim()) ||
    (kind === 'web.open' && /^https:\/\/.+/.test(url)) ||
    kind === 'window.check' ||
    ((kind === 'window.focus' || kind === 'window.elements') && program.trim()) ||
    (kind === 'window.invoke' && program.trim() && elName.trim() && (elAct === 'invoke' || (text.length > 0 && !/[\u0000-\u001f]/.test(text)))) ||
    (kind === 'window.input' && program.trim() && (act !== 'type' || (text.length > 0 && !/[\u0000-\u001f]/.test(text))));
  return (
    <Section title={`업무 요청 — ${device.name}`}>
      <div className="form form-inline">
        <label>
          업무
          <select value={kind} onChange={(e) => setKind(e.target.value as PcTaskKind)}>
            {tasks.map((t) => (
              <option key={t.kind} value={t.kind}>
                {t.label}
                {t.risk === 'confirm' ? ' (확인 필요)' : ''}
              </option>
            ))}
          </select>
        </label>
        {(kind === 'files.list' || kind === 'excel.read') && (
          <label>
            폴더
            <select value={folder} onChange={(e) => setFolder(e.target.value)}>
              {!device.folders.length && <option value="">PC 에 등록된 폴더 없음</option>}
              {device.folders.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
        )}
        {kind === 'excel.read' && (
          <label>
            파일 이름
            <input value={file} placeholder="거래처.xlsx" onChange={(e) => setFile(e.target.value)} />
          </label>
        )}
        {kind === 'web.open' && (
          <label>
            주소 (https)
            <input value={url} onChange={(e) => setUrl(e.target.value)} />
          </label>
        )}
        {windowKind && (
          <label>
            실행 중인 프로그램{kind === 'window.check' ? ' (비우면 전체 목록)' : ''}
            <input value={program} maxLength={80} placeholder="예: 엑셀, 메모장, POS 이름" onChange={(e) => setProgram(e.target.value)} />
          </label>
        )}
        {windowKind && kind !== 'window.check' && (
          <label>
            창 번호 (여러 창일 때)
            <input value={winId} inputMode="numeric" maxLength={19} placeholder="확인 결과에서 고르기" onChange={(e) => setWinId(e.target.value.replace(/\D/g, ''))} />
          </label>
        )}
        {(kind === 'window.check' || kind === 'window.focus') && (
          <label>
            창 기다림(초)
            <input type="number" min={0} max={30} value={wait} onChange={(e) => setWait(Math.max(0, Math.min(30, Number(e.target.value) || 0)))} />
          </label>
        )}
        {kind === 'window.invoke' && (
          <>
            <label>
              요소 이름
              <input value={elName} placeholder="‘창 요소 보기’ 결과의 이름 (예: 저장)" onChange={(e) => setElName(e.target.value)} />
            </label>
            <label>
              동작
              <select value={elAct} onChange={(e) => setElAct(e.target.value as typeof elAct)}>
                <option value="invoke">누르기</option>
                <option value="set">입력칸에 넣기</option>
              </select>
            </label>
            {elAct === 'set' && (
              <label>
                넣을 글자 (한 줄)
                <input value={text} onChange={(e) => setText(e.target.value)} />
              </label>
            )}
          </>
        )}
        {kind === 'window.input' && (
          <>
            <label>
              동작
              <select value={act} onChange={(e) => setAct(e.target.value as typeof act)}>
                <option value="click">클릭 1회</option>
                <option value="type">한 줄 입력</option>
                <option value="key">키 하나</option>
              </select>
            </label>
            {act === 'click' && (
              <>
                <label>
                  가로 (0~1)
                  <input type="number" min={0} max={1} step={0.01} value={x} onChange={(e) => setX(Math.max(0, Math.min(1, Number(e.target.value))))} />
                </label>
                <label>
                  세로 (0~1)
                  <input type="number" min={0} max={1} step={0.01} value={y} onChange={(e) => setY(Math.max(0, Math.min(1, Number(e.target.value))))} />
                </label>
              </>
            )}
            {act === 'type' && (
              <label>
                입력할 글자
                <input value={text} maxLength={500} placeholder="예: 수분크림" onChange={(e) => setText(e.target.value)} />
              </label>
            )}
            {act === 'key' && (
              <label>
                키
                <select value={key} onChange={(e) => setKey(e.target.value as typeof key)}>
                  <option>ENTER</option>
                  <option>TAB</option>
                  <option>ESC</option>
                </select>
              </label>
            )}
          </>
        )}
        <label>
          메모
          <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button className="btn btn-primary" disabled={busy || !ready} onClick={() => void onRequest(kind, input, { note })}>
          요청
        </button>
        {onAddStep && (
          <button className="btn" disabled={!ready} onClick={() => onAddStep({ kind, input, label: task?.label ?? kind })}>
            절차에 단계 추가
          </button>
        )}
      </div>
      {windowKind && device.platform !== 'windows' && <p className="small text-warn">창 조작은 Windows PC 에서만 됩니다. 지금 지정 PC 는 {device.platform} 입니다.</p>}
      {windowKind && <p className="small muted">프로그램은 PC 에서 직접 실행해 두세요(최소화돼 있어도 됩니다). 같은 프로그램 창이 여럿이면 ‘실행 중인 프로그램 확인’ 결과에서 작업할 창을 고르세요. 다른 창을 닫을 필요는 없습니다.</p>}
      {kind === 'window.input' && <p className="small muted">클릭 위치는 창 안쪽을 0~1 로 적습니다(왼쪽 위 0,0 · 오른쪽 아래 1,1). 비밀번호·인증번호는 입력하지 마세요. 대화상자·로그인 창이 뜨면 멈춥니다.</p>}
      {task && <p className="small muted">{task.guide}</p>}
    </Section>
  );
}

function JobRow({ m, job, onChange, onRequest }: { m: MembershipView; job: Job; onChange: () => Promise<void>; onRequest: (k: PcTaskKind, i: Record<string, unknown>, e?: { note?: string }) => Promise<unknown> }) {
  const action = useAction();
  const [detail, setDetail] = useState<Job | null>(null);
  const [procName, setProcName] = useState('');
  const post = (path: string) =>
    action.run(async () => {
      await api(`/api/org/pc/jobs/${job.id}/${path}`, { method: 'POST', org: m.orgId });
      await onChange();
    });
  const open = () =>
    action.run(async () => {
      setDetail(detail ? null : await api<Job>(`/api/org/pc/jobs/${job.id}`, { org: m.orgId }));
    });
  const stale = (detail as (Job & { sourceStale?: boolean }) | null)?.sourceStale === true;
  const result = detail?.result as
    | {
        files?: { name: string; size: number; modifiedAt: string }[];
        header?: Cell[];
        rows?: Cell[][];
        totalRows?: number;
        truncated?: boolean;
        file?: string;
        running?: RunningProgram[];
        matches?: RunningProgram[];
        found?: boolean;
      }
    | undefined;
  const programs = result?.matches ?? result?.running;
  // 파일 끝까지 읽었는지: 연결 프로그램이 센 전체 줄 수와 읽어 온 줄 수로 판단한다
  const cut = !!result?.header && (result.truncated === true || (result.totalRows ?? 0) > (result.rows?.length ?? 0));
  return (
    <div className="review">
      <div className="row-actions">
        <strong>{job.label}</strong>
        <Badge tone={statusTone(job.status)}>{pcJobStatusLabel[job.status]}</Badge>
        {job.status === 'needs_review' && job.reviewedAt && <Badge>확인함</Badge>}
        <span className="small muted">
          {inputText(job)} · {channelLabel(job.channel)} · {formatDate(job.createdAt)}
          {job.note && ` · ${job.note}`}
        </span>
      </div>
      {job.error && <div className="small text-warn">{job.error.message}</div>}
      {job.status === 'waiting_for_user' && (
        <div className="review-target small">
          <strong>실행하기 전에 확인하세요</strong>
          <span>
            {job.label}: {inputText(job)} ({job.deviceName ?? '지정 PC'})
          </span>
          {job.channel !== 'web' && <span>{channelLabel(job.channel)}가 요청한 업무입니다. 내용이 맞을 때만 실행하세요.</span>}
        </div>
      )}
      <div className="row-actions">
        {job.status === 'waiting_for_user' && (
          <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => void post('confirm')}>
            PC 에서 실행
          </button>
        )}
        {(job.status === 'waiting_for_user' || job.status === 'queued') && (
          <button className="btn btn-sm" disabled={action.busy} onClick={() => void post('cancel')}>
            취소
          </button>
        )}
        {job.status === 'needs_review' && !job.reviewedAt && (
          <button className="btn btn-sm" disabled={action.busy} onClick={() => void post('acknowledge')}>
            PC 에서 확인함
          </button>
        )}
        {job.hasResult && (
          <button className="btn btn-sm" disabled={action.busy} onClick={() => void open()}>
            {detail ? '결과 닫기' : '결과 보기'}
          </button>
        )}
      </div>
      {job.status === 'needs_review' && !job.reviewedAt && <div className="small">{job.nextAction}</div>}
      <ErrorNote error={action.error} />
      {result?.files && (
        <DataTable
          caption="PC 폴더 파일"
          rows={result.files}
          rowKey={(f) => f.name}
          columns={[
            { key: 'name', header: '파일', cell: (f) => f.name },
            { key: 'size', header: '크기', num: true, className: 'small', cell: (f) => `${Math.ceil(f.size / 1024).toLocaleString()}KB` },
            { key: 'at', header: '고친 때', className: 'small muted', cell: (f) => formatDate(f.modifiedAt) },
          ]}
          menu={(f) => ({
            name: f.name,
            actions: [],
            inline: {
              label: '읽기',
              hidden: !/\.(xlsx|csv|txt)$/i.test(f.name),
              onClick: () => void onRequest('excel.read', { folder: job.input.folder, file: f.name }, { note: f.name }),
            },
          })}
        />
      )}
      {programs && (
        <>
          {result?.found === false && <div className="small text-warn">‘{String(job.input.program)}’ 을(를) 찾지 못했습니다. 아래 실행 중인 프로그램에서 고르거나 PC 에서 직접 실행하세요.</div>}
          {programs.length === 0 && <Empty>작업표시줄에 실행 중인 프로그램이 없습니다. PC 에서 프로그램을 실행한 뒤 다시 확인하세요.</Empty>}
          <DataTable
            caption="실행 중인 프로그램"
            rows={programs.flatMap((p) => p.windows.map((w, i) => ({ ...w, program: p.program, first: i === 0, count: p.windows.length })))}
            rowKey={(r) => r.window}
            columns={[
              { key: 'program', header: '프로그램', cell: (r) => (r.first ? <strong>{r.program}</strong> : <span className="muted">〃</span>) },
              { key: 'window', header: '창', cell: (r) => (r.count > 1 ? `${r.title ?? ''} (창 ${r.window})` : '창 1개') },
              { key: 'state', header: '상태', className: 'small', cell: (r) => (r.foreground ? <Badge tone="ok">앞에 있음</Badge> : r.minimized ? <Badge>최소화</Badge> : '') },
            ]}
            menu={(r) => ({
              name: `${r.program} 창`,
              actions: [],
              inline: {
                label: '이 창으로 작업',
                onClick: () => window.dispatchEvent(new CustomEvent('o4o:pc-pick', { detail: { program: r.program, ...(r.count > 1 ? { window: r.window } : {}), kind: 'window.elements' } })),
              },
            })}
          />
        </>
      )}
      {result?.header && (
        <>
          <div className="small muted">
            {result.file} · {result.totalRows}줄{cut ? ` 중 ${result.rows?.length}줄만 읽음` : ''}
          </div>
          {stale && (
            <p className="note note-warn" role="alert">
              이번 절차를 시작하기 전에 만들어진 파일입니다(지난 자료). POS 에서 이번에 내보낸 파일이 같은 이름으로 저장됐는지 확인하고 읽기 단계를 다시 하세요. 판매·재고 기록으로는 보낼 수 없습니다.
            </p>
          )}
          {cut && (
            <p className="note note-warn">
              {(result.totalRows ?? 0) <= PC_EXCEL_ROWS_MAX
                ? '파일 끝까지 읽지 못해 판매·재고 기록으로 보낼 수 없습니다. ‘파일 전체 다시 읽기’로 끝까지 읽은 뒤 보내세요.'
                : `한 번에 ${PC_EXCEL_ROWS_MAX.toLocaleString()}줄까지 읽습니다. 판매·재고 기록은 POS 에서 기간을 줄여 다시 내보낸 파일로 가져오세요.`}
            </p>
          )}
          <SheetTable caption={`${result.file ?? 'PC 엑셀'} 미리보기`} header={result.header} rows={result.rows?.slice(0, 50) ?? []} />
          <div className="row-actions">
            {m.kind === 'store' && m.role !== 'staff' && (
              <button
                className="btn btn-sm btn-primary"
                onClick={() => {
                  handOffPcSheet(result.file ?? 'PC 엑셀', result.header!, result.rows ?? [], !!result.truncated);
                  window.dispatchEvent(new CustomEvent('o4o:tab', { detail: 'excel' }));
                }}
              >
                취급상품 정리로 보내기
              </button>
            )}
            {m.kind === 'store' && m.role !== 'staff' && !cut && !stale && (
              <button
                className="btn btn-sm"
                onClick={() => {
                  handOffPcSheet(result.file ?? 'PC 엑셀', result.header!, result.rows ?? [], false, 'sales', job.id);
                  window.dispatchEvent(new CustomEvent('o4o:tab', { detail: 'sales' }));
                }}
              >
                판매·재고 수집으로 보내기
              </button>
            )}
            {cut && (result.totalRows ?? 0) <= PC_EXCEL_ROWS_MAX && (
              <button
                className="btn btn-sm"
                disabled={action.busy}
                onClick={() => void onRequest('excel.read', { ...job.input, maxRows: PC_EXCEL_ROWS_MAX }, { note: `${result.file ?? ''} 전체` })}
              >
                파일 전체 다시 읽기
              </button>
            )}
            <button
              className="btn btn-sm"
              onClick={() => {
                const esc = (c: Cell) => `"${String(c ?? '').replace(/"/g, '""')}"`;
                download(`${result.file ?? 'pc'}.csv`, '\uFEFF' + [result.header!, ...(result.rows ?? [])].map((r) => r.map(esc).join(',')).join('\n'), 'text/csv;charset=utf-8');
              }}
            >
              CSV 내려받기
            </button>
          </div>
        </>
      )}
      {detail && job.status === 'completed' && (
        <div className="row-actions">
          <input aria-label="절차 이름 (예: 거래처 엑셀 읽기)" placeholder="절차 이름 (예: 거래처 엑셀 읽기)" value={procName} maxLength={80} onChange={(e) => setProcName(e.target.value)} />
          <button
            className="btn btn-sm"
            disabled={action.busy || !procName.trim()}
            onClick={() =>
              void action.run(async () => {
                await api('/api/org/pc/procedures', { method: 'POST', org: m.orgId, body: { sourceJobId: job.id, name: procName, steps: [{ kind: job.kind, input: job.input }] } });
                setProcName('');
                await onChange();
              })
            }
          >
            절차로 저장
          </button>
        </div>
      )}
    </div>
  );
}

function RunRow({ m, run, onChange }: { m: MembershipView; run: Run; onChange: () => Promise<void> }) {
  const action = useAction();
  const [detail, setDetail] = useState<Run | null>(null);
  const post = (path: string, body?: Record<string, unknown>) =>
    action.run(async () => {
      await api(`/api/org/pc/runs/${run.id}/${path}`, { method: 'POST', org: m.orgId, ...(body ? { body } : {}) });
      setDetail(null);
      await onChange();
    });
  const shown = detail ?? run;
  const stuck = run.steps[run.currentStep];
  const resume = async (from: 'retry' | 'next') => {
    const label = stuck ? `${run.currentStep + 1}단계(${stuck.label})` : '멈춘 단계';
    const ok = await confirmDialog(
      from === 'retry'
        ? `${label}를 PC 에서 다시 합니다.${run.status === 'needs_review' ? ' 연결이 끊긴 단계입니다. PC 에서 실제로 실행되지 않은 것을 확인했을 때만 다시 하세요.' : ' 막힌 원인(저장 창·로그인 창 등)을 PC 에서 먼저 처리하세요.'}`
        : `${label}를 PC 에서 직접 끝냈습니까? 그 단계는 건너뛰고 다음 단계부터 이어서 실행합니다.`,
      { confirmLabel: from === 'retry' ? '이 단계 다시 하기' : '다음 단계부터 이어 하기' },
    );
    if (ok) await post(`resume`, { from });
  };
  return (
    <div className="review">
      <div className="row-actions">
        <strong>{run.name}</strong>
        <Badge tone={runTone(run.status)}>{pcRunStatusLabel[run.status]}</Badge>
        <span className="small muted">
          {Math.min(run.currentStep + 1, run.stepCount)}/{run.stepCount}단계 · {channelLabel(run.channel)} · {formatDate(run.createdAt)}
        </span>
      </div>
      {run.status === 'waiting_for_user' && (
        <div className="review-target small">
          <strong>실행하기 전에 단계를 확인하세요</strong>
          {run.channel !== 'web' && <span>{channelLabel(run.channel)}가 요청한 절차입니다. 내용이 맞을 때만 실행하세요.</span>}
          <span>한 번 실행하면 아래 단계가 차례로 진행되고, 실패하면 거기서 멈춥니다.</span>
        </div>
      )}
      <ol className="small">
        {shown.steps.map((st) => (
          <li key={st.index}>
            {st.label} · {inputText(st)}{' '}
            {st.job ? <Badge tone={statusTone(st.job.status)}>{pcJobStatusLabel[st.job.status]}</Badge> : <span className="muted">대기 전</span>}
            {st.job?.error && <span className="text-warn"> {st.job.error.message}</span>}
            {detail && st.job?.result != null && <StepResult m={m} jobId={st.job.id} result={st.job.result} />}
          </li>
        ))}
      </ol>
      {run.error && run.status !== 'failed' && <div className="small text-warn">{run.error.message}</div>}
      {run.nextAction && run.status !== 'running' && <div className="small">{run.nextAction}</div>}
      <div className="row-actions">
        {run.status === 'waiting_for_user' && (
          <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => void post('confirm')}>
            PC 에서 실행
          </button>
        )}
        {(run.status === 'waiting_for_user' || run.status === 'running') && (
          <button className="btn btn-sm" disabled={action.busy} onClick={() => void post('cancel')}>
            취소
          </button>
        )}
        {run.resumable && (
          <>
            <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => void resume('retry')}>
              이 단계 다시 하기
            </button>
            <button className="btn btn-sm" disabled={action.busy} onClick={() => void resume('next')}>
              다음 단계부터 이어 하기
            </button>
          </>
        )}
        {run.steps.some((st) => st.job?.hasResult) && (
          <button
            className="btn btn-sm"
            disabled={action.busy}
            onClick={() => void action.run(async () => setDetail(detail ? null : await api<Run>(`/api/org/pc/runs/${run.id}`, { org: m.orgId })))}
          >
            {detail ? '결과 닫기' : '결과 보기'}
          </button>
        )}
      </div>
      <ErrorNote error={action.error} />
    </div>
  );
}

/** 절차의 엑셀 읽기 결과를 판매·재고 가져오기로 넘긴다. 끝까지 읽었는지·이번 실행에서 만든 파일인지 먼저 본다(저장 때 서버도 다시 본다) */
function StepToSales({ m, jobId }: { m: MembershipView; jobId: string }) {
  const action = useAction();
  const [why, setWhy] = useState('');
  const go = () =>
    action.run(async () => {
      const job = await api<Job & { sourceStale?: boolean }>(`/api/org/pc/jobs/${jobId}`, { org: m.orgId });
      const r = job.result as { file?: string; header?: Cell[]; rows?: Cell[][]; totalRows?: number; truncated?: boolean } | null;
      if (!r?.header) return;
      if (r.truncated === true || (r.totalRows ?? 0) > (r.rows?.length ?? 0)) return setWhy('파일 끝까지 읽지 못했습니다. 아래 PC 업무 목록에서 이 결과를 열어 ‘파일 전체 다시 읽기’를 하세요.');
      if (job.sourceStale) return setWhy('이번 절차를 시작하기 전에 만들어진 파일입니다. POS 에서 이번에 내보낸 파일이 저장됐는지 확인하고 읽기 단계를 다시 하세요.');
      handOffPcSheet(r.file ?? 'PC 엑셀', r.header, r.rows ?? [], false, 'sales', jobId);
      window.dispatchEvent(new CustomEvent('o4o:tab', { detail: 'sales' }));
    });
  return (
    <>
      <button className="btn btn-sm" disabled={action.busy} onClick={() => void go()}>
        이 결과로 판매·재고 가져오기
      </button>
      {why && <p className="note note-warn" role="alert">{why}</p>}
      <ErrorNote error={action.error} />
    </>
  );
}

/** PC 에서 읽은 엑셀 앞부분 미리보기(머리글 줄 그대로 열 이름) */
function SheetTable({ caption, header, rows }: { caption: string; header: Cell[]; rows: Cell[][] }) {
  const indexed = rows.map((r, i) => ({ i, r }));
  return (
    <DataTable
      caption={caption}
      rows={indexed}
      rowKey={(x) => String(x.i)}
      columns={header.map((h, k) => ({ key: `c${k}`, header: String(h ?? ''), cell: (x: { r: Cell[] }) => String(x.r[k] ?? '') }))}
    />
  );
}

/** 절차 단계 결과: 파일 목록·표는 읽기 쉽게, 나머지는 항목만 */
function StepResult({ m, jobId, result }: { m: MembershipView; jobId: string; result: unknown }) {
  const r = result as { files?: { name: string; size: number }[]; header?: Cell[]; rows?: Cell[][]; totalRows?: number; truncated?: boolean; file?: string } & Record<string, unknown>;
  if (r.files)
    return (
      <div className="small muted">
        파일 {r.files.length}개: {r.files.slice(0, 10).map((f) => f.name).join(', ')}
        {r.files.length > 10 ? ' …' : ''}
      </div>
    );
  if (r.header)
    return (
      <div className="table-scroll">
        <SheetTable caption="절차 결과 미리보기" header={r.header} rows={r.rows?.slice(0, 10) ?? []} />
        <div className="small muted">
          {r.totalRows}줄{(r.rows?.length ?? 0) > 10 ? ' 중 10줄만 표시 · 전체는 PC 업무 목록의 결과 보기에서' : ''}
        </div>
        {m.kind === 'store' && m.role !== 'staff' && <StepToSales m={m} jobId={jobId} />}
      </div>
    );
  return (
    <div className="small muted">
      {Object.entries(r)
        .filter(([, v]) => typeof v !== 'object')
        .map(([k, v]) => `${k}: ${String(v)}`)
        .join(' · ')}
    </div>
  );
}
