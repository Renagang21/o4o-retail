import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { cosmeticRows } from '@o4o-retail/web-shared/cosmetic';
import { Notice } from '@o4o-retail/web-shared/ui';
import { dateText } from '@/lib/format';
import {
  PROPOSAL_ERROR_MESSAGES,
  PROPOSAL_STATUS_LABEL,
  approveProposal,
  listProposals,
  rejectProposal,
  type CosmeticProposal,
  type ProposalStatus,
} from '@/lib/proposals';

const errorText = (error: unknown) => authErrorOf(error, PROPOSAL_ERROR_MESSAGES).message;
const FILTERS: [ProposalStatus, string][] = [
  ['pending', '검토 대기'],
  ['approved', '적용'],
  ['rejected', '반려'],
  ['withdrawn', '철회'],
];
const button =
  'inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium disabled:opacity-50';

function ProposalRow({ proposal }: { proposal: CosmeticProposal }) {
  const client = useQueryClient();
  const [mode, setMode] = useState<'idle' | 'reject'>('idle');
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const done = () => client.invalidateQueries({ queryKey: ['admin', 'proposals'] });
  const approve = useMutation({
    mutationFn: () => approveProposal(proposal.id, proposal.revision, ''),
    onSuccess: done,
  });
  const reject = useMutation({
    mutationFn: () => rejectProposal(proposal.id, reason.trim()),
    onSuccess: done,
  });
  const rows = cosmeticRows(proposal.payload).filter(([, value]) => value);
  const name = proposal.productName ?? '(이름 없음)';

  return (
    <li className="space-y-3 px-5 py-4">
      <div>
        <p className="font-medium text-gray-900">{name}</p>
        <p className="text-sm text-gray-600">
          {proposal.supplierName ?? '공급자'} · {dateText(proposal.updatedAt)} 제안 ·{' '}
          {PROPOSAL_STATUS_LABEL[proposal.status]}
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-gray-700">
          빈 제안입니다 — 승인하면 화장품 상품 정보가 비워집니다.
        </p>
      ) : (
        <dl className="grid gap-x-4 gap-y-1 rounded-lg bg-gray-50 p-3 text-sm sm:grid-cols-[10rem_1fr]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-gray-600">{label}</dt>
              <dd className="whitespace-pre-line text-gray-900">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {proposal.reviewNote && (
        <p className="text-sm text-gray-700">검토 메모: {proposal.reviewNote}</p>
      )}
      {(approve.isError || reject.isError) && (
        <Notice tone="error">{errorText(approve.error ?? reject.error)}</Notice>
      )}
      {proposal.status === 'pending' &&
        (mode === 'reject' ? (
          <form
            className="space-y-2"
            noValidate
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              setTouched(true);
              if (reason.trim()) reject.mutate();
            }}
          >
            <label htmlFor={`reason-${proposal.id}`} className="block text-sm font-medium">
              반려 사유
            </label>
            <textarea
              id={`reason-${proposal.id}`}
              maxLength={1000}
              rows={2}
              className="block w-full rounded-lg border border-gray-300 px-3 py-2"
              value={reason}
              aria-invalid={touched && !reason.trim() ? true : undefined}
              onChange={(e) => setReason(e.target.value)}
            />
            {touched && !reason.trim() && (
              <p className="text-sm text-red-700">반려 사유를 입력해 주세요.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                className={`${button} border-red-300 bg-white text-red-700`}
                disabled={reject.isPending}
              >
                반려 확정
              </button>
              <button
                type="button"
                className={`${button} border-gray-300 bg-white text-gray-700`}
                onClick={() => setMode('idle')}
              >
                그만두기
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={`${button} border-brand-600 bg-brand-600 text-white`}
              disabled={approve.isPending}
              aria-label={`${name} 제안 적용`}
              onClick={() => approve.mutate()}
            >
              적용
            </button>
            <button
              type="button"
              className={`${button} border-gray-300 bg-white text-gray-800`}
              aria-label={`${name} 제안 반려`}
              onClick={() => setMode('reject')}
            >
              반려
            </button>
          </div>
        ))}
    </li>
  );
}

/** 화장품 상품 정보 제안 — 공급자가 낸 전성분 · 피부 타입 · 기능성 등. 적용하면 매장 화면 · POP 에 쓰인다. */
export function ProposalsPage() {
  const [status, setStatus] = useState<ProposalStatus>('pending');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['admin', 'proposals', status, page],
    queryFn: () => listProposals({ status, page }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const pagination = list.data?.pagination;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">상품 정보 제안</h1>
        <p className="mt-1 text-sm text-gray-700">
          화장품 매장에 승인된 공급 상품에 대해 공급자가 낸 제안입니다. 적용하면 그 상품의 화장품
          정보가 제안 내용으로 <strong>전체 교체</strong>되고, 매장 상품 화면과 POP 에 쓰입니다.
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="검토 상태">
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={status === value}
            className={`min-h-11 rounded-full border px-4 text-sm font-medium ${
              status === value
                ? 'border-brand-600 bg-brand-50 text-brand-700'
                : 'border-gray-300 bg-white text-gray-700'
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

      {list.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {list.isError && <Notice tone="error">{errorText(list.error)}</Notice>}
      {list.data && list.data.items.length === 0 && (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
          제안이 없습니다.
        </p>
      )}
      {list.data && list.data.items.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {list.data.items.map((p) => (
            <ProposalRow key={p.id} proposal={p} />
          ))}
        </ul>
      )}
      {pagination && pagination.totalPages > 1 && (
        <nav aria-label="쪽" className="flex items-center justify-center gap-3">
          <button
            type="button"
            className={`${button} border-gray-300 bg-white`}
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            이전
          </button>
          <span className="text-sm text-gray-700">
            {pagination.page} / {pagination.totalPages}
          </span>
          <button
            type="button"
            className={`${button} border-gray-300 bg-white`}
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            다음
          </button>
        </nav>
      )}
    </div>
  );
}
