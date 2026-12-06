/**
 * 매장 콘텐츠 — 상품 QR(손님 공개 상품 화면) · 매장 재생 목록(공급자 영상 묶음).
 * o4o-약국 `modules/service-store/store-content.routes.ts` · `store-public-content.service.ts` (STAGE-4)
 *   QR 은 상품마다 하나(다시 부르면 같은 QR). 공개 화면 주소는 대표 진입 `/q/<코드>`.
 *   재생 목록에는 승인 공급 상품에 그 공급자가 붙인 영상만 넣는다. 게시해야 대표 진입 `/play/<id>` 에서 재생된다.
 */
import { api } from '@o4o-retail/web-shared/api';

const BASE = '/api/v1/kcos-store/store';

function dataOf<T>(body: unknown): T {
  return (body as { data?: T } | undefined)?.data as T;
}

export interface ProductQr {
  slug: string;
  createdAt: string;
}

export async function getProductQr(offerId: string): Promise<ProductQr> {
  const { data } = await api.post(`${BASE}/products/${encodeURIComponent(offerId)}/qr`, {});
  return dataOf<ProductQr>(data);
}

export type PlaylistStatus = 'draft' | 'published';

export interface Playlist {
  id: string;
  name: string;
  publishStatus: PlaylistStatus;
  itemCount: number;
  updatedAt: string;
}

export interface PlaylistItem {
  id: string;
  title: string;
  sourceType: string | null;
  sourceUrl: string | null;
  embedId: string | null;
  thumbnailUrl: string | null;
  offerId: string | null;
  displayOrder: number;
}

export async function listPlaylists(): Promise<Playlist[]> {
  const { data } = await api.get(`${BASE}/playlists`);
  return dataOf<Playlist[]>(data) ?? [];
}

export async function createPlaylist(name: string): Promise<Playlist> {
  const { data } = await api.post(`${BASE}/playlists`, { name });
  return dataOf<Playlist>(data);
}

export async function updatePlaylist(
  id: string,
  changes: { name?: string; publishStatus?: PlaylistStatus },
): Promise<Playlist> {
  const { data } = await api.patch(`${BASE}/playlists/${encodeURIComponent(id)}`, changes);
  return dataOf<Playlist>(data);
}

export async function deletePlaylist(id: string): Promise<void> {
  await api.delete(`${BASE}/playlists/${encodeURIComponent(id)}`);
}

export async function listPlaylistItems(id: string): Promise<PlaylistItem[]> {
  const { data } = await api.get(`${BASE}/playlists/${encodeURIComponent(id)}/items`);
  return dataOf<PlaylistItem[]>(data) ?? [];
}

export async function addPlaylistVideo(
  id: string,
  input: { offerId: string; mediaId: string },
): Promise<PlaylistItem> {
  const { data } = await api.post(`${BASE}/playlists/${encodeURIComponent(id)}/items`, input);
  return dataOf<PlaylistItem>(data);
}

export async function reorderPlaylist(id: string, order: string[]): Promise<void> {
  await api.put(`${BASE}/playlists/${encodeURIComponent(id)}/items/order`, { order });
}

export async function removePlaylistItem(id: string, itemId: string): Promise<void> {
  await api.delete(
    `${BASE}/playlists/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}`,
  );
}

/** 항목 하나를 위/아래로 옮긴 새 순서(끝이면 그대로). */
export function moveItem(ids: string[], index: number, delta: -1 | 1): string[] {
  const to = index + delta;
  if (index < 0 || index >= ids.length || to < 0 || to >= ids.length) return ids;
  const next = [...ids];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export const CONTENT_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  STORE_SELECTION_REQUIRED: '매장을 먼저 골라 주세요.',
  STORE_ACCESS_REQUIRED: '승인된 매장만 쓸 수 있습니다.',
  PRODUCT_NOT_AVAILABLE: '이 매장에서 볼 수 있는 상품이 아닙니다.',
  QR_LIMIT_REACHED: 'QR 을 더 만들 수 없습니다.',
  PLAYLIST_LIMIT_REACHED: '재생 목록은 50개까지 만들 수 있습니다.',
  PLAYLIST_NOT_FOUND: '재생 목록을 찾을 수 없습니다. 새로 고침해 주세요.',
  PLAYLIST_FULL: '재생 목록에는 100개까지 넣을 수 있습니다.',
  ALREADY_IN_PLAYLIST: '이미 넣은 영상입니다.',
  VIDEO_NOT_AVAILABLE: '이 매장에서 쓸 수 있는 영상이 아닙니다.',
  INVALID_ORDER: '목록이 바뀌었습니다. 새로 고침한 뒤 다시 옮겨 주세요.',
  ITEM_NOT_FOUND: '항목을 찾을 수 없습니다. 새로 고침해 주세요.',
  INVALID_INPUT: '입력 값을 확인해 주세요. (이름은 100자까지)',
};
