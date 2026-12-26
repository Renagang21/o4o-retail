/*
 * Muse 심사 전용 가상 PC 자료(o4o-management #45 WO-RT-MUSE-VPC-01, 개발 2팀).
 * - 실제 PC·연결 프로그램·파일·작업 큐와 무관한 고정 합성 자료다. 서버 로직·판정은 없고 자료와 순수 함수만 둔다.
 *   누구에게 이 묶음을 쓰는지(고정 경영자·매장 쌍, sandbox, pc:use)는 개발 1팀 가상 처리기가 정한다.
 * - 품목·공급가는 Muse 심사 시드(scripts/muse-seed.ts MUSE_PRODUCTS)와 같다(시험이 대조한다). 공용 Demo 자료(demo-pc-data.ts)와 섞지 않는다.
 * - 결과는 연결 프로그램과 같은 모양이므로, 외부 AI 로 넘길 때는 기존 aiResult(pc-common.ts)를 그대로 거친다(연락처 가림·행 수 제한 동일).
 */
import { tableCsv, virtualPcResultFrom, type Table, type VirtualPcSet } from './demo-pc-data.js';

const PREFIX = '[Muse 심사]';
export const MUSE_PC_FOLDER = '입고';
const SUPPLIER = `${PREFIX} 시범 공급자`;

/** 입고예정표의 예상 품목·수량(시험 대조용). 모두 Muse 시범매장 취급상품이다 */
export const MUSE_PC_EXPECTED = [
  { name: `${PREFIX} 현미 누룽지 200g`, quantity: 12 },
  { name: `${PREFIX} 보리차 1L`, quantity: 24 },
  { name: `${PREFIX} 대나무 칫솔 2입`, quantity: 10 },
  { name: `${PREFIX} 건전지 AA 4입`, quantity: 8 },
] as const;

/** 거래처 단가표(Muse 시범 공급자 공급가와 같은 값, 시험 대조용) */
export const MUSE_PC_PRICES = [
  { name: `${PREFIX} 현미 누룽지 200g`, supplyPriceWon: 2800 },
  { name: `${PREFIX} 보리차 1L`, supplyPriceWon: 900 },
  { name: `${PREFIX} 대나무 칫솔 2입`, supplyPriceWon: 1900 },
  { name: `${PREFIX} 건전지 AA 4입`, supplyPriceWon: 2600 },
] as const;

const kstDate = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

function files(now: Date): Record<string, { modifiedAt: string; table: Table }> {
  const day = (n: number) => kstDate(new Date(now.getTime() + n * 86_400_000));
  return {
    '입고예정.csv': {
      modifiedAt: new Date(now.getTime() - 2 * 3600_000).toISOString(),
      table: {
        header: ['입고 예정일', '상품명', '수량', '공급자', '담당 연락처'],
        // 연락처는 가상 번호(외부 AI 결과에서는 aiResult 가 가린다)
        rows: MUSE_PC_EXPECTED.map((p, i) => [day(1 + (i % 2)), p.name, p.quantity, SUPPLIER, `010-0000-001${i}`]),
      },
    },
    '거래처단가.csv': {
      modifiedAt: new Date(now.getTime() - 26 * 3600_000).toISOString(),
      table: { header: ['상품명', '공급가(원)'], rows: MUSE_PC_PRICES.map((p) => [p.name, p.supplyPriceWon]) },
    },
  };
}

const result = virtualPcResultFrom(MUSE_PC_FOLDER, files);

/** Muse 심사 묶음: 가상 PC 표시·안내·예시·결과(files.list·excel.read 만) */
export const MUSE_PC_SET: VirtualPcSet = {
  key: 'muse-review',
  pc: { name: '가상 체험 PC (실제 PC 아님)', platform: 'virtual', online: true, agentVersion: 'virtual', folders: [MUSE_PC_FOLDER], virtual: true },
  notice:
    '가상 PC 체험입니다(Muse 심사용). 실제 매장 PC 에 연결하지 않고, 미리 만든 가상 입고예정표·거래처 단가표만 읽어 보여 줍니다. 파일 목록과 엑셀·CSV 읽기만 되며, 실제 파일·프로그램은 건드리지 않습니다.',
  examples: [
    `가상 PC 의 '${MUSE_PC_FOLDER}' 폴더에 어떤 파일이 있는지 보여 줘`,
    `'${MUSE_PC_FOLDER}' 폴더의 입고예정.csv 를 읽어서 품목과 수량을 정리해 줘`,
    '방금 읽은 결과를 다시 보여 줘',
  ],
  result,
};

/** 안내·시험용 CSV 글(내려받기·업로드 기능 없음) */
export function musePcCsv(file: string, now = new Date()): string | null {
  const f = files(now)[file];
  return f ? tableCsv(f.table) : null;
}
