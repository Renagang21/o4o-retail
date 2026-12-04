import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice, TextLink } from '@o4o-retail/web-shared/ui';
import { signageEmbedUrl } from '@/lib/signage';
import { STORE_ERROR_MESSAGES, getProductMaterials } from '@/lib/store';

const button =
  'inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:border-brand-500 disabled:opacity-50';

/** 매장 화면 재생 — 공급자가 상품에 붙인 영상을 소리 없이 반복 재생한다(매장 모니터 · 태블릿). */
export function SignagePage() {
  const { offerId = '' } = useParams();
  const screenRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const materials = useQuery({
    queryKey: ['store', 'materials', offerId],
    queryFn: () => getProductMaterials(offerId),
    retry: false,
  });

  const back = <TextLink to={`/products/${encodeURIComponent(offerId)}`}>← 상품으로</TextLink>;
  if (materials.isPending) {
    return <p className="mx-auto max-w-5xl px-4 py-8 text-sm text-gray-700">불러오는 중…</p>;
  }
  if (materials.isError) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-8">
        <Notice tone="error">{authErrorOf(materials.error, STORE_ERROR_MESSAGES).message}</Notice>
        <p className="text-sm">{back}</p>
      </div>
    );
  }

  const videos = materials.data.signage
    .map((video) => ({ video, embed: signageEmbedUrl(video) }))
    .filter((v): v is { video: (typeof v)['video']; embed: string } => v.embed !== null);
  const current = videos[Math.min(index, videos.length - 1)];

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-8">
      <p className="text-sm">{back}</p>
      <h1 className="text-2xl font-bold text-gray-900">{materials.data.productName} — 매장 화면</h1>
      {current ? (
        <>
          <div ref={screenRef} className="aspect-video w-full overflow-hidden rounded-xl bg-black">
            <iframe
              key={current.embed}
              src={current.embed}
              title={current.video.name}
              className="h-full w-full"
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={button}
              onClick={() => void screenRef.current?.requestFullscreen?.()}
            >
              전체 화면
            </button>
            {videos.length > 1 && (
              <>
                <button
                  type="button"
                  className={button}
                  onClick={() => setIndex((i) => (i - 1 + videos.length) % videos.length)}
                >
                  이전 영상
                </button>
                <span className="text-sm text-gray-700">
                  {videos.indexOf(current) + 1} / {videos.length}
                </span>
                <button
                  type="button"
                  className={button}
                  onClick={() => setIndex((i) => (i + 1) % videos.length)}
                >
                  다음 영상
                </button>
              </>
            )}
          </div>
          <p className="text-sm text-gray-600">
            {current.video.name}. 소리 없이 반복 재생합니다. 매장 모니터 · 태블릿 브라우저에서 이
            화면을 열고 전체 화면으로 두세요.
          </p>
        </>
      ) : (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
          재생할 수 있는 영상이 없습니다.
        </p>
      )}
    </div>
  );
}
