import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { AuthCard, Notice, PrimaryButton, TextLink } from '@o4o-retail/web-shared/ui';
import {
  COSMETIC_ERROR_MESSAGES,
  FUNCTIONAL_TYPES,
  PROPOSAL_STATUS_LABEL,
  SKIN_TYPES,
  getCosmeticInfo,
  parseMonths,
  proposeCosmeticInfo,
  withdrawCosmeticProposal,
  type CosmeticExtension,
} from '@/lib/cosmetic';
import { dateText } from '@/lib/format';

const textAreaClass =
  'block w-full rounded-lg border border-gray-300 px-3 py-2 text-base focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200';

interface FormState {
  fullIngredients: string;
  skinTypes: string[];
  functionalTypes: string[];
  shelfLife: string;
  afterOpening: string;
  usage: string;
  cautions: string;
}

function toForm(source: Partial<CosmeticExtension> | null | undefined): FormState {
  return {
    fullIngredients: source?.fullIngredients ?? '',
    skinTypes: source?.skinTypes ?? [],
    functionalTypes: source?.functionalTypes ?? [],
    shelfLife: source?.shelfLifeMonths ? String(source.shelfLifeMonths) : '',
    afterOpening: source?.periodAfterOpeningMonths ? String(source.periodAfterOpeningMonths) : '',
    usage: source?.usageInstructions ?? '',
    cautions: source?.cautions ?? '',
  };
}

