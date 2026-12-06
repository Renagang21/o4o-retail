/**
 * 공급자 영상(YouTube · Vimeo) — 매장 화면 · 공개 재생에서 소리 없이 반복 재생할 임베드 주소.
 * 알 수 없는 주소는 재생하지 않는다(null).
 */
export interface EmbeddableVideo {
  sourceType: string;
  sourceUrl: string;
  embedId: string | null;
}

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
export function signageEmbedUrl(video: EmbeddableVideo): string | null {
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
