import { useState, type FormEvent } from 'react';
import { authClient } from '../api';

export function AuthPage() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
        : await authClient.signUp.email({ email, password, name: String(f.get('name')) });
    setBusy(false);
    if (res.error) return setError(res.error.message ?? '처리하지 못했습니다.');
    // 외부 AI 연결 중이면 서버가 { redirect, url } 로 동의 화면을 돌려주고 auth 클라이언트가 이동시킨다.
    const redirecting = (res.data as { redirect?: boolean } | null)?.redirect;
    if (!redirecting && window.location.pathname === '/login') window.location.href = '/';
  };

  return (
    <div className="auth">
      <div className="auth-panel">
        <div className="brand brand-lg">
          O4O <span>Retail</span>
        </div>
        <p className="auth-sub">전문매장·공급자·협동조합을 위한 업무 공간</p>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'is-active' : ''} onClick={() => setMode('signin')}>
            로그인
          </button>
          <button role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'is-active' : ''} onClick={() => setMode('signup')}>
            회원가입
          </button>
        </div>
        <form className="form" onSubmit={submit}>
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
          {error && (
            <div className="note note-error" role="alert">
              <strong>{error}</strong>
            </div>
          )}
          <button className="btn btn-primary" disabled={busy}>
            {mode === 'signin' ? '로그인' : '가입하기'}
          </button>
        </form>
      </div>
    </div>
  );
}
