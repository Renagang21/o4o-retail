import { authClient } from '../api';
import { Empty, ErrorNote, Section, useAction, useLoad } from '../ui';

interface Consent {
  id: string;
  clientId: string;
  scopes: string[];
  createdAt: string;
}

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
      <Section title="연결 방법">
        <p>
          Claude·ChatGPT 등 MCP를 지원하는 AI의 커넥터 추가 화면에 아래 주소를 넣으세요. 로그인과 동의를 거치면 AI가 내
          권한 범위에서 상품 검색·취급상품·주문 초안 작성을 돕습니다.
        </p>
        <code className="copy">{mcpUrl}</code>
      </Section>
      <Section title="연결된 AI">
        <ErrorNote error={consents.error ?? action.error} />
        <p className="muted">해제하면 그 AI는 즉시 업무 도구를 쓸 수 없습니다. 다른 AI 연결에는 영향이 없습니다.</p>
        {consents.data?.length === 0 && <Empty>연결된 AI가 없습니다.</Empty>}
        {!!consents.data?.length && (
          <table className="table">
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
                  <td>{c.scopes.join(', ')}</td>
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
