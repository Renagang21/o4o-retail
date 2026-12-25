import { KakaoConnect } from '../parts/KakaoConnect';
import { inquiryCategories, inquiryCategoryLabel, inquiryStatusLabel, userNoticeKindLabel, type InquiryCategory, type InquiryStatus, type UserNoticeKind } from '@o4o-retail/shared';
import { useEffect, useState } from 'react';
import { api, authClient, type MembershipView } from '../api';
import { Badge, DataTable, Empty, ErrorNote, ListWorkspace, Section, formatDate, listState, useAction, useListQuery, useLoad, usePage } from '../ui';
import { MailSettingsSection } from './MailPages';
import { MyPolicies } from './Policies';
import { LinkedAccounts, useLinkedAccounts } from './SocialLogin';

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

/** 내 정보: 이름·이메일, 이름 바꾸기, 등록 이메일로 비밀번호 정하기, 연결된 로그인(Google·카카오) */
export function AccountInfo({ user, demo, onChanged }: { user: { name: string; email: string }; demo?: boolean; onChanged?: () => void | Promise<void> }) {
  const accounts = useLinkedAccounts();
  // 소셜 로그인으로만 가입한 회원도 같은 링크로 비밀번호를 새로 만든다(소셜 연결은 그대로)
  const hasPassword = !!accounts.data?.some((a) => a.providerId === 'credential');
  return (
    <div className="stack">
      <Section title="내 계정">
        <p>
          {user.name} <span className="muted">· {user.email}</span>
        </p>
        <p className="muted small">
          사업체별 자료 내려받기: 취급상품(취급상품 화면), 확정 거래기록(거래장 화면), 발주 내역(발주 화면)에서 CSV 로 받을 수 있습니다.
        </p>
      </Section>
      <ProfileForms name={user.name} email={user.email} hasPassword={hasPassword} demo={!!demo} onChanged={onChanged} />
      <LinkedAccounts list={accounts} />
    </div>
  );
}

/** 계정 설정: 메일 수신, 동의한 약관, 회원 탈퇴 */
export function AccountSettings({ email }: { email: string }) {
  return (
    <div className="stack">
      <MailSettingsSection email={email} />
      <KakaoSection />
      <MyPolicies />
      <WithdrawSection />
    </div>
  );
}

/** 카카오톡 알림(나에게 보내기). 카카오 연동이 켜져 있을 때만 보인다. 처음 시작하기의 링크(#kakao)가 이 칸으로 온다 */
function KakaoSection() {
  useEffect(() => {
    if (window.location.hash === '#kakao') document.getElementById('kakao')?.scrollIntoView();
  }, []);
  return (
    <section id="kakao">
      <KakaoConnect base="/api/me/kakao-alerts" intro="새 알림이 생기면 건수만 카카오톡 ‘나와의 채팅’으로 알려 드립니다. 내용은 이 화면에서 확인합니다. 카카오 로그인과는 별개입니다." />
    </section>
  );
}

/**
 * 문의·개선 요청: 이용 문의·개선 요청·오류 신고·회원 탈퇴 요청을 운영자에게 남기고 답변을 본다.
 * 회원 탈퇴는 본인이 바로 하거나(계정 설정) 문의로 요청한다.
 */
export function InquiriesSection({ memberships }: { memberships: MembershipView[] }) {
  const list = useLoad(() => api<Inquiry[]>('/api/inquiries'), []);
  const [category, setCategory] = useState<InquiryCategory>('question');
  const [orgId, setOrgId] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const action = useAction();
  const orgs = memberships.filter((m) => m.memberStatus !== 'revoked');

  return (
    <div className="stack">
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
              회원 탈퇴는 My Home ‘계정 설정’의 ‘회원 탈퇴’에서 바로 할 수 있습니다. 직접 하기 어려우면 여기에 남기면 운영자가 확인해 처리합니다. 경영자로 있는 사업체가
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
      <InquiryList list={list} />
    </div>
  );
}

/** 운영자 문의 내역: 표준 목록. 상태로 거르고(주소에 남음), 행 아래에 문의 내용과 운영자 답변을 펼쳐 보인다 */
function InquiryList({ list }: { list: ReturnType<typeof useLoad<Inquiry[]>> }) {
  const [filter, setFilter] = useListQuery('inquiries', { status: '' });
  const rows = (list.data ?? []).filter((q) => !filter.status || q.status === filter.status);
  const page = usePage(rows, filter);
  return (
    <ListWorkspace
      title="운영자 문의 내역"
      level={2}
      {...listState(list)}
      isEmpty={!rows.length}
      filterActive={!!filter.status}
      emptyMessage="남긴 문의가 없습니다."
      noResultsMessage="이 상태의 문의가 없습니다."
      filters={
        <div className="form-inline">
        <select value={filter.status} onChange={(e) => setFilter({ status: e.target.value })} aria-label="문의 상태">
          <option value="">모든 상태</option>
          {(Object.keys(inquiryStatusLabel) as InquiryStatus[]).map((s) => (
            <option key={s} value={s}>
              {inquiryStatusLabel[s]}
            </option>
          ))}
        </select>
        </div>
      }
      pagination={page.pagination}
    >
      <DataTable
        caption="운영자 문의 내역"
        rows={page.rows}
        rowKey={(q) => q.id}
        columns={[
          { key: 'title', header: '제목', cell: (q) => <strong>{q.title}</strong> },
          { key: 'category', header: '종류', cell: (q) => <Badge>{inquiryCategoryLabel[q.category]}</Badge> },
          { key: 'org', header: '사업체', className: 'small muted', cell: (q) => q.orgName ?? '—' },
          { key: 'status', header: '상태', cell: (q) => <Badge tone={inquiryTone(q.status)}>{inquiryStatusLabel[q.status]}</Badge> },
          { key: 'createdAt', header: '남긴 날', className: 'small muted', sort: (q) => q.createdAt, cell: (q) => formatDate(q.createdAt) },
        ]}
        expand={(q) => (
          <div className="stack-sm">
            <p className="pre">{q.body}</p>
            {q.answer && (
              <div className="note note-info">
                <strong>운영자 답변</strong> <span className="muted small">{q.answeredAt && formatDate(q.answeredAt)}</span>
                <p className="pre">{q.answer}</p>
              </div>
            )}
          </div>
        )}
      />
    </ListWorkspace>
  );
}

