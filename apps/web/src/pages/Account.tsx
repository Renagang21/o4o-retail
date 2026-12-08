import { inquiryCategories, inquiryCategoryLabel, inquiryStatusLabel, type InquiryCategory, type InquiryStatus } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, type MembershipView } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';
import { MailSettingsSection } from './MailPages';
import { MyPolicies } from './Policies';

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
 * 탈퇴는 자료를 바로 지우지 않고 운영자가 확인해 처리한다. 경영자로 있는 사업체가 있으면 먼저 경영자를 넘겨야 한다.
 */
export function AccountPage({ memberships, user }: { memberships: MembershipView[]; user: { name: string; email: string } }) {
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
        <Section title="내 계정">
          <p>
            {user.name} <span className="muted">· {user.email}</span>
          </p>
          <p className="muted small">
            사업체별 자료 내려받기: 취급상품(취급상품 화면), 확정 거래기록(거래장 화면), 발주 내역(발주 화면)에서 CSV 로 받을 수 있습니다.
          </p>
        </Section>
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
                회원 탈퇴는 운영자가 확인한 뒤 처리합니다. 법으로 보관해야 하는 기록(거래·결제 등)은 정해진 기간 동안 남습니다. 경영자로 있는 사업체가 있으면 먼저
                구성원 화면에서 경영자를 넘기거나, 사업체 해지를 이용 문의로 함께 요청하세요.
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
          <ErrorNote error={list.error} />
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
      </div>
    </div>
  );
}
