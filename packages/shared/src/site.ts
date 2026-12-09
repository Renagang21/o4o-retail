import { z } from 'zod';

/*
 * 매장 홈페이지 (대표자 결정: 홈페이지는 핵심 서비스. 표준 작업은 구독에 포함, 비표준 작업은 유료 문의).
 * - 디자인(HTML·CSS)은 사용자·외부 AI 가 만들고, 매장 정보·상품은 자리표시({{...}})로 넣는다.
 *   매장 정보가 바뀌면 디자인을 고치지 않아도 홈페이지에 바로 반영된다.
 * - 초안 → 미리보기 → 매장 확인 후 게시. 직전 게시본으로 되돌릴 수 있다.
 * - 외부 AI 는 초안 저장까지만 한다(게시는 사람이 화면에서).
 */

export const SITE_PAGES_MAX = 30;
export const SITE_PAGE_HTML_MAX = 200_000;
export const SITE_CSS_MAX = 100_000;

/** 페이지 주소: 첫 페이지는 빈 값, 나머지는 영문 소문자·숫자·하이픈 */
export const sitePagePath = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?:|[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?)$/, '페이지 주소는 비우거나(첫 페이지) 영문 소문자·숫자·하이픈 1~40자');

export const sitePageInput = z.object({
  path: sitePagePath,
  title: z.string().trim().min(1).max(60),
  /** 검색 결과에 보이는 설명 */
  description: z.string().trim().max(200).default(''),
  /** 메뉴에 보일지 */
  inNav: z.boolean().default(true),
  html: z.string().max(SITE_PAGE_HTML_MAX),
});
export type SitePageInput = z.infer<typeof sitePageInput>;

export const siteDraftInput = z
  .object({
    css: z.string().max(SITE_CSS_MAX).default(''),
    pages: z.array(sitePageInput).min(1).max(SITE_PAGES_MAX),
    /** 다른 사람이 그사이 저장했는지 확인(없으면 덮어쓴다) */
    expectedVersion: z.number().int().min(0).optional(),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    for (const [i, p] of v.pages.entries()) {
      if (seen.has(p.path)) ctx.addIssue({ code: 'custom', path: ['pages', i, 'path'], message: '페이지 주소가 겹칩니다.' });
      seen.add(p.path);
    }
    if (!seen.has('')) ctx.addIssue({ code: 'custom', path: ['pages'], message: '첫 페이지(주소 비움)가 있어야 합니다.' });
  });
export type SiteDraftInput = z.infer<typeof siteDraftInput>;

export const sitePublishInput = z.object({
  /** 미리보기로 확인했다는 매장 확인 */
  confirmed: z.literal(true),
  expectedVersion: z.number().int().min(0),
});

export const sitePreviewQuery = z.object({
  path: sitePagePath.default(''),
  v: z.enum(['draft', 'published']).default('draft'),
});

/** 자리표시: 매장 정보(글자) */
export const siteFields = {
  'store.name': '상호',
  'store.address': '주소',
  'store.phone': '전화번호',
  'store.hours': '영업시간',
  'site.title': '홈페이지 제목',
  'site.intro': '홈페이지 소개',
} as const;
/** 자리표시: 자료 묶음(목록) */
export const siteBlocks = {
  products: '판매 상품 목록(이름·가격)',
  news: '홈페이지에 올린 소식(콘텐츠)',
  visit: '찾아오는 길(주소·전화·영업시간)',
} as const;

export const SITE_HTML_RULES = `홈페이지 페이지는 HTML 조각입니다(<html>·<head>·<body>·<main> 없이). 머리(상호·메뉴)와 아래 사업자 정보는 O4O 가 자동으로 붙입니다.
- 쓸 수 있는 태그: h1~h6, p, br, hr, strong, b, em, i, u, s, small, sup, sub, mark, ul, ol, li, dl, dt, dd, blockquote, a, img, figure, figcaption, table, caption, thead, tbody, tfoot, tr, th, td, div, section, article, aside, header, footer, nav, address, time, span.
- class·id 속성을 쓸 수 있고, 꾸밈은 CSS 칸에 씁니다. CSS 는 홈페이지 본문 영역 안에만 적용됩니다(body·html 선택자는 본문 영역을 뜻함).
- 스크립트·폼·iframe·외부 글꼴·외부 이미지·url() 은 저장할 때 지워집니다. @import·@font-face 도 지워집니다.
- 이미지는 이 매장 자료함에 올린 이미지(/pub/m/{id})만 쓸 수 있습니다.
- 매장 정보는 직접 쓰지 말고 자리표시를 쓰세요: ${Object.keys(siteFields).map((k) => `{{${k}}}`).join(' ')}
- 목록 묶음: ${Object.keys(siteBlocks).map((k) => `{{block:${k}}}`).join(' ')} (글 위치에만, 속성 안에는 못 씀)
- 다른 페이지 링크: href="{{link:페이지주소}}" (첫 페이지는 {{link:}})
- 효능·효과를 단정하거나 검증되지 않은 건강 주장을 쓰지 마세요. 게시 전에 매장이 미리보기로 확인합니다.`;
