import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
/**
 * 공용 Demo 가상 PC 체험 자료(o4o-management #45 8050460257 B안, 개발 2팀) 회귀 시험.
 * 고정 성공 문구가 아니라 자료 값(품목·수량·단가)과 결과가 맞는지, 실제 연결 프로그램이 같은 CSV 를 읽었을 때와 같은 모양인지 본다.
 * 실제 PC·서버·DB 없이 돈다. 값은 모두 가상.
 */
import {
  DEMO_PC,
  DEMO_PC_EXAMPLES,
  DEMO_PC_EXPECTED,
  DEMO_PC_FOLDER,
  DEMO_PC_NOTICE,
  DEMO_PC_PRICES,
  demoPcCsv,
  demoPcResult,
} from '../src/demo-pc-data.js';
import { AI_PC_TASKS, aiResult } from '../src/mcp/tools/pc-common.js';
import { DEMO_PRODUCTS } from '../src/scripts/retailtok-seed.js';

const NOW = new Date('2026-12-25T03:00:00Z');
type Read = { file: string; header: string[]; rows: string[][]; totalRows: number; truncated: boolean; personalInfoMasked?: boolean };

describe('가상 PC 표시·안내', () => {
  it('이름·표시·안내 모두 실제 PC 가 아님을 드러내고, 폴더는 하나뿐이다', () => {
    expect(DEMO_PC.virtual).toBe(true);
    expect(DEMO_PC.name).toContain('실제 PC 아님');
    expect(DEMO_PC.folders).toEqual([DEMO_PC_FOLDER]);
    expect(DEMO_PC_NOTICE).toMatch(/가상/);
    expect(DEMO_PC_NOTICE).toMatch(/실제 매장 PC 에 연결하지 않/);
    // 업무 예시는 지원하는 두 업무(목록·읽기)와 비교만 다룬다
    expect(DEMO_PC_EXAMPLES).toHaveLength(3);
    expect(DEMO_PC_EXAMPLES.join(' ')).toContain('입고예정.csv');
  });
});

describe('자료 값 대조', () => {
  it('입고예정표 품목·수량이 예상값과 같고, 취급 여부가 시범매장 상품과 맞는다', () => {
    const r = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '입고예정.csv' }, NOW) as unknown as Read;
    const nameAt = r.header.indexOf('상품명');
    const qtyAt = r.header.indexOf('수량');
    expect(nameAt).toBeGreaterThanOrEqual(0);
    expect(r.rows.map((row) => ({ name: row[nameAt], quantity: Number(row[qtyAt]) }))).toEqual(DEMO_PC_EXPECTED.map(({ name, quantity }) => ({ name, quantity })));
    expect(r.totalRows).toBe(DEMO_PC_EXPECTED.length);
    const store = new Set<string>(DEMO_PRODUCTS.map((p) => p.name));
    for (const p of DEMO_PC_EXPECTED) expect(store.has(p.name), p.name).toBe(p.inStore);
    // 합계: 체험 질문 "모두 몇 개 들어오나" 의 답
    expect(r.rows.reduce((s, row) => s + Number(row[qtyAt]), 0)).toBe(102);
  });

  it('거래처 단가표가 시범 공급자 공급가와 같다', () => {
    const r = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '거래처단가.csv' }, NOW) as unknown as Read;
    const supply = new Map<string, number>(DEMO_PRODUCTS.map((p) => [p.name, p.supplyPriceWon]));
    expect(r.rows.map(([n, w]) => [n, Number(w)])).toEqual(DEMO_PC_PRICES.map((p) => [p.name, p.supplyPriceWon]));
    for (const p of DEMO_PC_PRICES) expect(supply.get(p.name), p.name).toBe(p.supplyPriceWon);
  });

  it('요청마다 그 요청의 파일·행 수대로 답한다(공유 계정에서 다른 요청 결과와 섞이지 않음)', () => {
    const a = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '입고예정.csv', maxRows: 2 }, NOW) as unknown as Read;
    const b = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '거래처단가.csv' }, NOW) as unknown as Read;
    const c = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '입고예정.csv', maxRows: 2 }, NOW) as unknown as Read;
    expect(a).toMatchObject({ file: '입고예정.csv', totalRows: 5, truncated: true });
    expect(a.rows).toHaveLength(2);
    expect(b).toMatchObject({ file: '거래처단가.csv', truncated: false });
    expect(c).toEqual(a); // 같은 요청은 같은 결과
    a.rows[0]![1] = '바뀜'; // 받은 쪽이 고쳐도 다음 결과는 그대로
    expect((demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '입고예정.csv', maxRows: 2 }, NOW) as unknown as Read).rows[0]![1]).toBe('보리차 1L');
  });

  it('파일 목록: 두 파일, 형식 거르기, 최근 수정 순', () => {
    const all = demoPcResult('files.list', { folder: DEMO_PC_FOLDER }, NOW) as { files: { name: string; modifiedAt: string }[]; total: number };
    expect(all.files.map((f) => f.name)).toEqual(['입고예정.csv', '거래처단가.csv']);
    expect(all.total).toBe(2);
    expect(all.files[0]!.modifiedAt > all.files[1]!.modifiedAt).toBe(true);
    expect((demoPcResult('files.list', { folder: DEMO_PC_FOLDER, extension: 'xlsx' }, NOW) as { files: unknown[] }).files).toEqual([]);
  });
});

