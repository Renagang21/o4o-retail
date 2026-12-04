import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useRefreshSession, useSession } from '@/auth/session';
import { AuthCard, Notice, PrimaryButton, TextField, TextLink } from '@/components/ui';
import { authErrorOf, loginWithEmail, resendVerificationEmail } from '@/lib/auth';
import { normalizeLoginEmail } from '@/lib/password';

/** 로그인 뒤 돌아갈 경로 — 이 사이트 안의 경로(`/…`)만 받는다. */
export function safeReturnPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\'))
    return '/account';
  return raw;
}

export function LoginPage() {
  const { user, isLoading } = useSession();
  const refreshSession = useRefreshSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnTo = safeReturnPath(params.get('returnTo'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string | null; message: string } | null>(null);
  const [resent, setResent] = useState<string | null>(null);

  if (!isLoading && user && !busy) return <Navigate to={returnTo} replace />;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setResent(null);
    setBusy(true);
    try {
      await loginWithEmail(normalizeLoginEmail(email), password);
      await refreshSession();
      navigate(returnTo, { replace: true });
    } catch (err) {
      setError(authErrorOf(err));
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  async function onResend() {
    try {
      const notice = await resendVerificationEmail(normalizeLoginEmail(email));
      setResent(notice.message ?? '확인 메일을 다시 보냈습니다. 받은 편지함을 확인해 주세요.');
    } catch (err) {
      setError(authErrorOf(err));
    }
  }

  return (
    <AuthCard title="로그인" description="K-Cosmetics 계정(이메일)으로 로그인합니다.">
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <TextField
          label="이메일"
          type="email"
          autoComplete="username"
          inputMode="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label="비밀번호"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && (
          <Notice tone="error">
            <p>{error.message}</p>
            {error.code === 'EMAIL_NOT_VERIFIED' && (
              <button
                type="button"
                className="mt-2 min-h-11 font-medium underline"
                onClick={onResend}
              >
                확인 메일 다시 받기
              </button>
            )}
          </Notice>
        )}
        {resent && <Notice tone="success">{resent}</Notice>}
        <PrimaryButton type="submit" busy={busy} disabled={!email || !password}>
          로그인
        </PrimaryButton>
      </form>
      <div className="mt-6 flex flex-wrap justify-between gap-2 text-sm">
        <TextLink to="/forgot-password">비밀번호 찾기</TextLink>
        <span>
          처음이신가요? <TextLink to="/signup">회원가입</TextLink>
        </span>
      </div>
    </AuthCard>
  );
}
