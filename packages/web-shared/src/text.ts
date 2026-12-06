/**
 * 서버가 정화한 설명 HTML 을 글 문단으로 바꾼다 — 화면에는 HTML 을 그대로 넣지 않는다.
 * 문단 · 줄 단위(<p> · <br> · <li> · 제목)만 살리고 나머지 태그는 뺀다.
 */
export function htmlParagraphs(html: string | null | undefined): string[] {
  if (!html) return [];
  const doc = new DOMParser().parseFromString(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|ul|ol)>/gi, '\n\n')
      .replace(/<li[^>]*>/gi, '· '),
    'text/html',
  );
  return (doc.body.textContent ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/[ \t]+\n/g, '\n').trim())
    .filter(Boolean);
}
