/*
 * 한국 시각(KST, UTC+9) 계산. 날짜 문자열은 'YYYY-MM-DD'.
 * 서버 시계는 UTC 로 두고, 사람에게 보이는 날짜·마감 판단만 여기서 한국 날짜로 바꾼다.
 */
const KST_MS = 9 * 3_600_000;

/** 주어진 시각의 한국 날짜(YYYY-MM-DD) */
export const kstDate = (d: Date) => new Date(d.getTime() + KST_MS).toISOString().slice(0, 10);

/** 오늘의 한국 날짜 */
export const kstToday = (now = new Date()) => kstDate(now);

/** 한국 시각의 시(0~23) */
export const kstHour = (d: Date) => new Date(d.getTime() + KST_MS).getUTCHours();

/** 한국 달력 기준 그 달 1일 0시(UTC 시각으로) */
export const kstMonthStart = (d: Date) => {
  const k = new Date(d.getTime() + KST_MS);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), 1) - KST_MS);
};

/** 한국 시각 'YYYY-MM-DD HH:MM' */
export const kstText = (d: Date | null) => (d ? new Date(d.getTime() + KST_MS).toISOString().replace('T', ' ').slice(0, 16) : '');

/** 한국 달 'YYYY-MM' */
export const kstMonth = (d: Date) => new Date(d.getTime() + KST_MS).toISOString().slice(0, 7);
