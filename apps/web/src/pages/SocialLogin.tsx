import { useEffect, useState } from 'react';
import { api, authClient } from '../api';
import { Badge, ErrorNote, Section, formatDate, useAction, useLoad, confirmDialog } from '../ui';

export type SocialProvider = 'kakao' | 'google';
export const socialLabel: Record<SocialProvider, string> = { kakao: '카카오', google: 'Google' };
const accountLabel = (providerId: string) => (providerId === 'credential' ? '이메일·비밀번호' : (socialLabel[providerId as SocialProvider] ?? providerId));

/** 서버에서 켜진 기능(메일·소셜로그인). 소셜 버튼은 운영 설정이 있는 것만 보인다 */
/** 공개 체험 계정: 서버가 보호·Demo 지정·비밀번호 일치를 확인했을 때만 온다(demo.ts publicDemoLogin) */
export interface DemoLogin {
  email: string;
  password: string;
}

export function usePublicFeatures() {
  const [features, setFeatures] = useState<{ mail: boolean; social: SocialProvider[]; demoLogin?: DemoLogin; loaded: boolean }>({ mail: false, social: [], loaded: false });
  useEffect(() => {
    api<{ mail: boolean; social?: SocialProvider[]; demoLogin?: DemoLogin }>('/api/public/features').then(
      (f) => setFeatures({ mail: f.mail, social: f.social ?? [], demoLogin: f.demoLogin, loaded: true }),
      () => undefined,
    );
  }, []);
  return features;
}

/**
 * 소셜로그인·연결 실패 때 돌아오는 ?error= 값의 안내 문구.
 * 값은 Better Auth 콜백 오류 코드와 제공자 오류(access_denied 등)다.
 */
export function socialErrorMessage(code: string | null): string | null {
  if (!code) return null;
  switch (code) {
    case 'account_not_linked':
      return '이 이메일로 이미 가입한 회원이 있습니다. 보안을 위해 자동으로 합치지 않습니다. 기존 방법(이메일 등)으로 로그인한 뒤 ‘My Home → 내 정보 → 로그인 수단’에서 연결하세요.';
    case 'email_not_found':
      return '이메일 제공에 동의해야 가입할 수 있습니다. 다시 시도하면서 이메일 제공에 동의해 주세요.';
    case 'email_not_verified':
      return '소셜 계정의 이메일이 인증되지 않았습니다. 해당 서비스에서 이메일 인증을 마친 뒤 다시 시도하세요.';
    case 'access_denied':
    case 'user_cancelled':
    case 'consent_required':
      return '로그인을 취소했습니다.';
    case 'account_already_linked_to_different_user':
      return '이 소셜 계정은 이미 다른 회원에 연결되어 있습니다. 그 계정으로 로그인하거나 고객센터에 문의하세요.';
    case 'unable_to_link_account':
      return '계정을 연결하지 못했습니다. 다시 로그인한 뒤 시도하세요.';
    case 'state_mismatch':
    case 'state_not_found':
    case 'please_restart_the_process':
    case 'invalid_code':
    case 'no_code':
      return '로그인 요청이 만료되었습니다. 처음부터 다시 시도하세요.';
    default:
      return '소셜 로그인에 실패했습니다. 잠시 뒤 다시 시도하거나 이메일로 로그인하세요.';
  }
}

/** 주소의 ?error= 를 읽고, 새로고침해도 다시 뜨지 않게 주소에서 지운다 */
export function useUrlError() {
  const [code] = useState(() => new URLSearchParams(window.location.search).get('error'));
  useEffect(() => {
    if (!code) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('error');
    url.searchParams.delete('error_description');
    window.history.replaceState(null, '', url.pathname + url.search);
  }, [code]);
  return code;
}

function KakaoMark() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="#000" d="M12 3C6.48 3 2 6.48 2 10.78c0 2.78 1.86 5.22 4.66 6.6l-.95 3.48c-.08.3.26.54.52.37l4.15-2.74c.53.06 1.07.1 1.62.1 5.52 0 10-3.48 10-7.81S17.52 3 12 3z" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export function SocialButton({ provider, label, disabled, onClick }: { provider: SocialProvider; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`btn btn-social btn-${provider}`} disabled={disabled} onClick={onClick}>
      {provider === 'kakao' ? <KakaoMark /> : <GoogleMark />}
      <span>{label}</span>
    </button>
  );
}

/**
 * 로그인·가입 화면의 소셜 버튼.
 * 외부 AI 연결 중이면 auth 클라이언트(oauthProviderClient)가 서명된 요청 값을 붙여, 로그인 뒤 동의 화면으로 이어진다.
 */
