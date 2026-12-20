import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 매장 PC 로 읽은 판매 자료가 파일 끝까지 읽혔을 때만 기간 기록을 바꾼다(#37, 실제 연결 프로그램·가상 CSV).
 * PC 엑셀 읽기 → 판매·재고 수집으로 보내기(업무 id) → 가져오기 → 그 기간 교체 경로를 재현한다.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let server: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let agent: any;

const kstToday = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
  server = await t.app.listen({ port: 0, host: '127.0.0.1' });
  process.env.O4O_AGENT_HOME = await mkdtemp(join(tmpdir(), 'o4o-agent-sd-'));
  agent = await import(/* @vite-ignore */ new URL('../../pc-agent/agent.mjs', import.meta.url).href);
});
afterAll(async () => {
  await t.app.close();
});

describe('매장 PC 판매 자료 잘림 방지', () => {
  it('끝까지 읽지 못한 표는 저장하지 않고 기존 기간 기록을 지키며, 끝까지 읽으면 바꾼다', async () => {
    const owner = await signUp(t, 'sdpc-owner');
    const org = await activeOrg(admin, owner, 'store', '가상 잘림 상회');
    await owner.request('POST', '/api/org/store-data/settings', { org, body: { enabled: true, collectAmount: false } });

    // PC 연결·지정·폴더 등록
    const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org });
    await agent.pair({ server, code: code.body.code, name: '카운터 PC' });
    const credential = (await agent.loadConnections()).find((c: { server: string }) => c.server === new URL(server).origin)!.credential as string;
    const dir = await mkdtemp(join(tmpdir(), 'o4o-pos-'));
    const config = { ...(await agent.loadConfig()), server, folders: { POS: dir } };

    const d1 = addDays(kstToday(), -2);
    const d2 = addDays(kstToday(), -1);
    // 가상 POS 내보내기: 날짜·상품명·수량. d2 의 마지막 줄들이 파일 끝에 있다
    const csv = (lines: [string, string, number][]) => '\uFEFF날짜,상품명,수량\n' + lines.map((l) => l.join(',')).join('\n') + '\n';
    const rowsOf = (n: number, day: string, start = 0): [string, string, number][] => Array.from({ length: n }, (_, i) => [day, `가상 상품 ${start + i}`, 1]);

    // 기존 정상 기록: d1·d2 각 1줄
    const base = await owner.request('POST', '/api/org/store-data/import', {
      org,
      body: { kind: 'sales', fileName: 'first.csv', from: d1, to: d2, rows: [{ day: d1, name: '기존 상품', qty: 3 }, { day: d2, name: '기존 상품', qty: 4 }] },
    });
    expect(base.status).toBe(200);

    const read = async (file: string, maxRows?: number) => {
      const j = await owner.request('POST', '/api/org/pc/jobs', { org, body: { requestId: randomUUID(), kind: 'excel.read', input: { folder: 'POS', file, ...(maxRows ? { maxRows } : {}) } } });
      await agent.pollOnce(config, credential);
      const got = await owner.request('GET', `/api/org/pc/jobs/${j.body.id}`, { org });
      expect(got.body.status).toBe('completed');
      return { id: j.body.id as string, result: got.body.result as { rows: string[][]; totalRows: number; truncated: boolean } };
    };
    // 화면이 보내는 것과 같은 모양: 읽어 온 줄을 그대로 판매 줄로
    const importFrom = (r: { id: string; result: { rows: string[][] } }) =>
      owner.request('POST', '/api/org/store-data/import', {
        org,
        body: { kind: 'sales', fileName: 'pos.csv', pcJobId: r.id, from: d1, to: d2, rows: r.result.rows.map(([day, name, qty]) => ({ day, name, qty: Number(qty) })) },
      });
    const exported = async () =>
      (await t.app.inject({ method: 'GET', url: `/api/org/store-data/export?kind=sales&from=${d1}&to=${d2}`, headers: { cookie: owner.cookies, 'x-org-id': org } })).body;

    // 1) 기본 한도(500) 경계: 정확히 500줄은 끝까지 읽은 것
    await writeFile(join(dir, 'exact500.csv'), csv([...rowsOf(250, d1), ...rowsOf(250, d2, 250)]));
    const exact = await read('exact500.csv');
    expect(exact.result).toMatchObject({ totalRows: 500, truncated: false });

    // 2) 501줄: 마지막 날(d2) 한 줄이 잘린다 → 저장하지 않고 기존 기록 그대로
    await writeFile(join(dir, 'pos501.csv'), csv([...rowsOf(250, d1), ...rowsOf(251, d2, 250)]));
    const cut = await read('pos501.csv');
    expect(cut.result).toMatchObject({ totalRows: 501, truncated: true });
    expect(cut.result.rows).toHaveLength(500);
    const before = await exported();
    const blocked = await importFrom(cut);
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.code).toBe('STORE_DATA_SOURCE_TRUNCATED');
    expect(blocked.body.error.message).toContain('501줄 중 앞 500줄');
    expect(await exported()).toBe(before);
    expect(before).toContain('기존 상품');

    // 잘림 표시가 사라진 요청(화면을 거치지 않음)도 서버가 업무 결과로 판단해 막는다 — 위 요청이 그 경우다(본문에 잘림 표시 없음)
    // 3) 파일 전체 다시 읽기(최대 2000줄) → 끝까지 읽혔으므로 저장되고 그 기간을 바꾼다
    const full = await read('pos501.csv', 2000);
    expect(full.result).toMatchObject({ totalRows: 501, truncated: false });
    const ok = await importFrom(full);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ items: 501, replaced: 2 });
    const after = await exported();
    expect(after).not.toContain('기존 상품');
    expect(after).toContain('가상 상품 500');

    // 4) 최대 한도(2000) 경계: 2000줄은 저장, 2001줄은 끝까지 읽을 수 없어 막는다
    await writeFile(join(dir, 'pos2000.csv'), csv([...rowsOf(1000, d1), ...rowsOf(1000, d2, 1000)]));
    const max = await read('pos2000.csv', 2000);
    expect(max.result).toMatchObject({ totalRows: 2000, truncated: false });
    expect((await importFrom(max)).status).toBe(200);
    await writeFile(join(dir, 'pos2001.csv'), csv([...rowsOf(1000, d1), ...rowsOf(1001, d2, 1000)]));
    const over = await read('pos2001.csv', 2000);
    expect(over.result).toMatchObject({ totalRows: 2001, truncated: true });
    const kept = await exported();
    expect((await importFrom(over)).body.error.code).toBe('STORE_DATA_SOURCE_TRUNCATED');
    expect(await exported()).toBe(kept);

    // 5) PC 를 거치지 않은 정상 가져오기는 그대로
    expect((await owner.request('POST', '/api/org/store-data/import', { org, body: { kind: 'sales', fileName: 'web.xlsx', from: d1, to: d1, rows: [{ name: '화면 상품', qty: 2 }] } })).status).toBe(200);
  });
});
