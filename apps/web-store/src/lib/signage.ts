/**
 * 매장 화면 재생 · POP 인쇄용 도우미 — 공급자가 상품에 붙인 영상(YouTube · Vimeo, D5).
 * 공용 주소가 없는 상품 페이지 대신, QR 은 영상 원래 주소로 보낸다.
 */
import type { ProductMaterials } from './store';

type Video = ProductMaterials['signage'][number];

function youtubeId(url: URL): string | null {
  const host = url.hostname.replace(/^www\.|^m\./, '');
  if (host === 'youtu.be') return url.pathname.slice(1).split('/')[0] || null;
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
  if (url.pathname === '/watch') return url.searchParams.get('v');
  const match = /^\/(?:embed|shorts|live)\/([\w-]+)/.exec(url.pathname);
  return match?.[1] ?? null;
}

function vimeoId(url: URL): string | null {
  if (!/(^|\.)vimeo\.com$/.test(url.hostname)) return null;
  const match = /\/(\d+)(?:\/|$)/.exec(url.pathname);
  return match?.[1] ?? null;
}

/** 매장 화면에서 자동 재생(소리 끔 · 반복)할 수 있는 임베드 주소. 알 수 없는 주소면 null. */
export function signageEmbedUrl(video: Pick<Video, 'sourceType' | 'sourceUrl' | 'embedId'>) {
  let url: URL;
  try {
    url = new URL(video.sourceUrl);
  } catch {
    return null;
  }
  const type = video.sourceType.toLowerCase();
  const yt = type === 'vimeo' ? null : (video.embedId ?? youtubeId(url));
  if (yt && /^[\w-]{6,20}$/.test(yt) && (type === 'youtube' || youtubeId(url))) {
    const id = encodeURIComponent(yt);
    return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&loop=1&playlist=${id}&playsinline=1&rel=0`;
  }
  const vm = type === 'youtube' ? null : (video.embedId ?? vimeoId(url));
  if (vm && /^\d+$/.test(vm)) {
    return `https://player.vimeo.com/video/${vm}?autoplay=1&muted=1&loop=1&autopause=0`;
  }
  return null;
}

/** POP 판매가 — 숫자만 남긴다(쉼표 · 원 허용). 비었거나 잘못되면 null. */
export function parsePrice(value: string): number | null {
  const digits = value.replace(/[\s,원]/g, '');
  if (!/^\d{1,9}$/.test(digits)) return null;
  return Number(digits);
}
