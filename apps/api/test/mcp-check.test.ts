import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';

/** scripts/mcp-check.mjs(PlayMCP 기준 점검·응답 시간)를 실제 서버(/mcp/play)에 돌려 본다 */
type App = Awaited<ReturnType<typeof createTestApp>>;
let t: App;
let base: string;

beforeAll(async () => {
  t = await createTestApp();
  base = await t.app.listen({ port: 0, host: '127.0.0.1' });
});
afterAll(async () => {
  await t.app.close();
});

describe('PlayMCP 점검 스크립트', () => {
  it('공통 17개 주소는 모든 점검을 통과한다(토큰 없이: 공개 도구·401)', async () => {
    const m = await import(pathToFileURL(resolve(__dirname, '../../../scripts/mcp-check.mjs')).href);
    const r = await m.checkMcp(`${base}/mcp/play`, { runs: 5 });
    expect(r.tools).toBe(17);
    expect(r.checks.filter((c: { ok: boolean }) => !c.ok)).toEqual([]);
    expect(r.checks.map((c: { name: string }) => c.name)).toEqual(
      expect.arrayContaining([expect.stringContaining('401'), expect.stringContaining('도구 수'), expect.stringContaining('응답 시간 find_stores'), expect.stringContaining('서버 처리 시간')]),
    );
    // 서버가 싣는 Server-Timing 으로 서버 처리·네트워크를 나누고, 첫 호출과 p95·p99 를 낸다
    const f = r.latency.find_stores;
    expect(f).toMatchObject({ runs: 5, failed: 0, first: { up: expect.any(Number) }, total: { p95: expect.any(Number), p99: expect.any(Number) }, server: { avg: expect.any(Number) }, network: { avg: expect.any(Number) } });
    expect(f.server.avg).toBeLessThanOrEqual(f.total.avg);
  });

  it('retailtok 서비스 주소(/mcp)도 모든 점검을 통과한다(설명의 서비스 이름은 retailtok(리테일톡))', async () => {
    const rt = await createTestApp({ env: { APP_SERVICE: 'retailtok' } });
    try {
      const rtBase = await rt.app.listen({ port: 0, host: '127.0.0.1' });
      const m = await import(pathToFileURL(resolve(__dirname, '../../../scripts/mcp-check.mjs')).href);
      const r = await m.checkMcp(`${rtBase}/mcp`, { runs: 2 });
      expect(r.tools).toBe(17);
      expect(r.checks.filter((c: { ok: boolean }) => !c.ok)).toEqual([]);
    } finally {
      await rt.app.close();
    }
  });

  it('ChatGPT 심사본(/mcp, 55개)은 PlayMCP 기준을 통과하지 못한다(도구 수·인증)', async () => {
    const m = await import(pathToFileURL(resolve(__dirname, '../../../scripts/mcp-check.mjs')).href);
    const r = await m.checkMcp(`${base}/mcp`, { runs: 1 });
    expect(r.checks.find((c: { name: string }) => c.name.startsWith('initialize')).ok).toBe(false);
  });
});
