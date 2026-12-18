/*
 * 카카오 로그인 서버 연결이 가끔 맺어지지 않는다(운영 2026-12-18: kauth.kakao.com 연결 10초 시간 초과 → 로그인 실패).
 * 같은 서버가 몇 분 전에는 정상 연결했으므로 간헐 문제로 보고, 카카오 주소로 가는 요청만
 * 한 번에 오래 기다리지 않고(시도마다 5초) 연결 실패일 때 두 번까지 다시 시도한다.
 * 응답을 받은 요청(4xx·5xx 포함)은 다시 보내지 않는다. 다른 주소의 요청은 그대로 둔다.
 */
const RETRY_HOSTS = new Set(['kauth.kakao.com', 'kapi.kakao.com']);
const ATTEMPT_MS = 5000;
const ATTEMPTS = 3;

type Fetch = typeof globalThis.fetch;

function hostOf(input: Parameters<Fetch>[0]): string | null {
  try {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** 다시 보내도 같은 본문이 나가는지(스트림 본문은 한 번만 읽힌다) */
const replayable = (body: unknown) => body == null || typeof body === 'string' || body instanceof URLSearchParams;

export function withConnectRetry(base: Fetch, opts: { attemptMs?: number; attempts?: number } = {}): Fetch {
  const attemptMs = opts.attemptMs ?? ATTEMPT_MS;
  const attempts = opts.attempts ?? ATTEMPTS;
  return async (input, init) => {
    const host = hostOf(input);
    if (!host || !RETRY_HOSTS.has(host) || typeof input !== 'string' && !(input instanceof URL) || !replayable(init?.body)) {
      return base(input, init);
    }
    let last: unknown;
    for (let i = 0; i < attempts; i++) {
      const timeout = AbortSignal.timeout(attemptMs);
      const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
      try {
        return await base(input, { ...init, signal });
      } catch (err) {
        // 호출한 쪽이 취소했으면 그대로 끝낸다
        if (init?.signal?.aborted) throw err;
        last = err;
      }
    }
    throw last;
  };
}

let installed = false;
/** 서버 시작 때 한 번 */
export function installOutboundRetry() {
  if (installed) return;
  installed = true;
  globalThis.fetch = withConnectRetry(globalThis.fetch.bind(globalThis));
}
