import { STORE_SHARED_SERVICES, SharedServiceList } from '@o4o-retail/web-shared/SharedServices';

/** 함께 쓰는 서비스 — 강의 · 펀딩 · 인플루언서 캠페인(Neture). o4o-화장품은 연결만 한다. */
export function SharedServicesPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">함께 쓰는 서비스</h1>
        <p className="mt-1 text-sm text-gray-700">
          여러 업종 매장과 공급자가 함께 쓰는 서비스입니다.
        </p>
      </div>
      <SharedServiceList services={STORE_SHARED_SERVICES} />
    </div>
  );
}
