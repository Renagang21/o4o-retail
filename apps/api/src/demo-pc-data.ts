/**
 * 공용 체험 가상 PC 자료(o4o-management #45 8050460257 B안). 실제 PC·파일과 무관한 합성 자료다.
 * - 외부 AI PC 3개 도구가 공용 체험(보호 ON·Demo 매장·Demo 계정)에서만 이 자료를 읽는다(mcp/tools/pc-virtual.ts, 개발 1팀).
 * - 형식은 개발 1·2팀 합의: 장치 하나, 폴더 별칭, 파일(이름·수정일·머리글·행). 파일 이름은 연결 프로그램이 읽는 xlsx·csv·txt 만.
 * - 내용(입고예정표 품목·수량, 거래처 단가)은 개발 2팀: 기존 공개 시범매장 상품·시범 공급자 공급가와 맞춘다(test/demo-pc-data.test.ts 가 대조).
 *   가상 결과는 aiResult 를 거치지 않으므로 개인정보 모양(전화·이메일·번호)은 넣지 않는다.
 */
export interface DemoPcFile {
  folder: string;
  name: string;
  modifiedAt: string;
  header: string[];
  rows: (string | number)[][];
}

const FOLDER = '체험자료';
const SUPPLIER = 'retailtok 시범 공급자';

/** 입고예정표의 예상 품목·수량(시험·안내 대조용). inStore: 시범매장 취급상품에 있는가(없는 것 1개는 '취급상품에 없는 품목 찾기' 체험용) */
export const DEMO_PC_EXPECTED = [
  { name: '보리차 1L', quantity: 24, unit: '개', inStore: true, date: '2026-12-27' },
  { name: '생수 2L', quantity: 36, unit: '개', inStore: true, date: '2026-12-27' },
  { name: '볶은 옥수수차 20티백', quantity: 10, unit: '개', inStore: true, date: '2026-12-28' },
  { name: '건전지 AA 4입', quantity: 12, unit: '묶음', inStore: true, date: '2026-12-28' },
  { name: '현미 뻥튀기 100g', quantity: 20, unit: '봉', inStore: false, date: '2026-12-28' },
] as const;

/** 거래처 단가표(시범 공급자 공급가와 같은 값) */
export const DEMO_PC_PRICES = [
  { name: '보리차 1L', supplyPriceWon: 900 },
  { name: '생수 2L', supplyPriceWon: 500 },
  { name: '볶은 옥수수차 20티백', supplyPriceWon: 3100 },
  { name: '건전지 AA 4입', supplyPriceWon: 2600 },
] as const;

export const DEMO_PC: { device: { name: string; platform: 'virtual'; folders: string[] }; files: DemoPcFile[] } = {
  device: { name: '가상 체험 PC', platform: 'virtual', folders: [FOLDER] },
  files: [
    {
      folder: FOLDER,
      name: '입고예정표_체험.csv',
      modifiedAt: '2026-12-20T09:00:00.000Z',
      header: ['입고예정일', '공급자', '상품명', '수량', '단위'],
      rows: DEMO_PC_EXPECTED.map((p) => [p.date, SUPPLIER, p.name, p.quantity, p.unit]),
    },
    {
      folder: FOLDER,
      name: '거래처단가_체험.csv',
      modifiedAt: '2026-12-19T09:00:00.000Z',
      header: ['상품명', '공급가(원)'],
      rows: DEMO_PC_PRICES.map((p) => [p.name, p.supplyPriceWon]),
    },
  ],
};

/** 가상 결과임을 알리는 한 줄(모든 가상 응답에 붙는다) */
export const DEMO_PC_NOTICE = '가상 체험 PC입니다. 실제 PC에 연결되지 않으며 결과는 체험용 합성 자료입니다.';

/** 체험 업무 예시(목록 → 읽기 → 시범매장 취급상품과 비교). 안내·시험용 */
export const DEMO_PC_EXAMPLES = [
  `가상 체험 PC 의 '${FOLDER}' 폴더에 어떤 파일이 있는지 보여 줘`,
  `'${FOLDER}' 폴더의 입고예정표_체험.csv 를 읽어서 품목과 수량을 정리해 줘`,
  '입고예정표 품목 중 우리 매장 취급상품에 없는 것을 알려 줘',
] as const;
