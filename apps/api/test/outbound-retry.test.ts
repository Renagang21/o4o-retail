import { describe, expect, it } from 'vitest';
import { withConnectRetry } from '../src/http/outbound-retry.js';

/** 처음 n 번은 연결되지 않는(신호가 끊길 때까지 기다리는) 가짜 fetch */
function flaky(failures: number) {
  const calls: string[] = [];
  const fetch = (async (input: string | URL, init?: RequestInit) => {
    calls.push(String(input));
    if (calls.length <= failures) {
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('connect timeout'))));
    }
    return new Response('{"error":"invalid_grant"}', { status: 400 });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

describe('카카오 연결 재시도', () => {
  it('연결이 안 되면 다시 시도하고, 응답(400 포함)을 받으면 그대로 돌려준다', async () => {
    const f = flaky(2);
    const res = await withConnectRetry(f.fetch, { attemptMs: 20 })('https://kauth.kakao.com/oauth/token', { method: 'POST', body: 'a=1' });
    expect(res.status).toBe(400);
    expect(f.calls).toHaveLength(3);
  });

  it('세 번 모두 안 되면 실패로 끝낸다', async () => {
    const f = flaky(5);
    await expect(withConnectRetry(f.fetch, { attemptMs: 20 })('https://kauth.kakao.com/oauth/token', { method: 'POST', body: 'a=1' })).rejects.toThrow();
    expect(f.calls).toHaveLength(3);
  });

  it('응답을 받은 요청은 다시 보내지 않는다', async () => {
    const f = flaky(0);
    await withConnectRetry(f.fetch, { attemptMs: 20 })('https://kapi.kakao.com/v2/user/me');
    expect(f.calls).toHaveLength(1);
  });

  it('카카오가 아닌 주소는 손대지 않는다', async () => {
    const f = flaky(0);
    await withConnectRetry(f.fetch, { attemptMs: 20 })('https://oauth2.googleapis.com/token', { method: 'POST', body: 'a=1' });
    expect(f.calls).toHaveLength(1);
  });

  it('호출한 쪽이 취소하면 다시 시도하지 않는다', async () => {
    const f = flaky(5);
    const ac = new AbortController();
    const p = withConnectRetry(f.fetch, { attemptMs: 1000 })('https://kauth.kakao.com/oauth/token', { method: 'POST', body: 'a=1', signal: ac.signal });
    ac.abort();
    await expect(p).rejects.toThrow();
    expect(f.calls).toHaveLength(1);
  });
});
