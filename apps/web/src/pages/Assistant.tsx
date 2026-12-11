import type { AiProposal } from '@o4o-retail/shared';
import { useRef, useState } from 'react';
import { api, ApiFailure, type MembershipView } from '../api';
import { Badge, ErrorNote, Section, useAction, useLoad, confirmDialog } from '../ui';

interface Status {
  available: boolean;
  reason: string | null;
  voiceMode: 'browser' | 'google';
  tools: { name: string; write: boolean }[];
}
interface Turn {
  role: 'user' | 'assistant';
  text: string;
  proposals?: (AiProposal & { state?: 'done' | 'dismissed'; result?: string })[];
  toolsUsed?: string[];
}

const examples: Record<string, string[]> = {
  store: ['오늘 매장 운영 요약해 줘', '이번 달 거래처별 매입 순위 알려 줘', '확정 안 한 거래장 몇 건이야?', '지정 PC 연결 상태 확인해 줘'],
  supplier: ['오늘 공급자 업무 요약해 줘', '재고 5개 이하 공급 상품 알려 줘', '판매 매장 모집 신청 대기 몇 건이야?'],
  cooperative: ['오늘 업무 요약해 줘'],
};
const toolLabel: Record<string, string> = {
  get_work_summary: '운영 요약',
  search_products: '상품 찾기',
  list_listings: '취급상품',
  list_orders: '발주 목록',
  get_order: '발주 상세',
  list_trade_documents: '거래장 목록',
  get_trade_document: '거래장 상세',
  get_trade_stats: '매입 분석',
  list_supplier_offers: '공급 상품',
  search_supply_offers: '공급 상품 찾기',
  list_supplier_orders: '받은 발주',
  get_supplier_order: '받은 발주 상세',
  update_supplier_offers: '공급가·재고 수정',
  list_recruitments: '판매 매장 모집',
  get_work_guide: '업무 안내',
  get_pc_connection: 'PC 연결',
  get_pc_task: 'PC 업무',
  add_listing: '취급상품 등록',
  create_order_draft: '발주 초안',
  request_pc_task: 'PC 업무 요청',
  get_pc_run: 'PC 절차 실행 상태',
  run_pc_procedure: 'PC 절차 실행',
  get_org_profile: '사업체 정보',
  get_product_guide: '상품 안내',
  get_store_sales: '판매·재고 분석',
  list_consult_requests: '직원 호출',
  list_cooperative_notices: '협업체 공지',
  list_my_cooperatives: '가입한 협업체',
  list_coop_members: '협업체 회원 매장',
  list_coop_notices: '보낸 협업체 공지',
  list_coop_supply_proposals: '공급 조건 제안',
  get_coop_order_summary: '협업체 발주 집계',
  submit_improvement_request: '개선 요청 남기기',
};

