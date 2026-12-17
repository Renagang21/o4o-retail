import { Fragment } from 'react';
import { api, authClient } from '../api';
import { ChatGptConnect, connectionOf, lastUseOf, useAiConnections, type AiConsent } from '../parts/ChatGptConnect';
import { Badge, DataTable, ErrorNote, ListWorkspace, Section, confirmDialog, formatDate, listState, useAction, useLoad } from '../ui';
import { serviceName } from '../site';
import { scopeLabel } from './Consent';
import { chatgptTroubleshooting } from './chatgpt-guide';

/**
 * 업무별 외부 AI 활용 안내. 등록·확정·공개·PC 위험 업무는 언제나 사람이 화면에서 마무리한다.
 * ChatGPT 연결에 실제로 들어 있는 도구로 할 수 있는 말만 적는다(docs/reference/CHATGPT-SUBMISSION-TOOLS.md).
 * 동의는 범위를 고르지 않고 전체 허용/거부이므로, '누가' 쓸 수 있는지는 사업체의 내 역할로 정해진다.
 */
const guides: { title: string; who: string; ask: string[]; done: string }[] = [
  {
    title: '상품 정리·발주 초안',
    who: '매장 · 대조는 경영자·관리자·직원, 상품 추가는 경영자·관리자',
    ask: ['POS 에서 내보낸 상품 엑셀을 붙여 넣고 “우리 매장 취급상품과 대조해 줘”', '“수분크림 파는 공급자 찾아서 10개 발주 초안 만들어 줘”'],
    done: 'AI 는 대조 결과·발주 초안까지만 만듭니다. 공급자에게 보내기는 경영자·관리자가 화면에서 하고, 대금은 공급자와 직접 주고받습니다.',
  },
  {
    title: '거래명세서(사진 거래장)',
    who: '매장 · 경영자·관리자',
    ask: ['거래명세서 사진을 AI 에 올리고 “거래장 초안으로 넣어 줘”', '“이번 달 거래처별 매입 순위 알려 줘”'],
    done: '읽지 못한 값은 비워 두고, 사람이 사진과 대조해 확정합니다.',
  },
  {
    title: '안내문·POP·홈페이지 콘텐츠',
    who: '매장 · 경영자·관리자',
    ask: ['“이 상품 안내문을 매장 POP 용으로 써서 초안으로 저장해 줘”'],
    done: 'AI 는 비공개 초안만 저장합니다. 공개·QR·화면 연결은 사람이 합니다.',
  },
  {
    title: '공급자 업무',
    who: '공급자 · 조회는 모든 구성원, 등록·수정은 경영자·관리자',
    ask: ['공급 상품 엑셀을 붙여 넣고 “공급 상품 등록 전에 오류 검사해 줘”', '“접수 대기 발주와 품절 상품 보여 줘”', '“이 표대로 공급가·재고 고쳐 줘”'],
    done: '등록·승인·공급가 수정은 확인 단계를 거쳐 실행합니다. 발주 접수·출고 기록은 사람이 화면에서 합니다.',
  },
  {
    title: '협업체 운영',
    who: '협업체 · 경영자·관리자(공급 제안 보기는 직원도)',
    ask: ['“우리 조합 참여 매장 목록 보여 줘”', '“검토 대기 중인 공급 제안 보여 줘”', '“이번 달 조합 조건 발주를 매장별로 합계 내 줘”'],
    done: 'AI 는 조회·집계까지입니다. 가입 승인·공지 보내기·공급 제안 승인은 사람이 화면에서 합니다.',
  },
  {
    title: '매장 PC 업무(Claude 등, ChatGPT 연결에는 없음)',
    who: '매장·공급자 · PC 를 연결한 경우',
    ask: ['“지정 PC 의 거래처 폴더에서 최신 엑셀 읽어 줘”', '“저장해 둔 ‘포스에서 상품 찾기’ 절차 실행해 줘”'],
    done: 'ChatGPT 에서는 PC 업무를 요청할 수 없습니다. Claude 등 다른 연결에서는 PC 에서 이미 실행해 둔 프로그램으로 일하며(AI 가 프로그램을 실행하지 않음), 웹 열기·창 조작은 매장 PC 메뉴에서 사람이 확인해야 실행됩니다.',
  },
];

