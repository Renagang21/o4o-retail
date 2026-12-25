/**
 * 공용 체험 가상 PC 자료(o4o-management #45 8050460257 B안). 실제 PC·파일과 무관한 합성 자료다.
 * - 외부 AI PC 3개 도구가 공용 체험(보호 ON·Demo 매장·Demo 계정)에서만 이 자료를 읽는다(mcp/tools/pc-virtual.ts).
 * - 형식은 개발 1·2팀 합의: 장치 하나, 폴더 별칭, 파일(이름·수정일·머리글·행). 파일 이름은 연결 프로그램이 읽는 xlsx·csv·txt 만.
 * - 내용(입고예정표 품목·수량)은 개발 2팀이 정한다. 개인정보 모양(전화·이메일·번호)은 넣지 않는다.
 */
export interface DemoPcFile {
  folder: string;
  name: string;
  modifiedAt: string;
  header: string[];
  rows: (string | number)[][];
}

export const DEMO_PC: { device: { name: string; platform: 'virtual'; folders: string[] }; files: DemoPcFile[] } = {
  device: { name: '가상 체험 PC', platform: 'virtual', folders: ['체험자료'] },
  files: [
    {
      folder: '체험자료',
      name: '입고예정표_체험.csv',
      modifiedAt: '2026-12-20T09:00:00.000Z',
      header: ['입고예정일', '공급자', '상품명', '바코드', '수량', '단위', '단가'],
      rows: [
        ['2026-12-27', 'retailtok 시범 공급자', '보리차 1L', '8800000000011', 24, '개', 900],
        ['2026-12-27', 'retailtok 시범 공급자', '생수 2L', '8800000000028', 12, '개', 500],
        ['2026-12-28', 'retailtok 시범 공급자', '종이컵 50개입', '8800000000035', 10, '묶음', 1200],
      ],
    },
  ],
};

/** 가상 결과임을 알리는 한 줄(모든 가상 응답에 붙는다) */
export const DEMO_PC_NOTICE = '가상 체험 PC입니다. 실제 PC에 연결되지 않으며 결과는 체험용 합성 자료입니다.';
