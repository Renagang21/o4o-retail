import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { signageEmbedUrl } from '@o4o-retail/web-shared/video';
import { getPublicPlaylist, slideSeconds } from '@/lib/public';

/**
 * 매장 화면 재생 — 게시한 재생 목록을 소리 없이 차례로 튼다(로그인 없음 · 매장 모니터 · 태블릿).
 * 영상마다 정해진 시간(기본 60초, 주소 `?sec=`)이 지나면 다음 영상으로 넘어간다. 목록 변경은 5분마다 다시 읽는다.
 */
export function PlaylistPlayerPage() {
  const { id = '' } = useParams();
  const { search } = useLocation();
  const seconds = slideSeconds(search);
  const [index, setIndex] = useState(0);
  const playlist = useQuery({
    queryKey: ['public', 'playlist', id],
    queryFn: () => getPublicPlaylist(id),
    retry: false,
    refetchInterval: 5 * 60 * 1000,
  });
  const videos = (playlist.data?.items ?? [])
    .map((item) => ({
      item,
      embed: item.sourceUrl
        ? signageEmbedUrl({
            sourceType: item.sourceType ?? '',
            sourceUrl: item.sourceUrl,
            embedId: item.embedId,
          })
        : null,
    }))
    .filter((v): v is { item: (typeof v)['item']; embed: string } => v.embed !== null);
  const count = videos.length;

  useEffect(() => {
    if (count < 2) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % count), seconds * 1000);
    return () => window.clearInterval(timer);
  }, [count, seconds]);

  const current = count ? videos[index % count] : null;
  if (!current) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-black p-6 text-center text-white">
        <p>
          {playlist.isPending
            ? '불러오는 중…'
            : playlist.isError
              ? '재생 목록을 찾을 수 없습니다. 매장 화면에서 게시했는지 확인해 주세요.'
              : '재생할 영상이 없습니다.'}
        </p>
      </main>
    );
  }
  return (
    <main className="h-screen w-screen overflow-hidden bg-black">
      <h1 className="sr-only">{playlist.data?.name}</h1>
      <iframe
        key={`${current.item.id}:${index}`}
        src={current.embed}
        title={current.item.title}
        className="h-full w-full"
        allow="autoplay; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </main>
  );
}