/** 외부 AI(MCP) 연결 안내·연결 상태·연결 해제 */
export function AiConnections({ mcpUrl, email }: { mcpUrl: string; email: string }) {
  const conns = useAiConnections();
  const action = useAction();

  const revoke = (c: AiConsent) =>
    action.run(async () => {
      if (!(await confirmDialog(`${c.name} 연결을 해제합니다. 그 AI 는 즉시 ${serviceName()} 업무를 쓸 수 없고, 다시 쓰려면 다시 연결해야 합니다.`, { confirmLabel: '해제', danger: true }))) return;
      const res = await authClient.$fetch('/oauth2/delete-consent', { method: 'POST', body: { id: c.id } });
      if (res.error) throw new Error('연결을 해제하지 못했습니다.');
      await conns.reload();
    });
  const rows = conns.data?.consents ?? [];
  const status = conns.data?.status ?? null;

  return (
    <div className="page">
      {/* 제목(AI 연결)은 My Home 머리글이 보인다 */}
      <PendingActions />
      <ChatGptConnect variant="full" signedIn conns={conns} />
      <ListWorkspace
        title="연결된 AI"
        actions={
          <button className="btn btn-sm" disabled={conns.loading} onClick={() => void conns.reload()}>
            다시 확인
          </button>
        }
        {...listState(conns)}
        isEmpty={!rows.length}
        emptyMessage="연결된 AI 가 없습니다. 위 안내대로 ChatGPT 등에서 연결하면 여기에 보입니다."
      >
        <ErrorNote error={action.error} />
        <p className="muted small">
          연결 동의가 있다는 것과 실제 업무 호출이 잘 되는 것은 다릅니다. 이용 상태를 확인할 수 없을 때는 정상으로 표시하지 않습니다. 해제하면 그 AI 는 즉시 업무 도구를 쓸 수 없고, 다른 AI 연결에는 영향이
          없습니다.
        </p>
        <DataTable
          caption="연결된 AI"
          rows={rows}
          rowKey={(c) => c.id}
          columns={[
            {
              key: 'name',
              header: 'AI',
              cell: (c) => (
                <>
                  <strong>{c.name}</strong>
                  <div className="muted small">연결일 {new Date(c.createdAt).toLocaleDateString('ko-KR')}</div>
                </>
              ),
            },
            {
              key: 'scope',
              header: `연결한 ${serviceName()} 계정·허용 범위`,
              className: 'small',
              cell: (c) => (
                <>
                  <div>{email}</div>
                  {/* 동의는 범위를 고르지 않고 전체 허용/거부다. 자세한 범위는 펼쳐서 본다 */}
                  내 역할로 할 수 있는 업무 전체{c.scopes.includes('offline_access') ? ' · 로그인 유지' : ''}
                  <details>
                    <summary>자세히</summary>
                    {c.scopes
                      .filter((x) => x.includes(':') && scopeLabel[x])
                      .map((x) => scopeLabel[x])
                      .join(' · ')}
                  </details>
                </>
              ),
            },
            {
              key: 'status',
              header: '연결 상태(지금)',
              className: 'small',
              cell: (c) => {
                const c2 = connectionOf(status?.find((x) => x.consentId === c.id));
                return (
                  <>
                    <Badge tone={c2.tone}>{c2.label}</Badge>
                    {c2.note && <div className="muted">{c2.note}</div>}
                  </>
                );
              },
            },
            {
              key: 'lastUse',
              header: '마지막 이용 기록',
              className: 'small',
              cell: (c) => {
                const st = status?.find((x) => x.consentId === c.id);
                const u = lastUseOf(st);
                return (
                  <>
                    <Badge tone={u.tone}>{u.label}</Badge>
                    {st?.lastCallAt && <div className="muted">마지막 기록 {formatDate(st.lastCallAt)}</div>}
                    {st?.lastSuccessAt && st.lastCallOk === false && <div className="muted">마지막 성공 {formatDate(st.lastSuccessAt)}</div>}
                    {u.note && <div className="muted">{u.note}</div>}
                  </>
                );
              },
            },
          ]}
          menu={(c) => ({ name: c.name, actions: [{ label: '연결 해제', danger: true, onClick: () => revoke(c) }] })}
        />
        {!status && <p className="small muted">이용 상태를 불러오지 못했습니다. ‘다시 확인’을 누르거나 ChatGPT 에서 “오늘 할 일 알려 줘”라고 요청해 직접 확인하세요.</p>}
        {status && (
          <p className="small muted">
            ‘연결 상태’는 이 화면을 열 때 확인한 지금 상태입니다. ‘마지막 이용 기록’은 AI 가 업무를 요청했을 때 남는 마지막 결과로, 서버가 바쁠 때 일부가 빠지거나 최대 1분 늦게 보일 수 있습니다. 기록이 없으면 ‘이용
            미확인’이며 정상이라는 뜻이 아닙니다.
          </p>
        )}
      </ListWorkspace>
      <Section title="업무별로 이렇게 쓰세요">
        <div className="stack">
          {guides.map((g) => (
            <div key={g.title} className="review">
              <strong>{g.title}</strong> <span className="small muted">· {g.who}</span>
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
      <Section title="연결이 안 될 때">
        <dl className="kv small">
          {chatgptTroubleshooting.map((x) => (
            <Fragment key={x.symptom}>
              <dt>{x.symptom}</dt>
              <dd>{x.fix}</dd>
            </Fragment>
          ))}
        </dl>
        <details className="small">
          <summary>Claude 등 다른 AI 에 연결하기(MCP 주소)</summary>
          <p>MCP 를 지원하는 AI 의 커넥터 추가 화면에 아래 주소를 넣고, {serviceName()} 로그인·동의 화면에서 허용합니다. 연결 하나로 내가 속한 모든 사업체의 업무를 내 역할 범위에서 씁니다.</p>
          <code className="copy">{mcpUrl}</code>
        </details>
      </Section>
    </div>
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
    <ListWorkspace title="확인 대기" aside="외부 AI 가 요청한 업무 · 24시간 안에 확인" {...listState(list)} isEmpty={!rows.length}>
      <ErrorNote error={action.error} />
      <DataTable
        caption="외부 AI 확인 대기"
        rows={rows}
        rowKey={(p) => p.id}
        columns={[
          { key: 'summary', header: '요청 업무', cell: (p) => p.summary },
          { key: 'status', header: '상태', cell: (p) => <Badge tone={p.status === 'done' ? 'ok' : p.status === 'failed' ? 'bad' : p.status === 'pending' ? 'warn' : undefined}>{pendingLabel[p.status]}</Badge> },
          { key: 'createdAt', header: '요청일', className: 'muted', cell: (p) => formatDate(p.createdAt) },
        ]}
        menu={(p) => ({
          name: p.summary,
          inline: { label: '실행', hidden: p.status !== 'pending', onClick: () => decide(p.id, 'run') },
          actions: [{ label: '거절', hidden: p.status !== 'pending', onClick: () => decide(p.id, 'reject') }],
        })}
      />
    </ListWorkspace>
  );
}
