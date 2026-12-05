import { useEffect } from 'react';
import { accountCenterUrl, leaveTo } from '@/lib/leave';

/**
 * 가입 · 메일 확인 · 비밀번호 찾기/재설정은 o4o-약국과 같이 Neture 계정 센터에서 한다.
 * 예전 주소(또는 메일 링크)로 들어오면 같은 경로로 넘기고, 쿼리와 fragment(토큰)는 그대로 붙인다.
 */
export function AccountCenterRedirect({ path }: { path: string }) {
  const target = accountCenterUrl(path, window.location.search, window.location.hash);
  useEffect(() => {
    leaveTo(target);
  }, [target]);
  return (
    <section className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-xl font-bold text-gray-900">Neture 계정 센터로 이동합니다</h1>
      <p className="mt-3 text-gray-600">
        계정 · 약관은 Neture에서 통합 관리합니다. 자동으로 넘어가지 않으면{' '}
        <a className="font-semibold text-brand-700 underline" href={target}>
          여기를 눌러 주세요
        </a>
        .
      </p>
    </section>
  );
}
