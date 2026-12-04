import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { useSession } from '@o4o-retail/web-shared/session';
import { AuthCard, Notice, PrimaryButton, TextField, TextLink } from '@o4o-retail/web-shared/ui';
import {
  authErrorOf,
  getSignupTerms,
  resendVerificationEmail,
  signupWithEmail,
} from '@o4o-retail/web-shared/auth';
import {
  PASSWORD_POLICY_HINT,
  PASSWORD_POLICY_MESSAGES,
  checkPasswordPolicy,
  isLoginEmailShapeValid,
  normalizeLoginEmail,
} from '@o4o-retail/web-shared/password';

function CheckField({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex min-h-11 items-start gap-3 text-sm text-gray-800">
      <input
        type="checkbox"
        className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}

function SignupDone({ email, maskedEmail }: { email: string; maskedEmail: string | null }) {
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  return (
    <AuthCard title="확인 메일을 보냈습니다">
      <div className="space-y-4 text-sm text-gray-800">
        <p>
          <strong>{maskedEmail ?? email}</strong> 로 보낸 메일의 링크를 열면 가입이 끝납니다. 메일이
          보이지 않으면 스팸함도 확인해 주세요.
        </p>
        {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
        <button
          type="button"
          className="min-h-11 font-medium text-brand-700 underline"
          onClick={async () => {
            try {
              const res = await resendVerificationEmail(email);
              setNotice({ tone: 'success', text: res.message ?? '확인 메일을 다시 보냈습니다.' });
            } catch (err) {
              setNotice({ tone: 'error', text: authErrorOf(err).message });
            }
          }}
        >
          확인 메일 다시 받기
        </button>
        <p>
          확인을 마쳤다면 <TextLink to="/login">로그인</TextLink> 해 주세요.
        </p>
      </div>
    </AuthCard>
  );
}

export function SignupPage() {
  const { user, isLoading } = useSession();
  const terms = useQuery({
    queryKey: ['auth', 'signup-terms'],
    queryFn: getSignupTerms,
    retry: false,
  });
  const [email, setEmail] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreePrivacy, setAgreePrivacy] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string | null; message: string } | null>(null);
  const [done, setDone] = useState<{ email: string; maskedEmail: string | null } | null>(null);

  if (done) return <SignupDone email={done.email} maskedEmail={done.maskedEmail} />;
  if (!isLoading && user) return <Navigate to="/account" replace />;

  const normalized = normalizeLoginEmail(email);
  const emailError =
    touched && !isLoginEmailShapeValid(normalized) ? '올바른 이메일 주소를 입력해 주세요.' : null;
  const nicknameError =
    touched && (nickname.trim().length === 0 || nickname.trim().length > 50)
      ? '닉네임을 50자 이내로 입력해 주세요.'
      : null;
  const violations = checkPasswordPolicy(password);
  const passwordError =
    touched && violations.length > 0 ? PASSWORD_POLICY_MESSAGES[violations[0]] : null;
  const confirmError = touched && confirm !== password ? '비밀번호가 서로 다릅니다.' : null;
  const consentError =
    touched && !(agreeTerms && agreePrivacy) ? '필수 항목에 동의해 주세요.' : null;
  const valid =
    isLoginEmailShapeValid(normalized) &&
    nickname.trim().length > 0 &&
    nickname.trim().length <= 50 &&
    violations.length === 0 &&
    confirm === password &&
    agreeTerms &&
    agreePrivacy;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    setError(null);
    if (!valid || !terms.data) return;
    setBusy(true);
    try {
      const notice = await signupWithEmail({
        email: normalized,
        password,
        nickname: nickname.trim(),
        terms: terms.data,
        marketing,
      });
      setDone({ email: normalized, maskedEmail: notice.maskedEmail ?? null });
    } catch (err) {
      setError(authErrorOf(err));
    } finally {
      setBusy(false);
    }
  }

  const termsData = terms.data;

  return (
    <AuthCard
      title="회원가입"
      description="이메일로 K-Cosmetics 계정을 만듭니다. 매장 · 공급자 이용은 가입 뒤 각 화면에서 따로 신청합니다."
    >
      <Notice>
        K-Cosmetics 계정은 O4O(Neture) 공통 계정입니다. 이미 Neture 계정이 있으면 새로 가입하지 말고
        같은 이메일과 비밀번호로 <TextLink to="/login">로그인</TextLink> 해 주세요.
      </Notice>
      <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
        <TextField
          label="이메일(로그인 아이디)"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          value={email}
          error={emailError}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label="닉네임"
          autoComplete="nickname"
          required
          maxLength={50}
          value={nickname}
          error={nicknameError}
          onChange={(e) => setNickname(e.target.value)}
        />
        <TextField
          label="비밀번호"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          hint={PASSWORD_POLICY_HINT}
          error={passwordError}
          onChange={(e) => setPassword(e.target.value)}
        />
        <TextField
          label="비밀번호 확인"
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          error={confirmError}
          onChange={(e) => setConfirm(e.target.value)}
        />

        <fieldset className="space-y-1 rounded-lg border border-gray-200 p-4">
          <legend className="px-1 text-sm font-medium text-gray-800">약관 동의</legend>
          {terms.isPending && <p className="text-sm text-gray-600">약관을 불러오는 중…</p>}
          {terms.isError && <Notice tone="error">{authErrorOf(terms.error).message}</Notice>}
          {termsData && (
            <>
              <CheckField checked={agreeTerms} onChange={setAgreeTerms}>
                (필수){' '}
                <a
                  className="text-brand-700 underline"
                  href={termsData.termsHref}
                  target="_blank"
                  rel="noreferrer"
                >
                  {termsData.title}
                </a>
                에 동의합니다.
              </CheckField>
              <CheckField checked={agreePrivacy} onChange={setAgreePrivacy}>
                (필수){' '}
                <a
                  className="text-brand-700 underline"
                  href={termsData.privacyHref ?? 'https://neture.co.kr/privacy'}
                  target="_blank"
                  rel="noreferrer"
                >
                  {termsData.privacyPolicy?.title ?? '개인정보 처리방침'}
                </a>
                에 동의합니다.
              </CheckField>
              <CheckField checked={marketing} onChange={setMarketing}>
                (선택) 서비스 소식 · 혜택 안내를 받습니다.
              </CheckField>
            </>
          )}
          {consentError && <p className="text-sm text-red-700">{consentError}</p>}
        </fieldset>

        {error && (
          <Notice tone="error">
            <p>{error.message}</p>
            {(error.code === 'EMAIL_IN_USE' || error.code === 'EMAIL_PENDING_VERIFICATION') && (
              <p className="mt-2">
                <TextLink to="/login">로그인으로 가기</TextLink> ·{' '}
                <TextLink to="/forgot-password">비밀번호 찾기</TextLink>
              </p>
            )}
          </Notice>
        )}
        <PrimaryButton type="submit" busy={busy} disabled={!termsData}>
          가입하기
        </PrimaryButton>
      </form>
      <p className="mt-6 text-center text-sm">
        이미 계정이 있나요? <TextLink to="/login">로그인</TextLink>
      </p>
    </AuthCard>
  );
}