function ChoiceGroup({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: ReadonlyArray<readonly [string, string]>;
  value: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-gray-800">{legend}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map(([key, label]) => {
          const on = value.includes(key);
          return (
            <label
              key={key}
              className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm ${
                on
                  ? 'border-brand-600 bg-brand-50 text-brand-700'
                  : 'border-gray-300 bg-white text-gray-700'
              }`}
            >
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-600"
                checked={on}
                onChange={(e) =>
                  onChange(e.target.checked ? [...value, key] : value.filter((k) => k !== key))
                }
              />
              {label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** 화장품 상품 정보 제안 — 지금 적용된 정보를 보고, 고쳐서 제안한다(검토 대기 1건 · 다시 내면 그 건을 고친다). */
export function CosmeticInfoPage() {
  const { masterId = '' } = useParams();
  const [params] = useSearchParams();
  const productName = params.get('name');
  const client = useQueryClient();
  const info = useQuery({
    queryKey: ['supplier', 'cosmetic', masterId],
    queryFn: () => getCosmeticInfo(masterId),
    retry: false,
  });
  const [form, setForm] = useState<FormState>(() => toForm(null));
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const pending = info.data?.proposals.find((p) => p.status === 'pending') ?? null;

  // 처음 불러왔을 때: 검토 대기 제안이 있으면 그 내용, 없으면 지금 적용된 정보로 채운다.
  useEffect(() => {
    if (!info.data || loadedFor === masterId) return;
    setForm(toForm(pending?.payload ?? info.data.extension));
    setLoadedFor(masterId);
  }, [info.data, pending, loadedFor, masterId]);

  const refresh = () => client.invalidateQueries({ queryKey: ['supplier', 'cosmetic', masterId] });
  const submit = useMutation({
    mutationFn: () =>
      proposeCosmeticInfo(masterId, {
        fullIngredients: form.fullIngredients.trim() || null,
        skinTypes: form.skinTypes,
        functionalTypes: form.functionalTypes,
        shelfLifeMonths: parseMonths(form.shelfLife) as number | null,
        periodAfterOpeningMonths: parseMonths(form.afterOpening) as number | null,
        usageInstructions: form.usage.trim() || null,
        cautions: form.cautions.trim() || null,
      }),
    onSuccess: refresh,
  });
  const withdraw = useMutation({ mutationFn: withdrawCosmeticProposal, onSuccess: refresh });

  if (info.isPending) {
    return (
      <AuthCard title="화장품 상품 정보">
        <p className="text-sm text-gray-700">불러오는 중…</p>
      </AuthCard>
    );
  }
  if (info.isError) {
    return (
      <AuthCard title="화장품 상품 정보">
        <Notice tone="error">{authErrorOf(info.error, COSMETIC_ERROR_MESSAGES).message}</Notice>
        <p className="mt-4 text-sm">
          <TextLink to="/products">상품 목록</TextLink>
        </p>
      </AuthCard>
    );
  }

  const shelf = parseMonths(form.shelfLife);
  const opening = parseMonths(form.afterOpening);
  const monthError = '1~120 사이 개월 수를 숫자로 입력해 주세요.';

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (shelf === 'invalid' || opening === 'invalid') return;
    submit.mutate();
  }

  const update = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <p className="text-sm">
        <TextLink to="/products">← 상품 목록</TextLink>
      </p>
      <div>
        <h1 className="text-2xl font-bold text-gray-900">화장품 상품 정보</h1>
        {productName && <p className="mt-1 text-gray-800">{productName}</p>}
        <p className="mt-2 text-sm text-gray-700">
          전성분 · 피부 타입 · 기능성 · 사용기한을 제안합니다. K-Cosmetics 운영자가 확인한 뒤
          적용하며, 적용되면 이 제품을 파는 모든 매장에 같은 정보가 보입니다.
        </p>
      </div>

      {pending && (
        <Notice>
          검토 대기 중인 제안이 있습니다({dateText(pending.updatedAt)}). 다시 제안하면 그 내용을
          고칩니다.{' '}
          <button
            type="button"
            className="min-h-11 font-medium underline"
            disabled={withdraw.isPending}
            onClick={() => withdraw.mutate(pending.id)}
          >
            제안 철회
          </button>
        </Notice>
      )}
      {withdraw.isError && (
        <Notice tone="error">{authErrorOf(withdraw.error, COSMETIC_ERROR_MESSAGES).message}</Notice>
      )}

      <form
        className="space-y-5 rounded-2xl border border-gray-200 bg-white p-6"
        onSubmit={onSubmit}
        noValidate
      >
        <div className="space-y-1">
          <label htmlFor="ingredients" className="block text-sm font-medium text-gray-800">
            전성분
          </label>
          <textarea
            id="ingredients"
            rows={5}
            maxLength={20000}
            className={textAreaClass}
            value={form.fullIngredients}
            onChange={(e) => update({ fullIngredients: e.target.value })}
          />
        </div>
        <ChoiceGroup
          legend="피부 타입"
          options={SKIN_TYPES}
          value={form.skinTypes}
          onChange={(skinTypes) => update({ skinTypes })}
        />
        <ChoiceGroup
          legend="기능성 화장품 구분"
          options={FUNCTIONAL_TYPES}
          value={form.functionalTypes}
          onChange={(functionalTypes) => update({ functionalTypes })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          {(
            [
              ['shelf', '사용기한(제조 후 개월)', 'shelfLife', shelf],
              ['opening', '개봉 후 사용기간(개월)', 'afterOpening', opening],
            ] as const
          ).map(([id, label, key, parsed]) => (
            <div key={id} className="space-y-1">
              <label htmlFor={id} className="block text-sm font-medium text-gray-800">
                {label}
              </label>
              <input
                id={id}
                inputMode="numeric"
                aria-invalid={touched && parsed === 'invalid' ? true : undefined}
                className="block min-h-11 w-full rounded-lg border border-gray-300 px-3"
                value={form[key]}
                onChange={(e) => update({ [key]: e.target.value } as Partial<FormState>)}
              />
              {touched && parsed === 'invalid' && (
                <p className="text-sm text-red-700">{monthError}</p>
              )}
            </div>
          ))}
        </div>
        <div className="space-y-1">
          <label htmlFor="usage" className="block text-sm font-medium text-gray-800">
            사용법
          </label>
          <textarea
            id="usage"
            rows={3}
            maxLength={5000}
            className={textAreaClass}
            value={form.usage}
            onChange={(e) => update({ usage: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="cautions" className="block text-sm font-medium text-gray-800">
            사용 시 주의사항
          </label>
          <textarea
            id="cautions"
            rows={3}
            maxLength={5000}
            className={textAreaClass}
            value={form.cautions}
            onChange={(e) => update({ cautions: e.target.value })}
          />
        </div>
        {submit.isError && (
          <Notice tone="error">{authErrorOf(submit.error, COSMETIC_ERROR_MESSAGES).message}</Notice>
        )}
        {submit.isSuccess && <Notice tone="success">제안을 보냈습니다. 검토 뒤 적용됩니다.</Notice>}
        <PrimaryButton type="submit" busy={submit.isPending}>
          {pending ? '제안 고치기' : '제안 보내기'}
        </PrimaryButton>
      </form>

      {info.data.proposals.some((p) => p.status !== 'pending') && (
        <section
          aria-labelledby="history"
          className="rounded-2xl border border-gray-200 bg-white p-6"
        >
          <h2 id="history" className="font-semibold text-gray-900">
            지난 제안
          </h2>
          <ul className="mt-3 divide-y divide-gray-100 text-sm">
            {info.data.proposals
              .filter((p) => p.status !== 'pending')
              .map((p) => (
                <li key={p.id} className="py-2">
                  <span className="font-medium">{PROPOSAL_STATUS_LABEL[p.status]}</span>{' '}
                  <span className="text-gray-600">{dateText(p.updatedAt)}</span>
                  {p.reviewNote && <p className="mt-1 text-gray-700">검토 의견: {p.reviewNote}</p>}
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}
