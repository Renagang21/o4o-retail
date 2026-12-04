import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice } from '@o4o-retail/web-shared/ui';
import { won } from '@/lib/format';
import { STORE_ERROR_MESSAGES, listCatalog, type CatalogItem } from '@/lib/store';

function stockText(item: CatalogItem) {
  if (!item.trackInventory || item.availableQuantity == null) return null;
  return item.availableQuantity > 0 ? `재고 ${item.availableQuantity}개` : '품절';
}

/** 공급 상품 — 화장품 매장 운영자가 승인한 공급자 상품. */
export function CatalogPage() {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const catalog = useQuery({
    queryKey: ['store', 'catalog', search, page],
    queryFn: () => listCatalog({ page, search }),
    placeholderData: keepPreviousData,
  });

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setSearch(q.trim());
  }

  const pagination = catalog.data?.pagination;

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">공급 상품</h1>
        <p className="mt-1 text-sm text-gray-700">
          화장품 매장에 공급이 승인된 상품입니다. 상품을 누르면 성분 · 매장용 설명 · 영상을 봅니다.
        </p>
      </div>
      <form role="search" className="flex gap-2" onSubmit={onSearch}>
        <label htmlFor="catalog-search" className="sr-only">
          상품 검색
        </label>
        <input
          id="catalog-search"
          className="min-h-11 flex-1 rounded-lg border border-gray-300 px-3"
          placeholder="상품명"
          maxLength={100}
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

      {catalog.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {catalog.isError && (
        <Notice tone="error">{authErrorOf(catalog.error, STORE_ERROR_MESSAGES).message}</Notice>
      )}
      {catalog.data && catalog.data.items.length === 0 && (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
          {search ? '찾는 상품이 없습니다.' : '아직 공급되는 상품이 없습니다.'}
        </p>
      )}
      {catalog.data && catalog.data.items.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {catalog.data.items.map((item) => {
            const stock = stockText(item);
            return (
              <li key={item.offerId}>
                <Link
                  to={`/products/${item.offerId}`}
                  className="flex min-h-11 flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-brand-50"
                >
                  <span className="min-w-0">
                    <span className="block font-medium text-gray-900">{item.productName}</span>
                    <span className="mt-1 block text-sm text-gray-600">
                      {item.supplierName ?? '공급자'}
                      {stock && ` · ${stock}`}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold text-gray-900">
                    {won(item.unitPrice)}
                  </span>
                </Link>
              </li>
            );
          })}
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