/** 본인 회원 탈퇴: 로그인 정보·연락처를 지우고(익명화) 사업체 구성원 권한을 끊는다 */
function WithdrawSection() {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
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
            const ok = await action.run(() => api('/api/me/withdraw', { method: 'POST', body: { confirm } }));
            if (ok) window.location.href = '/';
          }}
        >
          <div className="note note-warn">
            <p>탈퇴하면 바로 로그아웃되고 이 계정으로 다시 로그인할 수 없습니다. 이름·이메일은 지워지고, 사업체 구성원 권한과 외부 AI 연결도 모두 끊깁니다.</p>
            <p>
              이름·이메일은 따로 보관하지 않고 바로 지웁니다. 사업체의 거래·발주·결제 기록과 약관 동의 기록은 법으로 정한 기간 동안 남습니다(개인정보처리방침 참고).
            </p>
            <p>혼자 경영자로 있는 사업체가 있으면 탈퇴할 수 없습니다. 구성원 화면에서 경영자를 넘기거나 ‘계약·해지’에서 이용계약 해지를 먼저 하세요.</p>
          </div>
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
export function MyNotices({ onRead }: { onRead?: () => void | Promise<void> }) {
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
            {noticeLink[n.kind] && (
              <>
                {' '}
                <a href={noticeLink[n.kind]![0]}>{noticeLink[n.kind]![1]}</a>
              </>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** 내 알림에서 이어서 볼 곳(메일 링크와 같은 곳) */
const noticeLink: Partial<Record<string, [string, string]>> = {
  'store_message.replied': ['/my/messages', '내 문의 보기'],
  'org.rejected': ['/my/services#apply', '다시 신청하기'],
  'member.approved': ['/my/services', '업무 공간으로'],
};

const authMessage: Record<string, string> = {
  PASSWORD_CHANGE_BY_EMAIL: '비밀번호는 등록 이메일로 받은 링크에서 바꿉니다. 아래 ‘변경 링크 받기’를 누르세요.',
  DEMO_PROTECTED: '공용 체험 계정은 비밀번호를 바꿀 수 없습니다.',
};
const authError = (e: { code?: string; message?: string } | null) =>
  e ? (e.code && authMessage[e.code]) || e.message || '처리하지 못했습니다. 잠시 후 다시 시도하세요.' : null;

/**
 * 이름 바꾸기·비밀번호 정하기(o4o-management #45 8055624947 A안).
 * 비밀번호는 현재 비밀번호로 바꾸지 않고, 등록 이메일로 받은 링크(기존 비밀번호 찾기와 같은 경로·/reset-password 화면)에서 정한다.
 * 링크로 정하면 서버가 모든 기기의 로그인을 끊는다. 소셜 전용 계정도 같은 링크로 비밀번호를 새로 만든다.
 * 공용 체험(Demo) 계정은 서버가 메일을 보내지 않고 변경도 막으므로 버튼 대신 안내만 둔다.
 */
function ProfileForms({ name, email, hasPassword, demo, onChanged }: { name: string; email: string; hasPassword: boolean; demo: boolean; onChanged?: () => void | Promise<void> }) {
  const [newName, setNewName] = useState(name);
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
        <button className="btn" disabled={busy || demo || !newName.trim() || newName.trim() === name}>
          이름 저장
        </button>
      </form>
      {demo ? (
        <div className="note note-warn" role="note">
          공용 체험 계정은 여러 사람이 함께 쓰므로 이름·비밀번호를 바꿀 수 없습니다. 실제 이용은 본인 계정으로 하세요.
        </div>
      ) : (
        <div className="stack-sm">
          <p className="muted small">
            {hasPassword ? '비밀번호는' : '이 계정은 소셜 로그인으로만 가입해 비밀번호가 없습니다. 비밀번호는'} 등록 이메일({email})로 받은 링크에서{' '}
            {hasPassword ? '바꿉니다' : '새로 만들 수 있습니다(소셜 로그인은 그대로)'}. 링크는 1시간 동안 한 번만 쓸 수 있고, 새 비밀번호를 정하면 모든 기기에서 로그아웃됩니다.
          </p>
          <div>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() =>
                run(
                  () => authClient.requestPasswordReset({ email, redirectTo: `${window.location.origin}/reset-password` }),
                  `등록 이메일(${email})로 링크를 보냈습니다. 메일의 링크에서 새 비밀번호를 정하세요. 메일이 안 보이면 스팸함도 확인하세요.`,
                )
              }
            >
              {hasPassword ? '비밀번호 변경 링크 받기' : '비밀번호 만들기 링크 받기'}
            </button>
          </div>
        </div>
      )}
      {msg && (
        <div className={`note ${msg.ok ? 'note-info' : 'note-error'}`} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </div>
      )}
    </Section>
  );
}
