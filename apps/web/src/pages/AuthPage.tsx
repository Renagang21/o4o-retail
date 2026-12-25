import { safeNext, serviceName } from '../site';
import { MIN_SIGNUP_AGE, signupPolicyKinds, type PolicyKind } from '@o4o-retail/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api, authClient } from '../api';
import { ForgotPassword } from './MailPages';
import { SocialLoginButtons, socialErrorMessage, usePublicFeatures, useUrlError } from './SocialLogin';
import { BrandLogo } from '../brand';
import { Field } from '../ui';

interface PublishedPolicy {
  id: string;
  kind: PolicyKind;
  version: number;
  title: string;
}

/**
 * 외부 AI(ChatGPT·Claude 등) 연결 중 로그인인지: 인가 서버가 로그인 화면으로 보낼 때 OAuth 요청 값을 붙인다.
 * 이때는 이메일 로그인 칸을 처음부터 펼치고 영어 보조 표기를 둔다(심사자·해외 사용자가 막히지 않게, R1-11)
 */
export const isOAuthLogin = (search = window.location.search) => {
  const q = new URLSearchParams(search);
  return q.has('client_id') && (q.has('response_type') || q.has('sig'));
};

/**
 * 인증 메일 링크를 누른 뒤 갈 곳. 가입 화면에 가려던 곳(?next=, 예: 매장 사업 참여 신청)이 있으면 그리로, 없으면 My Home 으로 간다.
 * 외부 AI 연결 중 가입했으면 같은 연결 요청(인가 주소)으로 돌아가 동의 화면으로 이어진다
 * (서명 값은 로그인 화면용이라 빼고 원래 요청 값만 다시 보낸다)
 */
export const verifyCallback = (search = window.location.search) => {
  if (!isOAuthLogin(search)) return safeNext(new URLSearchParams(search).get('next'), '/my');
  const q = new URLSearchParams(search);
  q.delete('sig');
  q.delete('exp');
  return `/api/auth/oauth2/authorize?${q}`;
};

const SENT_KEY = 'retail.signup.sentTo';

/** AI 연결 로그인 화면은 연 뒤 10분이 지나면 서명이 만료된다(인가 서버가 invalid_signature 로 거절) */
const OAUTH_EXPIRED = 'oauth-expired';

/**
 * 로그인·가입 실패 안내. 인증 서버 본문({ message, code }), 요청 제한 본문({ error: { message } }),
 * AI 연결 로그인 만료({ error: 'invalid_signature' })를 한글 안내로 바꾼다
 */
export const authFailMessage = (e: { code?: string; message?: string; error?: unknown; status?: number }) => {
  if (e.error === 'invalid_signature') return OAUTH_EXPIRED;
  if (e.code === 'INVALID_EMAIL_OR_PASSWORD') return '이메일 또는 비밀번호가 맞지 않습니다. (Invalid email or password)';
  const inner = typeof e.error === 'object' && e.error ? (e.error as { message?: string }).message : undefined;
  if (e.status === 429) return inner ?? '요청이 많습니다. 잠시 후 다시 시도하세요. (Too many requests)';
  return e.message ?? inner ?? '처리하지 못했습니다. 잠시 후 다시 시도하세요.';
};

/** 로그인·가입 뒤 갈 곳: 같은 사이트 안의 경로만 받는다 */
const nextPath = () => safeNext(new URLSearchParams(window.location.search).get('next'));

/** 로그인·가입 화면(/login·/signup 직접 진입, 외부 AI 연결 로그인, 소셜 실패 복귀) */
export function AuthPage({ initial = 'signin' }: { initial?: 'signin' | 'signup' }) {
  return (
    <div className="auth">
      <div className="auth-panel">
        <AuthPanel initial={initial} />
      </div>
    </div>
  );
}

