import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, signUp } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 운영처럼 작은 DB 연결 묶음(DB_POOL_MAX=2)에서 외부 AI 호출 기록이 업무 요청을 막지 않는다(병합·배포 검토 지적 2026-12-12).
 *
 * 두 가지를 나눠 확인한다.
 * 1. 실제 동시 호출: 여러 연결의 호출이 한꺼번에 와도 업무 응답은 모두 성공하고, 다른 API 도 그 사이에 응답한다.
 *    이때 기록은 일부 건너뛸 수 있다(풀이 바쁘면 건너뜀 — 의도된 동작). 그래서 '모두 기록됨'은 요구하지 않고,
 *    쓰기 실패가 없고 남은 기록이 사실과 맞는지만 본다.
 * 2. 조용해진 뒤: 한 번에 하나씩 부르고 쓰기가 끝나기를 기다리면 모든 연결이 기록된다(건너뛴 기록이 다음 호출에 채워짐).
 *    기록 쓰기는 응답 뒤 따로 돌므로, 쉬지 않고 이어 부르면 다음 호출과 겹쳐 건너뛸 수 있다(#72 CI 간헐 실패 원인).
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let owner: Awaited<ReturnType<typeof signUp>>;
let gpt: ReturnType<typeof mcpClient>;
const conns: { accessToken: string }[] = [];

beforeAll(async () => {
  t = await createTestApp({ env: { DB_POOL_MAX: '2' } });
  gpt = mcpClient(t, 'https://chatgpt.com/connector_platform_oauth_redirect');
  owner = await signUp(t, 'aic-pool');
  for (let i = 0; i < 6; i++) conns.push(await gpt.connect(owner, 'retail:read'));
});
afterAll(async () => {
  await t.app.close();
});

type Row = { lastCallOk: boolean | null; lastCallAt: string | null };
const rows = async () => (await owner.request('GET', '/api/me/ai-connections')).body as Row[];

describe('작은 풀에서 호출 기록', () => {
  it('실제 동시 호출: 연결 6개 × 3회가 모두 200, 그 사이 다른 API 도 응답, 기록 쓰기 실패 없음, 남은 기록은 사실과 맞음', async () => {
    const before = { ...t.aiUsage.stats };
    const calls = conns.flatMap((c) => Array.from({ length: 3 }, () => gpt.rpc(c.accessToken, 'tools/call', { name: 'workspace', arguments: {} })));
    // 호출이 몰린 동안(끝나기 전에) 보낸 다른 API 요청도 막히지 않는다
    const meWhileBusy = owner.request('GET', '/api/me');
    const all = await Promise.race([Promise.all([Promise.all(calls), meWhileBusy]), new Promise<'stuck'>((r) => setTimeout(() => r('stuck'), 20_000))]);
    expect(all).not.toBe('stuck');
    const [results, me] = all as [{ status: number }[], { status: number }];
    expect(results).toHaveLength(18);
    for (const r of results) expect(r.status).toBe(200);
    expect(me.status).toBe(200);

    await t.aiUsage.flush();
    expect(t.aiUsage.stats.failed - before.failed).toBe(0);
    // 18건의 기록 요청은 쓰기·같은 결과 생략·바빠서 건너뜀·같은 연결 대기 합치기 중 하나로 처리된다(쓰기 횟수가 호출 수를 넘지 않음)
    expect(t.aiUsage.stats.written - before.written).toBeLessThanOrEqual(18);
    // 기록이 남은 연결은 모두 성공으로 남는다(실패로 잘못 남지 않음). 연결마다 한 줄
    const list = await rows();
    expect(list).toHaveLength(6);
    for (const s of list) {
      expect(s.lastCallOk === null || s.lastCallOk === true).toBe(true);
      if (s.lastCallOk) expect(s.lastCallAt).not.toBeNull();
    }
  }, 40_000);

  it('조용해진 뒤 한 번에 하나씩 부르면 모든 연결이 기록된다', async () => {
    for (const c of conns) {
      await gpt.call(c.accessToken, 'workspace');
      await t.aiUsage.flush();
    }
    const list = await rows();
    expect(list).toHaveLength(6);
    for (const s of list) expect(s.lastCallOk).toBe(true);
    expect(t.aiUsage.stats.failed).toBe(0);
  }, 40_000);
});
