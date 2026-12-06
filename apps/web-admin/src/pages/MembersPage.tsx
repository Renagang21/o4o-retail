import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice } from '@o4o-retail/web-shared/ui';
import { dateText } from '@/lib/format';
import {
  MEMBER_ERROR_MESSAGES,
  MEMBER_STATUS_LABEL,
  approveMembership,
  listMembers,
  rejectMembership,
  type Member,
  type MemberStatusFilter,
} from '@/lib/members';

const FILTERS: [MemberStatusFilter, string][] = [
  ['pending', '승인 대기'],
  ['active', '이용 중'],
  ['rejected', '반려'],
  ['all', '전체'],
];

const errorText = (error: unknown) => authErrorOf(error, MEMBER_ERROR_MESSAGES).message;
const button =
  'inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium disabled:opacity-50';

function MemberRow({ member }: { member: Member }) {
  const client = useQueryClient();
  const [reason, setReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const refresh = () => client.invalidateQueries({ queryKey: ['admin', 'members'] });
  const approve = useMutation({
    mutationFn: (id: string) => approveMembership(id),
    onSuccess: refresh,
  });
  const reject = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => rejectMembership(id, text),
    onSuccess: refresh,
  });
  const m = member.membership;
  const failure = approve.error ?? reject.error;
  const busy = approve.isPending || reject.isPending;

  return (
    <li className="space-y-2 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-gray-900">{member.name ?? member.email}</p>
          <p className="break-all text-xs text-gray-600">
            {member.email}
            {member.company ? ` · ${member.company}` : ''}
            {m ? ` · 신청 ${dateText(m.createdAt)}` : ''}
          </p>
          {m?.rejectionReason && (
            <p className="text-xs text-gray-600">반려 사유: {m.rejectionReason}</p>
          )}
        </div>
        <span className="rounded-full bg-gray-100 px-3 py-1 text-sm font-medium text-gray-700">
          {m ? (MEMBER_STATUS_LABEL[m.status] ?? m.status) : '—'}
        </span>
      </div>
      {m?.status === 'pending' && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`${button} border-brand-600 bg-brand-600 text-white hover:bg-brand-700`}
            disabled={busy}
            aria-label={`${member.email} 승인`}
            onClick={() => approve.mutate(m.id)}
          >
            승인
          </button>
          {!rejecting && (
            <button
              type="button"
              className={`${button} border-gray-300 bg-white text-gray-800`}
              disabled={busy}
              aria-label={`${member.email} 반려`}
              onClick={() => setRejecting(true)}
            >
              반려
            </button>
          )}
        </div>
      )}
      {m?.status === 'pending' && rejecting && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (reason.trim()) reject.mutate({ id: m.id, text: reason.trim() });
          }}
        >
          <div className="min-w-0 flex-1 space-y-1">
            <label htmlFor={`reason-${m.id}`} className="block text-sm font-medium">
              반려 사유
            </label>
            <input
              id={`reason-${m.id}`}
              className="block min-h-11 w-full min-w-0 rounded-lg border border-gray-300 px-3"
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <button
            type="submit"
            className={`${button} border-red-300 bg-white text-red-700`}
            disabled={busy || !reason.trim()}
          >
            반려하기
          </button>
          <button
            type="button"
            className={`${button} border-gray-300 bg-white text-gray-800`}
            onClick={() => setRejecting(false)}
          >
            그만두기
          </button>
        </form>
      )}
      {failure != null && <Notice tone="error">{errorText(failure)}</Notice>}
    </li>
  );
}

/** 회원 이용 신청 — 화장품 관련자(일반 회원)가 낸 K-Cosmetics 이용 신청을 승인 · 반려한다. */
export function MembersPage() {
  const [status, setStatus] = useState<MemberStatusFilter>('pending');
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const list = useQuery({
    queryKey: ['admin', 'members', status, search, page],
    queryFn: () => listMembers({ status, search, page }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const totalPages = Math.max(1, list.data?.totalPages ?? 1);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">회원 이용 신청</h1>
        <p className="mt-1 text-sm text-gray-700">
          매장 · 공급자가 아닌 화장품 관련자(일반 회원)가 내 계정에서 낸 이용 신청입니다. 매장
          가입은 「매장 가입」에서 따로 심사합니다.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="신청 상태">
          {FILTERS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              className={`${button} ${
                status === value
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-gray-300 bg-white text-gray-800'
              }`}
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <form
          className="flex flex-wrap gap-2"
          role="search"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setSearch(q);
            setPage(1);
          }}
        >
          <label htmlFor="member-search" className="sr-only">
            이름 · 이메일 검색
          </label>
          <input
            id="member-search"
            className="block min-h-11 min-w-0 rounded-lg border border-gray-300 px-3"
            placeholder="이름 · 이메일"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button type="submit" className={`${button} border-gray-300 bg-white text-gray-800`}>
            검색
          </button>
        </form>
      </div>

      {list.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {list.isError && <Notice tone="error">{errorText(list.error)}</Notice>}
      {list.data && list.data.members.length === 0 && (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
          해당하는 신청이 없습니다.
        </p>
      )}
      {list.data && list.data.members.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {list.data.members.map((member) => (
            <MemberRow key={member.id} member={member} />
          ))}
        </ul>
      )}
      {totalPages > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <button
            type="button"
            className={`${button} border-gray-300 bg-white`}
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            이전
          </button>
          <span>
            {page} / {totalPages}
          </span>
          <button
            type="button"
            className={`${button} border-gray-300 bg-white`}
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            다음
          </button>
        </div>
      )}
    </div>
  );
}
