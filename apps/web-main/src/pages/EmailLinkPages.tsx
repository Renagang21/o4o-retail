/**
 * 메일 링크로 들어오는 화면 — 이메일 확인 · 비밀번호 찾기 · 새 비밀번호 설정.
 * 1회용 토큰은 `#token=` 으로 받고, 읽은 즉시 주소창에서 지운다(`useOneTimeToken`).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AuthCard, Notice, PrimaryButton, TextField, TextLink } from '@o4o-retail/web-shared/ui';
import {
  authErrorOf,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
} from '@o4o-retail/web-shared/auth';
import { useOneTimeToken } from '@o4o-retail/web-shared/oneTimeToken';
import {
  PASSWORD_POLICY_HINT,
  PASSWORD_POLICY_MESSAGES,
  checkPasswordPolicy,
  isLoginEmailShapeValid,
  normalizeLoginEmail,
} from '@o4o-retail/web-shared/password';

type Result = { tone: 'success' | 'error'; text: string } | null;

export function VerifyEmailPage() {
  const token = useOneTimeToken();
  const [result, setResult] = useState<Result>(null);
  const started = useRef(false);

  useEffect(() => {
    // StrictMode 의 두 번 실행에서도 토큰을 한 번만 보낸다(1회용).
    if (!token || started.current) return;
    started.current = true;
    verifyEmail(token)
      .then((res) =>
        setResult({ tone: 'success', text: res.message ?? '이메일 확인을 마쳤습니다.' }),
      )
      .catch((err) => setResult({ tone: 'error', text: authErrorOf(err).message }));
  }, [token]);

  return (
    <AuthCard title="이메일 확인">
      <div className="space-y-4 text-sm">
        {!token && (
          <Notice tone="error">
            확인 링크가 올바르지 않습니다. 메일의 링크를 다시 열어 주세요.
          </Notice>
        )}
        {token && !result && <p className="text-gray-700">확인하는 중…</p>}
        {result && <Notice tone={result.tone}>{result.text}</Notice>}
        {result?.tone === 'success' && (
          <p>
            이제 <TextLink to="/login">로그인</TextLink> 할 수 있습니다.
          </p>
        )}
        {result?.tone === 'error' && (
          <p>
            확인 메일은 <TextLink to="/login">로그인 화면</TextLink>에서 다시 받을 수 있습니다.
          </p>
        )}
      </div>
    </AuthCard>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const normalized = normalizeLoginEmail(email);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!isLoginEmailShapeValid(normalized)) {
      setResult({ tone: 'error', text: '올바른 이메일 주소를 입력해 주세요.' });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const res = await requestPasswordReset(normalized);
      setResult({
        tone: 'success',
        text:
          res.message ??
          '가입된 이메일이면 비밀번호 재설정 메일을 보냈습니다. 받은 편지함을 확인해 주세요.',
      });
    } catch (err) {
      setResult({ tone: 'error', text: authErrorOf(err).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="비밀번호 찾기" description="가입한 이메일로 비밀번호 재설정 링크를 보냅니다.">
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <TextField
          label="이메일"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {result && <Notice tone={result.tone}>{result.text}</Notice>}
        <PrimaryButton type="submit" busy={busy} disabled={!email}>
          재설정 메일 받기
        </PrimaryButton>
      </form>
      <p className="mt-6 text-center text-sm">
        <TextLink to="/login">로그인으로 돌아가기</TextLink>
      </p>
    </AuthCard>
  );
}

export function ResetPasswordPage() {
  const token = useOneTimeToken();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const violations = checkPasswordPolicy(password);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (!token || violations.length > 0 || password !== confirm) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await resetPassword(token, password);
      setResult({
        tone: 'success',
        text: res.message ?? '비밀번호를 바꿨습니다. 새 비밀번호로 로그인해 주세요.',
      });
    } catch (err) {
      setResult({ tone: 'error', text: authErrorOf(err).message });
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AuthCard title="새 비밀번호 설정">
        <Notice tone="error">재설정 링크가 올바르지 않습니다.</Notice>
        <p className="mt-4 text-sm">
          <TextLink to="/forgot-password">재설정 메일 다시 받기</TextLink>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="새 비밀번호 설정">
      {result?.tone === 'success' ? (
        <div className="space-y-4 text-sm">
          <Notice tone="success">{result.text}</Notice>
          <p>
            <TextLink to="/login">로그인</TextLink>
          </p>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={onSubmit} noValidate>
          <TextField
            label="새 비밀번호"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            hint={PASSWORD_POLICY_HINT}
            error={
              touched && violations.length > 0 ? PASSWORD_POLICY_MESSAGES[violations[0]] : null
            }
            onChange={(e) => setPassword(e.target.value)}
          />
          <TextField
            label="새 비밀번호 확인"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            error={touched && confirm !== password ? '비밀번호가 서로 다릅니다.' : null}
            onChange={(e) => setConfirm(e.target.value)}
          />
          {result && <Notice tone={result.tone}>{result.text}</Notice>}
          {result?.tone === 'error' && (
            <p className="text-sm">
              <TextLink to="/forgot-password">재설정 메일 다시 받기</TextLink>
            </p>
          )}
          <PrimaryButton type="submit" busy={busy}>
            비밀번호 바꾸기
          </PrimaryButton>
        </form>
      )}
    </AuthCard>
  );
}
