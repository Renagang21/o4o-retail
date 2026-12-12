import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, signUp } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * 운영처럼 작은 DB 연결 묶음(DB_POOL_MAX=2)에서 여러 연결의 도구 호출이 한꺼번에 와도
 * 호출 기록 쓰기가 업무 요청의 연결을 막지 않는다(병합·배포 검토 지적 2026-12-12).
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp({ env: { DB_POOL_MAX: '2' } });
});
afterAll(async () => {
  await t.app.close();
});

describe('작은 풀에서 호출 기록', () => {
  it('서로 다른 연결 6개 × 3회 동시 호출이 모두 200, 다른 API 도 바로 응답, 기록 실패 없음', async () => {
    const gpt = mcpClient(t, 'https://chatgpt.com/connector_platform_oauth_redirect');
    const owner = await signUp(t, 'aic-pool');
    const conns = [];
    for (let i = 0; i < 6; i++) conns.push(await gpt.connect(owner, 'retail:read'));
    const calls = conns.flatMap((c) => Array.from({ length: 3 }, () => gpt.rpc(c.accessToken, 'tools/call', { name: 'workspace', arguments: {} })));
    const all = await Promise.race([Promise.all(calls), new Promise<'stuck'>((r) => setTimeout(() => r('stuck'), 20_000))]);
    expect(all).not.toBe('stuck');
    for (const r of all as { status: number }[]) expect(r.status).toBe(200);
    expect((await owner.request('GET', '/api/me')).status).toBe(200);
    await t.aiUsage.flush();
    expect(t.aiUsage.stats.failed).toBe(0);
    // 일부는 건너뛸 수 있지만, 조용해진 뒤의 호출은 기록된다.
    // 기록 쓰기는 응답 뒤에 따로 돌므로, 다음 호출과 겹치면 풀이 바쁘다고 보고 건너뛸 수 있다(의도된 동작).
    // 그래서 한 연결씩 호출하고 쓰기가 끝난 뒤 다음 연결을 부른다.
    for (const c of conns) {
      await gpt.call(c.accessToken, 'workspace');
      await t.aiUsage.flush();
    }
    const list = (await owner.request('GET', '/api/me/ai-connections')).body as { lastCallOk: boolean | null }[];
    expect(list).toHaveLength(6);
    for (const s of list) expect(s.lastCallOk).toBe(true);
  }, 40_000);
});
