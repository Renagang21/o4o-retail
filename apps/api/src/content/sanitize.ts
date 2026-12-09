import sanitizeHtml from 'sanitize-html';

/*
 * 콘텐츠 본문 정제. 외부 AI 나 사람이 붙여 넣은 임의 HTML 에서 실행·추적·외부 로딩 요소를 없앤다.
 * 공개 페이지는 여기에 더해 CSP sandbox 로 격리한다(public.ts). 두 겹 중 하나가 뚫려도 다른 하나가 막는다.
 */

const ALLOWED_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'u', 's', 'small', 'sup', 'sub',
  'ul', 'ol', 'li', 'blockquote', 'a', 'img', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'section', 'span',
];

export const ASSET_PATH = /^\/pub\/m\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const ASSET_REF = /\/pub\/m\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/g;

const len = String.raw`(?:0|\d{1,4}(?:\.\d{1,3})?(?:px|em|rem|%))`;
const box = new RegExp(`^(?:${len}|auto)(?:\\s+(?:${len}|auto)){0,3}$`);
const one = new RegExp(`^${len}$`);
const color = /^(?:#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*(?:,\s*(?:0|1|0?\.\d+))?\s*\)|[a-z]{3,20})$/i;
const border = new RegExp(`^(?:none|${len}\\s+(?:solid|dashed|dotted)\\s+(?:#[0-9a-f]{3,8}|[a-z]{3,20}))$`, 'i');

export const STYLES: Record<string, RegExp[]> = {
  color: [color],
  'background-color': [color],
  'text-align': [/^(?:left|right|center|justify)$/],
  'font-size': [one],
  'font-weight': [/^(?:normal|bold|[1-9]00)$/],
  'font-style': [/^(?:normal|italic)$/],
  'text-decoration': [/^(?:none|underline|line-through)$/],
  'line-height': [/^(?:normal|\d(?:\.\d{1,2})?)$/, one],
  margin: [box],
  padding: [box],
  'margin-top': [one], 'margin-bottom': [one], 'padding-top': [one], 'padding-bottom': [one],
  border: [border],
  'border-radius': [one],
  width: [one],
  'max-width': [one],
};

/** 본문에 쓰인 자료함 이미지 ID */
export function assetIdsIn(html: string): string[] {
  return [...new Set([...html.matchAll(ASSET_REF)].map((m) => m[1]!))];
}

function options(ownedAssets: ReadonlySet<string>): sanitizeHtml.IOptions {
  return {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      // rel 은 아래 transformTags 가 덮어쓴다
      a: ['href', 'title', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
      '*': ['style'],
    },
    allowedStyles: { '*': STYLES },
    allowedSchemes: ['https', 'http', 'tel', 'mailto'],
    // 이미지는 상대 경로(자료함)만. 외부 이미지는 방문자 추적·내용 바꿔치기에 쓰일 수 있다.
    allowedSchemesByTag: { img: [] },
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    // script·style 등은 내용째 지운다
    nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'template', 'iframe', 'object', 'svg', 'math'],
    transformTags: {
      a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, rel: 'noopener noreferrer nofollow' } }),
    },
    exclusiveFilter: (frame) => {
      if (frame.tag !== 'img') return false;
      const m = ASSET_PATH.exec(frame.attribs.src ?? '');
      return !m || !ownedAssets.has(m[1]!);
    },
  };
}

export interface SanitizeResult {
  html: string;
  /** 지워진 것 (사람·AI 에게 알리는 용도) */
  removed: string[];
}

export function sanitizeContentHtml(raw: string, ownedAssets: ReadonlySet<string>): SanitizeResult {
  const html = sanitizeHtml(raw, options(ownedAssets)).trim();

  // 무엇이 지워졌는지: 느슨하게 정규화한 원문과 비교한다
  const loose = sanitizeHtml(raw, { allowedTags: false, allowedAttributes: false, allowVulnerableTags: true, nonTextTags: [] });
  const removed = new Set<string>();
  for (const m of loose.matchAll(/<([a-zA-Z][a-zA-Z0-9-]*)/g)) {
    const tag = m[1]!.toLowerCase();
    if (!ALLOWED_TAGS.includes(tag)) removed.add(`<${tag}>`);
  }
  if (/\son[a-z]+\s*=/i.test(loose)) removed.add('이벤트 속성(on…)');
  if (/(?:href|src)\s*=\s*["']?\s*(?:javascript|vbscript|data):/i.test(raw)) removed.add('javascript:/data: 주소');
  const imgs = (s: string) => (s.match(/<img\b/gi) ?? []).length;
  if (imgs(loose) > imgs(html)) removed.add('자료함에 없는 이미지');
  if (/url\s*\(|expression\s*\(|position\s*:/i.test(loose)) removed.add('허용하지 않는 style');
  return { html, removed: [...removed] };
}
