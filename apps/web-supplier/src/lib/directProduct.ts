/**
 * 공용 상품 DB 에 없는 제품 직접 등록.
 * o4o-약국 `POST /api/v1/neture/supplier/products/direct` @ 0471cc5f
 *   (`services/supplier-direct-offer.validation.ts` — 정해진 키만 받는다 · 이미지 HTTPS 10개)
 * 등록은 「제품 등록 승인」 대기(PENDING · 판매 중지)로 시작하고 운영자가 승인한다. 표준 제품에 연결되지 않는다.
 *
 * 사진: 공용 미디어 업로드(`POST /api/v1/platform/media-library/upload`, consent=false → 공용 목록 비공개 ·
 *   파일 주소는 공개) — 사진 10MB · JPEG/PNG/WebP/GIF(서버가 내용으로 한 번 더 확인).
 */
import { api } from '@o4o-retail/web-shared/api';
import { getSupplierOrganizationId } from './supplier';

export const DIRECT_PRODUCT_MAX_IMAGES = 10;
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;

/** 화장품 매장에서 쓸 제품 구분(서버는 그 밖의 구분도 받지만 이 화면에서는 고르지 않는다). */
export const PRODUCT_KINDS = [
  ['COSMETIC', '화장품'],
  ['QUASI_DRUG', '의약외품'],
  ['GENERAL', '일반 상품'],
] as const;

export interface DirectProductInput {
  productName: string;
  specification: string | null;
  manufacturerName: string | null;
  regulatoryType: string;
  imageUrls: string[];
  consumerShortDescription: string | null;
  consumerDetailDescription: string | null;
  priceGeneral: number;
  consumerReferencePrice: number | null;
  stockQuantity: number | null;
}

export async function createDirectProduct(input: DirectProductInput): Promise<{ id: string }> {
  const id = getSupplierOrganizationId();
  const { data } = await api.post('/api/v1/neture/supplier/products/direct', input, {
    headers: id ? { 'X-Organization-Id': id } : {},
  });
  return (data as { data: { id: string } }).data;
}

/** 사진을 고르기 전에 가볍게 확인한다. 문제가 없으면 null. */
export function imageFileProblem(file: File): string | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return 'JPEG · PNG · WebP · GIF 사진만 올릴 수 있습니다.';
  }
  if (file.size > IMAGE_MAX_BYTES) return '사진은 10MB 까지 올릴 수 있습니다.';
  return null;
}

export async function uploadProductImage(file: File): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  form.append('consent', 'false');
  form.append('folder', 'product-thumbnail');
  const { data } = await api.post('/api/v1/platform/media-library/upload', form, {
    timeout: 60_000,
  });
  const url = (data as { data?: { url?: string } }).data?.url;
  if (!url || !/^https:\/\//i.test(url)) throw new Error('사진 주소를 받지 못했습니다.');
  return url;
}

export const DIRECT_PRODUCT_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  SUPPLIER_NOT_ACTIVE: '승인된 공급자만 상품을 등록할 수 있습니다.',
  PRODUCT_NAME_REQUIRED: '상품명을 입력해 주세요(255자 이내).',
  INVALID_PRICE: '공급가를 1원 이상 숫자로 입력해 주세요.',
  INVALID_REFERENCE_PRICE: '소비자 참고가는 0 이상 숫자로 입력해 주세요.',
  INVALID_STOCK_QUANTITY: '재고 수량은 0 이상 숫자로 입력해 주세요.',
  INVALID_IMAGE_URLS: '사진은 10장까지 올릴 수 있습니다.',
  INVALID_SPECIFICATION: '규격은 1000자 이내로 입력해 주세요.',
  INVALID_MANUFACTURER: '제조사는 255자 이내로 입력해 주세요.',
  INVALID_SHORT_DESCRIPTION: '간단 설명은 500자 이내로 입력해 주세요.',
  INVALID_DETAIL_DESCRIPTION: '상세 설명이 너무 깁니다.',
  SUPPLIER_CATEGORY_SUSPENDED: '이 품목은 지금 등록할 수 없습니다. 운영자에게 문의해 주세요.',
  UNSUPPORTED_FILE_TYPE: 'JPEG · PNG · WebP · GIF 사진만 올릴 수 있습니다.',
  FILE_TOO_LARGE: '사진은 10MB 까지 올릴 수 있습니다.',
  STORAGE_QUOTA_EXCEEDED: '저장 공간이 가득 찼습니다.',
  UPLOAD_FAILED: '사진을 올리지 못했습니다. 잠시 후 다시 시도해 주세요.',
};
