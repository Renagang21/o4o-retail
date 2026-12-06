import { ACCOUNT_CENTER, type SharedServiceLink } from './site';

export { STORE_SHARED_SERVICES, SUPPLIER_SHARED_SERVICES } from './site';

/** 함께 쓰는 서비스 목록 — Neture 주소라 같은 계정으로 다시 로그인한다. */
export function SharedServiceList({ services }: { services: SharedServiceLink[] }) {
  return (
    <div className="space-y-3">
      <ul className="grid gap-3 sm:grid-cols-3">
        {services.map((s) => (
          <li
            key={s.title}
            className="flex flex-col rounded-2xl border border-gray-200 bg-white p-5"
          >
            <h3 className="font-semibold text-gray-900">{s.title}</h3>
            <p className="mt-1 flex-1 text-sm text-gray-700">{s.body}</p>
            {s.requires && <p className="mt-2 text-xs text-gray-600">필요: {s.requires}</p>}
            <a
              href={s.href}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex min-h-11 items-center font-medium text-brand-700 underline"
              aria-label={`${s.title} 열기 (새 창)`}
            >
              열기
            </a>
          </li>
        ))}
      </ul>
      <p className="text-sm text-gray-600">
        Neture 에서 운영하는 서비스라 같은 계정으로 한 번 더 로그인합니다.
        {services.some((s) => s.requires) && (
          <>
            {' '}
            회원 가입 승인은{' '}
            <a
              href={ACCOUNT_CENTER.signup}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-brand-700 underline"
            >
              Neture 계정 센터
            </a>
            에서 신청합니다.
          </>
        )}
      </p>
    </div>
  );
}
