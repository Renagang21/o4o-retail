import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

/** 주소 → QR 그림(data URL). 주소가 없으면 null. */
export function useQrDataUrl(url: string | null, width = 240) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!url) {
      setDataUrl(null);
      return;
    }
    QRCode.toDataURL(url, { margin: 1, width })
      .then((value) => alive && setDataUrl(value))
      .catch(() => alive && setDataUrl(null));
    return () => {
      alive = false;
    };
  }, [url, width]);
  return dataUrl;
}
