import { z } from 'zod';

/*
 * 콘텐츠 자료함 (약국 O4O 콘텐츠·QR·태블릿 정책 계승, IR 2장·5장).
 * - 공급자 원본(original) · 매장 사본(copy) · 매장 제작물(own) 을 구분한다.
 *   사본은 가져온 시점의 복사본이다. 원본이 바뀌어도 사본은 바뀌지 않고, 사본을 고쳐도 원본은 그대로다.
 * - 콘텐츠를 등록했다고 공개되지 않는다. QR·화면(TV/태블릿)·홈페이지는 채널마다 따로 켠다.
 * - 외부 AI 는 자료 조회와 비공개 초안 저장만 한다. 공개·QR·화면 배치는 사람이 화면에서 한다.
 * - 본문 HTML 은 저장할 때 서버에서 정제한다(스크립트·이벤트·외부 이미지 제거).
 */

export const CONTENT_FORMAT = 'retail-content-html-v1';
export const CONTENT_BODY_MAX = 200_000;
export const CONTENT_PRODUCTS_MAX = 20;
export const CONTENT_ASSET_BYTES_MAX = 2 * 1024 * 1024;
/** 사업체별 이미지 합계 상한 */
export const CONTENT_ASSET_QUOTA_BYTES = 200 * 1024 * 1024;
export const QR_CODES_MAX = 200;
export const SCREENS_MAX = 20;
export const SCREEN_ITEMS_MAX = 50;

export const contentOrigins = ['own', 'copy', 'original'] as const;
export type ContentOrigin = (typeof contentOrigins)[number];
/** draft: 비공개 초안 · ready: 사용 가능(공급자는 매장에 공유) · archived: 공개 중단(자료는 남고 공개 화면·공유 목록에서 내려감, 되돌릴 수 있음). 실제 삭제는 별도(delete) */
export const contentStatuses = ['draft', 'ready', 'archived'] as const;
export type ContentStatus = (typeof contentStatuses)[number];

export const qrTargetTypes = ['content', 'product', 'link'] as const;
export type QrTargetType = (typeof qrTargetTypes)[number];

const title = z.string().trim().min(1).max(120);

/** 콘텐츠 이용 권리: 상업적 이용(매장 홍보) 허용, 출처 표시 필요 여부와 표시 문구 */
export const contentRightsInput = z
  .object({
    commercialUse: z.boolean(),
    attributionRequired: z.boolean(),
    attributionText: z.string().trim().max(120).nullable().optional(),
  })
  .refine((r) => !r.attributionRequired || !!r.attributionText, { message: '출처 표시가 필요하면 표시할 문구를 적어 주세요', path: ['attributionText'] });
export type ContentRights = z.infer<typeof contentRightsInput>;
const summary = z.string().trim().max(300);

export const saveContentInput = z
  .object({
    /** 같은 요청의 재전송을 하나로 처리하는 멱등성 키 */
    requestId: z.uuid(),
    /** 있으면 기존 자료 고치기 */
    contentId: z.uuid().optional(),
    expectedVersion: z.number().int().min(1).optional(),
    title,
    summary: summary.optional(),
    /** 본문 HTML. 저장 시 정제되며, 정제로 지워진 것이 있으면 결과에 알린다 */
    body: z.string().max(CONTENT_BODY_MAX),
    productIds: z.array(z.uuid()).max(CONTENT_PRODUCTS_MAX).default([]),
    /** 이용 권리(공급자·협업체 원본만 의미가 있다. 매장 자기 자료·사본에서는 무시) */
    rights: contentRightsInput.optional(),
  })
  .refine((v) => !v.contentId || v.expectedVersion, {
    message: '고칠 때는 expectedVersion 이 필요합니다',
    path: ['expectedVersion'],
  });
export type SaveContentInput = z.infer<typeof saveContentInput>;

export const setContentStatusInput = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(contentStatuses),
});

export const setHomepageInput = z.object({ onHomepage: z.boolean() });

export const listContentsInput = z.object({
  status: z.enum(contentStatuses).optional(),
  origin: z.enum(contentOrigins).optional(),
  productId: z.uuid().optional(),
});

export const importContentInput = z.object({ requestId: z.uuid(), sourceId: z.uuid() });

export const saveQrInput = z
  .object({
    label: z.string().trim().min(1).max(60),
    targetType: z.enum(qrTargetTypes),
    contentId: z.uuid().optional(),
    productId: z.uuid().optional(),
    /** 외부 링크는 https 만 (우리 주소를 거쳐 가는 경유지가 피싱에 쓰이지 않도록) */
    url: z
      .url({ protocol: /^https$/ })
      .max(500)
      .optional(),
    /** 끄면 QR 주소가 410(더 이상 제공하지 않음)을 돌려준다. 주소 자체는 바뀌지 않는다 */
    active: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    const need = { content: 'contentId', product: 'productId', link: 'url' } as const;
    const key = need[v.targetType];
    if (!v[key]) ctx.addIssue({ code: 'custom', path: [key], message: '연결 대상이 필요합니다' });
  });
