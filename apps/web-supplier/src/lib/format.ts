export const won = (value: number | null | undefined) =>
  value == null ? '—' : `${Number(value).toLocaleString('ko-KR')}원`;

export const dateText = (iso: string) =>
  new Date(iso).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
