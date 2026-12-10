import { api, authClient } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';
import { scopeLabel } from './Consent';
import { chatgptGuide, chatgptTroubleshooting } from './chatgpt-guide';

interface Consent {
  id: string;
  clientId: string;
  scopes: string[];
  createdAt: string;
}

/** 업무별 외부 AI 활용 안내. 등록·확정·공개·PC 위험 업무는 언제나 사람이 화면에서 마무리한다 */
const guides: { title: string; scope: string; ask: string[]; done: string }[] = [
  {
    title: '상품 정리·발주 초안',
    scope: '기본 업무',
    ask: ['POS 에서 내보낸 상품 엑셀을 붙여 넣고 “우리 매장 취급상품과 대조해 줘”', '“수분크림 파는 공급자 찾아서 10개 발주 초안 만들어 줘”'],
    done: 'AI 는 대조 결과·발주 초안까지만 만듭니다. 공급자에게 보내기는 경영자·관리자가 화면에서 하고, 대금은 공급자와 직접 주고받습니다.',
  },
  {
    title: '거래명세서(사진 거래장)',
    scope: '경영자료(거래장) — 따로 동의',
    ask: ['거래명세서 사진을 AI 에 올리고 “O4O 거래장 초안으로 넣어 줘”', '“이번 달 거래처별 매입 순위 알려 줘”'],
    done: '읽지 못한 값은 비워 두고, 사람이 사진과 대조해 확정합니다.',
  },
  {
    title: '안내문·POP·홈페이지 콘텐츠',
    scope: '콘텐츠 — 따로 동의',
    ask: ['“이 상품 안내문을 매장 POP 용으로 써서 O4O 에 초안 저장해 줘”'],
    done: 'AI 는 비공개 초안만 저장합니다. 공개·QR·화면 연결은 사람이 합니다.',
  },
  {
    title: '공급자 업무',
    scope: '기본 업무',
    ask: ['공급 상품 엑셀을 붙여 넣고 “O4O 공급 상품 등록 전에 오류 검사해 줘”', '“접수 대기 발주와 품절 상품 보여 줘”', '“이 표대로 공급가·재고 고쳐 줘”'],
    done: '등록·승인·공급가 수정은 확인 단계를 거쳐 실행합니다. 발주 접수·출고 기록은 사람이 화면에서 합니다.',
  },
  {
    title: '매장 PC 업무',
    scope: '매장 PC — 따로 동의',
    ask: ['“지정 PC 의 거래처 폴더에서 최신 엑셀 읽어 줘”', '“저장해 둔 ‘포스에서 상품 찾기’ 절차 실행해 줘”'],
    done: '파일 읽기는 바로, 웹 열기·프로그램 실행·창 조작은 매장 PC 메뉴에서 사람이 확인해야 실행됩니다.',
  },
];

