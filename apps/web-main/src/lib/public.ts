/**
 * 손님 공개 화면 — 로그인 없이 연다. o4o-약국 `modules/service-store/store-content.routes.ts` (STAGE-4)
 *   GET /api/v1/kcos-store/public/qr/:slug        상품 QR → 공개 상품 화면(가격 없음)
 *   GET /api/v1/kcos-store/public/playlists/:id   게시한 매장 재생 목록
 */
import { api } from '@o4o-retail/web-shared/api';
import type { CosmeticExtensionInput } from '@o4o-retail/web-shared/cosmetic';

const BASE = '/api/v1/kcos-store/public';

function dataOf<T>(body: unknown): T {
  return (body as { data?: T } | undefined)?.data as T;
}

export interface PublicVideo {
  id: string;
  name: string;
  sourceType: string;
  sourceUrl: string;
  embedId: string | null;
  thumbnailUrl: string | null;
}

export interface PublicProductPage {
  storeName: string;
  product: {
    name: string;
    imageUrl: string | null;
    descriptions: Array<{ language: string; summary: string | null; content: string | null }>;
    cosmetic: Partial<CosmeticExtensionInput> | null;
    videos: PublicVideo[];
  };
}

export interface PublicPlaylist {
  name: string;
  items: Array<{
    id: string;
    title: string;
    sourceType: string | null;
    sourceUrl: string | null;
    embedId: string | null;
  }>;
}

export async function getPublicProduct(slug: string): Promise<PublicProductPage> {
  const { data } = await api.get(`${BASE}/qr/${encodeURIComponent(slug)}`);
  return dataOf<PublicProductPage>(data);
}

export async function getPublicPlaylist(id: string): Promise<PublicPlaylist> {
  const { data } = await api.get(`${BASE}/playlists/${encodeURIComponent(id)}`);
  return dataOf<PublicPlaylist>(data);
}

/** 사진 주소는 https 만 쓴다. */
export function safeImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** 한국어 설명 우선, 없으면 첫 설명. */
export function pickDescription(page: PublicProductPage) {
  const list = page.product.descriptions;
  return list.find((d) => d.language === 'ko') ?? list[0] ?? null;
}

/** 재생 시간(초) — 주소의 `sec` 값(15~600), 없거나 잘못되면 60초. */
export function slideSeconds(search: string): number {
  const n = Number(new URLSearchParams(search).get('sec'));
  return Number.isInteger(n) && n >= 15 && n <= 600 ? n : 60;
}