/**
 * 로그인·가입 본문. /login 화면과 공개 홈페이지의 로그인 팝업(LoginLink)이 함께 쓴다(o4o-management #45 8055624947).
 * popup 이면 로그인 뒤 지금 화면(next)을 다시 열고, 소셜 로그인 실패는 /login 화면에서 안내한다.
 * 외부 AI 연결 로그인(isOAuthLogin)은 팝업을 쓰지 않는다(인가 서버가 /login 으로 보낸다).
 */
export function AuthPanel({ initial = 'signin', popup = false, next: popupNext }: { initial?: 'signin' | 'signup'; popup?: boolean; next?: string }) {
  const next = popupNext ?? nextPath();
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>(initial);
  const { mail: mailOn, social, loaded, demoLogin } = usePublicFeatures();
  // 이메일 가입은 인증 메일을 보내야 끝나므로, 메일 발송이 꺼져 있으면 받지 않는다(소셜 가입은 그대로)
  const emailSignupOff = mode === 'signup' && loaded && !mailOn;
  /** 가입 신청 뒤 인증 메일을 보낸 주소(인증 링크를 눌러야 가입이 끝난다) */
  // 가입 뒤 인증 클라이언트가 로그인 상태를 다시 읽으며 화면이 새로 그려져도 안내가 남도록 탭 저장소에 둔다
  const [sentTo, setSentToState] = useState<string | null>(() => sessionStorage.getItem(SENT_KEY));
  const setSentTo = (v: string | null) => {
    if (v) sessionStorage.setItem(SENT_KEY, v);
    else sessionStorage.removeItem(SENT_KEY);
    setSentToState(v);
  };
  const [resent, setResent] = useState(false);
  const socialError = socialErrorMessage(useUrlError());
  const [policies, setPolicies] = useState<PublishedPolicy[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [ageOk, setAgeOk] = useState(false);
  useEffect(() => {
    api<PublishedPolicy[]>('/api/public/policies').then(setPolicies, () => setPolicies([]));
  }, []);
  const [error, setError] = useState<string | null>(null);
  // 동의를 받는 것은 이용약관뿐이다. 개인정보처리방침은 안내만 한다(동의 대상 아님)
  const consentDocs = policies.filter((p) => signupPolicyKinds.includes(p.kind));
  const signupReady = ageOk && (!consentDocs.length || agreed);
  const [busy, setBusy] = useState(false);
  // 소셜 로그인이 켜져 있으면 소셜 버튼을 먼저 크게 보이고, 이메일 로그인은 펼쳐서 쓰는 보조 수단으로 둔다
  const oauth = isOAuthLogin();
  const [emailOpen, setEmailOpen] = useState(oauth);
  const en = (ko: string, english: string) => (oauth ? `${ko} (${english})` : ko);
  const showEmail = emailOpen || social.length === 0;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await signInWith(String(f.get('email')), String(f.get('password')), String(f.get('name') ?? ''));
  };
  /** 이메일 로그인·가입(기존 signIn.email·signUp.email). 공용 체험 버튼도 같은 로그인 호출을 쓴다 */
  const signInWith = async (email: string, password: string, name = '', asMode: typeof mode = mode) => {
    setBusy(true);
    setError(null);
    const res =
      asMode === 'signin'
        ? await authClient.signIn.email({ email, password, callbackURL: verifyCallback() })
        : await authClient.signUp.email({ email, password, name, callbackURL: verifyCallback() });
    if (res.error) {
      setBusy(false);
      // 인증을 마치지 않은 계정의 로그인: 서버가 인증 메일을 다시 보낸다(링크는 가려던 곳으로 돌아온다)
      if (res.error.code === 'EMAIL_NOT_VERIFIED') return setError('이메일 인증을 아직 마치지 않았습니다. 인증 메일을 다시 보냈으니 메일의 링크를 눌러 가입을 마치세요.');
      return setError(authFailMessage(res.error));
    }
    // 이메일 가입은 인증 메일의 링크를 눌러야 끝난다. 약관 동의·만 14세 확인은 인증 뒤 첫 동의 화면에서 기록한다
    if (asMode === 'signup') {
      setBusy(false);
      setResent(false);
      return setSentTo(email);
    }
    sessionStorage.removeItem(SENT_KEY);
    setBusy(false);
    // 외부 AI 연결 중이면 서버가 { redirect, url } 로 동의 화면을 돌려주고 auth 클라이언트가 이동시킨다.
    const redirecting = (res.data as { redirect?: boolean } | null)?.redirect;
    if (popup) window.location.href = next;
    else if (!redirecting && window.location.pathname !== '/') window.location.href = next;
  };

  return (
    <>
        <BrandLogo />
        <p className="auth-sub">
          전문매장·공급자·협동조합을 위한 업무 공간 · <a href="/about">서비스 소개</a>
        </p>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'is-active' : ''} onClick={() => setMode('signin')}>
            로그인
          </button>
          <button role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'is-active' : ''} onClick={() => setMode('signup')}>
            회원가입
          </button>
        </div>
        {oauth && mode !== 'forgot' && (
          <div className="note note-info" role="note">
            <strong>AI 연결을 위해 로그인하세요.</strong> <span lang="en">Sign in with your {serviceName()} account to connect it to your AI assistant. After signing in you will see what the AI may access and can allow or deny it.</span>
          </div>
        )}
        {socialError && mode !== 'forgot' && (
          <div className="note note-error" role="alert">
            {socialError}
          </div>
        )}
        {mode === 'forgot' ? (
          <ForgotPassword onBack={() => setMode('signin')} />
        ) : sentTo ? (
          <div className="stack-sm">
            <div className="note note-ok" role="status">
              <strong>{en('인증 메일을 보냈습니다.', 'Check your email.')}</strong> {sentTo} 로 보낸 메일의 링크를 누르면 가입이 끝납니다. 인증 전에는 로그인할 수 없고, 7일 안에 인증하지 않으면 가입 신청은 지워집니다.
            </div>
            {resent && (
              <div className="note note-info" role="status">
                인증 메일을 다시 보냈습니다.
              </div>
            )}
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await authClient.sendVerificationEmail({ email: sentTo, callbackURL: verifyCallback() }).catch(() => undefined);
                setBusy(false);
                setResent(true);
              }}
            >
              인증 메일 다시 받기
            </button>
            <button
              type="button"
              className="btn btn-link"
              onClick={() => {
                setSentTo(null);
                setMode('signin');
              }}
            >
              로그인 화면으로
            </button>
          </div>
        ) : (
        <>
        {demoLogin && mode === 'signin' && !oauth && (
          <div className="stack-sm">
            <button type="button" className="btn" disabled={busy} onClick={() => void signInWith(demoLogin.email, demoLogin.password, '', 'signin')}>
              공용 체험 계정으로 둘러보기
            </button>
            <small className="muted">
              여러 사람이 함께 쓰는 체험 계정({demoLogin.email})입니다. 합성 자료만 있고 계정·결제·발송·PC 작업은 막혀 있습니다. 실제 이름·연락처·주문 정보는 적지 마세요.
            </small>
            {error && !showEmail && (
              <div className="note note-error" role="alert">
                {error}
              </div>
            )}
          </div>
        )}
        <SocialLoginButtons providers={social} mode={mode} next={next} errorTo={popup ? `/login?next=${encodeURIComponent(next)}` : undefined} />
        {social.length > 0 && (
          <button type="button" className="btn btn-email-toggle" aria-expanded={showEmail} aria-controls="email-auth" onClick={() => setEmailOpen((v) => !v)}>
            {mode === 'signin' ? en('이메일로 로그인', 'Sign in with email') : en('이메일로 가입', 'Sign up with email')} <span aria-hidden="true">{showEmail ? '▲' : '▼'}</span>
          </button>
        )}
        {showEmail && emailSignupOff && (
          <div className="note note-info" role="note">
            지금은 이메일 가입을 받지 않습니다. 위의 소셜 로그인으로 가입하거나 잠시 뒤 다시 시도하세요.
          </div>
        )}
        {showEmail && !emailSignupOff && (
        <form className="form" id="email-auth" onSubmit={submit}>
          {mode === 'signup' && (
            <Field label={en('이름', 'Name')} required>
              <input name="name" maxLength={60} autoComplete="name" />
            </Field>
          )}
          <Field label={en('이메일', 'Email')} required>
            <input name="email" type="email" autoComplete="email" />
          </Field>
          <Field label={en('비밀번호', 'Password')} required hint={mode === 'signup' ? en('10자 이상', 'at least 10 characters') : undefined}>
            <input name="password" type="password" minLength={10} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} />
          </Field>
          {mode === 'signup' && (
            <SignupConsents ageOk={ageOk} setAgeOk={setAgeOk} agreed={agreed} setAgreed={setAgreed} hasTerms={consentDocs.length > 0} />
          )}
          {error === OAUTH_EXPIRED ? (
            <div className="note note-error" role="alert">
              <strong>로그인 화면이 열린 지 10분이 지나 만료되었습니다.</strong> 아래 단추로 연결을 다시 시작한 뒤 바로 로그인하세요.{' '}
              <span lang="en">This sign-in page expired. Restart and sign in again.</span>{' '}
              <a className="btn btn-sm" href={verifyCallback()}>
                연결 다시 시작 (Restart)
              </a>
            </div>
          ) : (
            error && (
              <div className="note note-error" role="alert">
                <strong>{error}</strong>
              </div>
            )
          )}
          <button className="btn btn-primary" disabled={busy || (mode === 'signup' && !signupReady)}>
            {mode === 'signin' ? en('로그인', 'Sign in') : en('가입하기', 'Sign up')}
          </button>
          {mode === 'signin' && mailOn && (
            <button type="button" className="btn btn-link" onClick={() => setMode('forgot')}>
              비밀번호를 잊으셨나요?
            </button>
          )}
          {mode === 'signup' && <small className="muted">가입 신청 뒤 보내 드리는 인증 메일의 링크를 눌러야 가입이 끝납니다.</small>}
        </form>
        )}
        </>
        )}
    </>
  );
}

