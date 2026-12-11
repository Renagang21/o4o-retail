import { z } from 'zod';

/**
 * 엑셀·CSV 양식 기억(약국 file-understanding-core 의 '머리글 구조 지문'을 줄인 것).
 * 같은 머리글 구조의 파일을 다시 올리면 지난번 칸 맞춤을 사업체별로 불러온다.
 * - 지문: 머리글 이름을 정규화해 정렬한 목록(칸 순서가 바뀌어도 같은 양식). 서버가 sha256 으로 줄여 저장한다.
 * - 칸 맞춤은 칸 번호가 아니라 **머리글 이름**으로 저장한다(칸이 옮겨져도 맞는다).
 * - 머리글 없는 파일('A열' 같은 자리 이름)은 기억하지 않는다.
 */
export const sheetLayoutPurposes = ['listings', 'offers', 'sales', 'stock'] as const;
export type SheetLayoutPurpose = (typeof sheetLayoutPurposes)[number];

/** 비교용 머리글 이름: 앞뒤·중간 공백 없애고 소문자 */
export const normalizeHeaderName = (h: string) => h.normalize('NFC').replace(/\s+/g, '').toLowerCase();

/** 자리 이름('A열')만 있는 칸 */
export const isPlaceholderHeader = (h: string) => /^[A-Z]{1,3}열$/.test(h.trim());

/** 지문의 바탕(정규화·중복 제거·정렬한 이름). 기억할 수 없는 머리글이면 null */
export function layoutKeyOf(header: string[]): string[] | null {
  const names = header.map((h) => h ?? '').filter((h) => h.trim() !== '' && !isPlaceholderHeader(h));
  if (names.length < 2) return null;
  return [...new Set(names.map(normalizeHeaderName))].sort();
}

const headerList = z.array(z.string().max(200)).min(1).max(200);
/** 칸 이름(업무 칸 키) → 머리글 이름. 안 고른 칸은 빼고 보낸다 */
const mapping = z.record(z.string().regex(/^[a-zA-Z]{1,40}$/), z.string().min(1).max(200)).refine((m) => Object.keys(m).length <= 30, '칸이 너무 많습니다.');

export const sheetLayoutFindInput = z.object({ purpose: z.enum(sheetLayoutPurposes), header: headerList });
export const sheetLayoutSaveInput = z.object({ purpose: z.enum(sheetLayoutPurposes), header: headerList, mapping });
export type SheetLayoutSaveInput = z.infer<typeof sheetLayoutSaveInput>;

/** 저장한 칸 맞춤(머리글 이름)을 지금 파일의 칸 번호로. 없어진 머리글은 -1 */
export function mappingToColumns<K extends string>(header: string[], saved: Record<string, string>, keys: readonly K[]): Partial<Record<K, number>> {
  const index = new Map(header.map((h, i) => [normalizeHeaderName(h ?? ''), i] as const));
  const out: Partial<Record<K, number>> = {};
  for (const k of keys) {
    const name = saved[k];
    if (name === undefined) continue;
    out[k] = index.get(normalizeHeaderName(name)) ?? -1;
  }
  return out;
}

/** 지금 고른 칸 번호를 머리글 이름으로(안 고른 칸·자리 이름 칸은 뺀다) */
export function columnsToMapping(header: string[], cols: Record<string, number>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, i] of Object.entries(cols)) {
    const h = i >= 0 ? header[i] : undefined;
    if (h && h.trim() && !isPlaceholderHeader(h)) out[k] = h;
  }
  return out;
}
