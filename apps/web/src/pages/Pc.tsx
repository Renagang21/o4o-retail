import { pcJobStatusLabel, type PcJobStatus, type PcTaskKind } from '@o4o-retail/shared';
import { useEffect, useState } from 'react';
import { api, type MembershipView } from '../api';
import { download, handOffPcSheet, type Cell } from '../sheet';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';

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
  programs: string[];
}
interface Overview {
  designated: Device | null;
  devices: Device[];
  tasks: { kind: PcTaskKind; label: string; risk: 'read' | 'confirm'; guide: string }[];
  guide: string;
}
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
interface Procedure {
  id: string;
  name: string;
  description: string;
  kind: PcTaskKind;
  label: string;
  input: Record<string, unknown>;
  followUp: string;
  useCount: number;
}

const statusTone = (s: PcJobStatus) => (s === 'completed' ? 'ok' : s === 'failed' || s === 'needs_review' ? 'bad' : s === 'waiting_for_user' ? 'warn' : 'neutral');
const channelLabel = (c: string) => (c === 'web' ? '화면' : c === 'ai' ? '내장 AI' : c.startsWith('mcp') ? '외부 AI' : c);
const inputText = (j: { kind: string; input: Record<string, unknown> }) =>
  Object.entries(j.input)
    .map(([k, v]) => `${{ folder: '폴더', file: '파일', url: '주소', program: '프로그램', extension: '종류', sheet: '시트', maxRows: '줄' }[k] ?? k} ${String(v)}`)
    .join(' · ');

