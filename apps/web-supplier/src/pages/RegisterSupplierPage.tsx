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
    </AuthCard>
  );
}
