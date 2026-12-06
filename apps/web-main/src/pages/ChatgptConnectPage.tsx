import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { useSession } from '@o4o-retail/web-shared/session';
import { AuthCard, Notice } from '@o4o-retail/web-shared/ui';
import {
  CHATGPT_ERROR_MESSAGES,
  ROLE_LABEL,
  approveConsent,
  denyConsent,
  getConsent,
} from '@/lib/chatgpt';
import { leaveTo } from '@/lib/leave';

/** 서버가 아직 없으면(코드 없는 404) 준비 중으로 안내한다. */
function errorText(error: unknown): string {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  const { code, message } = authErrorOf(error, CHATGPT_ERROR_MESSAGES);
  if (status === 404 && !code) return CHATGPT_ERROR_MESSAGES.NOT_FOUND;
  return message;
}

const primary =
  'inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50';
const secondary =
  'inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-5 font-semibold text-gray-800 hover:border-brand-500 disabled:opacity-50';

function Consent({ request }: { request: string }) {
  const [replaceExisting, setReplaceExisting] = useState(false);
  const info = useQuery({
    queryKey: ['chatgpt', 'consent', request],
    queryFn: () => getConsent(request),
    retry: false,
  });
  const approve = useMutation({
    mutationFn: () => approveConsent(request, replaceExisting),
    onSuccess: (url) => leaveTo(url),
  });
  const deny = useMutation({
    mutationFn: () => denyConsent(request),
    onSuccess: (url) => leaveTo(url),
  });
  const busy = approve.isPending || deny.isPending || approve.isSuccess || deny.isSuccess;
  const failure = approve.error ?? deny.error;

  if (info.isPending) return <p className="text-sm text-gray-700">불러오는 중…</p>;
  if (info.isError) return <Notice tone="error">{errorText(info.error)}</Notice>;
  const { clientName, roles, existingConnections } = info.data;

  return (
    <div className="space-y-4 text-sm text-gray-700">
      <p>
        <strong className="text-gray-900">{clientName}</strong> 이(가) 내 K-Cosmetics 계정으로
        일하도록 허용할까요?
      </p>
      <div>
        <p className="font-medium text-gray-900">내 화장품 역할</p>
        {roles.length > 0 ? (
          <ul className="mt-1 list-disc pl-5">
            {roles.map((role) => (
              <li key={role}>{ROLE_LABEL[role] ?? role}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1">
            아직 화장품 역할이 없습니다. 연결은 되지만, 매장 가입 · 공급자 등록이 승인된 뒤에 일을
            할 수 있습니다.
          </p>
        )}
      </div>
      <p>
        ChatGPT 는 도구를 부를 때마다 그때의 내 역할 안에서만 일합니다. 역할이 바뀌면 할 수 있는
        일도 바로 바뀝니다. 연결은 내 계정에서 언제든 끊을 수 있습니다.
      </p>
      {existingConnections > 0 && (
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={replaceExisting}
            onChange={(e) => setReplaceExisting(e.target.checked)}
          />
          <span>이미 연결한 {existingConnections}건을 끊고 이 연결로 바꿉니다.</span>
        </label>
      )}
      {failure != null && <Notice tone="error">{errorText(failure)}</Notice>}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={primary} disabled={busy} onClick={() => approve.mutate()}>
          허용
        </button>
        <button type="button" className={secondary} disabled={busy} onClick={() => deny.mutate()}>
          거부
        </button>
      </div>
    </div>
  );
}

/** ChatGPT 연결 동의 — ChatGPT 화장품 플러그인이 로그인을 넘기면 열린다(`?request=`). */
export function ChatgptConnectPage() {
  const { user, isLoading } = useSession();
  const [params] = useSearchParams();
  const location = useLocation();
  const request = params.get('request')?.trim() ?? '';

  if (isLoading) {
    return (
      <AuthCard title="ChatGPT 연결">
        <p className="text-sm text-gray-700">불러오는 중…</p>
      </AuthCard>
    );
  }
  if (!user) {
    const back = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?returnTo=${back}`} replace />;
  }
  return (
    <AuthCard title="ChatGPT 연결">
      {request ? (
        <Consent request={request} />
      ) : (
        <Notice tone="error">
          연결 요청이 없습니다. ChatGPT 에서 K-Cosmetics 를 연결하면 이 화면이 열립니다.
        </Notice>
      )}
    </AuthCard>
  );
}