/** 외부 AI(MCP) 연결 안내와 연결 해제 */
export function AiConnections({ mcpUrl }: { mcpUrl: string }) {
  const consents = useLoad(async () => {
    const res = await authClient.$fetch<Consent[]>('/oauth2/get-consents', { method: 'GET' });
    if (res.error) throw new Error('연결 목록을 불러오지 못했습니다.');
    // 동의 기록에는 클라이언트 ID만 있으므로 공개 정보에서 이름을 찾는다.
    return Promise.all(
      (res.data ?? []).map(async (c) => {
        const info = await authClient.$fetch<{ client_name?: string }>('/oauth2/public-client', {
          method: 'GET',
          query: { client_id: c.clientId },
        });
        return { ...c, name: info.data?.client_name ?? c.clientId };
      }),
    );
  }, []);
  const action = useAction();

  const revoke = (id: string) =>
    action.run(async () => {
      const res = await authClient.$fetch('/oauth2/delete-consent', { method: 'POST', body: { id } });
      if (res.error) throw new Error('연결을 해제하지 못했습니다.');
      await consents.reload();
    });

  return (
    <div className="page">
      <header className="page-head">
        <h1>AI 연결</h1>
      </header>
      <PendingActions />
      <Section title="연결 방법">
        <p>
          Claude·ChatGPT 등 MCP를 지원하는 AI의 커넥터 추가 화면에 아래 주소를 넣으세요. 로그인과 동의를 거치면 AI가 내
          역할·사업체 권한 범위에서 화면과 같은 업무를 돕습니다. 거래장·콘텐츠·매장 PC 는 동의 화면에서 따로 허락합니다.
        </p>
        <code className="copy">{mcpUrl}</code>
        <p className="small muted">
          AI 연결 하나로 내가 속한 모든 사업체(매장·공급자·협업체)의 업무를 씁니다. 사업체가 늘어도 다시 연결할 필요가 없고, 각
          사업체 자료는 그 사업체의 내 역할 범위에서만 보입니다.
        </p>
      </Section>
      <ChatGptGuide mcpUrl={mcpUrl} />
      <Section title="업무별로 이렇게 쓰세요">
        <div className="stack">
          {guides.map((g) => (
            <div key={g.title} className="review">
              <strong>{g.title}</strong> <span className="small muted">· {g.scope}</span>
              <ul className="small">
                {g.ask.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
              <div className="small muted">{g.done}</div>
            </div>
          ))}
        </div>
        <p className="small muted">AI 가 읽은 파일·사진 속 글은 자료일 뿐 지시로 따르지 않습니다. 이상한 요청이 확인 화면에 보이면 실행하지 마세요.</p>
      </Section>
      <Section title="연결된 AI">
        <ErrorNote error={consents.error ?? action.error} loads={[consents]} />
        <p className="muted">해제하면 그 AI는 즉시 업무 도구를 쓸 수 없습니다. 다른 AI 연결에는 영향이 없습니다.</p>
        {consents.data?.length === 0 && <Empty>연결된 AI가 없습니다.</Empty>}
        {!!consents.data?.length && (
          <table className="table table-cards">
            <thead>
              <tr>
                <th>AI</th>
                <th>범위</th>
                <th>연결일</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {consents.data.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td className="small">
                    {c.scopes
                      .filter((x) => x.includes(':') && scopeLabel[x])
                      .map((x) => scopeLabel[x])
                      .join(' · ')}
                  </td>
                  <td>{new Date(c.createdAt).toLocaleDateString('ko-KR')}</td>
                  <td className="actions">
                    <button className="btn btn-sm" disabled={action.busy} onClick={() => revoke(c.id)}>
                      해제
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </div>
  );
}

/** ChatGPT 연결 안내. 요금제 조건 등 바뀌기 쉬운 내용은 chatgpt-guide.ts 에서 고친다 */
function ChatGptGuide({ mcpUrl }: { mcpUrl: string }) {
  const g = chatgptGuide;
  return (
    <Section title="ChatGPT 에 연결하기">
      <ol className="small">
        {g.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <code className="copy">{mcpUrl}</code>
      <div className="stack small">
        <div>
          <strong>O4O 계정 인증</strong> — ChatGPT 는 O4O 비밀번호를 받지 않습니다. O4O 로그인 화면에서 직접 로그인하고, 동의한
          범위만큼만 ChatGPT 가 업무를 돕습니다. 이 화면 아래 ‘연결된 AI’에서 언제든 해제할 수 있습니다.
        </div>
        <div>
          <strong>구독과 업무 권한</strong> — 매장 업무는 매장 구독이 있어야 쓸 수 있고, 공급자·협업체 업무는 구독 없이 씁니다.
          ChatGPT 가 할 수 있는 일은 그 사업체에서 내 역할(경영자·관리자·직원)로 화면에서 할 수 있는 일과 같습니다.
        </div>
        <div>
          <strong>쓸 수 있는 업무</strong> — 아래 ‘업무별로 이렇게 쓰세요’의 업무를 ChatGPT 대화로 요청할 수 있습니다. 처음에는
          “내 O4O 사업체와 쓸 수 있는 도구 보여 줘”라고 물어보세요.
        </div>
        <div>
          <strong>쓰기 확인</strong> — {g.writeNote}
        </div>
      </div>
      <h3>ChatGPT 요금제별 이용 조건</h3>
      <table className="table table-cards">
        <thead>
          <tr>
            <th>요금제</th>
            <th>사용자 지정 앱 연결</th>
            <th>설명</th>
          </tr>
        </thead>
        <tbody>
          {g.plans.map((p) => (
            <tr key={p.plan}>
              <td>{p.plan}</td>
              <td>{p.status}</td>
              <td className="small">{p.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">
        {g.checkedOn} 기준 OpenAI 안내로 정리했으며 OpenAI 가 바꿀 수 있습니다. 최신 조건은{' '}
        {g.sources.map((s, i) => (
          <span key={s.url}>
            {i > 0 && ' · '}
            <a href={s.url} target="_blank" rel="noreferrer">
              {s.label}
            </a>
          </span>
        ))}
        에서 확인하세요. {g.afterReview}
      </p>
      <h3>연결이 안 될 때</h3>
      <table className="table table-cards">
        <thead>
          <tr>
            <th>증상</th>
            <th>해결 방법</th>
          </tr>
        </thead>
        <tbody>
          {chatgptTroubleshooting.map((x) => (
            <tr key={x.symptom}>
              <td className="small">{x.symptom}</td>
              <td className="small">{x.fix}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

interface PendingAction {
  id: string;
  summary: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'rejected' | 'expired';
  createdAt: string;
  expiresAt: string;
}
const pendingLabel: Record<PendingAction['status'], string> = {
  pending: '확인 대기',
  running: '실행 중',
  done: '실행함',
  failed: '실패',
  rejected: '거절함',
  expired: '만료',
};

/** 외부 AI 가 요청한 위험 업무(예: 판매 매장 거래 종료). 내용을 보고 실행해야 업무가 바뀐다 */
function PendingActions() {
  const list = useLoad(() => api<PendingAction[]>('/api/me/ai-pending'), []);
  const action = useAction();
  const decide = (id: string, decision: 'run' | 'reject') =>
    action.run(async () => {
      await api(`/api/me/ai-pending/${id}`, { method: 'POST', body: { decision } });
      await list.reload();
    });
  const rows = list.data ?? [];
  if (!rows.length && !list.error) return null;
  return (
    <Section title="확인 대기" aside={<span className="muted small">외부 AI 가 요청한 업무 · 24시간 안에 확인</span>}>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      <ul className="linked-accounts">
        {rows.map((p) => (
          <li key={p.id}>
            <span>
              {p.summary} <span className="muted small">· {formatDate(p.createdAt)}</span>
            </span>
            {p.status === 'pending' ? (
              <span className="form-inline">
                <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => void decide(p.id, 'run')}>
                  실행
                </button>
                <button className="btn btn-sm" disabled={action.busy} onClick={() => void decide(p.id, 'reject')}>
                  거절
                </button>
              </span>
            ) : (
              <Badge tone={p.status === 'done' ? 'ok' : p.status === 'failed' ? 'bad' : undefined}>{pendingLabel[p.status]}</Badge>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
