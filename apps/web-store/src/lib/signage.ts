/**
 * 매장 화면 재생 · POP 인쇄용 도우미 — 공급자가 상품에 붙인 영상(YouTube · Vimeo, D5).
 * 임베드 주소 만들기는 공개 재생(대표 진입)과 함께 쓰므로 web-shared 에 있다.
 */
export { signageEmbedUrl } from '@o4o-retail/web-shared/video';

/** POP 판매가 — 숫자만 남긴다(쉼표 · 원 허용). 비었거나 잘못되면 null. */
export function parsePrice(value: string): number | null {
  const digits = value.replace(/[\s,원]/g, '');
  if (!/^\d{1,9}$/.test(digits)) return null;
  return Number(digits);
}
