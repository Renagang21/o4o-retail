import { inquiryCategories, inquiryCategoryLabel, inquiryStatusLabel, userNoticeKindLabel, type InquiryCategory, type InquiryStatus, type UserNoticeKind } from '@o4o-retail/shared';
import { useEffect, useState } from 'react';
import { api, authClient, type MembershipView } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';
import { MailSettingsSection } from './MailPages';
import { MyPolicies } from './Policies';
import { LinkedAccounts } from './SocialLogin';

export interface Inquiry {
  id: string;
  category: InquiryCategory;
  title: string;
  body: string;
  status: InquiryStatus;
  answer: string | null;
  answeredAt: string | null;
  createdAt: string;
  orgId: string | null;
  orgName: string | null;
}

export const inquiryTone = (s: InquiryStatus) => (s === 'open' ? 'warn' : 'ok');

/**
 * 내 계정 · 문의함: 이용 문의·개선 요청·오류 신고·회원 탈퇴 요청을 운영자에게 남기고 답변을 본다.
 * 회원 탈퇴는 본인이 바로 하거나(확인 문구 입력) 문의로 요청한다. 경영자로 혼자 있는 사업체가 있으면 먼저 경영자를 넘기거나 계약을 해지해야 한다.
 */
export function AccountPage({
  memberships,
  user,
  onChanged,
}: {
  memberships: MembershipView[];
  user: { name: string; email: string };
  onChanged?: () => void | Promise<void>;
}) {
  const list = useLoad(() => api<Inquiry[]>('/api/inquiries'), []);
  const [category, setCategory] = useState<InquiryCategory>('question');
  const [orgId, setOrgId] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const action = useAction();
  const orgs = memberships.filter((m) => m.memberStatus !== 'revoked');

  return (
    <div className="page">
      <header className="page-head">
        <h1>내 계정 · 문의</h1>
      </header>
      <div className="stack">
        <MyNotices onRead={onChanged} />
        <Section title="내 계정">
          <p>
            {user.name} <span className="muted">· {user.email}</span>
          </p>
          <p className="muted small">
            사업체별 자료 내려받기: 취급상품(취급상품 화면), 확정 거래기록(거래장 화면), 발주 내역(발주 화면)에서 CSV 로 받을 수 있습니다.
          </p>
        </Section>
        <ProfileForms name={user.name} onChanged={onChanged} />
        <LinkedAccounts />
        <MailSettingsSection email={user.email} />
        <MyPolicies />
        <Section title="운영자에게 문의하기">
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await action.run(() =>
                api('/api/inquiries', { method: 'POST', body: { category, title, body, ...(orgId && category !== 'withdrawal' ? { orgId } : {}) } }),
              );
              if (ok) {
                setTitle('');
                setBody('');
                await list.reload();
              }
            }}
          >
            <div className="form-inline">
              <select value={category} onChange={(e) => setCategory(e.target.value as InquiryCategory)} aria-label="문의 종류">
                {inquiryCategories.map((c) => (
                  <option key={c} value={c}>
                    {inquiryCategoryLabel[c]}
                  </option>
                ))}
              </select>
              {category !== 'withdrawal' && orgs.length > 0 && (
                <select value={orgId} onChange={(e) => setOrgId(e.target.value)} aria-label="관련 사업체">
                  <option value="">관련 사업체(선택)</option>
                  {orgs.map((m) => (
                    <option key={m.orgId} value={m.orgId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {category === 'withdrawal' && (
              <div className="note note-info">
                회원 탈퇴는 아래 ‘회원 탈퇴’에서 바로 할 수 있습니다. 직접 하기 어려우면 여기에 남기면 운영자가 확인해 처리합니다. 경영자로 있는 사업체가
                있으면 먼저 구성원 화면에서 경영자를 넘기거나, ‘계약·해지’에서 이용계약 해지를 신청하세요.
              </div>
            )}
            <input placeholder="제목" value={title} onChange={(e) => setTitle(e.target.value)} minLength={2} maxLength={120} required aria-label="문의 제목" />
            <textarea placeholder="내용 (개인정보·비밀번호는 적지 마세요)" rows={4} value={body} onChange={(e) => setBody(e.target.value)} minLength={5} maxLength={5000} required aria-label="문의 내용" />
            <div>
              <button className="btn btn-primary" disabled={action.busy}>
                남기기
              </button>
            </div>
          </form>
          <ErrorNote error={action.error} />
        </Section>
        <Section title="내 문의">
          <ErrorNote error={list.error} loads={[list]} />
          {list.data?.length === 0 && <Empty>남긴 문의가 없습니다.</Empty>}
          <ul className="plain notice-list">
            {list.data?.map((q) => (
              <li key={q.id}>
                <div className="notice-head">
                  <Badge>{inquiryCategoryLabel[q.category]}</Badge>
                  <strong>{q.title}</strong>
                  <Badge tone={inquiryTone(q.status)}>{inquiryStatusLabel[q.status]}</Badge>
                  <span className="muted small">
                    {formatDate(q.createdAt)}
                    {q.orgName && ` · ${q.orgName}`}
                  </span>
                </div>
                <p className="pre">{q.body}</p>
                {q.answer && (
                  <div className="note note-info">
                    <strong>운영자 답변</strong> <span className="muted small">{q.answeredAt && formatDate(q.answeredAt)}</span>
                    <p className="pre">{q.answer}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Section>
        <WithdrawSection />
      </div>
    </div>
  );
}

/** 본인 회원 탈퇴: 로그인 정보·연락처를 지우고(익명화) 사업체 구성원 권한을 끊는다 */
function WithdrawSection() {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [reason, setReason] = useState('');
  const action = useAction();
  return (
    <Section title="회원 탈퇴">
      <div className="note small">
        <p>
          <strong>그만두는 방법은 세 가지이고 서로 다릅니다.</strong>
        </p>
        <ul>
          <li>
            <strong>회원 탈퇴(이 화면)</strong>: 내 로그인 계정만 없앱니다. 사업체와 사업체 자료는 남고 다른 구성원은 계속 씁니다.
          </li>
          <li>
            <strong>사업체 이용 종료(이용계약 해지)</strong>: 경영자가 사업체 ‘계약·해지’에서 신청합니다. 자료 반환 기간이 지나면 사업체가 종료되고 파일을 지웁니다.
          </li>
          <li>
            <strong>협업체 탈퇴</strong>: 매장이 한 협업체의 회원만 그만둡니다. 사업체 ‘협업체’ 화면에서 합니다. 매장 이용과 다른 협업체는 그대로입니다.
          </li>
        </ul>
      </div>
      {!open ? (
        <div>
          <button className="btn btn-sm" onClick={() => setOpen(true)}>
            탈퇴 절차 보기
          </button>
        </div>
      ) : (
        <form
          className="stack-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await action.run(() => api('/api/me/withdraw', { method: 'POST', body: { confirm, ...(reason.trim() ? { reason: reason.trim() } : {}) } }));
            if (ok) window.location.href = '/';
          }}
        >
          <div className="note note-warn">
            <p>탈퇴하면 바로 로그아웃되고 이 계정으로 다시 로그인할 수 없습니다. 이름·이메일은 지워지고, 사업체 구성원 권한과 외부 AI 연결도 모두 끊깁니다.</p>
            <p>
              사업체의 거래·발주·결제 기록과 약관 동의 기록은 법으로 정한 기간 동안 남습니다. 연락처는 분쟁 대응을 위해 따로 보관했다가 기간이 지나면 지웁니다
              (개인정보처리방침 참고).
            </p>
            <p>혼자 경영자로 있는 사업체가 있으면 탈퇴할 수 없습니다. 구성원 화면에서 경영자를 넘기거나 ‘계약·해지’에서 이용계약 해지를 먼저 하세요.</p>
          </div>
          <input placeholder="탈퇴 이유(선택)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} aria-label="탈퇴 이유" />
          <input placeholder="확인을 위해 ‘탈퇴’ 라고 입력" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="탈퇴 확인 문구" />
          <div className="form-inline">
            <button className="btn btn-danger" disabled={action.busy || confirm !== '탈퇴'}>
              회원 탈퇴
            </button>
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              닫기
            </button>
          </div>
          <ErrorNote error={action.error} />
        </form>
      )}
    </Section>
  );
}

interface UserNotice {
  id: string;
  kind: UserNoticeKind;
  message: string;
  orgId: string | null;
  readAt: string | null;
  createdAt: string;
}

/** 내 알림: 승인 대기·해제된 사람도 볼 수 있도록 사업체가 아니라 사람에게 오는 소식(구성원 승인·해제·역할 변경) */
function MyNotices({ onRead }: { onRead?: () => void | Promise<void> }) {
  const notices = useLoad(() => api<{ items: UserNotice[]; unread: number }>('/api/me/notices'), []);
  const items = notices.data?.items ?? [];
  // 화면에 보인 안 읽은 알림만 읽음 처리
  useEffect(() => {
    const ids = items.filter((n) => !n.readAt).map((n) => n.id);
    if (!ids.length) return;
    void api('/api/me/notices/read', { method: 'POST', body: { ids } }).then(() => onRead?.()).catch(() => undefined);
  }, [notices.data]);
  if (notices.error) return <ErrorNote error={notices.error} loads={[notices]} />;
  if (!items.length) return null;
  return (
    <Section title={`내 알림${notices.data?.unread ? ` (새 알림 ${notices.data.unread})` : ''}`}>
      <ul className="list">
        {items.map((n) => (
          <li key={n.id}>
            <Badge tone={n.readAt ? 'neutral' : 'warn'}>{userNoticeKindLabel[n.kind]}</Badge> {n.message}{' '}
            <small className="muted">{formatDate(n.createdAt)}</small>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const authMessage: Record<string, string> = {
  INVALID_PASSWORD: '현재 비밀번호가 맞지 않습니다.',
  CREDENTIAL_ACCOUNT_NOT_FOUND: '소셜 로그인으로만 가입한 계정은 비밀번호가 없습니다. 로그인 화면의 ‘비밀번호 찾기’로 새로 만들 수 있습니다.',
  PASSWORD_TOO_SHORT: '새 비밀번호는 10자 이상이어야 합니다.',
  PASSWORD_TOO_LONG: '새 비밀번호가 너무 깁니다.',
};
const authError = (e: { code?: string; message?: string } | null) =>
  e ? (e.code && authMessage[e.code]) || e.message || '처리하지 못했습니다. 잠시 후 다시 시도하세요.' : null;

/** 이름 바꾸기·비밀번호 바꾸기 (better-auth 기본 기능. 비밀번호를 바꾸면 다른 기기의 로그인은 끊는다) */
function ProfileForms({ name, onChanged }: { name: string; onChanged?: () => void | Promise<void> }) {
  const [newName, setNewName] = useState(name);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (f: () => Promise<{ error: { code?: string; message?: string } | null }>, done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await f();
      setMsg(r.error ? { ok: false, text: authError(r.error)! } : { ok: true, text: done });
      return !r.error;
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="이름 · 비밀번호">
      <form
        className="form-inline"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => authClient.updateUser({ name: newName.trim() }), '이름을 바꿨습니다.')) await onChanged?.();
        }}
      >
        <label>
          이름 <input value={newName} maxLength={50} required onChange={(e) => setNewName(e.target.value)} />
        </label>
        <button className="btn" disabled={busy || !newName.trim() || newName.trim() === name}>
          이름 저장
        </button>
      </form>
      <form
        className="form-inline"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await run(
            () => authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true }),
            '비밀번호를 바꿨습니다. 다른 기기의 로그인은 끊었습니다.',
          );
          if (ok) {
            setCurrent('');
            setNext('');
          }
        }}
      >
        <label>
          현재 비밀번호 <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <label>
          새 비밀번호 <input type="password" autoComplete="new-password" minLength={10} maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} />
        </label>
        <button className="btn" disabled={busy || !current || next.length < 10}>
          비밀번호 바꾸기
        </button>
      </form>
      {msg && (
        <div className={`note ${msg.ok ? 'note-info' : 'note-error'}`} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </div>
      )}
    </Section>
  );
}
