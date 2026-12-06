import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { AuthCard, Notice, PrimaryButton, TextField } from '@o4o-retail/web-shared/ui';
import {
  SUPPLIER_ERROR_MESSAGES,
  getSupplierEnrollmentPolicies,
  registerSupplier,
} from '@/lib/supplier';
import { SUPPLIER_STATE_KEY } from '@/supplier/supplierContext';

const SLUG_RE = /^[a-z0-9-]+$/;

/** 승인 단계 — 누가 승인하는지(STAGE-3, 2026-12-06 결정: 공급자 · 상품 등록은 중앙, 화장품 공급은 화장품 운영자). */
export const APPROVAL_STEPS = [
  ['O4O 회원 가입 승인', 'Neture 운영'],
  ['공급자 등록 승인', 'O4O 공급자 운영'],
  ['상품 등록 승인', 'O4O 공급자 운영'],
  ['화장품 매장 공급 승인', 'K-Cosmetics 운영자'],
] as const;

/** 공급자 등록 — o4o 공급자 공통(업종과 무관). 승인은 O4O 공급자 운영자가 한다. */
export function RegisterSupplierPage() {
  const client = useQueryClient();
  const policies = useQuery({
    queryKey: ['supplier', 'enrollment-policies'],
    queryFn: getSupplierEnrollmentPolicies,
    retry: false,
  });
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slugValue = slug.trim().toLowerCase();
  const nameError = touched && !name.trim() ? '공급자 이름을 입력해 주세요.' : null;
  const slugError =
    touched && !SLUG_RE.test(slugValue) ? SUPPLIER_ERROR_MESSAGES.INVALID_SLUG : null;
  const docs = policies.data ?? [];
  const hasBothPolicies =
    docs.some((d) => d.documentType === 'terms') && docs.some((d) => d.documentType === 'privacy');

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    setError(null);
    if (!name.trim() || !SLUG_RE.test(slugValue) || !agreed || !hasBothPolicies) return;
    setBusy(true);
    try {
      await registerSupplier({
        name: name.trim(),
        slug: slugValue,
        contactEmail: contactEmail.trim() || undefined,
        policies: docs,
      });
      await client.invalidateQueries({ queryKey: SUPPLIER_STATE_KEY });
    } catch (err) {
      setError(authErrorOf(err, SUPPLIER_ERROR_MESSAGES).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="공급자 등록"
      description="화장품을 매장에 공급하려면 먼저 공급자로 등록합니다. O4O 공급자 운영자가 확인한 뒤 승인합니다."
    >
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <TextField
          label="공급자(회사) 이름"
          required
          maxLength={200}
          value={name}
          error={nameError}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label="주소 이름"
          required
          maxLength={100}
          value={slug}
          hint="영문 소문자 · 숫자 · 하이픈(-). 예: beauty-lab"
          error={slugError}
          onChange={(e) => setSlug(e.target.value)}
        />
        <TextField
          label="담당 이메일(선택)"
          type="email"
          autoComplete="email"
          value={contactEmail}
          hint="비우면 로그인 이메일을 씁니다."
          onChange={(e) => setContactEmail(e.target.value)}
        />

        <fieldset className="space-y-2 rounded-lg border border-gray-200 p-4">
          <legend className="px-1 text-sm font-medium text-gray-800">공급자 약관</legend>
          {policies.isPending && <p className="text-sm text-gray-600">약관을 불러오는 중…</p>}
          {policies.isError && <Notice tone="error">{authErrorOf(policies.error).message}</Notice>}
          {policies.isSuccess && !hasBothPolicies && (
            <Notice tone="error">
              공급자 약관이 아직 게시되지 않아 지금은 등록할 수 없습니다.
            </Notice>
          )}
          {docs.map((doc) => (
            <details key={doc.policyDocumentId} className="rounded border border-gray-100 p-2">
              <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-gray-800">
                {doc.title} (v{doc.version})
              </summary>
              <div className="max-h-48 overflow-y-auto whitespace-pre-wrap text-xs text-gray-700">
                {doc.content}
              </div>
            </details>
          ))}
          {hasBothPolicies && (
            <label className="flex min-h-11 items-start gap-3 text-sm text-gray-800">
              <input
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              <span>(필수) 위 공급자 이용약관과 개인정보 안내에 동의합니다.</span>
            </label>
          )}
          {touched && hasBothPolicies && !agreed && (
            <p className="text-sm text-red-700">약관에 동의해 주세요.</p>
          )}
        </fieldset>

        {error && <Notice tone="error">{error}</Notice>}
        <PrimaryButton type="submit" busy={busy} disabled={!hasBothPolicies}>
          공급자 등록 신청
        </PrimaryButton>
      </form>
      <section aria-labelledby="approval-steps" className="mt-6 border-t border-gray-100 pt-4">
        <h2 id="approval-steps" className="text-sm font-semibold text-gray-900">
          매장에 보이기까지 승인 순서
        </h2>
        <ol className="mt-2 space-y-1 text-sm text-gray-700">
          {APPROVAL_STEPS.map(([step, by], i) => (
            <li key={step}>
              {i + 1}. {step} <span className="text-gray-500">— {by}</span>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-xs text-gray-600">
          회원 가입 승인이 끝나지 않았으면 등록 신청이 거절됩니다. 승인 상태는 Neture 계정 센터에서
          확인할 수 있습니다.
        </p>
      </section>
    </AuthCard>
  );
}
