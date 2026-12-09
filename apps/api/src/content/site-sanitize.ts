import postcss from 'postcss';
import sanitizeHtml from 'sanitize-html';
import { ASSET_PATH, STYLES } from './sanitize.js';

/*
 * 홈페이지(사이트) HTML·CSS 정제.
 * 콘텐츠 본문 정제(sanitize.ts)보다 구조 태그와 class·id 를 더 허용한다(외부 AI 가 만든 디자인을 살리기 위해).
 * 실행·외부 로딩·추적 요소는 똑같이 지운다. 공개 페이지는 여기에 더해 CSP(default-src 'none')·sandbox 로 격리한다.
 * CSS 는 구문을 읽어 다시 쓰면서 모든 선택자를 본문 영역(.o4o-site) 안으로 가둔다.
 * 그래서 O4O 가 붙이는 머리(메뉴)·사업자 정보 바닥글은 사용자 CSS 로 가리거나 바꿀 수 없다.
 */

const SITE_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'u', 's', 'small', 'sup', 'sub', 'mark',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'a', 'img', 'figure', 'figcaption',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'div', 'section', 'article', 'aside', 'header', 'footer', 'nav', 'address', 'time', 'span',
];

const NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,40}$/;
/** o4o- 로 시작하는 이름은 O4O 가 붙이는 영역용이다 */
const cleanNames = (v: string | undefined) =>
  (v ?? '')
    .split(/\s+/)
    .filter((x) => NAME.test(x) && !x.toLowerCase().startsWith('o4o-'))
    .join(' ');

const BLOCK = /\{\{\s*block:[a-z]+\s*\}\}/g;

export interface SiteSanitizeResult {
  html: string;
  removed: string[];
}

