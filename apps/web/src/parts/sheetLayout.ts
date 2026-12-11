import { columnsToMapping, layoutKeyOf, mappingToColumns, type SheetLayoutPurpose } from '@o4o-retail/shared';
import { api } from '../api';

/**
 * 엑셀·CSV 양식 기억(사업체·용도별). 머리글 구조가 같은 파일을 다시 올리면 지난번 칸 맞춤을 불러온다.
 * 서버에는 머리글 이름만 보낸다(행 내용은 보내지 않는다). 실패해도 업무를 막지 않는다(자동 추정 그대로).
 */
export async function recallColumns<K extends string>(
  orgId: string,
  purpose: SheetLayoutPurpose,
  header: string[],
  guess: Record<K, number>,
): Promise<{ cols: Record<K, number>; remembered: boolean }> {
  if (!layoutKeyOf(header)) return { cols: guess, remembered: false };
  try {
    const res = await api<{ layout: { mapping: Record<string, string> } | null }>('/api/org/sheet-layouts/find', {
      method: 'POST',
      org: orgId,
      body: { purpose, header },
    });
    if (!res.layout) return { cols: guess, remembered: false };
    const saved = mappingToColumns(header, res.layout.mapping, Object.keys(guess) as K[]);
    const cols = { ...guess };
    let hit = false;
    for (const [k, i] of Object.entries(saved) as [K, number][]) {
      if (i >= 0) {
        cols[k] = i;
        hit = true;
      }
    }
    return { cols, remembered: hit };
  } catch {
    return { cols: guess, remembered: false };
  }
}

/** 업무가 성공한 뒤 이번 칸 맞춤을 기억한다(실패는 조용히 넘긴다) */
export function rememberColumns(orgId: string, purpose: SheetLayoutPurpose, header: string[], cols: Record<string, number>) {
  const mapping = columnsToMapping(header, cols);
  if (!layoutKeyOf(header) || Object.keys(mapping).length === 0) return;
  void api('/api/org/sheet-layouts', { method: 'POST', org: orgId, body: { purpose, header, mapping } }).catch(() => undefined);
}

export const REMEMBERED_NOTE = '지난번에 맞춘 칸을 불러왔습니다. 다르면 고쳐 주세요.';
