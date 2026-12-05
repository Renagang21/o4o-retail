import { useState } from 'react';
import { safeImageUrl } from '@/lib/store';

/**
 * 상품 사진 — 서버가 사진 주소를 주면 보이고, 없거나 못 불러오면 아무것도 그리지 않는다.
 * (o4o-약국 매장 상품 응답에 사진 필드가 붙기 전에도 화면이 깨지지 않게 한다.)
 */
export function ProductImage({
  url,
  alt,
  className,
}: {
  url: string | null | undefined;
  alt: string;
  className: string;
}) {
  const [broken, setBroken] = useState(false);
  const src = safeImageUrl(url);
  if (!src || broken) return null;
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={`shrink-0 rounded-lg bg-gray-100 object-cover ${className}`}
      onError={() => setBroken(true)}
    />
  );
}
