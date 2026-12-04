import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { AuthCard, Notice, PrimaryButton, TextLink } from '@o4o-retail/web-shared/ui';
import { dateText } from '@/lib/format';
import {
  APPLICATION_STATUS_LABEL,
  OPERATOR_ERROR_MESSAGES,
  approveStoreApplication,
  fetchApplicationDocument,
  getStoreApplication,
  rejectStoreApplication,
} from '@/lib/operator';

const errorText = (error: unknown) => authErrorOf(error, OPERATOR_ERROR_MESSAGES).message;

/** 신청서 항목 — 보이는 순서와 이름. 그 밖의 항목은 아래에 키 그대로 보인다. */
const FIELD_LABELS: [string, string][] = [
  ['businessName', '상호'],
  ['businessNumber', '사업자등록번호'],
  ['representativeName', '대표자'],
  ['zipCode', '우편번호'],
  ['address', '주소'],
  ['addressDetail', '상세 주소'],
  ['contactPhone', '연락처'],
  ['contactName', '담당자'],
  ['contactEmail', '담당 이메일'],
  ['businessType', '업태'],
  ['businessItem', '종목'],
];
const HIDDEN_FIELDS = new Set(['businessRegistrationDocumentId']);

function formatField(key: string, value: string) {
  if (key === 'businessNumber' && /^\d{10}$/.test(value)) {
    return `${value.slice(0, 3)}-${value.slice(3, 5)}-${value.slice(5)}`;
  }
  return value;
}

export function StoreApplicationDetailPage() {
  const { id = '' } = useParams();
  const client = useQueryClient();
  const application = useQuery({
    queryKey: ['admin', 'application', id],
    queryFn: () => getStoreApplication(id),
    retry: false,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['admin'] });
  const approve = useMutation({
    mutationFn: () => approveStoreApplication(id),
    onSuccess: refresh,
  });
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const reject = useMutation({
    mutationFn: () => rejectStoreApplication(id, reason.trim()),
    onSuccess: refresh,
  });
  const registration = useMutation({
    mutationFn: () => fetchApplicationDocument(id),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
  });

  if (application.isPending) {
    return (
      <AuthCard title="매장 가입 신청">
        <p className="text-sm text-gray-700">불러오는 중…</p>
      </AuthCard>
    );
  }
  if (application.isError) {
    return (
      <AuthCard title="매장 가입 신청">
        <Notice tone="error">{errorText(application.error)}</Notice>
        <p className="mt-4 text-sm">
          <TextLink to="/store-applications">신청 목록</TextLink>
        </p>
      </AuthCard>
    );
  }

  const a = application.data;
  const known = FIELD_LABELS.filter(([key]) => a.fields[key]);
  const others = Object.entries(a.fields).filter(
    ([key, value]) => value && !HIDDEN_FIELDS.has(key) && !FIELD_LABELS.some(([k]) => k === key),
  );
  const pending = a.status === 'pending';

  function onReject(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (!reason.trim()) return;
    if (window.confirm('이 신청을 반려할까요?')) reject.mutate();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <p className="text-sm">
        <TextLink to="/store-applications">← 신청 목록</TextLink>
      </p>
      <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-gray-900">
            {a.fields.businessName ?? '매장 가입 신청'}
          </h1>
          <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700">
            {APPLICATION_STATUS_LABEL[a.status]}
          </span>
        </div>
        <p className="text-sm text-gray-600">
          {a.userEmail && `${a.userEmail} · `}
          {dateText(a.createdAt)} 신청
          {a.reviewedAt && ` · ${dateText(a.reviewedAt)} 처리`}
        </p>
        {a.reviewReason && <Notice tone="error">반려 사유: {a.reviewReason}</Notice>}
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {[...known, ...others.map(([k]) => [k, k] as [string, string])].map(([key, label]) => (
            <div key={key}>
              <dt className="font-medium text-gray-700">{label}</dt>
              <dd className="mt-0.5 text-gray-900">{formatField(key, a.fields[key])}</dd>
            </div>
          ))}
        </dl>
        <div>
          <button
            type="button"
            className="inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:border-brand-500 disabled:opacity-50"
            disabled={registration.isPending}
            onClick={() => registration.mutate()}
          >
            {registration.isPending ? '여는 중…' : '사업자등록증 보기'}
          </button>
          {registration.isError && (
            <div className="mt-2">
              <Notice tone="error">{errorText(registration.error)}</Notice>
            </div>
          )}
        </div>
      </section>

      {pending && (
        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="font-semibold text-gray-900">심사</h2>
          <p className="text-sm text-gray-700">
            승인하면 이 계정에 화장품 매장이 만들어지고 바로 공급 상품을 주문할 수 있습니다.
          </p>
          {approve.isError && <Notice tone="error">{errorText(approve.error)}</Notice>}
          <PrimaryButton
            type="button"
            busy={approve.isPending}
            onClick={() => {
              if (window.confirm('이 매장 가입을 승인할까요?')) approve.mutate();
            }}
          >
            승인
          </PrimaryButton>
          <form className="space-y-2 border-t border-gray-100 pt-4" onSubmit={onReject} noValidate>
            <label htmlFor="reject-reason" className="block text-sm font-medium text-gray-800">
              반려 사유
            </label>
            <textarea
              id="reject-reason"
              rows={3}
              maxLength={2000}
              className="block w-full rounded-lg border border-gray-300 px-3 py-2"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <p className="text-xs text-gray-500">신청자에게 그대로 보입니다.</p>
            {touched && !reason.trim() && (
              <p className="text-sm text-red-700">반려 사유를 입력해 주세요.</p>
            )}
            {reject.isError && <Notice tone="error">{errorText(reject.error)}</Notice>}
            <button
              type="submit"
              className="inline-flex min-h-11 items-center rounded-lg border border-red-300 bg-white px-4 text-sm font-medium text-red-700 hover:border-red-500 disabled:opacity-50"
              disabled={reject.isPending}
            >
              반려
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
