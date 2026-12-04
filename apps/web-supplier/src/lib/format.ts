export const won = (value: number | null | undefined) =>
  value == null ? '—' : `${Number(value).toLocaleString('ko-KR')}원`;

export const dateText = (iso: string) =>
  new Date(iso).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });

/** 금액 입력 → 원(쉼표 · 공백 · '원' 허용). 1원 이상 정수가 아니면 null. */
export function parseWon(value: string): number | null {
  const n = parseCount(value);
  return n != null && n > 0 ? n : null;
}

/** 0 이상 정수 입력(쉼표 · 공백 · '원' · '개' 허용). 형식이 틀리면 null. */
export function parseCount(value: string): number | null {
  const digits = value.replace(/[,\s원개]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) && n <= 2147483647 ? n : null;
}
