import { z } from 'zod';

/*
 * 매장 판매·재고 수집 (대표자 결정 12 A).
 * - POS 가 원본이다. O4O 는 POS 가 내보낸 엑셀·CSV, 매장 PC 자동화(excel.read) 결과, 쓸 수 있는 API 자료를
 *   날짜별 기록으로 모아 대시보드·판매 분석·발주 추천에 쓴다. 별도 POS 나 이중 재고 장부를 만들지 않는다.
 * - 같은 기간을 다시 가져오면 그 기간 기록을 통째로 바꾼다(POS 가 고친 내용이 그대로 반영된다).
 * - 경영자가 수집을 켜고, 받을 항목(판매 금액 포함 여부)을 정한다. 고객 개인정보 열은 받지 않는다:
 *   화면은 날짜·바코드/코드·상품명·수량·금액 열만 골라 보낸다.
 */

export const STORE_DATA_ROWS_MAX = 2000;
export const STORE_DATA_RANGE_MAX_DAYS = 92;
export const storeDataKinds = ['sales', 'stock'] as const;
export type StoreDataKind = (typeof storeDataKinds)[number];
export const storeDataKindLabel: Record<StoreDataKind, string> = { sales: '판매', stock: '재고' };

export const storeDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '날짜는 YYYY-MM-DD 로 적습니다')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), '없는 날짜입니다');

export const storeDataSettingsInput = z.object({
  enabled: z.boolean(),
  /** 판매 금액(매출액)도 받는가. 끄면 수량만 받는다 */
  collectAmount: z.boolean(),
});
export type StoreDataSettingsInput = z.infer<typeof storeDataSettingsInput>;

export const storeDataRow = z
  .object({
    /** 판매: 그날 판매 합계 줄의 날짜(기간이 하루면 생략 가능). 재고: 생략 */
    day: storeDay.optional(),
    barcode: z.string().trim().max(60).optional(),
    name: z.string().trim().max(200).optional(),
    qty: z.number().finite().min(-1_000_000).max(10_000_000),
    amountWon: z.number().int().min(-10_000_000_000).max(10_000_000_000).optional(),
  })
  .strict()
  .refine((r) => !!r.barcode || !!r.name, '바코드(코드) 또는 상품명이 필요합니다');
export type StoreDataRow = z.infer<typeof storeDataRow>;

export const storeDataImportInput = z
  .object({
    kind: z.enum(storeDataKinds),
    fileName: z.string().trim().min(1).max(200),
    /** 매장 PC 에서 읽은 표면 그 업무 id (출처 기록) */
    pcJobId: z.uuid().optional(),
    /** 이 기간의 기존 기록을 바꾼다. 재고는 from = to (그날 기준 재고) */
    from: storeDay,
    to: storeDay,
    rows: z.array(storeDataRow).min(1).max(STORE_DATA_ROWS_MAX),
  })
  .refine((v) => v.from <= v.to, { message: '시작일이 종료일보다 늦습니다', path: ['to'] })
  .refine((v) => v.kind !== 'stock' || v.from === v.to, { message: '재고는 하루 기준으로 가져옵니다', path: ['to'] })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < STORE_DATA_RANGE_MAX_DAYS, {
    message: `한 번에 ${STORE_DATA_RANGE_MAX_DAYS}일까지 가져옵니다`,
    path: ['to'],
  });
export type StoreDataImportInput = z.infer<typeof storeDataImportInput>;

export const storeDataSummaryQuery = z.object({ days: z.coerce.number().int().refine((v) => [7, 30, 90].includes(v)).default(30) });
export const storeDataRecommendQuery = z.object({
  /** 평균 판매량을 계산할 기간 */
  days: z.coerce.number().int().min(7).max(90).default(28),
  /** 몇 일치 재고를 갖출지 */
  coverDays: z.coerce.number().int().min(1).max(60).default(14),
});
export const storeDataExportQuery = z.object({ kind: z.enum(storeDataKinds).default('sales'), from: storeDay, to: storeDay });

/** 같은 상품을 묶는 열쇠: 표준 바코드 → 매장 코드 → 상품명 */
export function storeItemKey(gtin: string | null, barcode: string | undefined, name: string | undefined) {
  if (gtin) return `g:${gtin}`;
  if (barcode) return `c:${barcode}`;
  return `n:${(name ?? '').toLowerCase().replace(/\s+/g, '')}`;
}
