import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '@/lib/api';

export function HomePage() {
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth, retry: false });

  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-2xl font-bold">O4O Retail</h1>
      <p className="mt-2 text-gray-600">일반 소매업 서비스 개발 환경</p>
      <section className="mt-6 rounded border p-4" aria-label="O4O API 상태">
        <h2 className="font-semibold">O4O API</h2>
        {health.isPending && <p>확인 중…</p>}
        {health.isError && <p className="text-red-600">연결 실패</p>}
        {health.data && (
          <p>
            {health.data.status} · {health.data.environment} · {health.data.version}
          </p>
        )}
      </section>
    </main>
  );
}
