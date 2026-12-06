import { Link } from 'react-router-dom';
import { useSession } from '@o4o-retail/web-shared/session';
import { ACCOUNT_CENTER, siteHost } from '@o4o-retail/web-shared/site';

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

const START = [
  {
    title: '계정 만들기',
    body: '회원가입 · 이메일 확인. O4O(Neture) 계정이 있으면 그대로 로그인합니다.',
  },
  {
    title: '매장 · 공급자 신청',
    body: '매장 화면에서 매장 가입을, 공급자 화면에서 공급자 등록을 합니다.',
  },
  {
    title: '운영자 승인',
    body: 'K-Cosmetics 운영자가 확인한 뒤 승인합니다. 결과는 각 화면에서 봅니다.',
  },
  {
    title: '주문 · 자료 쓰기',
    body: '승인된 매장은 공급 상품을 주문하고 매장용 홍보 자료를 씁니다.',
  },
];

const AREAS = [
  { name: '매장', host: siteHost('store'), body: '매장 가입 신청 · 상품 주문 · 홍보 자료' },
  {
    name: '공급자',
    host: siteHost('supplier'),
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
                <a
                  href={ACCOUNT_CENTER.signup}
                  className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700"
                >
                  회원가입
                </a>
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

      <section aria-labelledby="start" className="mx-auto max-w-5xl px-4 pb-12">
        <h2 id="start" className="text-xl font-bold text-gray-900">
          이렇게 시작합니다
        </h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {START.map((step, index) => (
            <li key={step.title} className="rounded-2xl border border-gray-200 bg-white p-5">
              <p className="text-sm font-semibold text-brand-700">{index + 1}단계</p>
              <h3 className="mt-1 font-semibold text-gray-900">{step.title}</h3>
              <p className="mt-2 text-sm text-gray-700">{step.body}</p>
            </li>
          ))}
        </ol>
        <Link
          to="/guide"
          className="mt-4 inline-flex min-h-11 items-center font-medium text-brand-700 underline"
        >
          역할별 안내 · 자주 묻는 질문 보기
        </Link>
      </section>

      <section aria-labelledby="areas" className="mx-auto max-w-5xl px-4 pb-16">
        <h2 id="areas" className="text-xl font-bold text-gray-900">
          역할별 화면
        </h2>
        <p className="mt-2 text-sm text-gray-700">
          계정 하나로 가입한 뒤, 매장 또는 공급자 화면에서 따로 신청합니다.
        </p>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2">
          {AREAS.map((area) => (
            <li key={area.host} className="rounded-2xl border border-gray-200 bg-white p-5">
              <h3 className="font-semibold text-gray-900">
                <a className="underline-offset-2 hover:underline" href={`https://${area.host}`}>
                  {area.name} 화면
                </a>
              </h3>
              <p className="mt-1 text-xs text-gray-500">{area.host}</p>
              <p className="mt-2 text-sm text-gray-700">{area.body}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