export function SocialLoginButtons({ providers, mode, next, errorTo }: { providers: SocialProvider[]; mode: 'signin' | 'signup'; next: string; /** 실패하면 돌아갈 곳(팝업은 /login). 없으면 지금 화면 */ errorTo?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!providers.length) return null;
  const start = async (provider: SocialProvider) => {
    setBusy(true);
    setError(null);
    // 실패하면 지금 화면(외부 AI 연결 값 포함)으로 돌아와 다시 시도할 수 있게 한다
    const back = new URL(window.location.href);
    back.searchParams.delete('error');
    const res = await authClient.signIn.social({ provider, callbackURL: next, errorCallbackURL: errorTo ?? back.pathname + back.search });
    if (res.error) {
      setBusy(false);
      setError(res.error.message ?? '소셜 로그인을 시작하지 못했습니다.');
    }
  };
  return (
    <div className="social-login">
      {providers.map((p) => (
        <SocialButton
          key={p}
          provider={p}
          disabled={busy}
          label={p === 'kakao' ? (mode === 'signin' ? '카카오 로그인' : '카카오로 시작하기') : mode === 'signin' ? 'Google 계정으로 로그인' : 'Google 계정으로 시작하기'}
          onClick={() => void start(p)}
        />
      ))}
      {error && (
        <div className="note note-error" role="alert">
          {error}
        </div>
      )}
      <small className="muted">처음이면 회원으로 등록되고, 약관을 확인·동의한 뒤 이용할 수 있습니다. 사업 참여(매장·공급자 등)는 따로 신청합니다.</small>
    </div>
  );
}

interface LinkedAccount {
  id: string;
  providerId: string;
  createdAt: string;
}

/**
 * My Home → 내 정보 → 로그인 수단: 연결된 카카오·Google·이메일 로그인 보기, 연결·해제.
 * 연결·해제는 최근(10분 안)에 로그인한 경우만 된다(서버 REAUTH_REQUIRED). 마지막 로그인 수단은 서버가 해제를 거절한다.
 */
export function useLinkedAccounts() {
  return useLoad(async () => {
    const res = await authClient.listAccounts();
    if (res.error) throw new Error(res.error.message ?? '로그인 수단을 불러오지 못했습니다.');
    return res.data as unknown as LinkedAccount[];
  }, []);
}

export function LinkedAccounts({ list }: { list: ReturnType<typeof useLinkedAccounts> }) {
  const { social, mail } = usePublicFeatures();
  const action = useAction();
  const urlError = socialErrorMessage(useUrlError());
  const [reauth, setReauth] = useState(false);

  const guard = async (res: { error: { code?: string; message?: string } | null }) => {
    if (!res.error) return;
    if (res.error.code === 'REAUTH_REQUIRED' || res.error.code === 'SESSION_NOT_FRESH') {
      setReauth(true);
      throw new Error('보안을 위해 다시 로그인한 뒤 진행하세요.');
    }
    if (res.error.code === 'FAILED_TO_UNLINK_LAST_ACCOUNT') throw new Error('마지막 로그인 수단은 해제할 수 없습니다. 다른 로그인 수단을 먼저 연결하세요.');
    throw new Error(res.error.message ?? '처리하지 못했습니다.');
  };

  const link = (provider: SocialProvider) =>
    action.run(async () => {
      setReauth(false);
      await guard(await authClient.linkSocial({ provider, callbackURL: '/?org=account', errorCallbackURL: '/?org=account' }));
    });
  const unlink = (a: LinkedAccount) =>
    action.run(async () => {
      if (!(await confirmDialog(`${accountLabel(a.providerId)} 로그인 연결을 해제할까요? 해제하면 그 계정으로는 로그인할 수 없습니다.`))) return;
      setReauth(false);
      await guard(await authClient.unlinkAccount({ accountId: a.id } as never));
      await list.reload();
    });
  const relogin = async () => {
    await authClient.signOut();
    window.location.href = `/login?next=${encodeURIComponent('/?org=account')}`;
  };

  const accounts = list.data ?? [];
  const linked = new Set(accounts.map((a) => a.providerId));
  const hasPassword = linked.has('credential');
  const canUnlink = accounts.length > 1;

  return (
    <Section title="로그인 수단">
      <p className="muted small">하나의 회원 계정에 이메일·카카오·Google 로그인을 함께 연결할 수 있습니다. 연결·해제는 본인 확인을 위해 최근 10분 안에 로그인한 상태에서만 됩니다.</p>
      {urlError && (
        <div className="note note-error" role="alert">
          {urlError}
        </div>
      )}
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {reauth && (
        <button className="btn btn-sm" onClick={() => void relogin()}>
          다시 로그인하기
        </button>
      )}
      <ul className="linked-accounts">
        {accounts.map((a) => (
          <li key={a.id}>
            <span>
              <strong>{accountLabel(a.providerId)}</strong> <span className="muted small">연결 {formatDate(a.createdAt)}</span>
            </span>
            {a.providerId !== 'credential' &&
              (canUnlink ? (
                <button className="btn btn-sm" disabled={action.busy} onClick={() => void unlink(a)}>
                  연결 해제
                </button>
              ) : (
                <Badge>유일한 로그인 수단</Badge>
              ))}
          </li>
        ))}
      </ul>
      {social.some((p) => !linked.has(p)) && (
        <div className="social-login">
          {social
            .filter((p) => !linked.has(p))
            .map((p) => (
              <SocialButton key={p} provider={p} disabled={action.busy} label={`${socialLabel[p]} 계정 연결`} onClick={() => void link(p)} />
            ))}
        </div>
      )}
      {!hasPassword && mail && <p className="muted small">이메일·비밀번호 로그인을 더하려면 로그아웃 후 로그인 화면의 ‘비밀번호를 잊으셨나요?’로 비밀번호를 만드세요.</p>}
    </Section>
  );
}
