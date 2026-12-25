/*
 * 공용 Demo 가상 PC 체험 자료(o4o-management #45 8050460257 B안, 개발 2팀).
 * - 실제 PC·연결 프로그램·파일·작업 큐와 무관한 고정 합성 자료다. 서버 로직은 없고 자료와 순수 함수만 둔다.
 * - 결과는 연결 프로그램(agent.mjs)이 돌려주는 것과 같은 모양이므로, 외부 AI 로 넘길 때는 기존 aiResult(pc-common.ts)를 그대로
 *   거친다(연락처 가림·행 수 제한이 같게 적용된다). 가상 처리 분기(누가·언제 이 자료를 쓰는지)는 개발 1팀 몫이다.
 * - 품목은 기존 공개 시범매장(retailtok-seed DEMO_PRODUCTS) 상품명과 맞춘다(시험이 대조한다). 값은 모두 가상.
 */

export const DEMO_PC_FOLDER = '입고';

/** get_pc_connection 의 지정 PC 자리에 쓰는 가상 PC(실제 기기 아님을 이름·표시로 드러낸다) */
export const DEMO_PC = {
  name: '가상 체험 PC (실제 PC 아님)',
  platform: 'virtual',
  online: true,
  agentVersion: 'virtual',
  folders: [DEMO_PC_FOLDER],
  virtual: true,
} as const;

/** 가상 체험임을 알리는 안내(도구 결과의 안내 칸·웹 안내에 쓴다) */
export const DEMO_PC_NOTICE =
  '가상 PC 체험입니다. 실제 매장 PC 에 연결하지 않고, 미리 만든 가상 입고예정표만 읽어 보여 줍니다. 실제 파일·프로그램은 건드리지 않습니다.';

/** 체험 업무 예시(목록 → 읽기 → 시범매장 취급상품과 비교) */
export const DEMO_PC_EXAMPLES = [
  `가상 PC 의 '${DEMO_PC_FOLDER}' 폴더에 어떤 파일이 있는지 보여 줘`,
  `'${DEMO_PC_FOLDER}' 폴더의 입고예정.csv 를 읽어서 품목과 수량을 정리해 줘`,
  '입고예정표 품목 중 우리 매장 취급상품에 없는 것을 알려 줘',
] as const;

const SUPPLIER = 'retailtok 시범 공급자';

/** 입고예정표의 예상 품목·수량(시험 대조용). inStore: 시범매장 취급상품에 있는가 */
export const DEMO_PC_EXPECTED = [
  { name: '보리차 1L', quantity: 24, inStore: true },
  { name: '생수 2L', quantity: 36, inStore: true },
  { name: '볶은 옥수수차 20티백', quantity: 10, inStore: true },
  { name: '건전지 AA 4입', quantity: 12, inStore: true },
  { name: '현미 뻥튀기 100g', quantity: 20, inStore: false },
] as const;

/** 거래처 단가표(시범 공급자 공급가와 같은 값, 시험 대조용) */
export const DEMO_PC_PRICES = [
  { name: '보리차 1L', supplyPriceWon: 900 },
  { name: '생수 2L', supplyPriceWon: 500 },
  { name: '볶은 옥수수차 20티백', supplyPriceWon: 3100 },
  { name: '건전지 AA 4입', supplyPriceWon: 2600 },
] as const;

type Table = { header: string[]; rows: (string | number)[][] };

const kstDate = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

function files(now: Date): Record<string, { modifiedAt: string; table: Table }> {
  const day = (n: number) => kstDate(new Date(now.getTime() + n * 86_400_000));
  return {
    '입고예정.csv': {
      modifiedAt: new Date(now.getTime() - 2 * 3600_000).toISOString(),
      table: {
        header: ['입고 예정일', '상품명', '수량', '공급자', '담당 연락처'],
        // 연락처는 가상 번호(외부 AI 결과에서는 aiResult 가 가린다)
        rows: DEMO_PC_EXPECTED.map((p, i) => [day(1 + (i % 2)), p.name, p.quantity, SUPPLIER, `010-0000-000${i}`]),
      },
    },
    '거래처단가.csv': {
      modifiedAt: new Date(now.getTime() - 26 * 3600_000).toISOString(),
      table: { header: ['상품명', '공급가(원)'], rows: DEMO_PC_PRICES.map((p) => [p.name, p.supplyPriceWon]) },
    },
  };
}

export type DemoPcError = { error: { code: 'DEMO_PC_UNSUPPORTED' | 'PC_FOLDER_UNKNOWN' | 'PC_FILE_NOT_FOUND'; message: string } };

/**
 * 가상 PC 업무 결과. 연결 프로그램 결과와 같은 모양(files.list·excel.read)이고, 그 밖의 업무·폴더·파일은 오류 모양을 돌려준다
 * (부르는 쪽이 거절로 바꾸고 실제 실행으로 넘기지 않는다).
 */
export function demoPcResult(
  kind: string,
  input: { folder?: string; file?: string; maxRows?: number; extension?: string },
  now = new Date(),
): Record<string, unknown> | DemoPcError {
  if (kind !== 'files.list' && kind !== 'excel.read') {
    return { error: { code: 'DEMO_PC_UNSUPPORTED', message: '가상 PC 체험에서는 파일 목록(files.list)과 엑셀·CSV 읽기(excel.read)만 할 수 있습니다.' } };
  }
  if (input.folder !== DEMO_PC_FOLDER) {
    return { error: { code: 'PC_FOLDER_UNKNOWN', message: `가상 PC 에는 '${DEMO_PC_FOLDER}' 폴더만 있습니다.` } };
  }
  const all = files(now);
  if (kind === 'files.list') {
    const ext = input.extension?.toLowerCase();
    const list = Object.entries(all)
      .filter(([name]) => !ext || name.toLowerCase().endsWith(`.${ext}`))
      .map(([name, f]) => ({ name, modifiedAt: f.modifiedAt }));
    return { folder: DEMO_PC_FOLDER, files: list, total: list.length };
  }
  const f = input.file ? all[input.file] : undefined;
  if (!f) return { error: { code: 'PC_FILE_NOT_FOUND', message: `가상 PC 의 '${DEMO_PC_FOLDER}' 폴더에 그 파일이 없습니다: ${Object.keys(all).join(', ')}` } };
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

/** 체험자가 실제와 같은 형식의 파일을 직접 만들어 보고 싶을 때 보여 줄 CSV 글(내려받기·업로드 기능 없음, 안내·시험용) */
export function demoPcCsv(file: string, now = new Date()): string | null {
  const f = files(now)[file];
  if (!f) return null;
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [f.table.header, ...f.table.rows].map((r) => r.map(cell).join(',')).join('\n');
}