/** 매장 PC: 연결·지정 PC·업무 요청·확인·결과·절차 */
export function PcWork({ m }: { m: MembershipView }) {
  const ov = useLoad(() => api<Overview>('/api/org/pc', { org: m.orgId }), [m.orgId]);
  const jobs = useLoad(() => api<Job[]>('/api/org/pc/jobs', { org: m.orgId }), [m.orgId]);
  const procs = useLoad(() => api<Procedure[]>('/api/org/pc/procedures', { org: m.orgId }), [m.orgId]);
  const action = useAction();
  const reload = () => Promise.all([ov.reload(), jobs.reload(), procs.reload()]).then(() => undefined);

  // 처리 중인 업무가 있으면 자주 새로 본다
  const busy = jobs.data?.some((j) => j.status === 'queued' || j.status === 'running');
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void jobs.reload(), 3000);
    return () => clearInterval(t);
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const request = (kind: PcTaskKind, input: Record<string, unknown>, extra: { note?: string; procedureId?: string } = {}) =>
    action.run(async () => {
      await api('/api/org/pc/jobs', { method: 'POST', org: m.orgId, body: { requestId: crypto.randomUUID(), kind, input, ...extra } });
      await jobs.reload();
    });

  return (
    <div className="stack">
      <Connection m={m} ov={ov.data} reload={reload} />
      <ErrorNote error={ov.error ?? jobs.error ?? action.error} />
      {ov.data?.designated && <NewJob device={ov.data.designated} tasks={ov.data.tasks} busy={action.busy} onRequest={request} />}
      <Section title="PC 업무" aside={<button className="btn btn-sm" onClick={() => void jobs.reload()}>새로 보기</button>}>
        <p className="lead">화면·내장 AI·외부 AI 가 요청한 업무가 모두 여기에 보입니다. 웹 열기·프로그램 실행은 여기서 확인해야 PC 에서 실행됩니다.</p>
        {jobs.data && !jobs.data.length && <Empty>요청한 업무가 없습니다.</Empty>}
        <div className="stack">
          {jobs.data?.map((j) => (
            <JobRow key={j.id} m={m} job={j} onChange={reload} onRequest={request} />
          ))}
        </div>
      </Section>
      <Section title="저장한 작업 절차">
        <p className="lead">자주 하는 PC 업무를 이름 붙여 저장해 두면 다음에 한 번에 실행할 수 있고, 외부 AI 도 같은 절차를 씁니다.</p>
        {procs.data && !procs.data.length && <Empty>저장한 절차가 없습니다. 완료한 업무에서 ‘절차로 저장’을 누르세요.</Empty>}
        <table className="table">
          <tbody>
            {procs.data?.map((p) => (
              <tr key={p.id}>
                <td>
                  <strong>{p.name}</strong> <span className="small muted">{p.label} · {inputText(p)} · {p.useCount}회</span>
                  {p.followUp && <div className="small">다음 단계: {p.followUp}</div>}
                </td>
                <td className="actions">
                  <button className="btn btn-sm btn-primary" disabled={action.busy || !ov.data?.designated} onClick={() => void request(p.kind, p.input, { procedureId: p.id, note: p.name })}>
                    실행
                  </button>
                  <button
                    className="btn btn-sm"
                    disabled={action.busy}
                    onClick={() =>
                      void action.run(async () => {
                        await api(`/api/org/pc/procedures/${p.id}/archive`, { method: 'POST', org: m.orgId });
                        await procs.reload();
                      })
                    }
                  >
                    보관
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
}

function Connection({ m, ov, reload }: { m: MembershipView; ov: Overview | null | undefined; reload: () => Promise<void> }) {
  const action = useAction();
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!code) return;
    const tick = () => setLeft(Math.max(0, Math.round((new Date(code.expiresAt).getTime() - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [code]);
  const server = window.location.origin;
  return (
    <Section
      title="매장 PC 연결"
      aside={
        <button
          className="btn btn-sm btn-primary"
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              setCode(await api('/api/org/pc/pairing-codes', { method: 'POST', org: m.orgId }));
            })
          }
        >
          PC 연결 코드 받기
        </button>
      }
    >
      <p className="lead">{ov?.guide ?? '불러오는 중…'}</p>
      {code && (
        <div className="review">
          {left > 0 ? (
            <>
              <div>
                연결 코드 <strong className="mono pc-code">{code.code}</strong> <span className="small muted">{left}초 남음 · 한 번만 쓸 수 있습니다</span>
              </div>
              <ol className="small">
                <li>매장 PC 에 Node.js 22 이상과 O4O 연결 프로그램(pc-agent)을 설치합니다.</li>
                <li>
                  PC 에서 실행: <code className="mono">node agent.mjs pair --server {server} --code {code.code} --name "카운터 PC"</code>
                </li>
                <li>
                  읽을 폴더·실행할 프로그램을 PC 에서 등록합니다: <code className="mono">node agent.mjs folder add 거래처엑셀 "C:\…\폴더"</code>
                </li>
                <li>
                  <code className="mono">node agent.mjs run</code> 으로 켜 두면 이 화면에 ‘연결됨’으로 보입니다.
                </li>
              </ol>
              <p className="small muted">폴더·프로그램은 PC 에서만 등록합니다. O4O 와 AI 는 등록된 별칭만 쓰고, 다른 경로·명령은 보낼 수 없습니다.</p>
            </>
          ) : (
            <span className="small muted">코드가 만료되었습니다. 다시 받으세요.</span>
          )}
        </div>
      )}
      <ErrorNote error={action.error} />
      {ov && !ov.devices.length && <Empty>연결한 PC 가 없습니다.</Empty>}
      {!!ov?.devices.length && (
        <table className="table">
          <tbody>
            {ov.devices.map((d) => (
              <tr key={d.id}>
                <td>
                  <strong>{d.name}</strong> {d.designated && <Badge tone="ok">지정 PC</Badge>}{' '}
                  {d.status === 'revoked' ? <Badge tone="bad">해제됨</Badge> : d.online ? <Badge tone="ok">연결됨</Badge> : <Badge>꺼짐</Badge>}
                  <div className="small muted">
                    {d.platform} · v{d.agentVersion} · 마지막 연결 {d.lastSeenAt ? formatDate(d.lastSeenAt) : '없음'}
                    {!d.mine && ' · 다른 구성원의 PC'}
                  </div>
                  {d.status === 'active' && (
                    <div className="small">
                      폴더: {d.folders.join(', ') || '없음'} · 프로그램: {d.programs.join(', ') || '없음'}
                    </div>
                  )}
                </td>
                <td className="actions">
                  {d.status === 'active' && d.mine && !d.designated && (
                    <button
                      className="btn btn-sm"
                      disabled={action.busy}
                      onClick={() =>
                        void action.run(async () => {
                          await api(`/api/org/pc/devices/${d.id}/designate`, { method: 'POST', org: m.orgId });
                          await reload();
                        })
                      }
                    >
                      지정 PC 로
                    </button>
                  )}
                  {d.status === 'active' && (
                    <button
                      className="btn btn-sm"
                      disabled={action.busy}
                      onClick={() => {
                        if (!window.confirm(`${d.name} 연결을 해제합니다. 대기 중인 업무는 취소되고 PC 는 즉시 접속할 수 없습니다.`)) return;
                        void action.run(async () => {
                          await api(`/api/org/pc/devices/${d.id}/revoke`, { method: 'POST', org: m.orgId });
                          await reload();
                        });
                      }}
                    >
                      연결 해제
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

function NewJob({ device, tasks, busy, onRequest }: { device: Device; tasks: Overview['tasks']; busy: boolean; onRequest: (k: PcTaskKind, i: Record<string, unknown>, e?: { note?: string }) => Promise<unknown> }) {
  const [kind, setKind] = useState<PcTaskKind>('files.list');
  const [folder, setFolder] = useState(device.folders[0] ?? '');
  const [file, setFile] = useState('');
  const [url, setUrl] = useState('https://');
  const [program, setProgram] = useState(device.programs[0] ?? '');
  const [note, setNote] = useState('');
  const task = tasks.find((t) => t.kind === kind);
  const input: Record<string, unknown> =
    kind === 'files.list' ? { folder } : kind === 'excel.read' ? { folder, file } : kind === 'web.open' ? { url } : kind === 'program.run' ? { program } : {};
  const ready = kind === 'system.info' || (kind === 'files.list' && folder) || (kind === 'excel.read' && folder && file.trim()) || (kind === 'web.open' && /^https:\/\/.+/.test(url)) || (kind === 'program.run' && program);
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
        {kind === 'program.run' && (
          <label>
            프로그램
            <select value={program} onChange={(e) => setProgram(e.target.value)}>
              {!device.programs.length && <option value="">PC 에 등록된 프로그램 없음</option>}
              {device.programs.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          메모
          <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button className="btn btn-primary" disabled={busy || !ready} onClick={() => void onRequest(kind, input, { note })}>
          요청
        </button>
      </div>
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
  const result = detail?.result as
    | { files?: { name: string; size: number; modifiedAt: string }[]; header?: Cell[]; rows?: Cell[][]; totalRows?: number; truncated?: boolean; file?: string }
    | undefined;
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
        <table className="table">
          <tbody>
            {result.files.map((f) => (
              <tr key={f.name}>
                <td>{f.name}</td>
                <td className="num small">{Math.ceil(f.size / 1024).toLocaleString()}KB</td>
                <td className="small muted">{formatDate(f.modifiedAt)}</td>
                <td className="actions">
                  {/\.(xlsx|csv|txt)$/i.test(f.name) && (
                    <button className="btn btn-sm" onClick={() => void onRequest('excel.read', { folder: job.input.folder, file: f.name }, { note: f.name })}>
                      읽기
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {result?.header && (
        <>
          <div className="small muted">
            {result.file} · {result.totalRows}줄{result.truncated ? ` 중 ${result.rows?.length}줄만 읽음` : ''}
          </div>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  {result.header.map((h, i) => (
                    <th key={i}>{String(h)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows?.slice(0, 50).map((r, i) => (
                  <tr key={i}>
                    {r.map((c, k) => (
                      <td key={k}>{String(c ?? '')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
          <input placeholder="절차 이름 (예: 거래처 엑셀 읽기)" value={procName} maxLength={80} onChange={(e) => setProcName(e.target.value)} />
          <button
            className="btn btn-sm"
            disabled={action.busy || !procName.trim()}
            onClick={() =>
              void action.run(async () => {
                await api('/api/org/pc/procedures', { method: 'POST', org: m.orgId, body: { sourceJobId: job.id, name: procName, kind: job.kind, input: job.input } });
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
