import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { cosmeticRows } from '@o4o-retail/web-shared/cosmetic';
import { htmlParagraphs } from '@o4o-retail/web-shared/text';
import { signageEmbedUrl } from '@o4o-retail/web-shared/video';
import { getPublicProduct, pickDescription, safeImageUrl } from '@/lib/public';

function Shell({ store, children }: { store?: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-brand-50/40 text-gray-900">
      <header className="border-b border-gray-200 bg-white">
        <p className="mx-auto flex min-h-14 max-w-xl items-center gap-2 px-4 font-bold">
          <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full bg-brand-500" />
          {store ?? 'K-Cosmetics'}
        </p>
      </header>
      <main id="main" className="mx-auto max-w-xl space-y-5 px-4 py-6">
        {children}
      </main>
    </div>
  );
}

/** 손님 공개 상품 화면 — 매장 QR 로 연다(로그인 없음 · 가격 없음). */
export function PublicProductPage() {
  const { slug = '' } = useParams();
  const page = useQuery({
    queryKey: ['public', 'product', slug],
    queryFn: () => getPublicProduct(slug),
    retry: false,
  });

  if (page.isPending) {
    return (
      <Shell>
        <p className="text-sm text-gray-700">불러오는 중…</p>
      </Shell>
    );
  }
  if (page.isError) {
    const status = (page.error as { response?: { status?: number } }).response?.status;
    return (
      <Shell>
        <h1 className="text-xl font-bold">
          {status === 404 ? '지금은 볼 수 없는 상품입니다' : '잠시 후 다시 시도해 주세요'}
        </h1>
        <p className="text-sm text-gray-700">
          {status === 404
            ? '매장에서 더는 안내하지 않는 상품이거나 QR 이 바뀌었습니다. 매장 직원에게 물어봐 주세요.'
            : '연결이 원활하지 않습니다.'}
        </p>
      </Shell>
    );
  }

  const { storeName, product } = page.data;
  const image = safeImageUrl(product.imageUrl);
  const description = pickDescription(page.data);
  const rows = product.cosmetic ? cosmeticRows(product.cosmetic).filter(([, v]) => v) : [];
  const [firstVideo, ...moreVideos] = product.videos;
  const embed = firstVideo ? signageEmbedUrl(firstVideo) : null;

  return (
    <Shell store={storeName}>
      {image && (
        <img
          src={image}
          alt={`${product.name} 사진`}
          className="aspect-square w-full rounded-2xl bg-white object-contain"
        />
      )}
      <h1 className="text-2xl font-bold">{product.name}</h1>
      {description?.summary && <p className="text-lg text-gray-800">{description.summary}</p>}

      {embed && firstVideo && (
        <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
          <iframe
            src={embed}
            title={firstVideo.name}
            className="h-full w-full"
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      )}

      {rows.length > 0 && (
        <section
          aria-labelledby="cosmetic"
          className="rounded-2xl border border-gray-200 bg-white p-5"
        >
          <h2 id="cosmetic" className="text-lg font-semibold">
            화장품 정보
          </h2>
          <dl className="mt-3 space-y-3 text-sm">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt className="font-medium text-gray-700">{label}</dt>
                <dd className="mt-0.5 whitespace-pre-line break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {description?.content && (
        <section
          aria-labelledby="about"
          className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5"
        >
          <h2 id="about" className="text-lg font-semibold">
            상품 설명
          </h2>
          {htmlParagraphs(description.content).map((p, i) => (
            <p key={i} className="whitespace-pre-line text-sm leading-relaxed text-gray-800">
              {p}
            </p>
          ))}
        </section>
      )}

      {moreVideos.length > 0 && (
        <section
          aria-labelledby="videos"
          className="rounded-2xl border border-gray-200 bg-white p-5"
        >
          <h2 id="videos" className="text-lg font-semibold">
            영상 더 보기
          </h2>
          <ul className="mt-2 space-y-1">
            {moreVideos.map((v) => (
              <li key={v.id}>
                <a
                  href={v.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline"
                >
                  {v.name}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-gray-600">가격 · 재고는 매장에서 확인해 주세요.</p>
    </Shell>
  );
}
