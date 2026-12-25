import { useEffect, useState, type FormEvent } from 'react';
import { BrandLogo } from '../brand';
import { api, authClient } from '../api';
import { Badge, DataTable, ErrorNote, Field, ListWorkspace, Section, formatDate, listState, useAction, useLoad, usePage } from '../ui';

/** 로그인 전 화면이 메일 기능(비밀번호 찾기)을 보일지 */
export function useMailFeature() {
  const [mail, setMail] = useState(false);
  useEffect(() => {
    api<{ mail: boolean }>('/api/public/features').then((f) => setMail(f.mail), () => setMail(false));
  }, []);
  return mail;
}

/** 비밀번호 찾기: 가입된 주소인지와 관계없이 같은 안내를 보여 준다 */
export function ForgotPassword({ onBack }: { onBack: () => void }) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email'));
    setBusy(true);
    setError(null);
    const res = await authClient.requestPasswordReset({ email, redirectTo: `${window.location.origin}/reset-password` });
    setBusy(false);
    if (res.error) return setError(res.error.message ?? '처리하지 못했습니다. 잠시 후 다시 시도하세요.');
    setDone(true);
  };
  if (done)
    return (
      <div className="stack-sm">
        <div className="note note-info">
          <strong>가입된 이메일이라면 비밀번호 재설정 메일을 보냈습니다.</strong> 메일의 버튼을 1시간 안에 눌러 새 비밀번호를 정하세요. 메일이 안 보이면 스팸함도 확인하세요.
        </div>
        <button className="btn" onClick={onBack}>
          로그인으로 돌아가기
        </button>
      </div>
    );
  return (
    <form className="form" onSubmit={submit}>
      <p className="muted small">가입한 이메일을 입력하면 비밀번호를 다시 정하는 링크를 보내 드립니다.</p>
      <p className="muted small">여러 사람이 함께 쓰는 공용 체험 계정에는 재설정 메일을 보내지 않습니다. 공용 체험 계정의 로그인 정보는 체험 안내를 확인하세요.</p>
      <Field label="이메일" required>
        <input name="email" type="email" autoComplete="email" />
      </Field>
      {error && (
        <div className="note note-error" role="alert">
          <strong>{error}</strong>
        </div>
      )}
      <button className="btn btn-primary" disabled={busy}>
        재설정 메일 받기
      </button>
      <button type="button" className="btn btn-link" onClick={onBack}>
        로그인으로 돌아가기
      </button>
    </form>
  );
}

