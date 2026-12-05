import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useRefreshSession, useSession } from './session';
import { AuthCard, Notice, PrimaryButton, TextField } from './ui';
import {
  authErrorOf,
  getSignupTerms,
  loginWithEmail,
  resendVerificationEmail,
  type SignupTerms,
} from './auth';
import { normalizeLoginEmail } from './password';
import { safeReturnPath } from './returnPath';
import { ACCOUNT_CENTER } from './site';
import {
  SOCIAL_ERROR_MESSAGES,
  completeKakaoLogin,
  getGoogleConfig,
  getKakaoEnabled,
  loginWithGoogle,
  renderGoogleButton,
  signupWithGoogle,
  signupWithKakao,
  startKakaoLogin,
  takeKakaoCallback,
  type KakaoResult,
} from './social';

export interface LoginPageProps {
  description?: string;
  /** 돌아갈 경로가 없을 때 */
  defaultReturnPath?: string;
}

type Signup = { provider: 'google'; idToken: string } | { provider: 'kakao'; ticket: string };

const errorText = (error: unknown) => authErrorOf(error, SOCIAL_ERROR_MESSAGES);
const outlineButton =
  'flex min-h-11 w-full items-center justify-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:border-brand-500 disabled:opacity-50';

/** Google 버튼 — 서버에 Client ID 가 없으면 「준비 중」. */
function GoogleButton({ onCredential }: { onCredential: (idToken: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const callback = useRef(onCredential);
  callback.current = onCredential;
  const [state, setState] = useState<'loading' | 'ready' | 'disabled' | 'error'>('loading');

  useEffect(() => {
    let alive = true;
    void getGoogleConfig().then(async (cfg) => {
      if (!alive) return;
      if (!cfg.enabled || !cfg.clientId) {
        setState('disabled');
        return;
      }
      setState('ready');
      try {
        if (ref.current)
          await renderGoogleButton(ref.current, cfg.clientId, (t) => callback.current(t));
      } catch {
        if (alive) setState('error');
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div>
      {state === 'loading' && (
        <p className="text-center text-sm text-gray-600">Google 로그인을 준비하고 있습니다…</p>
      )}
      {state === 'disabled' && (
        <p className="text-center text-sm text-gray-600">Google 로그인은 준비 중입니다.</p>
      )}
      {state === 'error' && (
        <p className="text-center text-sm text-red-700">Google 로그인을 불러오지 못했습니다.</p>
      )}
      <div
        ref={ref}
        data-testid="google-button"
        className={state === 'ready' ? 'flex min-h-11 justify-center' : 'hidden'}
      />
    </div>
  );
}

/** 처음 오는 Google · 카카오 계정 — 계정 약관(Neture)에 동의하면 계정이 만들어진다. */
function SignupConsent({
  provider,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  provider: 'google' | 'kakao';
  busy: boolean;
  error: string | null;
  onSubmit: (terms: SignupTerms, marketing: boolean) => void;
  onCancel: () => void;
}) {
  const [terms, setTerms] = useState<SignupTerms | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreePrivacy, setAgreePrivacy] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoadError(false);
    getSignupTerms()
      .then((doc) => alive && setTerms(doc))
      .catch(() => alive && setLoadError(true));
    return () => {
      alive = false;
    };
  }, [attempt]);

  const ready = terms && agreeTerms && agreePrivacy;
  return (
    <form
      className="space-y-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (ready) onSubmit(terms, marketing);
      }}
    >
      <p className="text-sm text-gray-800">
        처음 오셨네요. {provider === 'google' ? 'Google' : '카카오'} 계정으로 O4O(Neture) 공통
        계정을 만듭니다. 약관에 동의하면 계정이 만들어지고, 화장품 매장 · 공급자 신청은 이어서 따로
        합니다.
      </p>
      {loadError && (
        <Notice tone="error">
          <p>약관을 불러오지 못했습니다.</p>
          <button
            type="button"
            className="mt-2 min-h-11 font-medium underline"
            onClick={() => setAttempt((n) => n + 1)}
          >
            다시 불러오기
          </button>
        </Notice>
      )}
      {!terms && !loadError && <p className="text-sm text-gray-600">약관을 불러오고 있습니다…</p>}
      <div className="space-y-2 text-sm text-gray-800">
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            className="h-5 w-5 accent-brand-600"
            disabled={!terms}
            checked={agreeTerms}
            onChange={(e) => setAgreeTerms(e.target.checked)}
          />
          <span>이용약관 동의 (필수)</span>
          {terms && (
            <a className="underline" href={terms.termsHref} target="_blank" rel="noreferrer">
              내용 보기
            </a>
          )}
        </label>
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            className="h-5 w-5 accent-brand-600"
            disabled={!terms}
            checked={agreePrivacy}
            onChange={(e) => setAgreePrivacy(e.target.checked)}
          />
          <span>개인정보 처리방침 동의 (필수)</span>
          <a
            className="underline"
            href={terms?.privacyHref ?? ACCOUNT_CENTER.privacy}
            target="_blank"
            rel="noreferrer"
          >
            내용 보기
          </a>
        </label>
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            className="h-5 w-5 accent-brand-600"
            checked={marketing}
            onChange={(e) => setMarketing(e.target.checked)}
          />
          <span>마케팅 정보 수신 동의 (선택)</span>
        </label>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <PrimaryButton type="submit" busy={busy} disabled={!ready}>
        동의하고 가입하기
      </PrimaryButton>
      <button type="button" className={outlineButton} disabled={busy} onClick={onCancel}>
        취소
      </button>
    </form>
  );
}

/**
 * 로그인 — Google · 카카오 · 이메일(o4o-약국 공통 로그인 구성과 같다).
 * 계정 만들기 · 아이디 찾기 · 비밀번호 찾기는 계정 센터(Neture)로 보낸다. 카카오는 이 화면(`/login`)으로 돌아온다.
 */
export function LoginPage({
  description = 'O4O(Neture) 공통 계정으로 로그인합니다.',
  defaultReturnPath = '/account',
}: LoginPageProps = {}) {
  const { user, isLoading } = useSession();
  const refreshSession = useRefreshSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnTo = safeReturnPath(params.get('returnTo'), defaultReturnPath);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string | null; message: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [signup, setSignup] = useState<Signup | null>(null);
  const [kakaoEnabled, setKakaoEnabled] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const kakaoTaken = useRef(false);

  async function finishSession() {
    await refreshSession();
    navigate(returnTo, { replace: true });
  }

  async function handleKakao(result: KakaoResult) {
    if (result.kind === 'session') return finishSession();
    if (result.kind === 'signup') {
      setSignup({ provider: 'kakao', ticket: result.ticket });
      return;
    }
    setNotice(
      result.mailSent
        ? '확인 메일을 보냈습니다. 이메일을 확인한 뒤 카카오로 다시 로그인해 주세요.'
        : '확인 메일을 보내지 못했습니다. 잠시 후 카카오로 다시 로그인해 주세요.',
    );
  }

  async function run(task: () => Promise<void>) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await task();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  // 카카오에서 돌아온 경우 — 주소의 결과를 한 번만 읽는다.
  useLayoutEffect(() => {
    if (kakaoTaken.current) return;
    kakaoTaken.current = true;
    const callback = takeKakaoCallback();
    if (!callback) return;
    if (callback.kind === 'cancelled') setNotice('카카오 인증을 취소했습니다.');
    else if (callback.kind === 'invalid')
      setError({
        code: null,
        message:
          '카카오 인증이 만료되었거나 이 화면에서 시작한 요청이 아닙니다. 다시 시작해 주세요.',
      });
    else void run(async () => handleKakao(await completeKakaoLogin(callback.token, callback.code)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let alive = true;
    void getKakaoEnabled().then((on) => alive && setKakaoEnabled(on));
    return () => {
      alive = false;
    };
  }, []);

  if (!isLoading && user && !busy && !signup) return <Navigate to={returnTo} replace />;

  if (signup) {
    return (
      <AuthCard title="계정 만들기" description={description}>
        <SignupConsent
          provider={signup.provider}
          busy={busy}
          error={error?.message ?? null}
          onCancel={() => {
            setSignup(null);
            setError(null);
          }}
          onSubmit={(terms, marketing) =>
            void run(async () => {
              if (signup.provider === 'google') {
                await signupWithGoogle(signup.idToken, terms, marketing);
                setSignup(null);
                await finishSession();
              } else {
                const result = await signupWithKakao(signup.ticket, terms, marketing);
                setSignup(null);
                await handleKakao(result);
              }
            })
          }
        />
      </AuthCard>
    );
  }

  function onGoogle(idToken: string) {
    void run(async () => {
      try {
        await loginWithGoogle(idToken);
      } catch (err) {
        if (errorText(err).code === 'GOOGLE_SIGNUP_REQUIRED') {
          setSignup({ provider: 'google', idToken });
          return;
        }
        throw err;
      }
      await finishSession();
    });
  }

  function onEmail(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      try {
        await loginWithEmail(normalizeLoginEmail(email), password);
      } finally {
        setPassword('');
      }
      await finishSession();
    });
  }

  return (
    <AuthCard title="로그인" description={description}>
      <div className="space-y-4">
        <GoogleButton onCredential={onGoogle} />
        {kakaoEnabled && (
          <button
            type="button"
            disabled={busy}
            className="flex min-h-11 w-full items-center justify-center rounded-lg bg-[#fee500] px-4 text-sm font-semibold text-[#191919] disabled:opacity-50"
            onClick={() => void run(() => startKakaoLogin(returnTo))}
          >
            카카오로 계속하기
          </button>
        )}
        <p className="text-center text-xs text-gray-600">
          처음이신가요? 같은 버튼으로 약관에 동의하면 계정이 만들어집니다.
        </p>
        {busy && (
          <p className="text-center text-sm text-gray-600" role="status">
            확인하고 있습니다…
          </p>
        )}
        {error && (
          <Notice tone="error">
            <p>{error.message}</p>
            {error.code === 'EMAIL_NOT_VERIFIED' && email && (
              <button
                type="button"
                className="mt-2 min-h-11 font-medium underline"
                onClick={() =>
                  void run(async () => {
                    const sent = await resendVerificationEmail(normalizeLoginEmail(email));
                    setNotice(
                      sent.message ?? '확인 메일을 다시 보냈습니다. 받은 편지함을 확인해 주세요.',
                    );
                  })
                }
              >
                확인 메일 다시 받기
              </button>
            )}
          </Notice>
        )}
        {notice && <Notice tone="success">{notice}</Notice>}

        <div className="flex items-center gap-3 text-xs text-gray-500" aria-hidden="true">
          <span className="h-px flex-1 bg-gray-200" />
          또는
          <span className="h-px flex-1 bg-gray-200" />
        </div>

        <details className="rounded-lg border border-gray-200 p-3">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-gray-800">
            이메일로 로그인
          </summary>
          <form className="mt-2 space-y-4" onSubmit={onEmail} noValidate>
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
            <PrimaryButton type="submit" busy={busy} disabled={!email || !password}>
              이메일로 로그인
            </PrimaryButton>
          </form>
        </details>
      </div>
      <nav
        aria-label="계정 센터"
        className="mt-6 flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm"
      >
        <a className="font-medium text-brand-700 underline" href={ACCOUNT_CENTER.signup}>
          계정 만들기
        </a>
        <a className="text-gray-700 underline" href={ACCOUNT_CENTER.findId}>
          아이디 찾기
        </a>
        <a className="text-gray-700 underline" href={ACCOUNT_CENTER.forgotPassword}>
          비밀번호 찾기
        </a>
      </nav>
      <p className="mt-3 text-center text-xs text-gray-500">
        계정 · 약관은{' '}
        <a className="underline" href={ACCOUNT_CENTER.home}>
          Neture
        </a>
        에서 통합 관리합니다.
      </p>
    </AuthCard>
  );
}
