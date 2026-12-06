import { Link } from 'react-router-dom';
import { SUPPLIER_SHARED_SERVICES, SharedServiceList } from '@o4o-retail/web-shared/SharedServices';
import { Notice } from '@o4o-retail/web-shared/ui';
import type { SupplierStatus } from '@/lib/supplier';
import { useSupplier } from '@/supplier/supplierContext';

const STATUS_TEXT: Record<SupplierStatus, { label: string; body: string }> = {
  PENDING: {
    label: '승인 대기',
    body: 'O4O 공급자 운영자가 등록 신청을 확인하고 있습니다. 승인되면 상품을 등록하고 화장품 매장에 공급 신청할 수 있습니다.',
  },
  ACTIVE: { label: '이용 중', body: '상품을 등록하고 화장품 매장에 공급 신청할 수 있습니다.' },
  INACTIVE: {
    label: '이용 중지',
    body: '공급자 이용이 중지된 상태입니다. O4O 공급자 운영자에게 문의해 주세요.',
  },
  REJECTED: {
    label: '반려',
    body: '공급자 등록 신청이 반려되었습니다. O4O 공급자 운영자에게 문의해 주세요.',
  },
};

const STEPS = [
  {
    title: '1. 상품 등록',
    body: '공용 상품 DB 의 표준 제품을 골라 내 공급가로 등록합니다. 등록 승인(O4O 공급자 운영) 뒤 공급할 수 있습니다.',
  },
  {
    title: '2. 화장품 매장 공급 신청',
    body: '상품마다 「화장품 매장 공급」을 신청합니다. K-Cosmetics 운영자가 승인하면 매장에 보입니다.',
  },
  {
    title: '3. 매장용 자료 · 주문 처리',
    body: '화장품 상품 정보는 제안하면 K-Cosmetics 운영자가 검토해 적용합니다. 매장용 설명은 O4O 운영에서 검수합니다. 주문이 오면 준비 · 출고를 처리합니다.',
  },
];

export function SupplierHomePage() {
  const supplier = useSupplier();
  const status = STATUS_TEXT[supplier.status] ?? { label: supplier.status, body: '' };
  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8">
      <section className="rounded-2xl border border-gray-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold text-gray-900">{supplier.name}</h1>
          <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700">
            {status.label}
          </span>
        </div>
        <p className="mt-3 text-sm text-gray-700">{status.body}</p>
        {supplier.status === 'ACTIVE' && (
          <Link
            to="/products"
            className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700"
          >
            상품 관리
          </Link>
        )}
        {supplier.status === 'ACTIVE' && supplier.missingActivationFields?.length ? (
          <div className="mt-4">
            <Notice>
              공급자 정보(사업자 · 배송 정보)를 아직 다 채우지 않았습니다. 지금은 O4O 공급자
              화면(supplier.neture.co.kr)에서 채울 수 있습니다.
            </Notice>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="steps">
        <h2 id="steps" className="text-lg font-bold text-gray-900">
          화장품 매장에 공급하는 순서
        </h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-3">
          {STEPS.map((step) => (
            <li key={step.title} className="rounded-2xl border border-gray-200 bg-white p-5">
              <h3 className="font-semibold text-gray-900">{step.title}</h3>
              <p className="mt-2 text-sm text-gray-700">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="shared" className="space-y-3">
        <h2 id="shared" className="text-lg font-bold text-gray-900">
          함께 쓰는 서비스
        </h2>
        <SharedServiceList services={SUPPLIER_SHARED_SERVICES} />
      </section>
    </div>
  );
}
