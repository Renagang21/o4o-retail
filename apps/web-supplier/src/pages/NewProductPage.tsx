import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice, PrimaryButton, TextField, TextLink } from '@o4o-retail/web-shared/ui';
import {
  SUPPLIER_ERROR_MESSAGES,
  createProductFromMaster,
  searchProductMasters,
  type ProductMaster,
} from '@/lib/supplier';

function parseWon(value: string): number | null {
  const digits = value.replace(/[,\s원]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** 표준 제품을 골라 내 공급 상품으로 등록. 등록 승인 · 공급 신청은 다음 단계. */
export function NewProductPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [master, setMaster] = useState<ProductMaster | null>(null);
  const [price, setPrice] = useState('');
  const [consumerPrice, setConsumerPrice] = useState('');
  const [touched, setTouched] = useState(false);

  const masters = useQuery({
    queryKey: ['product-masters', query],
    queryFn: () => searchProductMasters(query),
    enabled: query.length >= 2,
    retry: false,
  });

  const create = useMutation({
    mutationFn: createProductFromMaster,
    onSuccess: () => navigate('/products', { replace: true }),
  });

  const priceValue = parseWon(price);
  const consumerValue = consumerPrice.trim() ? parseWon(consumerPrice) : undefined;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (!master || priceValue == null || consumerValue === null) return;
    create.mutate({
      masterId: master.id,
      priceGeneral: priceValue,
      ...(consumerValue != null && { consumerReferencePrice: consumerValue }),
    });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">상품 등록</h1>
        <p className="mt-2 text-sm text-gray-700">
          공용 상품 DB 의 표준 제품을 골라 내 공급가를 정합니다. 등록 승인 뒤 화장품 매장에 공급
          신청할 수 있습니다.
        </p>
      </div>

      <section aria-labelledby="pick" className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 id="pick" className="font-semibold text-gray-900">
          1. 표준 제품 고르기
        </h2>
        {master ? (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-brand-50 p-3">
            <div>
              <p className="font-medium text-gray-900">{master.name}</p>
              <p className="text-xs text-gray-700">
                {[master.brand?.name, master.manufacturerName, master.specification]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <button
              type="button"
              className="min-h-11 text-sm font-medium underline"
              onClick={() => setMaster(null)}
            >
              다시 고르기
            </button>
          </div>
        ) : (
          <>
            <form
              className="mt-3 flex gap-2"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                setQuery(q.trim());
              }}
            >
              <label htmlFor="master-search" className="sr-only">
                표준 제품 검색
              </label>
              <input
                id="master-search"
                className="min-h-11 flex-1 rounded-lg border border-gray-300 px-3"
                placeholder="제품명 · 바코드 (2자 이상)"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <button
                type="submit"
                className="min-h-11 rounded-lg border border-gray-300 bg-white px-4 font-medium"
              >
                검색
              </button>
            </form>
            {masters.isFetching && <p className="mt-3 text-sm text-gray-700">찾는 중…</p>}
            {masters.isError && (
              <div className="mt-3">
                <Notice tone="error">{authErrorOf(masters.error).message}</Notice>
              </div>
            )}
            {masters.data && masters.data.length === 0 && (
              <p className="mt-3 text-sm text-gray-700">
                찾는 제품이 없습니다. 공용 상품 DB 에 없는 제품은 지금은 O4O 공급자
                화면(supplier.neture.co.kr)에서 직접 등록합니다.
              </p>
            )}
            {masters.data && masters.data.length > 0 && (
              <ul className="mt-3 divide-y divide-gray-100">
                {masters.data.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      className="flex min-h-11 w-full flex-col items-start px-2 py-2 text-left hover:bg-brand-50"
                      onClick={() => setMaster(m)}
                    >
                      <span className="font-medium text-gray-900">{m.name}</span>
                      <span className="text-xs text-gray-600">
                        {[m.brand?.name, m.manufacturerName, m.specification, m.barcode]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {touched && !master && (
          <p className="mt-2 text-sm text-red-700">표준 제품을 골라 주세요.</p>
        )}
      </section>

      <form
        className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5"
        onSubmit={onSubmit}
        noValidate
      >
        <h2 className="font-semibold text-gray-900">2. 가격</h2>
        <TextField
          label="공급가(원)"
          inputMode="numeric"
          required
          value={price}
          error={touched && priceValue == null ? '공급가를 1원 이상 숫자로 입력해 주세요.' : null}
          onChange={(e) => setPrice(e.target.value)}
        />
        <TextField
          label="소비자 참고가(원, 선택)"
          inputMode="numeric"
          value={consumerPrice}
          error={touched && consumerValue === null ? '숫자로 입력해 주세요.' : null}
          onChange={(e) => setConsumerPrice(e.target.value)}
        />
        {create.isError && (
          <Notice tone="error">{authErrorOf(create.error, SUPPLIER_ERROR_MESSAGES).message}</Notice>
        )}
        <PrimaryButton type="submit" busy={create.isPending}>
          등록 신청
        </PrimaryButton>
        <p className="text-center text-sm">
          <TextLink to="/products">취소</TextLink>
        </p>
      </form>
    </div>
  );
}
