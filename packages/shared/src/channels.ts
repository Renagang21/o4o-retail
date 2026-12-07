import { z } from 'zod';

/*
 * 업무 04-3: 매장 채널 보강.
 * - 상품 안내(여러 언어): 매장이 직접 쓰거나 외부 AI(MCP)가 번역해 넣는다. 내부에서 글을 생성하지 않는다.
 * - 상품 영상: 허용된 영상 사이트의 https 링크만 (공개 페이지는 외부 삽입을 막으므로 링크로 연다).
 * - 직원 호출: 매장 태블릿 화면의 버튼으로 손님이 직원을 부른다. 손님 정보는 받지 않는다.
 */

export const guideLangs = ['ko', 'en', 'zh', 'ja', 'vi'] as const;
export type GuideLang = (typeof guideLangs)[number];
export const guideLangLabel: Record<GuideLang, string> = { ko: '한국어', en: 'English', zh: '中文', ja: '日本語', vi: 'Tiếng Việt' };

export const PRODUCT_GUIDE_MAX = 3000;
export const productGuideInput = z.object({
  lang: z.enum(guideLangs),
  /** 빈 글이면 그 언어 안내를 지운다 */
  body: z.string().trim().max(PRODUCT_GUIDE_MAX),
});
export type ProductGuideInput = z.infer<typeof productGuideInput>;

export const VIDEO_HOSTS = ['www.youtube.com', 'youtube.com', 'm.youtube.com', 'youtu.be', 'vimeo.com', 'tv.naver.com', 'www.instagram.com', 'www.tiktok.com'] as const;
export const videoUrl = z
  .url({ protocol: /^https$/, hostname: z.regexes.domain })
  .max(500)
  .refine((u) => (VIDEO_HOSTS as readonly string[]).includes(new URL(u).hostname), '유튜브·비메오·네이버TV·인스타그램·틱톡 https 링크만 넣을 수 있습니다');
export const listingVideoInput = z.object({ videoUrl: videoUrl.nullable() });
export type ListingVideoInput = z.infer<typeof listingVideoInput>;

export const consultTopics = ['find', 'ask', 'checkout', 'other'] as const;
export type ConsultTopic = (typeof consultTopics)[number];
export const consultTopicLabel: Record<ConsultTopic, string> = { find: '상품 찾기', ask: '상품 문의', checkout: '계산', other: '기타 도움' };
export const consultStatuses = ['open', 'done'] as const;
export type ConsultStatus = (typeof consultStatuses)[number];
/** 같은 화면에서 이 시간 안에 다시 누르면 새 요청을 만들지 않는다 */
export const CONSULT_COOLDOWN_SECONDS = 60;
/** 매장당 처리 대기 호출 상한(장난 누르기 방지) */
export const CONSULT_OPEN_MAX = 30;

export const qrStatsQuery = z.object({ days: z.coerce.number().int().refine((d) => [7, 30, 90].includes(d), '7·30·90일 중 하나').default(30) });
export type QrStatsQuery = z.infer<typeof qrStatsQuery>;
