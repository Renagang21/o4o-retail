import { inquiryCategoryLabel, inquiryStatusLabel, publicInquiryKindLabel, type InquiryStatus, type PublicInquiryKind } from '@o4o-retail/shared';
import { useState } from 'react';
import { api } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';
import { inquiryTone, type Inquiry } from './Account';

interface Overview {
  orgsPending: number;
  productsUnverified: number;
  productInfoPending: number;
  fundingsSubmitted: number;
  fundingAccountsPending: number;
  inquiriesOpen: number;
  withdrawalsOpen: number;
  publicInquiriesOpen: number;
}

const overviewItems: [keyof Overview, string][] = [
  ['orgsPending', '사업 참여 승인'],
  ['productsUnverified', '상품 검수'],
  ['productInfoPending', '상품 AI 자료 검토'],
  ['fundingsSubmitted', '펀딩 검토'],
  ['fundingAccountsPending', '펀딩 계좌 확인'],
  ['inquiriesOpen', '답변 대기 문의'],
  ['withdrawalsOpen', '탈퇴 요청'],
  ['publicInquiriesOpen', '도입·제휴 문의'],
];

/** 운영자 할 일 요약 */
export function AdminOverview() {
  const o = useLoad(() => api<Overview>('/api/admin/overview'), []);
  return (
    <Section title="오늘 할 일">
      <ErrorNote error={o.error} loads={[o]} />
      {o.data && (
        <div className="overview-grid">
          {overviewItems.map(([k, label]) => (
            <div key={k} className={o.data![k] > 0 ? 'is-hot' : ''}>
              <strong>{o.data![k]}</strong>
              <span className="muted small">{label}</span>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

/** 운영자 문의함: 답변하거나 처리 완료(탈퇴 처리 등)로 닫는다 */
export function AdminInquiries() {
  const [status, setStatus] = useState<InquiryStatus | ''>('open');
  const list = useLoad(() => api<(Inquiry & { userName: string; userEmail: string })[]>(`/api/admin/inquiries${status ? `?status=${status}` : ''}`), [status]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const action = useAction();
  const answer = (id: string, next: 'answered' | 'closed') =>
    action.run(async () => {
      await api(`/api/admin/inquiries/${id}/answer`, { method: 'POST', body: { answer: answers[id]?.trim() ?? '', status: next } });
      setAnswers({ ...answers, [id]: '' });
      await list.reload();
    });

  return (
    <Section
      title="문의함"
      aside={
        <div className="tabs tabs-sm" role="tablist">
          {(['open', 'answered', 'closed', ''] as const).map((s) => (
            <button key={s || 'all'} role="tab" aria-selected={status === s} className={status === s ? 'is-active' : ''} onClick={() => setStatus(s)}>
              {s ? inquiryStatusLabel[s] : '전체'}
            </button>
          ))}
        </div>
      }
    >
      <ErrorNote error={action.error ?? list.error} loads={[list]} />
      {list.data?.length === 0 && <Empty>해당하는 문의가 없습니다.</Empty>}
      <ul className="plain notice-list">
        {list.data?.map((q) => (
          <li key={q.id}>
            <div className="notice-head">
              <Badge tone={q.category === 'withdrawal' ? 'bad' : 'neutral'}>{inquiryCategoryLabel[q.category]}</Badge>
              <strong>{q.title}</strong>
              <Badge tone={inquiryTone(q.status)}>{inquiryStatusLabel[q.status]}</Badge>
              <span className="muted small">
                {q.userName} · {q.userEmail}
                {q.orgName && ` · ${q.orgName}`} · {formatDate(q.createdAt)}
              </span>
            </div>
            <p className="pre">{q.body}</p>
            {q.answer && <p className="pre muted">답변: {q.answer}</p>}
            {q.category === 'withdrawal' && q.status !== 'closed' && (
              <p className="muted small">탈퇴 처리: 소속 사업체 상황을 확인하고, 필요한 경우 아래 ‘사업체 관리’에서 해지한 뒤 처리 완료로 닫습니다.</p>
            )}
            {q.status !== 'closed' && (
              <div className="form-inline">
                <input
                  placeholder="답변"
                  value={answers[q.id] ?? ''}
                  onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                  maxLength={5000}
                  aria-label={`${q.title} 답변`}
                />
                <button className="btn btn-sm btn-primary" disabled={action.busy || (answers[q.id]?.trim().length ?? 0) < 2} onClick={() => answer(q.id, 'answered')}>
                  답변
                </button>
                <button className="btn btn-sm" disabled={action.busy || (answers[q.id]?.trim().length ?? 0) < 2} onClick={() => answer(q.id, 'closed')}>
                  답변하고 처리 완료
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

interface PublicInquiry {
  id: string;
  kind: PublicInquiryKind;
  companyName: string;
  contactName: string;
  email: string;
  phone: string | null;
  message: string;
  status: InquiryStatus;
  note: string | null;
  createdAt: string;
  handledAt: string | null;
}

/** 로그인 전 도입·제휴 문의: 운영자가 메일·전화로 답하고 처리 상태를 남긴다(접수 1년 뒤 자동 파기) */
export function AdminPublicInquiries() {
  const [status, setStatus] = useState<InquiryStatus | ''>('open');
  const list = useLoad(() => api<PublicInquiry[]>(`/api/admin/public-inquiries${status ? `?status=${status}` : ''}`), [status]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const action = useAction();
  const handle = (id: string, next: 'answered' | 'closed') =>
    action.run(async () => {
      await api(`/api/admin/public-inquiries/${id}`, { method: 'POST', body: { status: next, ...(notes[id]?.trim() ? { note: notes[id]!.trim() } : {}) } });
      await list.reload();
    });
  return (
    <Section title="도입·제휴 문의(로그인 전)">
      <div className="tabs tabs-sm" role="tablist">
        {(['open', 'answered', 'closed', ''] as const).map((st) => (
          <button key={st || 'all'} role="tab" aria-selected={status === st} className={status === st ? 'is-active' : ''} onClick={() => setStatus(st)}>
            {st ? inquiryStatusLabel[st] : '전체'}
          </button>
        ))}
      </div>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {list.data?.length === 0 && <Empty>문의가 없습니다.</Empty>}
      <ul className="plain stack">
        {list.data?.map((q) => (
          <li key={q.id} className="detail">
            <div>
              <Badge>{publicInquiryKindLabel[q.kind]}</Badge> <strong>{q.companyName}</strong> · {q.contactName} ·{' '}
              <a href={`mailto:${q.email}`}>{q.email}</a>
              {q.phone && ` · ${q.phone}`} <span className="muted small">{formatDate(q.createdAt)}</span>
            </div>
            <p className="pre">{q.message}</p>
            {q.note && <p className="muted small">처리 메모: {q.note}</p>}
            {q.status === 'open' && (
              <div className="form-inline">
                <input placeholder="처리 메모(선택)" maxLength={2000} value={notes[q.id] ?? ''} onChange={(e) => setNotes({ ...notes, [q.id]: e.target.value })} aria-label="처리 메모" />
                <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => handle(q.id, 'answered')}>
                  답변함
                </button>
                <button className="btn btn-sm" disabled={action.busy} onClick={() => handle(q.id, 'closed')}>
                  종료
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