/** 메일 링크로 들어오는 새 비밀번호 화면 (/reset-password?token=…) */
export function ResetPasswordPage() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token');
  const [error, setError] = useState<string | null>(params.get('error') ? '링크가 만료되었거나 이미 쓴 링크입니다. 비밀번호 찾기를 다시 해 주세요.' : null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  // 두 칸이 다르면 확인 칸 바로 아래에 알린다
  const [mismatch, setMismatch] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const pw = String(f.get('password'));
    setMismatch(pw !== String(f.get('confirm')));
    if (pw !== String(f.get('confirm'))) return;
    if (!token) return setError('링크에 필요한 값이 없습니다. 메일의 버튼으로 다시 들어오세요.');
    setBusy(true);
    setError(null);
    const res = await authClient.resetPassword({ newPassword: pw, token });
    setBusy(false);
    if (res.error) return setError(res.error.message ?? '링크가 만료되었거나 이미 쓴 링크입니다.');
    setDone(true);
  };
  return (
    <div className="auth">
      <div className="auth-panel">
        <BrandLogo />
        <h1>새 비밀번호 정하기</h1>
        {done ? (
          <div className="stack-sm">
            <div className="note note-info">
              <strong>비밀번호를 바꿨습니다.</strong> 다른 기기의 로그인은 모두 끊겼습니다. 새 비밀번호로 로그인하세요.
            </div>
            <a className="btn btn-primary" href="/login">
              로그인
            </a>
          </div>
        ) : (
          <form className="form" onSubmit={submit}>
            <Field label="새 비밀번호" required hint="10자 이상">
              <input name="password" type="password" minLength={10} autoComplete="new-password" />
            </Field>
            <Field label="새 비밀번호 확인" required error={mismatch ? '두 비밀번호가 다릅니다.' : null}>
              <input name="confirm" type="password" minLength={10} autoComplete="new-password" />
            </Field>
            {error && (
              <div className="note note-error" role="alert">
                <strong>{error}</strong>
              </div>
            )}
            <button className="btn btn-primary" disabled={busy || !token}>
              비밀번호 바꾸기
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

interface MailSettings {
  mailEnabled: boolean;
  emailVerified: boolean;
  notifyEmail: boolean;
}

/** 내 계정: 이메일 인증 상태·인증 메일 다시 받기·업무 알림 메일 받기 */
export function MailSettingsSection({ email }: { email: string }) {
  const s = useLoad(() => api<MailSettings>('/api/me/mail-settings'), []);
  const action = useAction();
  const [resent, setResent] = useState(false);
  if (!s.data) return <ErrorNote error={s.error} loads={[s]} />;
  const d = s.data;
  return (
    <Section title="메일">
      <ErrorNote error={action.error ?? s.error} loads={[s]} />
      {!d.mailEnabled ? (
        <p className="muted">메일 발송이 아직 설정되지 않았습니다.</p>
      ) : (
        <div className="stack-sm">
          <p>
            이메일 인증 {d.emailVerified ? <Badge tone="ok">완료</Badge> : <Badge tone="warn">안 됨</Badge>}
            {!d.emailVerified && (
              <>
                {' '}
                <button
                  className="btn btn-sm"
                  disabled={action.busy || resent}
                  onClick={() =>
                    action.run(async () => {
                      const r = await authClient.sendVerificationEmail({ email, callbackURL: '/my' });
                      if (r.error) throw new Error(r.error.message ?? '보내지 못했습니다.');
                      setResent(true);
                    })
                  }
                >
                  {resent ? '인증 메일을 보냈습니다' : '인증 메일 다시 받기'}
                </button>
              </>
            )}
          </p>
          {!d.emailVerified && <p className="small muted">업무 알림 메일은 이메일 인증을 마친 계정에만 보냅니다.</p>}
          <label className="check">
            <input
              type="checkbox"
              checked={d.notifyEmail}
              disabled={action.busy}
              onChange={(e) =>
                action.run(async () => {
                  await api('/api/me/mail-settings', { method: 'POST', body: { notifyEmail: e.target.checked } });
                  await s.reload();
                })
              }
            />
            업무 알림을 메일로도 받기 (새 발주·출고·구성원 승인 요청·문의 답변 등)
          </label>
          <p className="small muted">
            다음 안내는 이 설정과 관계없이, 이메일 인증 전이어도 등록한 주소로 보냅니다: 약관·개인정보처리방침 개정, 자동결제 예정·실패, 이용료 변경과 동의 요청, 환불, 구독 종료,
            사업 참여 승인·거절·이용 제한, 경영자 변경, 이용계약 해지.
          </p>
        </div>
      )}
    </Section>
  );
}

interface MailLog {
  mailEnabled: boolean;
  counts: { pending: number; failed: number; sent24h: number };
  alimtalk?: { provider: string; enabled: boolean; templates: { kind: string; code: string }[] };
  items: { id: string; kind: string; toEmail: string; subject: string; status: string; attempts: number; lastError: string | null; createdAt: string }[];
}

const mailStatus: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'neutral' }> = {
  sent: { label: '보냄', tone: 'ok' },
  pending: { label: '대기', tone: 'warn' },
  failed: { label: '실패', tone: 'bad' },
  skipped: { label: '건너뜀', tone: 'neutral' },
};

/** 운영자: 최근 메일 발송 기록 */
export function AdminMail() {
  const log = useLoad(() => api<MailLog>('/api/admin/mail'), []);
  const d = log.data;
  const page = usePage(d?.items);
  return (
    <ListWorkspace
      title="메일 발송"
      aside={d ? (d.mailEnabled ? `24시간 ${d.counts.sent24h}통 · 대기 ${d.counts.pending} · 실패 ${d.counts.failed}` : '꺼짐') : undefined}
      {...listState(log)}
      isEmpty={!d?.items.length}
      emptyMessage="발송 기록이 없습니다."
      filters={
        d?.alimtalk && (
          <p className="muted small">
            카카오 알림톡: {d.alimtalk.enabled ? `켜짐(${d.alimtalk.provider})` : '준비만 됨(꺼짐)'} · 검수용 템플릿 초안 {d.alimtalk.templates.length}개. 발송 대행사 계약·템플릿 승인·휴대전화
            수집 동의가 끝나면 켭니다.
          </p>
        )
      }
      pagination={page.pagination}
    >
      <DataTable
        caption="메일 발송 기록"
        rows={page.rows}
        rowKey={(m) => m.id}
        columns={[
          { key: 'subject', header: '제목', cell: (m) => m.subject },
          { key: 'to', header: '받는 주소', className: 'mono small', cell: (m) => m.toEmail },
          {
            key: 'status',
            header: '상태',
            cell: (m) => (
              <>
                <Badge tone={mailStatus[m.status]?.tone ?? 'neutral'}>{mailStatus[m.status]?.label ?? m.status}</Badge>
                {m.attempts > 1 && <span className="small muted"> {m.attempts}회 시도</span>}
                {m.lastError && <div className="small muted">{m.lastError}</div>}
              </>
            ),
          },
          { key: 'at', header: '요청 시각', sort: (m) => m.createdAt, className: 'muted small', cell: (m) => formatDate(m.createdAt) },
        ]}
      />
    </ListWorkspace>
  );
}