describe('외부 AI 결과 계층(aiResult) 그대로', () => {
  it('연락처는 가리고, 행 수 제한·가림 표시가 붙는다', () => {
    const raw = demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '입고예정.csv' }, NOW);
    const ai = aiResult('excel.read', raw as Record<string, unknown>) as unknown as Read;
    const phoneAt = ai.header.indexOf('담당 연락처');
    expect(ai.rows.every((row) => row[phoneAt] === '[가림]')).toBe(true);
    expect(ai.personalInfoMasked).toBe(true);
    expect(JSON.stringify(ai)).not.toMatch(/010-0000/);
    const list = aiResult('files.list', demoPcResult('files.list', { folder: DEMO_PC_FOLDER }, NOW) as Record<string, unknown>);
    expect(list).toMatchObject({ folder: DEMO_PC_FOLDER, total: 2, onlySpreadsheets: true });
  });
});

describe('지원 범위 밖은 오류 모양(실제 실행으로 넘기지 않게)', () => {
  it('목록·읽기 밖의 업무, 다른 폴더, 없는 파일', () => {
    for (const kind of AI_PC_TASKS.filter((k) => k !== 'files.list' && k !== 'excel.read')) {
      expect(demoPcResult(kind, { folder: DEMO_PC_FOLDER })).toMatchObject({ error: { code: 'DEMO_PC_UNSUPPORTED' } });
    }
    expect(demoPcResult('system.info', {})).toMatchObject({ error: { code: 'DEMO_PC_UNSUPPORTED' } });
    expect(demoPcResult('files.list', { folder: '바탕화면' })).toMatchObject({ error: { code: 'PC_FOLDER_UNKNOWN' } });
    expect(demoPcResult('excel.read', { folder: DEMO_PC_FOLDER, file: '../비밀.csv' })).toMatchObject({ error: { code: 'PC_FILE_NOT_FOUND' } });
    expect(demoPcResult('excel.read', { folder: DEMO_PC_FOLDER })).toMatchObject({ error: { code: 'PC_FILE_NOT_FOUND' } });
  });
});

describe('실제 연결 프로그램과 같은 모양(기존 합성 CSV 시험 재사용)', () => {
  let folder: string;
  let agent: { runTask: (config: unknown, kind: string, input: unknown) => Promise<Record<string, unknown>> };
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'demo-pc-'));
    agent = await import(/* @vite-ignore */ new URL('../../pc-agent/agent.mjs', import.meta.url).href);
    for (const file of ['입고예정.csv', '거래처단가.csv']) {
      await writeFile(join(folder, file), `\uFEFF${demoPcCsv(file, NOW)}\n`);
    }
    await utimes(join(folder, '거래처단가.csv'), new Date(NOW.getTime() - 26 * 3600_000), new Date(NOW.getTime() - 26 * 3600_000));
  });
  afterAll(async () => rm(folder, { recursive: true, force: true }));

  it('같은 CSV 를 실제 연결 프로그램으로 읽은 결과와 가상 결과가 외부 AI 에서 같게 보인다', async () => {
    const config = { folders: { [DEMO_PC_FOLDER]: folder } };
    for (const [file, maxRows] of [['입고예정.csv', 3], ['입고예정.csv', undefined], ['거래처단가.csv', undefined]] as const) {
      const input = { folder: DEMO_PC_FOLDER, file, ...(maxRows ? { maxRows } : {}) };
      const real = aiResult('excel.read', await agent.runTask(config, 'excel.read', input));
      const virtual = aiResult('excel.read', demoPcResult('excel.read', input, NOW) as Record<string, unknown>);
      expect(virtual, `${file} ${maxRows}`).toEqual(real);
    }
    const realList = aiResult('files.list', await agent.runTask(config, 'files.list', { folder: DEMO_PC_FOLDER })) as { files: { name: string }[]; total: number };
    const virtualList = aiResult('files.list', demoPcResult('files.list', { folder: DEMO_PC_FOLDER }, NOW) as Record<string, unknown>) as typeof realList;
    expect(virtualList.files.map((f) => f.name)).toEqual(realList.files.map((f) => f.name));
    expect(virtualList.total).toBe(realList.total);
  });
});
