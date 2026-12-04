import { useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice, TextLink } from '@o4o-retail/web-shared/ui';
import { won } from '@/lib/format';
import { parsePrice } from '@/lib/signage';
import {
  FUNCTIONAL_TYPE_LABEL,
  SKIN_TYPE_LABEL,
  STORE_ERROR_MESSAGES,
  getProductMaterials,
  pickDescription,
} from '@/lib/store';

const input = 'block min-h-11 w-full rounded-lg border border-gray-300 px-3';

/** 영상 주소 QR — 손님이 휴대폰으로 찍어 제품 영상을 본다. */
function useQrDataUrl(url: string | null) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!url) {
      setDataUrl(null);
      return;
    }
    QRCode.toDataURL(url, { margin: 1, width: 240 })
      .then((value) => alive && setDataUrl(value))
      .catch(() => alive && setDataUrl(null));
    return () => {
      alive = false;
    };
  }, [url]);
  return dataUrl;
}

/** POP 만들기 — 공급자 자료(설명 · 화장품 정보 · 영상 QR)에 매장 판매가를 넣어 인쇄한다. */
export function PopPage() {
  const { offerId = '' } = useParams();
  const materials = useQuery({
    queryKey: ['store', 'materials', offerId],
    queryFn: () => getProductMaterials(offerId),
    retry: false,
  });
  const [price, setPrice] = useState('');
  const [headline, setHeadline] = useState<string | null>(null);
  const [qrVideoId, setQrVideoId] = useState<string>('');
  const videos = materials.data?.signage ?? [];
  const qrVideo = videos.find((v) => v.id === qrVideoId) ?? null;
  const qr = useQrDataUrl(qrVideo?.sourceUrl ?? null);

  const back = <TextLink to={`/products/${encodeURIComponent(offerId)}`}>← 상품으로</TextLink>;
  if (materials.isPending) {
    return <p className="mx-auto max-w-4xl px-4 py-8 text-sm text-gray-700">불러오는 중…</p>;
  }
  if (materials.isError) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-8">
        <Notice tone="error">{authErrorOf(materials.error, STORE_ERROR_MESSAGES).message}</Notice>
        <p className="text-sm">{back}</p>
      </div>
    );
  }

  const m = materials.data;
  const summary = pickDescription(m)?.summary ?? '';
  const line = headline ?? summary;
  const priceValue = parsePrice(price);
  const priceProblem = price.trim() && priceValue === null ? '숫자로 입력해 주세요.' : null;
  const tags = [
    ...(m.cosmetic?.functionalTypes ?? []).map((k) => FUNCTIONAL_TYPE_LABEL[k] ?? k),
    ...(m.cosmetic?.skinTypes ?? []).map((k) => `${SKIN_TYPE_LABEL[k] ?? k} 피부`),
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 print:max-w-none print:p-0">
      <div className="space-y-4 print:hidden">
        <p className="text-sm">{back}</p>
        <h1 className="text-2xl font-bold text-gray-900">POP 만들기</h1>
        <p className="text-sm text-gray-700">
          판매가와 문구를 넣고 인쇄합니다. 인쇄 창에서 용지(A4 등)와 「배경 그래픽」을 고르세요.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="pop-price" className="block text-sm font-medium text-gray-800">
              매장 판매가(선택)
            </label>
            <input
              id="pop-price"
              inputMode="numeric"
              maxLength={15}
              className={input}
              placeholder="예: 25,000"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              aria-invalid={priceProblem ? true : undefined}
            />
            {priceProblem && <p className="text-sm text-red-700">{priceProblem}</p>}
          </div>
          <div className="space-y-1">
            <label htmlFor="pop-headline" className="block text-sm font-medium text-gray-800">
              한 줄 문구
            </label>
            <input
              id="pop-headline"
              maxLength={80}
              className={input}
              value={line}
              onChange={(e) => setHeadline(e.target.value)}
            />
          </div>
          {videos.length > 0 && (
            <div className="space-y-1">
              <label htmlFor="pop-qr" className="block text-sm font-medium text-gray-800">
                QR(제품 영상)
              </label>
              <select
                id="pop-qr"
                className={input}
                value={qrVideoId}
                onChange={(e) => setQrVideoId(e.target.value)}
              >
                <option value="">넣지 않음</option>
                {videos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <button
          type="button"
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
          onClick={() => window.print()}
        >
          인쇄
        </button>
      </div>

      <article
        aria-label="POP 미리 보기"
        className="mx-auto flex aspect-[1/1.414] w-full max-w-xl flex-col justify-between rounded-2xl border-4 border-brand-500 bg-white p-8 print:max-w-none print:break-inside-avoid print:rounded-none"
      >
        <div className="space-y-4">
          {tags.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {tags.map((tag) => (
                <li
                  key={tag}
                  className="rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-700"
                >
                  {tag}
                </li>
              ))}
            </ul>
          )}
          <h2 className="text-4xl font-extrabold leading-tight text-gray-900">{m.productName}</h2>
          {line && <p className="text-xl font-medium text-gray-800">{line}</p>}
          {m.cosmetic?.usageInstructions && (
            <p className="whitespace-pre-line text-base text-gray-700">
              {m.cosmetic.usageInstructions}
            </p>
          )}
        </div>
        <div className="flex items-end justify-between gap-4">
          {priceValue !== null ? (
            <p className="text-5xl font-extrabold text-brand-700">{won(priceValue)}</p>
          ) : (
            <span />
          )}
          {qr && (
            <figure className="text-center">
              <img src={qr} alt="제품 영상 QR" className="h-32 w-32" />
              <figcaption className="mt-1 text-xs text-gray-600">찍으면 영상이 나와요</figcaption>
            </figure>
          )}
        </div>
      </article>
    </div>
  );
}
