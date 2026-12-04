/** 로그인 뒤 돌아갈 경로 — 이 사이트 안의 경로(`/…`)만 받는다. */
export function safeReturnPath(raw: string | null, fallback = '/account'): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\'))
    return fallback;
  return raw;
}
