import { useEffect, useState } from 'react';
import { api, type MembershipView } from '../api';
import { serviceKey, serviceName } from '../site';
import { ErrorNote, Section, useAction } from '../ui';

type Ticket = { code: string; id: string; expiresAt: string };
type State = 'waiting' | 'expired' | 'starting' | 'online';
const seconds = (ticket: Ticket) => Math.max(0, Math.ceil((Date.parse(ticket.expiresAt) - Date.now()) / 1000));
const clock = (n: number) => [Math.floor(n / 60), n % 60].map((v) => String(v).padStart(2, '0')).join(':');

export function PcSetup({ m, guide, reload }: { m: MembershipView; guide: string | undefined; reload: () => Promise<void> }) {
  const action = useAction();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [state, setState] = useState<State>('waiting');
  const [left, setLeft] = useState(0);
  const [message, setMessage] = useState('');
  const [delayed, setDelayed] = useState(false);
  const [retry, setRetry] = useState(0);
  const file = serviceKey() === 'retailtok' ? 'retailtok-Setup.exe' : 'O4O-Retail-Setup.exe';

  useEffect(() => {
    if (!ticket || state === 'online' || state === 'expired') return;
    let stopped = false;
    let next: ReturnType<typeof setTimeout>;
    const started = Date.now();
    const timer = setInterval(() => setLeft(seconds(ticket)), 1000);
    const check = async () => {
      try {
        const result = await api<{ state: State }>('/api/org/pc/pairing-codes/' + ticket.id, { org: m.orgId });
        if (stopped) return;
        setDelayed(false);
        if (result.state !== state) {
          setState(result.state);
          setMessage('');
          if (result.state === 'online') void reload();
          return;
        }
      } catch {
        if (stopped) return;
        setDelayed(true);
      }
      if (state === 'starting' && Date.now() - started > 90000) { setDelayed(true); return; }
      if (state === 'waiting' && !seconds(ticket)) { setState('expired'); return; }
      next = setTimeout(check, 4000);
    };
    void check();
    return () => { stopped = true; clearInterval(timer); clearTimeout(next); };
  }, [ticket, state, m.orgId, retry]);

  const issue = () => action.run(async () => {
    const issued = await api<Ticket>('/api/org/pc/pairing-codes', { method: 'POST', org: m.orgId });
    setMessage('');
    setDelayed(false);
    setLeft(seconds(issued));
    setState('waiting');
    setTicket(issued);
  });
  const copy = async (forSetup: boolean) => {
    if (!ticket || !seconds(ticket)) return;
    try {
      // 설치기는 이 서비스의 접두사가 붙은 코드만 자동 입력한다. 일반 복사는 숫자·문자 8자리만.
      await navigator.clipboard.writeText(forSetup ? 'O4O-PC:' + serviceKey() + ':' + ticket.code : ticket.code);
      setMessage(forSetup ? '설치용 코드를 복사했습니다. 다운로드한 파일을 실행하세요.' : '연결 코드가 복사되었습니다.');
    } catch {
      setMessage('자동 복사를 할 수 없습니다. 화면의 8자리를 직접 선택해 복사하거나 설치 화면에 입력하세요.');
    }
  };

  return (
    <Section title="매장 PC 연결">
      <p><strong>{serviceName()} · {m.name}</strong></p>
      {!ticket && <p className="lead">{guide}</p>}
      {state === 'online' ? (
        <div className="note note-ok" role="status">
          <p>PC 연결이 완료되었습니다. 저장해 두신 코드는 삭제하셔도 됩니다.</p>
          <button className="btn" onClick={() => { setTicket(null); setState('waiting'); }}>확인</button>
        </div>
      ) : state === 'starting' ? (
        <p role="status">코드 확인 완료 · PC 연결 프로그램이 처음 통신하기를 기다리고 있습니다.</p>
      ) : ticket && left > 0 && state === 'waiting' ? (
        <div className="review stack-sm">
          <div className="row-actions">
            <strong className="mono pc-code">{ticket.code}</strong>
            <button className="btn" onClick={() => void copy(false)}>코드 복사</button>
            <span className="small">{clock(left)} 남음 · 한 번만 사용</span>
          </div>
          <p><strong>연결 코드를 별도로 저장해 두세요.</strong> 자동 입력이 안 될 때만 사용하며 다른 사람과 공유하지 마세요.</p>
          <p>아래 버튼을 누르면 클립보드에 설치용 코드가 복사됩니다. 다른 내용을 복사하기 전에 이 PC에서 {file}을 실행하세요.</p>
          <div className="row-actions">
            <a className="btn btn-primary" href={'/' + file} download={file} onClick={() => void copy(true)}>Windows 설치 파일 다운로드</a>
            <button className="btn" disabled={action.busy} onClick={() => void issue()}>연결 코드 다시 받기</button>
          </div>
          <p className="small muted">새 코드를 받으면 이전 코드는 만료됩니다. 설치 화면에서 서비스와 코드를 확인하고 ‘설치 및 연결’을 누르세요. 설치 후 Windows에 로그인하면 자동으로 시작합니다.</p>
          <div role="status">{message}</div>
        </div>
      ) : (
        <>
          {ticket && <p role="status">연결 코드가 만료되었습니다. 새 코드를 받아 주세요.</p>}
          <p>업무용 Windows PC에서 연결 코드를 받은 뒤 설치 파일을 내려받으세요. 코드는 10분간 유효합니다.</p>
          <button className="btn btn-primary" disabled={action.busy} onClick={() => void issue()}>{ticket ? '연결 코드 다시 받기' : 'PC 연결 코드 받기'}</button>
        </>
      )}
      {delayed && <p role="status">연결 상태 확인이 지연되고 있습니다. <button className="btn" onClick={() => setRetry(retry + 1)}>연결 상태 다시 확인</button></p>}
      <ErrorNote error={action.error} />
    </Section>
  );
}
