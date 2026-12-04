import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { AuthCard, Notice, PrimaryButton, TextField } from '@o4o-retail/web-shared/ui';
import {
  DOCUMENT_TYPES,
  STORE_ERROR_MESSAGES,
  applyForStore,
  documentProblem,
  getStorePolicies,
  normalizeBusinessNumber,
  uploadBusinessDocument,
  type StoreApplication,
} from '@/lib/store';
import { STORE_APPLICATION_KEY } from '@/store/storeContext';

const errorText = (error: unknown) => authErrorOf(error, STORE_ERROR_MESSAGES).message;

/** 화장품 매장 가입 신청 — 사업자 정보 · 사업자등록증 · 약관. 운영자가 확인한 뒤 승인한다. */
export function ApplyStorePage({ previous }: { previous?: StoreApplication | null }) {
  const client = useQueryClient();
  const policies = useQuery({
    queryKey: ['store', 'policies'],
    queryFn: getStorePolicies,
    retry: false,
  });
  const before = previous?.fields ?? {};
  const [form, setForm] = useState({
    businessName: before.businessName ?? '',
    businessNumber: before.businessNumber ?? '',
    representativeName: before.representativeName ?? '',
    zipCode: before.zipCode ?? '',
    address: before.address ?? '',
    addressDetail: before.addressDetail ?? '',
    contactPhone: before.contactPhone ?? '',
  });
  const [registration, setRegistration] = useState<{ id: string; fileName: string } | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [touched, setTouched] = useState(false);

  const upload = useMutation({
    mutationFn: uploadBusinessDocument,
    onSuccess: (doc) => setRegistration(doc),
  });
  const apply = useMutation({
    mutationFn: () =>
      applyForStore(
        {
          ...form,
          businessNumber: normalizeBusinessNumber(form.businessNumber) ?? form.businessNumber,
          businessRegistrationDocumentId: registration?.id ?? '',
        },
        policies.data ?? [],
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: STORE_APPLICATION_KEY }),
  });

  const docs = policies.data ?? [];
  const needsAgreement = docs.length > 0;
  const required = (value: string, message: string) => (touched && !value.trim() ? message : null);
  const errors = {
    businessName: required(form.businessName, '상호를 입력해 주세요.'),
    businessNumber:
      touched && !normalizeBusinessNumber(form.businessNumber)
        ? '사업자등록번호 10자리를 입력해 주세요.'
        : null,
    representativeName: required(form.representativeName, '대표자 이름을 입력해 주세요.'),
    zipCode: required(form.zipCode, '우편번호를 입력해 주세요.'),
    address: required(form.address, '매장 주소를 입력해 주세요.'),
    contactPhone: required(form.contactPhone, '연락처를 입력해 주세요.'),
    registration: touched && !registration ? '사업자등록증 파일을 올려 주세요.' : null,
    agreement: touched && needsAgreement && !agreed ? '약관에 동의해 주세요.' : null,
  };

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    setFileProblem(null);
    if (!file) return;
    const problem = documentProblem(file);
    if (problem) {
      setFileProblem(problem);
      return;
    }
    upload.mutate(file);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    const valid =
      form.businessName.trim() &&
      normalizeBusinessNumber(form.businessNumber) &&
      form.representativeName.trim() &&
      form.zipCode.trim() &&
      form.address.trim() &&
      form.contactPhone.trim() &&
      registration &&
      (!needsAgreement || agreed);
    if (valid && policies.isSuccess) apply.mutate();
  }

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  return (
    <AuthCard
      title="화장품 매장 가입 신청"
      description="공급 상품을 주문하려면 매장으로 가입합니다. 운영자가 사업자 정보를 확인한 뒤 승인합니다."
    >
      {previous?.status === 'rejected' && (
        <div className="mb-4">
          <Notice tone="error">
            지난 신청이 반려되었습니다.
            {previous.reviewReason && (
              <span className="mt-1 block">사유: {previous.reviewReason}</span>
            )}
            고쳐서 다시 신청해 주세요.
          </Notice>
        </div>
      )}
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <TextField
          label="상호(매장 이름)"
          required
          maxLength={255}
          error={errors.businessName}
          {...field('businessName')}
        />
        <TextField
          label="사업자등록번호"
          required
          inputMode="numeric"
          hint="숫자 10자리. 예: 123-45-67890"
          error={errors.businessNumber}
          {...field('businessNumber')}
        />
        <TextField
          label="대표자 이름"
          required
          maxLength={100}
          error={errors.representativeName}
          {...field('representativeName')}
        />
        <TextField
          label="우편번호"
          required
          inputMode="numeric"
          maxLength={10}
          hint="배송비(도서 · 산간) 계산에 씁니다."
          error={errors.zipCode}
          {...field('zipCode')}
        />
        <TextField
          label="매장 주소"
          required
          maxLength={500}
          error={errors.address}
          {...field('address')}
        />
        <TextField label="상세 주소(선택)" maxLength={500} {...field('addressDetail')} />
        <TextField
          label="연락처"
          required
          type="tel"
          autoComplete="tel"
          maxLength={50}
          error={errors.contactPhone}
          {...field('contactPhone')}
        />

        <div className="space-y-2">
          <p className="text-sm font-medium text-gray-800">사업자등록증</p>
          {registration && (
            <p className="text-sm text-gray-800">올린 파일: {registration.fileName}</p>
          )}
          <input
            id="business-registration"
            type="file"
            accept={DOCUMENT_TYPES.join(',')}
            className="sr-only"
            onChange={onFile}
          />
          <label
            htmlFor="business-registration"
            aria-disabled={upload.isPending}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:border-brand-500 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {upload.isPending
              ? '올리는 중…'
              : registration
                ? '다른 파일로 바꾸기'
                : '사업자등록증 올리기'}
          </label>
          <p className="text-xs text-gray-500">PDF · PNG · JPEG, 8MB 까지</p>
          {fileProblem && <Notice tone="error">{fileProblem}</Notice>}
          {upload.isError && <Notice tone="error">{errorText(upload.error)}</Notice>}
          {errors.registration && <p className="text-sm text-red-700">{errors.registration}</p>}
        </div>

        <fieldset className="space-y-2 rounded-lg border border-gray-200 p-4">
          <legend className="px-1 text-sm font-medium text-gray-800">매장 약관</legend>
          {policies.isPending && <p className="text-sm text-gray-600">약관을 불러오는 중…</p>}
          {policies.isError && <Notice tone="error">{errorText(policies.error)}</Notice>}
          {policies.isSuccess && !needsAgreement && (
            <p className="text-sm text-gray-600">따로 동의할 매장 약관이 없습니다.</p>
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
          {needsAgreement && (
            <label className="flex min-h-11 items-start gap-3 text-sm text-gray-800">
              <input
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              <span>(필수) 위 매장 약관에 동의합니다.</span>
            </label>
          )}
          {errors.agreement && <p className="text-sm text-red-700">{errors.agreement}</p>}
        </fieldset>

        {apply.isError && <Notice tone="error">{errorText(apply.error)}</Notice>}
        <PrimaryButton type="submit" busy={apply.isPending} disabled={!policies.isSuccess}>
          가입 신청
        </PrimaryButton>
      </form>
    </AuthCard>
  );
}
