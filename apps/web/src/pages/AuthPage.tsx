import { safeNext } from '../site';
import { policyKindLabel, type PolicyKind } from '@o4o-retail/shared';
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
  useEffect(() => {
    api<PublishedPolicy[]>('/api/public/policies').then(setPolicies, () => setPolicies([]));
  }, []);
  const [error, setError] = useState<string | null>(null);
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
    // 가입할 때 동의한 약관 판을 기록한다
    if (mode === 'signup' && policies.length) {
      await api('/api/me/policy-acceptances', { method: 'POST', body: { documentIds: policies.map((p) => p.id) } }).catch(() => undefined);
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
          {mode === 'signup' && !!policies.length && (
            <label className="check">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>
                {policies.map((p, i) => (
                  <span key={p.id}>
                    {i > 0 && ', '}
                    <a href={p.kind === 'terms' ? '/terms' : '/privacy'} target="_blank" rel="noopener">
                      {policyKindLabel[p.kind]}
                    </a>
                  </span>
                ))}
                에 동의합니다 (필수)
              </span>
            </label>
          )}
          {error && (
            <div className="note note-error" role="alert">
              <strong>{error}</strong>
            </div>
          )}
          <button className="btn btn-primary" disabled={busy || (mode === 'signup' && !!policies.length && !agreed)}>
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
