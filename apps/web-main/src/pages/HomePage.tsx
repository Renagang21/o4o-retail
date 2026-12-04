import { Link } from 'react-router-dom';
import { useSession } from '@o4o-retail/web-shared/session';

const STEPS = [
  {
    title: '공급 상품 조달',
    body: '화장품 공급자가 올린 상품을 매장에서 바로 보고 주문합니다. K-Cosmetics 운영자가 승인한 공급 상품만 보입니다.',
  },
  {
    title: '매장용 홍보 자료',
    body: '상품마다 공급자가 만든 매장용 설명과 사이니지 화면을 받아 매장에서 그대로 씁니다.',
  },
  {
    title: '화장품 상품 정보',
    body: '전성분 · 피부 타입 · 기능성 구분 · 사용기한을 상품 정보로 함께 확인합니다.',
  },
];

const AREAS = [
  { name: '매장', host: 'store.k-cosmetics.site', body: '매장 가입 신청 · 상품 주문 · 홍보 자료' },
  {
    name: '공급자',
    host: 'supplier.k-cosmetics.site',
    body: '상품 등록 · 주문 처리 · 매장용 자료',
  },
];

export function HomePage() {
  const { user } = useSession();
  return (
    <>
      <section className="bg-white">
        <div className="mx-auto max-w-5xl px-4 py-14 sm:py-20">
          <p className="text-sm font-semibold text-brand-700">
            화장품 · 뷰티 매장을 위한 O4O 서비스
          </p>
          <h1 className="mt-3 text-3xl font-bold leading-tight text-gray-900 sm:text-4xl">
            공급자의 화장품과 홍보 자료를
            <br />
            매장에서 바로
          </h1>
          <p className="mt-4 max-w-2xl text-base text-gray-700">
            K-Cosmetics 는 화장품 매장이 공급자의 상품을 조달하고, 공급자가 만든 매장용 홍보 자료를
            받아 쓰는 서비스입니다. 누구나 가입할 수 있습니다.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {user ? (
              <Link
                to="/account"
                className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700"
              >
                내 계정 보기
              </Link>
            ) : (
              <>
                <Link
                  to="/signup"
                  className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700"
                >
                  회원가입
                </Link>
                <Link
                  to="/login"
                  className="inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-5 font-semibold text-gray-800 hover:border-brand-500"
                >
                  로그인
                </Link>
              </>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="what" className="mx-auto max-w-5xl px-4 py-12">
        <h2 id="what" className="text-xl font-bold text-gray-900">
          무엇을 할 수 있나요
        </h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-3">
          {STEPS.map((step) => (
            <li key={step.title} className="rounded-2xl border border-gray-200 bg-white p-5">
              <h3 className="font-semibold text-gray-900">{step.title}</h3>
              <p className="mt-2 text-sm text-gray-700">{step.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="areas" className="mx-auto max-w-5xl px-4 pb-16">
        <h2 id="areas" className="text-xl font-bold text-gray-900">
          역할별 화면
        </h2>
        <p className="mt-2 text-sm text-gray-700">
          계정 하나로 가입한 뒤, 매장 또는 공급자 화면에서 따로 신청합니다. 각 화면은 차례로 엽니다.
        </p>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2">
          {AREAS.map((area) => (
            <li key={area.host} className="rounded-2xl border border-gray-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-gray-900">{area.name}</h3>
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">
                  준비 중
                </span>
              </div>
              <p className="mt-1 text-xs text-gray-500">{area.host}</p>
              <p className="mt-2 text-sm text-gray-700">{area.body}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
