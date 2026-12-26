/*
 * 심사용 지정 쌍 가상 PC 자료(o4o-management #45 WO-RT-MUSE-VPC-01). **개발 2팀 소유 파일**: 아래 이름·모양만 1팀과의 약속이고,
 * 내용(폴더·파일·품목·안내 문구)은 2팀이 정한다. 지금 내용은 1팀이 판정·시험을 위해 넣은 임시 최소 자료다.
 * - 실제 PC·연결 프로그램·파일·작업 큐와 무관한 고정 합성 자료다. 서버 로직은 없고 자료와 순수 함수만 둔다.
 * - 결과 모양은 demo-pc-data.ts·연결 프로그램과 같다(가상 처리기가 aiResult 로 줄인다).
 * - 품목은 Muse 심사 매장 상품 4종(scripts/muse-seed.ts MUSE_PRODUCTS)과 이름을 맞춘다. 값은 모두 가상.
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
  '심사용 가상 PC 입니다. 실제 매장 PC 에 연결하지 않고, 미리 만든 가상 입고예정표만 읽어 보여 줍니다. 실제 파일·프로그램은 건드리지 않습니다.';

const P = '[Muse 심사]';
/** 입고예정표 품목·수량(시험 대조용). Muse 상품 4종 */
export const REVIEW_PC_EXPECTED = [
  { name: `${P} 현미 누룽지 200g`, quantity: 12 },
  { name: `${P} 보리차 1L`, quantity: 24 },
  { name: `${P} 대나무 칫솔 2입`, quantity: 10 },
  { name: `${P} 건전지 AA 4입`, quantity: 12 },
] as const;

type Table = { header: string[]; rows: (string | number)[][] };
const kstDate = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

function files(now: Date): Record<string, { modifiedAt: string; table: Table }> {
  const day = (n: number) => kstDate(new Date(now.getTime() + n * 86_400_000));
  return {
    '입고예정.csv': {
      modifiedAt: new Date(now.getTime() - 2 * 3600_000).toISOString(),
      table: { header: ['입고 예정일', '상품명', '수량', '공급자'], rows: REVIEW_PC_EXPECTED.map((p, i) => [day(1 + (i % 2)), p.name, p.quantity, `${P} 시험 공급자`]) },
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
  return {
    file: input.file,
    modifiedAt: f.modifiedAt,
    header: [...f.table.header],
    rows: f.table.rows.slice(0, max).map((r) => r.map(String)),
    totalRows: f.table.rows.length,
    truncated: f.table.rows.length > max,
  };
}
