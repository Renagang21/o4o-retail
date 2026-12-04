import { useLayoutEffect, useState } from 'react';

/**
 * 메일 링크의 1회용 토큰(`#token=…`)을 읽는다. query(`?token=`)는 읽지 않는다 —
 * fragment 는 HTTP 요청에 실리지 않아 서버 · 인프라 로그와 Referer 에 남지 않는다.
 *
 * 출처: o4o-약국 `services/web-neture/src/pages/auth/EmailAuthPages.tsx` @ 0471cc5f (readHashToken · useOneTimeToken)
 */
export function readHashToken(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  return new URLSearchParams(raw).get('token') || null;
}

/** 토큰을 메모리에 담은 직후 주소창 · 방문 기록에서 fragment 를 지운다. */
export function useOneTimeToken(): string | null {
  const [token] = useState(() => readHashToken(window.location.hash));
  useLayoutEffect(() => {
    const { hash, pathname, search } = window.location;
    if (hash) window.history.replaceState(window.history.state, '', `${pathname}${search}`);
  }, []);
  return token;
}
