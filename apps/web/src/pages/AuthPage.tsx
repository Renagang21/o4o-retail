import { safeNext } from '../site';
import { MIN_SIGNUP_AGE, signupPolicyKinds, type PolicyKind } from '@o4o-retail/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api, authClient } from '../api';
import { ForgotPassword } from './MailPages';
import { SocialLoginButtons, socialErrorMessage, usePublicFeatures, useUrlError } from './SocialLogin';
import { BrandLogo } from '../brand';

interface PublishedPolicy {
  id: string;
  kind: PolicyKind;
  version: number;
  title: string;
}

/** 로그인·가입 뒤 갈 곳: 같은 사이트 안의 경로만 받는다 */
const nextPath = () => safeNext(new URLSearchParams(window.location.search).get('next'));

export function AuthPage({ initial = 'signin' }: { initial?: 'signin' | 'signup' }) {
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>(initial);
  const { mail: mailOn, social } = usePublicFeatures();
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
  const [emailOpen, setEmailOpen] = useState(false);
  const showEmail = emailOpen || social.length === 0;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email'));
    const password = String(f.get('password'));
    setBusy(true);
    setError(null);
    const res =
      mode === 'signin'
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: String(f.get('name')), callbackURL: '/?verified=1' });
    if (res.error) {
      setBusy(false);
      return setError(res.error.message ?? '처리하지 못했습니다.');
    }
    // 가입할 때 동의한 이용약관 판과 만 14세 이상 확인을 기록한다(실패하면 첫 동의 화면에서 다시 받는다)
    if (mode === 'signup') {
      await api('/api/me/policy-acceptances', { method: 'POST', body: { documentIds: consentDocs.map((p) => p.id), ageConfirmed: true } }).catch(() => undefined);
    }
    setBusy(false);
    // 외부 AI 연결 중이면 서버가 { redirect, url } 로 동의 화면을 돌려주고 auth 클라이언트가 이동시킨다.
    const redirecting = (res.data as { redirect?: boolean } | null)?.redirect;
    if (!redirecting && window.location.pathname !== '/') window.location.href = nextPath();
  };

  return (
    <div className="auth">
      <div className="auth-panel">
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
        {socialError && mode !== 'forgot' && (
          <div className="note note-error" role="alert">
            {socialError}
          </div>
        )}
        {mode === 'forgot' ? (
          <ForgotPassword onBack={() => setMode('signin')} />
        ) : (
        <>
        <SocialLoginButtons providers={social} mode={mode} next={nextPath()} />
        {social.length > 0 && (
          <button type="button" className="btn btn-email-toggle" aria-expanded={showEmail} aria-controls="email-auth" onClick={() => setEmailOpen((v) => !v)}>
            {mode === 'signin' ? '이메일로 로그인' : '이메일로 가입'} <span aria-hidden="true">{showEmail ? '▲' : '▼'}</span>
          </button>
        )}
        {showEmail && (
        <form className="form" id="email-auth" onSubmit={submit}>
          {mode === 'signup' && (
            <label>
              이름
              <input name="name" required maxLength={60} autoComplete="name" />
            </label>
          )}
          <label>
            이메일
            <input name="email" type="email" required autoComplete="email" />
          </label>
          <label>
            비밀번호
            <input
              name="password"
              type="password"
              required
              minLength={10}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            />
            {mode === 'signup' && <small>10자 이상</small>}
          </label>
          {mode === 'signup' && (
            <SignupConsents ageOk={ageOk} setAgeOk={setAgeOk} agreed={agreed} setAgreed={setAgreed} hasTerms={consentDocs.length > 0} />
          )}
          {error && (
            <div className="note note-error" role="alert">
              <strong>{error}</strong>
            </div>
          )}
          <button className="btn btn-primary" disabled={busy || (mode === 'signup' && !signupReady)}>
            {mode === 'signin' ? '로그인' : '가입하기'}
          </button>
          {mode === 'signin' && mailOn && (
            <button type="button" className="btn btn-link" onClick={() => setMode('forgot')}>
              비밀번호를 잊으셨나요?
            </button>
          )}
          {mode === 'signup' && mailOn && <small className="muted">가입하면 이메일 주소 확인 메일을 보내 드립니다.</small>}
        </form>
        )}
        </>
        )}
      </div>
    </div>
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