export function sanitizeSiteHtml(raw: string, ownedAssets: ReadonlySet<string>): SiteSanitizeResult {
  const removed = new Set<string>();
  let html = sanitizeHtml(raw, {
    allowedTags: SITE_TAGS,
    allowedAttributes: {
      a: ['href', 'title', 'rel', 'target'],
      img: ['src', 'alt', 'width', 'height', 'loading'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan', 'scope'],
      time: ['datetime'],
      '*': ['style', 'class', 'id', 'title', 'lang', 'aria-label', 'role'],
    },
    allowedStyles: { '*': STYLES },
    allowedSchemes: ['https', 'http', 'tel', 'mailto'],
    allowedSchemesByTag: { img: [] },
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'template', 'iframe', 'object', 'svg', 'math', 'title', 'head'],
    transformTags: {
      '*': (tagName, attribs) => {
        const next = { ...attribs };
        if ('class' in next) {
          const c = cleanNames(next.class);
          if (c) next.class = c;
          else delete next.class;
        }
        if ('id' in next) {
          const c = cleanNames(next.id).split(' ')[0];
          if (c) next.id = c;
          else delete next.id;
        }
        if (tagName === 'a') {
          next.rel = 'noopener noreferrer nofollow';
          if (next.target && next.target !== '_blank') delete next.target;
        }
        if (tagName === 'img' && next.loading && next.loading !== 'lazy' && next.loading !== 'eager') delete next.loading;
        return { tagName, attribs: next };
      },
    },
    exclusiveFilter: (frame) => {
      if (frame.tag !== 'img') return false;
      const m = ASSET_PATH.exec(frame.attribs.src ?? '');
      return !m || !ownedAssets.has(m[1]!);
    },
  }).trim();

  // 목록 묶음 자리표시는 글 위치에만: 속성 안에 있으면 지운다
  html = html.replace(/<[^>]*>/g, (tag) => {
    if (!/\{\{\s*block:/.test(tag)) return tag;
    removed.add('속성 안의 {{block:…}}');
    return tag.replace(BLOCK, '');
  });

  const loose = sanitizeHtml(raw, { allowedTags: false, allowedAttributes: false, allowVulnerableTags: true, nonTextTags: [] });
  for (const m of loose.matchAll(/<([a-zA-Z][a-zA-Z0-9-]*)/g)) {
    const tag = m[1]!.toLowerCase();
    if (!SITE_TAGS.includes(tag)) removed.add(`<${tag}>`);
  }
  if (/\son[a-z]+\s*=/i.test(loose)) removed.add('이벤트 속성(on…)');
  if (/(?:href|src)\s*=\s*["']?\s*(?:javascript|vbscript|data):/i.test(raw)) removed.add('javascript:/data: 주소');
  const imgs = (s: string) => (s.match(/<img\b/gi) ?? []).length;
  if (imgs(loose) > imgs(html)) removed.add('자료함에 없는 이미지');
  if (/style\s*=\s*["'][^"']*(?:url\s*\(|expression\s*\(|position\s*:)/i.test(loose)) removed.add('허용하지 않는 style 속성');
  if (/\bclass\s*=\s*["'][^"']*\bo4o-/i.test(raw)) removed.add('o4o- 로 시작하는 class(예약)');
  return { html, removed: [...removed] };
}

const KEEP_AT = new Set(['media', 'supports', 'keyframes', '-webkit-keyframes', 'container']);
const SCOPE = '.o4o-site';
const ROOT_TOKEN = /(^|[\s>+~(,])(?:html|body|:root)(?=$|[\s>+~.:#[)])/gi;

function scopeSelector(sel: string): string | null {
  const s = sel.trim();
  if (!s) return null;
  const marked = s.replace(ROOT_TOKEN, '$1\u0000');
  if (!marked.includes('\u0000')) return `${SCOPE} ${s}`;
  // html·body·:root 는 맨 앞에서만 본문 영역을 뜻한다. 중간에 쓰인 것은 뜻이 없으므로 버린다
  const lead = /^(?:\u0000\s*)+/.exec(marked);
  if (!lead) return null;
  const rest = marked.slice(lead[0].length);
  if (rest.includes('\u0000')) return null;
  if (!rest) return SCOPE;
  // body.dark · body > p
  return /^[.:#[]/.test(rest) ? `${SCOPE}${rest}` : `${SCOPE} ${rest.trimStart()}`;
}

export function sanitizeSiteCss(raw: string): { css: string; removed: string[] } {
  const removed = new Set<string>();
  if (!raw.trim()) return { css: '', removed: [] };
  let root: postcss.Root;
  try {
    root = postcss.parse(raw);
  } catch (err) {
    const line = (err as { line?: number }).line;
    return { css: '', removed: [`CSS 문법 오류${line ? `(${line}번째 줄)` : ''}: 전체를 지웠습니다`] };
  }
  root.walkComments((c) => {
    c.remove();
  });
  root.walkAtRules((at) => {
    if (!KEEP_AT.has(at.name.toLowerCase())) {
      removed.add(`@${at.name}`);
      at.remove();
    }
  });
  root.walkDecls((d) => {
    const v = d.value.toLowerCase();
    const p = d.prop.toLowerCase();
    // 역슬래시 이스케이프로 url( 등을 숨기는 것을 막기 위해 이스케이프가 있는 값은 통째로 지운다
    if (/url\s*\(|image-set\s*\(|expression\s*\(|javascript:|\\/.test(v) || p === 'behavior' || p === '-moz-binding') {
      removed.add(`${d.prop}: (외부 주소·실행 값)`);
      d.remove();
    }
  });
  root.walkRules((rule) => {
    const parent = rule.parent;
    if (parent?.type === 'atrule' && /keyframes$/i.test((parent as postcss.AtRule).name)) return;
    // 중첩 규칙은 바깥 규칙이 이미 본문 영역 안이다
    if (parent?.type === 'rule') return;
    const scoped = rule.selectors.map(scopeSelector).filter((x): x is string => x !== null);
    if (scoped.length < rule.selectors.length) removed.add('중간에 쓴 html·body 선택자');
    if (!scoped.length) {
      rule.remove();
      return;
    }
    rule.selectors = scoped;
  });
  // 맨 바깥의 선언(규칙 밖)은 의미가 없다
  root.each((node) => {
    if (node.type === 'decl') node.remove();
  });
  // </style> 로 문서를 끊지 못하게 '<' 를 CSS 이스케이프로 바꾼다
  const css = root.toString().replace(/</g, '\\3c ').trim();
  return { css, removed: [...removed] };
}
