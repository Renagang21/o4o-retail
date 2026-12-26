import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
/**
 * 심사용 지정 쌍 가상 PC 자료(review-pc-data.ts, o4o-management #45 WO-RT-MUSE-VPC-01, 개발 2팀) 단위 시험.
 * 실제 PC·서버·DB 없이 자료 값이 Muse 심사 시드 상품과 맞는지, 공용 Demo 자료와 섞이지 않는지, 지원 범위(읽기 두 업무)와
 * 외부 AI 결과 계층(aiResult)·실제 연결 프로그램 결과 모양이 같은지 본다. 판정(누구에게 이 묶음을 쓰는지)은 개발 1팀 시험 몫이다. 값은 모두 가상.
 */
import { DEMO_PC_EXPECTED, DEMO_PC_NOTICE } from '../src/demo-pc-data.js';
import { REVIEW_PC, REVIEW_PC_EXAMPLES, REVIEW_PC_EXPECTED, REVIEW_PC_FOLDER, REVIEW_PC_NOTICE, REVIEW_PC_PRICES, reviewPcCsv, reviewPcResult } from '../src/review-pc-data.js';
import { AI_PC_TASKS, aiResult } from '../src/mcp/tools/pc-common.js';
import { MUSE_PREFIX, MUSE_PRODUCTS } from '../src/scripts/muse-seed.js';

const NOW = new Date('2026-12-27T03:00:00Z');
type Read = { file: string; header: string[]; rows: string[][]; totalRows: number; truncated: boolean; personalInfoMasked?: boolean };
const read = (file: string, extra: Record<string, unknown> = {}) => reviewPcResult('excel.read', { folder: REVIEW_PC_FOLDER, file, ...extra }, NOW) as unknown as Read;

describe('심사용 가상 PC 표시·안내', () => {
  it('실제 PC 가 아님과 심사용임을 드러내고, 폴더는 하나뿐이다', () => {
    expect(REVIEW_PC).toMatchObject({ virtual: true, platform: 'virtual', agentVersion: 'virtual', online: true });
    expect(REVIEW_PC.name).toContain('실제 PC 아님');
    expect(REVIEW_PC.folders).toEqual([REVIEW_PC_FOLDER]);
    expect(REVIEW_PC_NOTICE).toMatch(/심사용 가상 PC/);
    expect(REVIEW_PC_NOTICE).toMatch(/실제 매장 PC 에 연결하지 않/);
    expect(REVIEW_PC_NOTICE).toMatch(/파일 목록과 엑셀·CSV 읽기만/);
    // 예시는 목록 → 읽기 → 결과 다시 보기(지원 업무만)
    expect(REVIEW_PC_EXAMPLES).toHaveLength(3);
    expect(REVIEW_PC_EXAMPLES.join(' ')).toContain('입고예정.csv');
    expect(REVIEW_PC_EXAMPLES.join(' ')).not.toMatch(/창|웹|명령|삭제/);
  });
});

describe('Muse 시드 상품 4종과 대조', () => {
  it('입고예정표 품목이 Muse 시범매장 상품 4종과 같고(순서 포함), 수량은 예상값이다', () => {
    const r = read('입고예정.csv');
    const nameAt = r.header.indexOf('상품명');
    const qtyAt = r.header.indexOf('수량');
    const supplierAt = r.header.indexOf('공급자');
    expect(r.rows.map((row) => row[nameAt])).toEqual(MUSE_PRODUCTS.map((p) => p.name));
    expect(r.rows.map((row) => Number(row[qtyAt]))).toEqual(REVIEW_PC_EXPECTED.map((p) => p.quantity));
    expect(r.rows.every((row) => row[nameAt]!.startsWith(`${MUSE_PREFIX} `))).toBe(true);
    expect(new Set(r.rows.map((row) => row[supplierAt]))).toEqual(new Set([`${MUSE_PREFIX} 시범 공급자`]));
    expect(r.totalRows).toBe(4);
    expect(r.rows.reduce((s, row) => s + Number(row[qtyAt]), 0)).toBe(58);
  });

  it('거래처 단가표가 Muse 시범 공급자 공급가와 같다', () => {
    const r = read('거래처단가.csv');
    expect(r.rows.map(([n, w]) => [n, Number(w)])).toEqual(MUSE_PRODUCTS.map((p) => [p.name, p.supplyPriceWon]));
    expect(REVIEW_PC_PRICES.map((p) => [p.name, p.supplyPriceWon])).toEqual(MUSE_PRODUCTS.map((p) => [p.name, p.supplyPriceWon]));
  });

  it('공용 Demo(카카오 시범매장) 자료와 품목·안내가 섞이지 않는다', () => {
    const museNames = new Set<string>(REVIEW_PC_EXPECTED.map((p) => p.name));
    for (const p of DEMO_PC_EXPECTED) expect(museNames.has(p.name), p.name).toBe(false);
    expect(REVIEW_PC_NOTICE).not.toBe(DEMO_PC_NOTICE);
  });

  it('같은 요청은 같은 결과, 받은 쪽이 고쳐도 다음 결과는 그대로', () => {
    const a = read('입고예정.csv', { maxRows: 2 });
    expect(a).toMatchObject({ totalRows: 4, truncated: true });
    expect(a.rows).toHaveLength(2);
    expect(read('입고예정.csv', { maxRows: 2 })).toEqual(a);
    a.rows[0]![1] = '바뀜';
    expect(read('입고예정.csv', { maxRows: 2 }).rows[0]![1]).toBe(MUSE_PRODUCTS[0].name);
  });

  it('파일 목록: 두 파일, 형식 거르기, 최근 수정 순', () => {
    const all = reviewPcResult('files.list', { folder: REVIEW_PC_FOLDER }, NOW) as { folder: string; files: { name: string; modifiedAt: string }[]; total: number };
    expect(all.folder).toBe(REVIEW_PC_FOLDER);
    expect(all.files.map((f) => f.name)).toEqual(['입고예정.csv', '거래처단가.csv']);
    expect(all.total).toBe(2);
    expect(all.files[0]!.modifiedAt > all.files[1]!.modifiedAt).toBe(true);
    expect((reviewPcResult('files.list', { folder: REVIEW_PC_FOLDER, extension: 'xlsx' }, NOW) as { files: unknown[] }).files).toEqual([]);
  });
});

