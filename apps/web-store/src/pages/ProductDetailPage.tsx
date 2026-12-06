import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { AuthCard, Notice, TextLink } from '@o4o-retail/web-shared/ui';
import {
  FUNCTIONAL_TYPE_LABEL,
  SKIN_TYPE_LABEL,
  STORE_ERROR_MESSAGES,
  getProductMaterials,
  pickDescription,
  type CosmeticInfo,
} from '@/lib/store';
import { AddToPlaylist } from '@/components/AddToPlaylist';
import { ProductImage } from '@/components/ProductImage';
import { ProductQrSection } from '@/components/ProductQrSection';
import { htmlParagraphs } from '@/lib/text';

const toolLink =
  'inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:border-brand-500';

function Paragraphs({ html }: { html: string | null }) {
  return (
    <div className="space-y-3 text-sm leading-relaxed text-gray-800">
      {htmlParagraphs(html).map((p, i) => (
        <p key={i} className="whitespace-pre-line">
          {p}
        </p>
      ))}
    </div>
  );
}

function CosmeticSection({ info }: { info: CosmeticInfo }) {
  const rows: [string, string | null][] = [
    ['피부 타입', info.skinTypes.map((k) => SKIN_TYPE_LABEL[k] ?? k).join(' · ') || null],
    ['기능성', info.functionalTypes.map((k) => FUNCTIONAL_TYPE_LABEL[k] ?? k).join(' · ') || null],
    ['사용기한', info.shelfLifeMonths ? `제조 후 ${info.shelfLifeMonths}개월` : null],
    [
      '개봉 후 사용기간',
      info.periodAfterOpeningMonths ? `${info.periodAfterOpeningMonths}개월` : null,
    ],
    ['사용법', info.usageInstructions],
    ['사용 시 주의사항', info.cautions],
    ['전성분', info.fullIngredients],
  ];
  const shown = rows.filter(([, value]) => value);
  if (shown.length === 0) return null;
  return (
    <section aria-labelledby="cosmetic" className="rounded-2xl border border-gray-200 bg-white p-6">
      <h2 id="cosmetic" className="text-lg font-semibold text-gray-900">
        화장품 정보
      </h2>
      <dl className="mt-3 space-y-3 text-sm">
        {shown.map(([label, value]) => (
          <div key={label}>
            <dt className="font-medium text-gray-700">{label}</dt>
            <dd className="mt-0.5 whitespace-pre-line text-gray-900">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** 공급 상품 상세 — 화장품 정보 · 매장용 설명 · 사이니지 영상(공급자가 상품에 붙인 매장 자료, D5). */
export function ProductDetailPage() {
  const { offerId = '' } = useParams();
  const materials = useQuery({
    queryKey: ['store', 'materials', offerId],
    queryFn: () => getProductMaterials(offerId),
    retry: false,
  });

  if (materials.isPending) {
    return (
      <AuthCard title="상품">
        <p className="text-sm text-gray-700">불러오는 중…</p>
      </AuthCard>
    );
  }
  if (materials.isError) {
    return (
      <AuthCard title="상품">
        <Notice tone="error">{authErrorOf(materials.error, STORE_ERROR_MESSAGES).message}</Notice>
        <p className="mt-4 text-sm">
          <TextLink to="/">공급 상품</TextLink>
        </p>
      </AuthCard>
    );
  }

  const m = materials.data;
  const description = pickDescription(m);

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <p className="text-sm">
        <TextLink to="/">← 공급 상품</TextLink>
      </p>
      <ProductImage
        url={m.primaryImageUrl}
        alt={`${m.productName} 사진`}
        className="aspect-square w-full max-w-xs"
      />
      <h1 className="text-2xl font-bold text-gray-900">{m.productName}</h1>
      <nav aria-label="매장 자료 쓰기" className="flex flex-wrap gap-2">
        {m.signage.length > 0 && (
          <Link to={`/products/${encodeURIComponent(offerId)}/signage`} className={toolLink}>
            매장 화면으로 재생
          </Link>
        )}
        <Link to={`/products/${encodeURIComponent(offerId)}/pop`} className={toolLink}>
          POP 만들기
        </Link>
      </nav>

      <ProductQrSection offerId={offerId} productName={m.productName} />

      {m.cosmetic && <CosmeticSection info={m.cosmetic} />}

      <section
        aria-labelledby="description"
        className="space-y-3 rounded-2xl border border-gray-200 bg-white p-6"
      >
        <h2 id="description" className="text-lg font-semibold text-gray-900">
          매장용 설명
        </h2>
        {description ? (
          <>
            {description.summary && (
              <p className="font-medium text-gray-900">{description.summary}</p>
            )}
            <Paragraphs html={description.content} />
          </>
        ) : (
          <p className="text-sm text-gray-600">아직 매장용 설명이 없습니다.</p>
        )}
      </section>

      <section
        aria-labelledby="signage"
        className="space-y-3 rounded-2xl border border-gray-200 bg-white p-6"
      >
        <h2 id="signage" className="text-lg font-semibold text-gray-900">
          매장 영상
        </h2>
        {m.signage.length === 0 ? (
          <p className="text-sm text-gray-600">아직 공급자가 올린 영상이 없습니다.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {m.signage.map((video) => (
              <li key={video.id} className="space-y-2">
                {video.thumbnailUrl ? (
                  <img
                    src={video.thumbnailUrl}
                    alt=""
                    className="aspect-video w-full rounded-lg bg-gray-100 object-cover"
                  />
                ) : (
                  <div aria-hidden="true" className="aspect-video w-full rounded-lg bg-gray-100" />
                )}
                <p className="font-medium text-gray-900">{video.name}</p>
                {video.description && <p className="text-sm text-gray-600">{video.description}</p>}
                <a
                  href={video.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline"
                >
                  영상 보기
                </a>
                <AddToPlaylist offerId={offerId} mediaId={video.id} videoName={video.name} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
