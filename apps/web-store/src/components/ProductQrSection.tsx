import { useMutation } from '@tanstack/react-query';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { publicProductUrl } from '@o4o-retail/web-shared/site';
import { Notice } from '@o4o-retail/web-shared/ui';
import { CONTENT_ERROR_MESSAGES, getProductQr } from '@/lib/content';
import { useQrDataUrl } from './QrImage';

const button =
  'inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:border-brand-500 disabled:opacity-50';

/** 손님용 QR — 찍으면 로그인 없이 공개 상품 화면(가격 없음)이 열린다. 상품마다 하나. */
export function ProductQrSection({
  offerId,
  productName,
}: {
  offerId: string;
  productName: string;
}) {
  const qr = useMutation({ mutationFn: () => getProductQr(offerId) });
  const url = qr.data ? publicProductUrl(qr.data.slug) : null;
  const image = useQrDataUrl(url);

  return (
    <section
      aria-labelledby="customer-qr"
      className="space-y-3 rounded-2xl border border-gray-200 bg-white p-6"
    >
      <h2 id="customer-qr" className="text-lg font-semibold text-gray-900">
        손님용 QR
      </h2>
      <p className="text-sm text-gray-700">
        손님이 휴대폰으로 찍으면 이 상품의 사진 · 화장품 정보 · 설명 · 영상이 나옵니다. 가격은
        나오지 않습니다.
      </p>
      {qr.isError && (
        <Notice tone="error">{authErrorOf(qr.error, CONTENT_ERROR_MESSAGES).message}</Notice>
      )}
      {url ? (
        <div className="flex flex-wrap items-center gap-4">
          {image && <img src={image} alt={`${productName} 손님용 QR`} className="h-40 w-40" />}
          <div className="min-w-0 space-y-2 text-sm">
            <p className="break-all text-gray-700">{url}</p>
            <a
              className="font-medium text-brand-700 underline"
              href={url}
              target="_blank"
              rel="noreferrer"
            >
              손님 화면 미리 보기
            </a>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className={button}
          disabled={qr.isPending}
          onClick={() => qr.mutate()}
        >
          {qr.isPending ? '만드는 중…' : 'QR 보기'}
        </button>
      )}
    </section>
  );
}
