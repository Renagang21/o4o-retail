import { type AdminPage, adminOverviewItems, adminScreen, type AdminOverviewKey, inquiryCategoryLabel, inquiryStatusLabel, publicInquiryKindLabel, type InquiryStatus, type PublicInquiryKind } from '@o4o-retail/shared';
import { useState } from 'react';
import { api } from '../api';
import { Badge, Empty, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';
import { inquiryTone, type Inquiry } from './Account';
import { Pager } from '../parts/AdminTask';

type Overview = Partial<Record<AdminOverviewKey, number>>;

/**
 * 오늘 할 일: 담당 업무의 건수만 온다(서버가 거른다). 건수를 누르면 그 처리 화면이 열린다.
 */
export function AdminOverview() {
  const o = useLoad(() => api<Overview>('/api/admin/overview'), []);
  const keys = o.data ? (Object.keys(adminOverviewItems) as AdminOverviewKey[]).filter((k) => o.data![k] !== undefined) : [];
  return (
    <Section title="오늘 할 일">
      <ErrorNote error={o.error} loads={[o]} />
      {o.data && keys.length === 0 && <Empty>맡은 업무가 아직 없습니다. 전체 관리자에게 담당 업무 지정을 요청하세요.</Empty>}
      {keys.length > 0 && (
        <div className="overview-grid">
          {keys.map((k) => {
            const n = o.data![k] ?? 0;
            const item = adminOverviewItems[k];
            return (
              <a key={k} href={adminScreen(item.screen).path} className={`overview-item${n > 0 ? ' is-hot' : ''}`}>
                <strong>{n}</strong>
                <span className="muted small">{item.label}</span>
              </a>
            );
          })}
        </div>
      )}
    </Section>
  );
}

/** 운영자 문의함: 답변하거나 처리 완료(탈퇴 처리 등)로 닫는다 */
export function AdminInquiries() {
  const [status, setStatus] = useState<InquiryStatus | ''>('open');
  const [page, setPage] = useState(1);
  const list = useLoad(
    () => api<AdminPage<Inquiry & { userName: string; userEmail: string }>>(`/api/admin/inquiries?page=${page}${status ? `&status=${status}` : ''}`),
    [status, page],
  );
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
            <button key={s || 'all'} role="tab" aria-selected={status === s} className={status === s ? 'is-active' : ''} onClick={() => {
                setStatus(s);
                setPage(1);
              }}>
              {s ? inquiryStatusLabel[s] : '전체'}
            </button>
          ))}
        </div>
      }
    >
      <ErrorNote error={action.error ?? list.error} loads={[list]} />
      {list.data?.items.length === 0 && <Empty>해당하는 문의가 없습니다.</Empty>}
      <ul className="plain notice-list">
        {list.data?.items.map((q) => (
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
      <Pager page={list.data} onPage={setPage} />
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
  const [page, setPage] = useState(1);
  const list = useLoad(() => api<AdminPage<PublicInquiry>>(`/api/admin/public-inquiries?page=${page}${status ? `&status=${status}` : ''}`), [status, page]);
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
          <button key={st || 'all'} role="tab" aria-selected={status === st} className={status === st ? 'is-active' : ''} onClick={() => {
              setStatus(st);
              setPage(1);
            }}>
            {st ? inquiryStatusLabel[st] : '전체'}
          </button>
        ))}
      </div>
      <ErrorNote error={list.error ?? action.error} loads={[list]} />
      {list.data?.items.length === 0 && <Empty>문의가 없습니다.</Empty>}
      <ul className="plain stack">
        {list.data?.items.map((q) => (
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
      <Pager page={list.data} onPage={setPage} />
    </Section>
  );
}