type SpeechRecognitionLike = { lang: string; interimResults: boolean; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onend: () => void; onerror: () => void; start: () => void; stop: () => void };
const BrowserRecognition = (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ??
  (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

/** 업무 AI: 조회는 바로, 등록·주문 초안·PC 요청은 확인 카드로. 대화는 이 화면에만 있고 저장하지 않는다. */
export function Assistant({ m }: { m: MembershipView }) {
  const status = useLoad(() => api<Status>('/api/org/ai', { org: m.orgId }), [m.orgId]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [speak, setSpeak] = useState(false);
  const [listening, setListening] = useState(false);
  const action = useAction();
  const recorder = useRef<MediaRecorder | null>(null);

  const say = async (reply: string) => {
    if (!speak || !reply) return;
    if (status.data?.voiceMode === 'google') {
      const a = await api<{ audioBase64: string; mimeType: string }>('/api/org/ai/voice/speak', { method: 'POST', org: m.orgId, body: { text: reply.slice(0, 1000) } });
      void new Audio(`data:${a.mimeType};base64,${a.audioBase64}`).play();
    } else if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(reply);
      u.lang = 'ko-KR';
      window.speechSynthesis.speak(u);
    }
  };

  const send = (q: string) =>
    action.run(async () => {
      const question = q.trim();
      if (!question) return;
      const next: Turn[] = [...turns, { role: 'user', text: question }];
      setTurns(next);
      setText('');
      const r = await api<{ reply: string; proposals: AiProposal[]; toolsUsed: string[] }>('/api/org/ai/chat', {
        method: 'POST',
        org: m.orgId,
        body: { messages: next.slice(-8).map((t) => ({ role: t.role, text: t.text })) },
      });
      setTurns([...next, { role: 'assistant', text: r.reply, proposals: r.proposals, toolsUsed: r.toolsUsed }]);
      await say(r.reply);
    });

  const decide = (ti: number, pi: number, run: boolean) =>
    action.run(async () => {
      const p = turns[ti]!.proposals![pi]!;
      let result = '';
      if (run) {
        if (!(await confirmDialog(`다음 업무를 실행합니다.\n\n${p.summary}\n\n계속할까요?`))) return;
        const r = await api<{ result: { id?: string; status?: string } }>('/api/org/ai/actions', { method: 'POST', org: m.orgId, body: { requestId: p.requestId, tool: p.tool, args: p.args, confirmed: true } });
        result = r.result?.status ? `상태: ${r.result.status}` : '완료';
      }
      setTurns(turns.map((t, i) => (i !== ti ? t : { ...t, proposals: t.proposals!.map((x, k) => (k !== pi ? x : { ...x, state: run ? 'done' : 'dismissed', result })) })));
    });

  const listen = () => {
    if (status.data?.voiceMode === 'google') {
      if (listening) return recorder.current?.stop();
      void navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
        const rec = new MediaRecorder(stream);
        const chunks: Blob[] = [];
        rec.ondataavailable = (e) => chunks.push(e.data);
        rec.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          setListening(false);
          void action.run(async () => {
            const blob = new Blob(chunks, { type: rec.mimeType });
            const b64 = btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
            const r = await api<{ text: string }>('/api/org/ai/voice/transcribe', { method: 'POST', org: m.orgId, body: { audioBase64: b64, mimeType: rec.mimeType } });
            setText(r.text);
          });
        };
        recorder.current = rec;
        rec.start();
        setListening(true);
        setTimeout(() => rec.state === 'recording' && rec.stop(), 30_000);
      });
      return;
    }
    if (!BrowserRecognition) return;
    const rec = new BrowserRecognition();
    rec.lang = 'ko-KR';
    rec.interimResults = false;
    rec.onresult = (e) => setText(e.results[0]![0].transcript);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  };

  if (status.data && !status.data.available) {
    return (
      <Section title="업무 AI">
        <p className="lead">{status.data.reason}</p>
      </Section>
    );
  }
  const canVoice = status.data?.voiceMode === 'google' ? !!navigator.mediaDevices : !!BrowserRecognition;
  return (
    <Section title="업무 AI" aside={<span className="small muted">대화는 저장하지 않습니다</span>}>
      <p className="lead">상품·거래장·주문·공급 상품·PC 상태를 물어보세요. 등록·주문 초안·PC 업무는 확인 카드에서 실행을 눌러야 진행됩니다. 안내문·이미지 제작은 외부 AI(ChatGPT·Claude 연결)를 쓰세요.</p>
      <div className="chat">
        {!turns.length && (
          <div className="row-actions">
            {(examples[m.kind] ?? examples.store!).map((e) => (
              <button key={e} className="btn btn-sm" disabled={action.busy} onClick={() => void send(e)}>
                {e}
              </button>
            ))}
          </div>
        )}
        {turns.map((t, ti) => (
          <div key={ti} className={`chat-turn chat-${t.role}`}>
            <div className="chat-bubble">{t.text}</div>
            {(() => {
              const write = new Set(status.data?.tools.filter((x) => x.write).map((x) => x.name));
              const read = [...new Set(t.toolsUsed ?? [])].filter((n) => !write.has(n));
              return read.length ? <div className="small muted">확인한 자료: {read.map((n) => toolLabel[n] ?? n).join(', ')}</div> : null;
            })()}
            {t.proposals?.map((p, pi) => (
              <div key={p.requestId} className="review-target small">
                <strong>확인 필요 · {toolLabel[p.tool] ?? p.tool}</strong>
                <span>{p.summary}</span>
                {p.state ? (
                  <Badge tone={p.state === 'done' ? 'ok' : 'neutral'}>{p.state === 'done' ? `실행함 ${p.result ?? ''}` : '실행 안 함'}</Badge>
                ) : (
                  <div className="row-actions">
                    <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => void decide(ti, pi, true)}>
                      실행
                    </button>
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => void decide(ti, pi, false)}>
                      하지 않음
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
        {action.busy && <div className="small muted">확인하는 중…</div>}
      </div>
      <ErrorNote error={action.error ?? status.error} loads={[status]} />
      {action.error instanceof ApiFailure && action.error.code === 'AI_QUOTA' && <p className="small">이번 달 한도를 다 썼습니다.</p>}
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <input aria-label="예: 이번 달 반품 많은 거래처 알려 줘" value={text} maxLength={2000} placeholder="예: 이번 달 반품 많은 거래처 알려 줘" onChange={(e) => setText(e.target.value)} />
        {canVoice && (
          <button type="button" className={`btn ${listening ? 'btn-primary' : ''}`} onClick={listen} aria-label="음성으로 말하기">
            {listening ? '듣는 중…' : '🎤'}
          </button>
        )}
        <button className="btn btn-primary" disabled={action.busy || !text.trim()}>
          보내기
        </button>
      </form>
      <label className="check small">
        <input type="checkbox" checked={speak} onChange={(e) => setSpeak(e.target.checked)} /> 답을 소리로 읽어 주기
      </label>
    </Section>
  );
}