/**
 * 가입 동의 화면: 만 14세 이상 확인(필수), 이용약관 동의(필수), 개인정보 처리 안내(체크 없음).
 * 처리방침은 동의를 받는 문서가 아니므로 체크 상자를 두지 않는다(개인정보 처리방침 작성지침 2026.4.).
 */
export function SignupConsents(props: { ageOk: boolean; setAgeOk: (v: boolean) => void; agreed: boolean; setAgreed: (v: boolean) => void; hasTerms: boolean }) {
  return (
    <div className="stack-sm">
      <label className="check">
        <input type="checkbox" checked={props.ageOk} onChange={(e) => props.setAgeOk(e.target.checked)} />
        <span>[필수] 만 {MIN_SIGNUP_AGE}세 이상입니다. (만 {MIN_SIGNUP_AGE}세 미만은 가입할 수 없습니다)</span>
      </label>
      {props.hasTerms && (
        <label className="check">
          <input type="checkbox" checked={props.agreed} onChange={(e) => props.setAgreed(e.target.checked)} />
          <span>
            [필수]{' '}
            <a href="/terms" target="_blank" rel="noopener">
              이용약관
            </a>
            에 동의합니다.
          </span>
        </label>
      )}
      <p className="small muted">
        개인정보 처리 안내: 회원 관리와 서비스 제공을 위해 이름·이메일과 로그인 기록을 처리하며, 회원 탈퇴 때까지(법령상 보관 기록은 그 기간까지) 보관합니다. 자세한 내용은{' '}
        <a href="/privacy" target="_blank" rel="noopener">
          개인정보처리방침
        </a>
        에서 확인할 수 있습니다.
      </p>
    </div>
  );
}