export type SaveQrInput = z.infer<typeof saveQrInput>;

/** 화면에 틀 수 있는 외부 영상: 화면 안에 넣어 재생할 수 있는 유튜브·비메오 https 주소만 */
export const SCREEN_VIDEO_HOSTS = ['www.youtube.com', 'youtube.com', 'm.youtube.com', 'youtu.be', 'vimeo.com', 'www.vimeo.com'] as const;

/** 영상 주소 → 화면에 넣을 재생 주소(소리 끔·자동 재생·반복). 알 수 없는 주소는 null */
export function screenVideoEmbed(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname;
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0] ?? null;
  else if (host.endsWith('youtube.com')) id = u.searchParams.get('v') ?? /^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname)?.[1] ?? null;
  if (id !== null) {
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
    return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&loop=1&playlist=${id}&controls=0&playsinline=1`;
  }
  if (host === 'vimeo.com' || host === 'www.vimeo.com') {
    const v = /^\/(\d{4,12})(?:\/|$)/.exec(u.pathname)?.[1];
    return v ? `https://player.vimeo.com/video/${v}?autoplay=1&muted=1&loop=1&background=1` : null;
  }
  return null;
}

/**
 * 이용 가이드 영상(o4o-management #46): 아래 두 형식만 받는다.
 * 1) 유튜브 **개별 영상 시청 주소**
 *    - 받는 것: https://www.youtube.com/watch?v=ID (youtube.com·m.youtube.com 포함), https://youtu.be/ID. ID 는 유튜브 영상 ID 11자.
 *    - 받지 않는 것: 채널(@이름·/channel/)·재생목록 전용(list 만)·쇼츠·embed·다른 사이트·http.
 *    - 시청 주소는 ID 로 다시 만든다(재생목록·시작 시각 같은 덧붙은 값은 버린다). 재생 칸은 youtube-nocookie, 자동재생 없음.
 * 2) 로그인 없이 열리는 **외부 HTTPS MP4 파일 주소**(12/23 대표자 승인, #46 7973020350)
 *    - 경로가 .mp4 로 끝나는 https 주소. 사용자 정보·포트·IP 주소·점 없는 이름(localhost 등)은 받지 않는다. # 뒤는 버린다.
 *    - 파일은 O4O 가 올리거나 보관하지 않는다(운영자가 이미 공개한 주소를 적는다). 브라우저 기본 재생기, 자동재생·소리 끔·반복 없음.
 * 매장 TV 화면 영상(screenVideoEmbed: 자동재생·소리 끔·반복)과는 따로 둔다.
 */
export type GuideVideo =
  | { kind: 'youtube'; id: string; watchUrl: string; embedUrl: string }
  | { kind: 'mp4'; /** 저장·공개 목록에 쓰는 주소 */ watchUrl: string; src: string };
const YOUTUBE_WATCH_HOSTS = new Set(['www.youtube.com', 'youtube.com', 'm.youtube.com']);