describe('지원 범위 밖은 오류 모양(실제 실행으로 넘기지 않게)', () => {
  it('목록·읽기 밖의 업무(창·웹 포함), 다른 폴더, 없는 파일·경로', () => {
    for (const kind of AI_PC_TASKS.filter((k) => k !== 'files.list' && k !== 'excel.read')) {
      expect(reviewPcResult(kind, { folder: REVIEW_PC_FOLDER }), kind).toMatchObject({ error: { code: 'DEMO_PC_UNSUPPORTED' } });
    }
    expect(reviewPcResult('system.info', {})).toMatchObject({ error: { code: 'DEMO_PC_UNSUPPORTED' } });
    expect(reviewPcResult('files.list', { folder: '바탕화면' })).toMatchObject({ error: { code: 'PC_FOLDER_UNKNOWN' } });
    expect(reviewPcResult('excel.read', { folder: REVIEW_PC_FOLDER, file: '../비밀.csv' })).toMatchObject({ error: { code: 'PC_FILE_NOT_FOUND' } });
    expect(reviewPcResult('excel.read', { folder: REVIEW_PC_FOLDER })).toMatchObject({ error: { code: 'PC_FILE_NOT_FOUND' } });
  });
});

describe('외부 AI 결과 계층(aiResult) 그대로', () => {
  it('연락처는 가리고 가림 표시가 붙으며, 목록은 표 파일만', () => {
    const ai = aiResult('excel.read', read('입고예정.csv') as unknown as Record<string, unknown>) as unknown as Read;
    const phoneAt = ai.header.indexOf('담당 연락처');
    expect(ai.rows.every((row) => row[phoneAt] === '[가림]')).toBe(true);
    expect(ai.personalInfoMasked).toBe(true);
    expect(JSON.stringify(ai)).not.toMatch(/010-0000/);
    const list = aiResult('files.list', reviewPcResult('files.list', { folder: REVIEW_PC_FOLDER }, NOW) as Record<string, unknown>);
    expect(list).toMatchObject({ folder: REVIEW_PC_FOLDER, total: 2, onlySpreadsheets: true });
  });
});

describe('실제 연결 프로그램과 같은 모양(합성 CSV)', () => {
  let folder: string;
  let agent: { runTask: (config: unknown, kind: string, input: unknown) => Promise<Record<string, unknown>> };
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'muse-pc-'));
    agent = await import(/* @vite-ignore */ new URL('../../pc-agent/agent.mjs', import.meta.url).href);
    for (const file of ['입고예정.csv', '거래처단가.csv']) await writeFile(join(folder, file), `\uFEFF${reviewPcCsv(file, NOW)}\n`);
    await utimes(join(folder, '거래처단가.csv'), new Date(NOW.getTime() - 26 * 3600_000), new Date(NOW.getTime() - 26 * 3600_000));
  });
  afterAll(async () => rm(folder, { recursive: true, force: true }));

  it('같은 CSV 를 실제 연결 프로그램으로 읽은 결과와 Muse 가상 결과가 외부 AI 에서 같게 보인다', async () => {
    const config = { folders: { [REVIEW_PC_FOLDER]: folder } };
    for (const [file, maxRows] of [['입고예정.csv', 2], ['입고예정.csv', undefined], ['거래처단가.csv', undefined]] as const) {
      const input = { folder: REVIEW_PC_FOLDER, file, ...(maxRows ? { maxRows } : {}) };
      const real = aiResult('excel.read', await agent.runTask(config, 'excel.read', input));
      const virtual = aiResult('excel.read', reviewPcResult('excel.read', input, NOW) as Record<string, unknown>);
      expect(virtual, `${file} ${maxRows}`).toEqual(real);
    }
    const realList = aiResult('files.list', await agent.runTask(config, 'files.list', { folder: REVIEW_PC_FOLDER })) as { files: { name: string }[]; total: number };
    const virtualList = aiResult('files.list', reviewPcResult('files.list', { folder: REVIEW_PC_FOLDER }, NOW) as Record<string, unknown>) as typeof realList;
    expect(virtualList.files.map((f) => f.name)).toEqual(realList.files.map((f) => f.name));
    expect(virtualList.total).toBe(realList.total);
  });
});
