/*
 * 심사용 지정 쌍 가상 PC 자료(o4o-management #45 WO-RT-MUSE-VPC-01). **개발 2팀 소유 파일**: 아래 이름·모양만 1팀과의 약속이고,
 * 내용(폴더·파일·품목·안내 문구)은 2팀이 정한다. 누구에게 이 자료를 쓰는지(지정 경영자·매장 쌍 판정)는 1팀 review-virtual-pc.ts 몫이다.
 * - 실제 PC·연결 프로그램·파일·작업 큐와 무관한 고정 합성 자료다. 서버 로직은 없고 자료와 순수 함수만 둔다.
 * - 결과 모양은 demo-pc-data.ts·연결 프로그램과 같다(가상 처리기가 aiResult 로 줄인다).
 * - 품목·공급가는 Muse 심사 매장 상품 4종(scripts/muse-seed.ts MUSE_PRODUCTS)과 같다(시험이 대조한다). 공용 Demo 자료(demo-pc-data.ts)와 섞지 않는다.
 * - 읽기 두 업무(files.list·excel.read)만 된다. 값은 모두 가상(연락처도 가상 번호이고 외부 AI 결과에서는 aiResult 가 가린다).
 */
import type { DemoPcError } from './demo-pc-data.js';

export const REVIEW_PC_FOLDER = '입고';

export const REVIEW_PC = {
  name: '심사용 가상 PC (실제 PC 아님)',
  platform: 'virtual',
  online: true,
  agentVersion: 'virtual',
  folders: [REVIEW_PC_FOLDER],
  virtual: true,
} as const;

export const REVIEW_PC_NOTICE =
  '심사용 가상 PC 입니다. 실제 매장 PC 에 연결하지 않고, 미리 만든 가상 입고예정표·거래처 단가표만 읽어 보여 줍니다. 파일 목록과 엑셀·CSV 읽기만 되며, 실제 파일·프로그램은 건드리지 않습니다.';

/** 시연 예시(목록 → 읽기 → 결과 다시 보기, 지원 업무만) */
export const REVIEW_PC_EXAMPLES = [
  `가상 PC 의 '${REVIEW_PC_FOLDER}' 폴더에 어떤 파일이 있는지 보여 줘`,
  `'${REVIEW_PC_FOLDER}' 폴더의 입고예정.csv 를 읽어서 품목과 수량을 정리해 줘`,
  '방금 읽은 결과를 다시 보여 줘',
] as const;

const P = '[Muse 심사]';
/** 입고예정표 품목·수량(시험 대조용). Muse 상품 4종 */
export const REVIEW_PC_EXPECTED = [
  { name: `${P} 현미 누룽지 200g`, quantity: 12 },
  { name: `${P} 보리차 1L`, quantity: 24 },
  { name: `${P} 대나무 칫솔 2입`, quantity: 10 },
  { name: `${P} 건전지 AA 4입`, quantity: 12 },
] as const;

/** 거래처 단가표(Muse 시범 공급자 공급가와 같은 값, 시험 대조용) */
export const REVIEW_PC_PRICES = [
  { name: `${P} 현미 누룽지 200g`, supplyPriceWon: 2800 },
  { name: `${P} 보리차 1L`, supplyPriceWon: 900 },
  { name: `${P} 대나무 칫솔 2입`, supplyPriceWon: 1900 },
  { name: `${P} 건전지 AA 4입`, supplyPriceWon: 2600 },
] as const;

const SUPPLIER = `${P} 시범 공급자`;

type Table = { header: string[]; rows: (string | number)[][] };
const kstDate = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

function files(now: Date): Record<string, { modifiedAt: string; table: Table }> {
  const day = (n: number) => kstDate(new Date(now.getTime() + n * 86_400_000));
  return {
    '입고예정.csv': {
      modifiedAt: new Date(now.getTime() - 2 * 3600_000).toISOString(),
      table: {
        header: ['입고 예정일', '상품명', '수량', '공급자', '담당 연락처'],
        rows: REVIEW_PC_EXPECTED.map((p, i) => [day(1 + (i % 2)), p.name, p.quantity, SUPPLIER, `010-0000-001${i}`]),
      },
    },
    '거래처단가.csv': {
      modifiedAt: new Date(now.getTime() - 26 * 3600_000).toISOString(),
      table: { header: ['상품명', '공급가(원)'], rows: REVIEW_PC_PRICES.map((p) => [p.name, p.supplyPriceWon]) },
    },
  };
}

/** 가상 PC 업무 결과(files.list·excel.read). 그 밖의 업무·폴더·파일은 오류 모양 */
export function reviewPcResult(
  kind: string,
  input: { folder?: string; file?: string; maxRows?: number; extension?: string },
  now = new Date(),
): Record<string, unknown> | DemoPcError {
  if (kind !== 'files.list' && kind !== 'excel.read') {
    return { error: { code: 'DEMO_PC_UNSUPPORTED', message: '심사용 가상 PC 에서는 파일 목록(files.list)과 엑셀·CSV 읽기(excel.read)만 할 수 있습니다.' } };
  }
  if (input.folder !== REVIEW_PC_FOLDER) return { error: { code: 'PC_FOLDER_UNKNOWN', message: `가상 PC 에는 '${REVIEW_PC_FOLDER}' 폴더만 있습니다.` } };
  const all = files(now);
  if (kind === 'files.list') {
    const ext = input.extension?.toLowerCase();
    const list = Object.entries(all)
      .filter(([name]) => !ext || name.toLowerCase().endsWith(`.${ext}`))
      .map(([name, f]) => ({ name, modifiedAt: f.modifiedAt }));
    return { folder: REVIEW_PC_FOLDER, files: list, total: list.length };
  }
  const f = input.file ? all[input.file] : undefined;
  if (!f) return { error: { code: 'PC_FILE_NOT_FOUND', message: `가상 PC 의 '${REVIEW_PC_FOLDER}' 폴더에 그 파일이 없습니다: ${Object.keys(all).join(', ')}` } };
  const max = Math.min(input.maxRows ?? 500, 2000);
  // 실제 연결 프로그램은 CSV 칸을 모두 글자로 읽는다(papaparse). 같은 모양으로 낸다
  return {
    file: input.file,
    modifiedAt: f.modifiedAt,
    header: [...f.table.header],
    rows: f.table.rows.slice(0, max).map((r) => r.map(String)),
    totalRows: f.table.rows.length,
    truncated: f.table.rows.length > max,
  };
}

/** 안내·시험용 CSV 글(내려받기·업로드 기능 없음) */
export function reviewPcCsv(file: string, now = new Date()): string | null {
  const f = files(now)[file];
  if (!f) return null;
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [f.table.header, ...f.table.rows].map((r) => r.map(cell).join(',')).join('\n');
}