function mp4Of(u: URL): GuideVideo | null {
  const host = u.hostname.toLowerCase();
  // 공개 이름의 서버만(IP 주소·내부 이름 제외)
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[') || host.endsWith('.local') || host.endsWith('.internal')) return null;
  if (!/\.mp4$/i.test(u.pathname)) return null;
  u.hash = '';
  const href = u.toString();
  return href.length <= 500 ? { kind: 'mp4', watchUrl: href, src: href } : null;
}

export function guideVideoOf(url: string): GuideVideo | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  let id: string | null = null;
  if (u.hostname === 'youtu.be') id = /^\/([^/]+)\/?$/.exec(u.pathname)?.[1] ?? null;
  else if (YOUTUBE_WATCH_HOSTS.has(u.hostname)) {
    if (!/^\/watch\/?$/.test(u.pathname)) return null;
    id = u.searchParams.get('v');
  } else return mp4Of(u);
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  return { kind: 'youtube', id, watchUrl: `https://www.youtube.com/watch?v=${id}`, embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1` };
}
export const GUIDE_VIDEO_URL_HINT = '유튜브 개별 영상 주소(youtube.com/watch?v=… 또는 youtu.be/…)나 https 로 시작하고 .mp4 로 끝나는 공개 영상 파일 주소를 넣어 주세요';
/** 가이드 영상 주소 입력값(저장 연동 때 쓴다). 통과하면 다시 만든 주소로 바꾼다 */
export const guideVideoUrl = z
  .string()
  .max(500)
  .refine((v) => guideVideoOf(v) !== null, GUIDE_VIDEO_URL_HINT)
  .transform((v) => guideVideoOf(v)!.watchUrl);

const hhmm = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, '시각은 00:00~23:59');

/** 화면 한 칸: 콘텐츠 또는 외부 영상. 요일·시간대를 정하면 그때만 보인다(한국 시간) */
export const screenItemInput = z
  .object({
    contentId: z.uuid().optional(),
    videoUrl: z.string().trim().max(500).optional(),
    title: z.string().trim().max(60).optional(),
    seconds: z.number().int().min(5).max(3600),
    /** 0=일요일 … 6=토요일. 비우면 매일 */
    days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    from: hhmm.optional(),
    to: hhmm.optional(),
  })
  .superRefine((v, ctx) => {
    if (Boolean(v.contentId) === Boolean(v.videoUrl)) ctx.addIssue({ code: 'custom', path: ['contentId'], message: '콘텐츠나 영상 중 하나만 고르세요.' });
    if (v.videoUrl && !screenVideoEmbed(v.videoUrl)) ctx.addIssue({ code: 'custom', path: ['videoUrl'], message: '유튜브·비메오 https 영상 주소만 넣을 수 있습니다.' });
    if (v.contentId && v.seconds > 300) ctx.addIssue({ code: 'custom', path: ['seconds'], message: '콘텐츠는 5~300초입니다.' });
    if (Boolean(v.from) !== Boolean(v.to)) ctx.addIssue({ code: 'custom', path: ['to'], message: '시작·끝 시각을 함께 정하세요.' });
    if (v.from && v.to && v.from === v.to) ctx.addIssue({ code: 'custom', path: ['to'], message: '시작과 끝 시각이 같습니다.' });
  });
export type ScreenItemInput = z.infer<typeof screenItemInput>;

/** 지금(한국 시간 요일·시각) 이 칸을 보일 때인가. from>to 이면 밤을 넘기는 시간대(예: 22:00~02:00) */
export function screenItemActive(item: { days?: number[] | undefined; from?: string | undefined; to?: string | undefined }, now: Date): boolean {
  const kst = new Date(now.getTime() + 9 * 3600_000);
  const day = kst.getUTCDay();
  const t = `${String(kst.getUTCHours()).padStart(2, '0')}:${String(kst.getUTCMinutes()).padStart(2, '0')}`;
  if (item.from && item.to) {
    const inRange = item.from < item.to ? t >= item.from && t < item.to : t >= item.from || t < item.to;
    if (!inRange) return false;
    // 밤을 넘긴 새벽 시간은 전날 요일로 본다
    const effDay = item.from > item.to && t < item.to ? (day + 6) % 7 : day;
    return !item.days?.length || item.days.includes(effDay);
  }
  return !item.days?.length || item.days.includes(day);
}

export const screenInput = z.object({
  name: z.string().trim().min(1).max(60),
  items: z.array(screenItemInput).max(SCREEN_ITEMS_MAX),
  enabled: z.boolean(),
  /** 태블릿 화면 아래 직원 호출 버튼 */
  consultEnabled: z.boolean().default(false),
});
export type ScreenInput = z.infer<typeof screenInput>;

export const siteSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/, '영문 소문자·숫자·하이픈 3~40자');
export const siteInput = z.object({
  slug: siteSlug,
  title: z.string().trim().min(1).max(80),
  intro: z.string().trim().max(500).default(''),
  enabled: z.boolean(),
});
export type SiteInput = z.infer<typeof siteInput>;

/** 외부 AI·화면에 보여 줄 본문 작성 규칙 (서버 정제 규칙과 같다) */
export const CONTENT_HTML_RULES = `본문은 HTML 조각입니다(<html>·<head>·<body> 없이).
- 쓸 수 있는 태그: h1~h4, p, br, hr, strong, b, em, i, u, s, small, sup, sub, ul, ol, li, blockquote, a, img, figure, figcaption, table, thead, tbody, tr, th, td, div, section, span.
- 스크립트·스타일 태그·이벤트 속성(onclick 등)·form·iframe 은 저장할 때 지워집니다.
- style 속성은 글자색·배경색·정렬·글자 크기/굵기·여백·테두리·너비만 남습니다. url() 은 쓸 수 없습니다.
- 이미지는 이 매장 자료함에 올린 이미지(/pub/m/{id})만 쓸 수 있습니다. 외부 이미지 주소는 지워집니다.
- 링크는 https·http·tel·mailto 만 남습니다.
- 효능·효과를 단정하거나 검증되지 않은 건강 주장을 쓰지 마세요. 공개 전에 사람이 확인합니다.`;

/**
 * 공급자 이미지 사용 권리 확인·동의 (대표자 결정 C20).
 * 공급자가 자료함에 이미지를 올릴 때 권리 보유를 확인하고 아래 문안에 동의한다. 확인 사실과 문안 판을 이미지마다 남긴다.
 * 문안을 바꾸면 version 을 올린다(이전 이미지는 동의한 판을 그대로 보관).
 */
export const PHOTO_RIGHTS_TERMS = {
  version: '2026-12-09',
  text: '이 이미지를 사용할 권리(저작권·초상권 등)를 우리 회사가 가지고 있거나 사용 허락을 받았음을 확인합니다. O4O 와 이 상품을 취급하는 매장이 상품 소개·홍보(매장 홈페이지·QR 안내·TV 화면·인쇄물 등)에 이 이미지를 사용하는 데 동의합니다.',
} as const;
