import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice } from '@o4o-retail/web-shared/ui';
import { CHATGPT_ERROR_MESSAGES, listConnections, revokeConnection } from '@/lib/chatgpt';

const dateText = (iso: string) =>
  new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' });

/** 내 계정 — ChatGPT 화장품 플러그인 연결 목록 · 끊기. 서버가 아직 없으면 조용히 「연결 없음」. */
export function ChatgptConnections() {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ['chatgpt', 'connections'],
    queryFn: listConnections,
    retry: false,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeConnection(id),
    onSuccess: () => client.invalidateQueries({ queryKey: ['chatgpt', 'connections'] }),
  });
  const items = list.data ?? [];

  return (
    <section className="mt-6 space-y-2" aria-labelledby="chatgpt">
      <h2 id="chatgpt" className="font-semibold text-gray-900">
        ChatGPT 연결
      </h2>
      {list.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {!list.isPending && items.length === 0 && (
        <p className="text-sm text-gray-700">
          연결한 ChatGPT 가 없습니다.{' '}
          <a className="font-medium underline" href="/guide#chatgpt">
            ChatGPT 로 쓰는 방법
          </a>
        </p>
      )}
      {items.length > 0 && (
        <ul className="divide-y divide-gray-100 text-sm">
          {items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="text-gray-900">
                {c.clientName}{' '}
                <span className="text-xs text-gray-600">
                  · {dateText(c.createdAt)} 연결 · {dateText(c.expiresAt)}까지
                </span>
              </span>
              <button
                type="button"
                className="inline-flex min-h-11 items-center rounded-lg border border-red-300 bg-white px-3 text-sm font-medium text-red-700 disabled:opacity-50"
                disabled={revoke.isPending}
                aria-label={`${c.clientName} 연결 끊기`}
                onClick={() => {
                  if (window.confirm(`「${c.clientName}」 연결을 끊을까요?`)) revoke.mutate(c.id);
                }}
              >
                연결 끊기
              </button>
            </li>
          ))}
        </ul>
      )}
      {revoke.isError && (
        <Notice tone="error">{authErrorOf(revoke.error, CHATGPT_ERROR_MESSAGES).message}</Notice>
      )}
    </section>
  );
}
