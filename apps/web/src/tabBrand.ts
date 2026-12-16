import { brandTitle, RETAILTOK_BRAND_DIR, type BrandSpace } from '@o4o-retail/shared';
import { useEffect, useLayoutEffect } from 'react';
import { serviceKey, serviceName } from './site';

/*
 * 브라우저 탭 아이콘·제목을 열린 업무 공간에 맞춘다(retailtok 확정 디자인 v4).
 * 대표 주소 하나에서 모든 업무를 여는 체계라 주소로는 공간을 알 수 없어 화면이 바꾼다.
 * 공간 주소(admin. 등)에서는 서버가 처음부터 그 공간의 아이콘으로 낸다(http/static.ts). O4O Retail 은 바꾸지 않는다.
 */
const perSpace = () => serviceKey() === 'retailtok';

export function setTabIcon(space: BrandSpace) {
  if (!perSpace()) return;
  const at = `${RETAILTOK_BRAND_DIR}/space/${space}`;
  for (const el of document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]')) el.href = el.type === 'image/png' ? `${at}-32.png` : `${at}.ico`;
  const apple = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (apple) apple.href = `${at}-180.png`;
}

/** 탭 아이콘과 제목('매장 · retailtok') */
export function setTabBrand(space: BrandSpace, label?: string) {
  if (!perSpace()) return;
  setTabIcon(space);
  document.title = brandTitle(serviceName(), space, label);
}

export const useTabBrand = (space: BrandSpace | null, label?: string) =>
  useEffect(() => {
    if (space) setTabBrand(space, label);
  }, [space, label]);

/** 부모가 먼저 정하고 안쪽 화면(업무 항목)이 덮어쓸 수 있게 화면 그리기 직후에 정한다 */
export const useTabBrandFirst = (space: BrandSpace | null, label?: string) =>
  useLayoutEffect(() => {
    if (space) setTabBrand(space, label);
  }, [space, label]);
