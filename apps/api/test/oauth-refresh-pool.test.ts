import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 갱신 토큰 줄 세우기가 DB 연결 풀을 막지 않는다(병합 검토 지적, R1-10 보완).
 * 운영처럼 작은 풀(DB_POOL_MAX)에서 풀 크기보다 많은 갱신 요청이 동시에 와도 모두 끝나야 한다.
 * 예전 구조(트랜잭션 잠금 연결을 잡은 채 인증 처리가 두 번째 연결을 기다림)는 여기서 영구 교착이 된다.
 */
const POOL = 2;
let t: Awaited<ReturnType<typeof createTestApp>>;
let gpt: ReturnType<typeof mcpClient>;
let owner: Client;

beforeAll(async () => {
  t = await createTestApp({ env: { DB_POOL_MAX: String(POOL) } });
  gpt = mcpClient(t, 'https://chatgpt.com/connector_platform_oauth_redirect');
  owner = await signUp(t, 'pool-owner');
});
afterAll(async () => {
  await t.app.close();
});

describe('작은 풀에서 동시 갱신', () => {
  it(`서로 다른 연결 ${POOL * 3}개와 같은 토큰 ${POOL * 2}번을 동시에 갱신해도 교착 없이 모두 200`, async () => {
    const conns: Awaited<ReturnType<typeof gpt.connect>>[] = [];
    for (let i = 0; i < POOL * 3; i++) conns.push(await gpt.connect(owner, 'retail:read offline_access'));
    const distinct = conns.map((c) => gpt.refresh(c.clientId, c.refreshToken!));
    const same = Array.from({ length: POOL * 2 }, () => gpt.refresh(conns[0]!.clientId, conns[0]!.refreshToken!));
    const all = await Promise.race([
      Promise.all([...distinct, ...same]),
      new Promise<'deadlock'>((r) => setTimeout(() => r('deadlock'), 20_000)),
    ]);
    expect(all).not.toBe('deadlock');
    for (const r of all as { status: number }[]) expect(r.status).toBe(200);
    // 풀이 살아 있다: 다른 API 도 바로 응답한다
    expect((await owner.request('GET', '/api/me')).status).toBe(200);
  }, 40_000);
});

describe('keyedQueue', () => {
  it('같은 키는 차례로, 다른 키는 동시에 돌고, 끝나면 비워진다(실패해도 다음 차례는 돈다)', async () => {
    const { keyedQueue } = await import('../src/http/keyed-queue.js');
    const q = keyedQueue();
    const log: string[] = [];
    const step = (name: string, ms: number, fail = false) => () =>
      new Promise<string>((res, rej) => {
        log.push(`${name}:start`);
        setTimeout(() => {
          log.push(`${name}:end`);
          if (fail) rej(new Error(name));
          else res(name);
        }, ms);
      });
    const a1 = q.run('a', step('a1', 30, true));
    const a2 = q.run('a', step('a2', 5));
    const b1 = q.run('b', step('b1', 5));
    await expect(a1).rejects.toThrow('a1');
    expect(await a2).toBe('a2');
    expect(await b1).toBe('b1');
    expect(log.indexOf('a2:start')).toBeGreaterThan(log.indexOf('a1:end'));
    expect(log.indexOf('b1:start')).toBeLessThan(log.indexOf('a1:end'));
    await new Promise((r) => setTimeout(r, 0));
    expect(q.size).toBe(0);
  });
});
