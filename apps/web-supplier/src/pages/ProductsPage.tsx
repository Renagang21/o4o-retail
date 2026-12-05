import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice } from '@o4o-retail/web-shared/ui';
import {
  SUPPLIER_ERROR_MESSAGES,
  kcosApprovalOf,
  listSupplierProducts,
  setKcosSupply,
  type SupplierProduct,
} from '@/lib/supplier';
import { won } from '@/lib/format';
import { useSupplier } from '@/supplier/supplierContext';

const REGISTRATION_TEXT: Record<SupplierProduct['approvalStatus'], string> = {
  PENDING: '등록 승인 대기',
  APPROVED: '등록 승인',
  REJECTED: '등록 반려',
};

const SUPPLY_TEXT: Record<string, { label: string; tone: string }> = {
  pending: { label: '공급 승인 대기', tone: 'bg-amber-50 text-amber-800' },
  approved: { label: '매장 공급 중', tone: 'bg-emerald-50 text-emerald-800' },
  rejected: { label: '공급 반려', tone: 'bg-red-50 text-red-800' },
  cancelled: { label: '공급 철회', tone: 'bg-gray-100 text-gray-700' },
};

function SupplyCell({ product }: { product: SupplierProduct }) {
  const client = useQueryClient();
  const approval = kcosApprovalOf(product);
  const active = approval && (approval.status === 'pending' || approval.status === 'approved');
  const mutation = useMutation({
    mutationFn: (enabled: boolean) => setKcosSupply(product, enabled),
    onSuccess: () => client.invalidateQueries({ queryKey: ['supplier', 'products'] }),
  });
  const canApply = product.approvalStatus === 'APPROVED' && product.isActive;
  const text = approval ? SUPPLY_TEXT[approval.status] : null;

  return (
    <div className="space-y-2">
      {text ? (
        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${text.tone}`}>
          {text.label}
        </span>
      ) : (
        <span className="text-xs text-gray-600">신청 안 함</span>
      )}
      {approval?.status === 'rejected' && approval.reason && (
        <p className="text-xs text-red-700">사유: {approval.reason}</p>
      )}
      <div>
        {active ? (
          <button
            type="button"
            className="min-h-11 text-sm font-medium text-gray-700 underline"
            disabled={mutation.isPending}
            onClick={() => {
              if (window.confirm('화장품 매장 공급을 철회할까요? 매장 목록에서 바로 빠집니다.'))
                mutation.mutate(false);
            }}
          >
            공급 철회
          </button>
        ) : (
          <button
            type="button"
            className="min-h-11 rounded-lg border border-brand-600 px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:border-gray-300 disabled:text-gray-500"
            disabled={!canApply || mutation.isPending}
            title={canApply ? undefined : '등록 승인 · 판매 중인 상품만 신청할 수 있습니다'}
            onClick={() => mutation.mutate(true)}
          >
            {approval ? '다시 신청' : '공급 신청'}
          </button>
        )}
      </div>
      {mutation.isError && (
        <p role="alert" className="text-xs text-red-700">
          {authErrorOf(mutation.error, SUPPLIER_ERROR_MESSAGES).message}
        </p>
      )}
    </div>
  );
}

export function ProductsPage() {
  const supplier = useSupplier();
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [query, setQuery] = useState('');
  const products = useQuery({
    queryKey: ['supplier', 'products', page, query],
    queryFn: () => listSupplierProducts({ page, keyword: query || undefined }),
    placeholderData: keepPreviousData,
    retry: false,
  });

  if (supplier.status !== 'ACTIVE') {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8">
        <Notice>공급자 승인이 끝난 뒤 상품을 관리할 수 있습니다.</Notice>
      </div>
    );
  }

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setQuery(keyword.trim());
  }

  const pagination = products.data?.pagination;

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">상품</h1>
        <Link
          to="/products/new"
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 font-semibold text-white hover:bg-brand-700"
        >
          상품 등록
        </Link>
      </div>
      <p className="text-sm text-gray-700">
        「공급 신청」은 화장품 매장(K-Cosmetics) 공급을 요청합니다. K-Cosmetics 운영자가 승인하면
        매장에 보입니다. 다른 업종 공급 설정은 바꾸지 않습니다.
      </p>

      <form className="flex gap-2" role="search" onSubmit={onSearch}>
        <label htmlFor="product-search" className="sr-only">
          상품 검색
        </label>
        <input
          id="product-search"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3"
          placeholder="상품명 검색"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <button
          type="submit"
          className="min-h-11 rounded-lg border border-gray-300 bg-white px-4 font-medium"
        >
          검색
        </button>
      </form>

      {products.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {products.isError && (
        <Notice tone="error">{authErrorOf(products.error, SUPPLIER_ERROR_MESSAGES).message}</Notice>
      )}
      {products.data && products.data.items.length === 0 && (
        <Notice>등록한 상품이 없습니다. 「상품 등록」으로 시작하세요.</Notice>
      )}

      {products.data && products.data.items.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {products.data.items.map((product) => (
            <li key={product.id} className="grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-start">
              <div className="flex gap-3">
                {product.primaryImageUrl ? (
                  <img
                    src={product.primaryImageUrl}
                    alt=""
                    className="h-16 w-16 shrink-0 rounded-lg border border-gray-100 object-cover"
                  />
                ) : (
                  <div aria-hidden="true" className="h-16 w-16 shrink-0 rounded-lg bg-gray-100" />
                )}
                <div className="min-w-0">
                  <p className="font-medium text-gray-900">{product.masterName ?? '(이름 없음)'}</p>
                  <p className="mt-1 text-sm text-gray-700">
                    공급가 {won(product.priceGeneral)} · {REGISTRATION_TEXT[product.approvalStatus]}
                    {!product.isActive && ' · 판매 중지'}
                  </p>
                  {product.approvalStatus === 'REJECTED' && product.registrationRejectionReason && (
                    <p className="mt-1 text-xs text-red-700">
                      반려 사유: {product.registrationRejectionReason}
                    </p>
                  )}
                </div>
              </div>
              <div className="space-y-2">
                <SupplyCell product={product} />
                {product.masterId && (
                  <Link
                    to={`/products/cosmetic/${product.masterId}?name=${encodeURIComponent(product.masterName ?? '')}`}
                    className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline-offset-2 hover:underline"
                  >
                    화장품 상품 정보
                  </Link>
                )}
                {product.masterId && (
                  <Link
                    to={`/products/${product.id}/materials?masterId=${product.masterId}&name=${encodeURIComponent(product.masterName ?? '')}`}
                    className="ml-3 inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline-offset-2 hover:underline"
                  >
                    매장 자료
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {pagination && pagination.totalPages > 1 && (
        <nav aria-label="쪽" className="flex items-center justify-center gap-3">
          <button
            type="button"
            className="min-h-11 rounded-lg border border-gray-300 bg-white px-4 disabled:opacity-50"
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
            className="min-h-11 rounded-lg border border-gray-300 bg-white px-4 disabled:opacity-50"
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
