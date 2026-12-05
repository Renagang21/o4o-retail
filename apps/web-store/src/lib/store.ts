/**
 * 화장품 매장 — 가입 신청 · 공급 상품 · 매장 자료.
 * o4o-약국 @ 0471cc5f
 *   가입 신청: `modules/service-store-application/service-store-application.routes.ts` (`/api/v1/kcos-store/store-applications*`)
 *     입력 규칙: `services/admin/member-registration-contract.ts` · `service-store-application.service.ts`
 *     승인되면 매장 조직 · `kcos-store` 멤버십(active · store_owner)이 한 번에 생긴다. 신청 중에는 멤버십이 없다.
 *   공급 상품 · 자료: `modules/service-store/service-store.routes.ts` · `approved-offer-catalog.service.ts`
 *     (활성 `kcos-store` 멤버십 필요 — 아니면 403 SERVICE_MEMBERSHIP_REQUIRED)
 */
import { api } from '@o4o-retail/web-shared/api';

const BASE = '/api/v1/kcos-store';

function dataOf<T>(body: unknown): T {
  return (body as { data?: T } | undefined)?.data as T;
}

// ── 매장 가입 신청 ─────────────────────────────────────────────

export interface StorePolicy {
  policyDocumentId: string;
  serviceKey: string;
  documentType: 'terms' | 'privacy';
  version: number;
  title: string;
  content: string;
}

export type ApplicationStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface StoreApplication {
  id: string;
  status: ApplicationStatus;
  fields: Record<string, string>;
  organizationId: string | null;
  reviewReason: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function getStorePolicies(): Promise<StorePolicy[]> {
  const { data } = await api.get(`${BASE}/store-applications/policies`);
  return dataOf<StorePolicy[]>(data) ?? [];
}

export async function getMyStoreApplication(): Promise<StoreApplication | null> {
  const { data } = await api.get(`${BASE}/store-applications/me`);
  return dataOf<StoreApplication | null>(data) ?? null;
}

/** 서버 업로드 한도(8,000,000 바이트)와 같게 맞춘다. */
export const DOCUMENT_MAX_BYTES = 8_000_000;
export const DOCUMENT_TYPES = ['application/pdf', 'image/png', 'image/jpeg'] as const;

export function documentProblem(file: File): string | null {
  if (!(DOCUMENT_TYPES as readonly string[]).includes(file.type)) {
    return 'PDF · PNG · JPEG 파일만 올릴 수 있습니다.';
  }
  if (file.size > DOCUMENT_MAX_BYTES) return '파일은 8MB 까지 올릴 수 있습니다.';
  return null;
}

export async function uploadBusinessDocument(
  file: File,
): Promise<{ id: string; fileName: string }> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post(`${BASE}/store-applications/document`, form, {
    timeout: 60_000,
  });
  return dataOf<{ id: string; fileName: string }>(data);
}

export interface StoreApplicationInput {
  businessName: string;
  businessNumber: string;
  representativeName: string;
  businessRegistrationDocumentId: string;
  zipCode: string;
  address: string;
  addressDetail: string;
  contactPhone: string;
}

/** 빈 선택 항목은 보내지 않는다(서버는 정해진 키만 받는다). 약관이 게시돼 있으면 종류마다 하나씩 동의를 붙인다. */
export async function applyForStore(
  input: StoreApplicationInput,
  policies: StorePolicy[],
): Promise<StoreApplication> {
  const fields = Object.fromEntries(
    Object.entries(input)
      .map(([key, value]) => [key, value.trim()] as const)
      .filter(([, value]) => value),
  );
  const { data } = await api.post(`${BASE}/store-applications`, {
    fields,
    ...(policies.length > 0 && {
      policyReferences: policies.map(({ policyDocumentId, version, documentType }) => ({
        policyDocumentId,
        version,
        documentType,
      })),
    }),
  });
  return dataOf<StoreApplication>(data);
}

export async function cancelStoreApplication(id: string) {
  await api.post(`${BASE}/store-applications/${encodeURIComponent(id)}/cancel`, {});
}

/** 사업자등록번호 — 숫자 10자리(공백 · 하이픈 허용). */
export function normalizeBusinessNumber(value: string): string | null {
  const digits = value.replace(/[\s-]/g, '');
  return /^\d{10}$/.test(digits) ? digits : null;
}

export function formatBusinessNumber(digits: string): string {
  return digits.length === 10
    ? `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`
    : digits;
}

// ── 공급 상품 · 매장 자료 ─────────────────────────────────────────────

export interface CatalogItem {
  offerId: string;
  supplierId: string;
  supplierName: string | null;
  productName: string;
  unitPrice: number;
  hasServicePrice: boolean;
  trackInventory: boolean;
  availableQuantity: number | null;
  approvedAt: string | null;
  /** 대표 사진 — o4o-약국이 아직 주지 않을 수 있다. */
  primaryImageUrl?: string | null;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export async function listCatalog(params: {
  page: number;
  search?: string;
}): Promise<{ items: CatalogItem[]; pagination: Pagination }> {
  const { data } = await api.get(`${BASE}/store/products`, {
    params: { page: params.page, limit: 20, ...(params.search && { search: params.search }) },
  });
  const body = data as { data?: CatalogItem[]; pagination?: Pagination };
  const items = body.data ?? [];
  return {
    items,
    pagination: body.pagination ?? { page: 1, limit: 20, total: items.length, totalPages: 1 },
  };
}

export interface CosmeticInfo {
  fullIngredients: string | null;
  skinTypes: string[];
  functionalTypes: string[];
  shelfLifeMonths: number | null;
  periodAfterOpeningMonths: number | null;
  usageInstructions: string | null;
  cautions: string | null;
}

export interface ProductMaterials {
  offerId: string;
  productName: string;
  productMasterId: string | null;
  /** 대표 사진 — o4o-약국이 아직 주지 않을 수 있다. */
  primaryImageUrl?: string | null;
  descriptions: {
    language: string | null;
    summary: string | null;
    content: string | null;
    source: 'canonical' | 'offer';
  }[];
  cosmetic: CosmeticInfo | null;
  signage: {
    id: string;
    name: string;
    description: string | null;
    sourceType: string;
    sourceUrl: string;
    embedId: string | null;
    thumbnailUrl: string | null;
  }[];
}

/** https 사진 주소만 쓴다(그 밖의 값은 무시). */
export function safeImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** 보일 매장용 설명 — 한국어, 그중 공급자 기본 설명을 먼저. */
export function pickDescription(m: ProductMaterials) {
  const korean = m.descriptions.filter((d) => (d.language ?? 'ko') === 'ko');
  return korean.find((d) => d.source === 'canonical') ?? korean[0] ?? m.descriptions[0] ?? null;
}

export async function getProductMaterials(offerId: string): Promise<ProductMaterials> {
  const { data } = await api.get(`${BASE}/store/products/${encodeURIComponent(offerId)}/materials`);
  return dataOf<ProductMaterials>(data);
}

// 화장품 상품 정보 표시 이름 — o4o-약국 `product-cosmetic-extension.service.ts` 값 목록과 같다.
export const SKIN_TYPE_LABEL: Readonly<Record<string, string>> = {
  dry: '건성',
  oily: '지성',
  combination: '복합성',
  sensitive: '민감성',
  normal: '중성',
};

export const FUNCTIONAL_TYPE_LABEL: Readonly<Record<string, string>> = {
  whitening: '미백',
  wrinkle: '주름 개선',
  uv_protection: '자외선 차단',
  hair_color: '염모',
  hair_removal: '제모',
  hair_loss: '탈모 증상 완화',
  acne: '여드름성 피부 완화',
  atopic_dryness: '아토피성 피부 건조 완화',
  stretch_marks: '튼살 붉은 선 완화',
};

export const STORE_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  INVALID_STORE_APPLICATION_INPUT: '입력 값을 확인해 주세요.',
  STORE_APPLICATION_FIELD_REQUIRED: '필수 항목을 모두 입력해 주세요.',
  ACCOUNT_NOT_ACTIVE: '계정 가입 확인(이메일 확인)이 끝난 뒤 신청할 수 있습니다.',
  SERVICE_MEMBERSHIP_BLOCKED:
    '이 계정은 지금 화장품 매장으로 신청할 수 없습니다. 운영자에게 문의해 주세요.',
  STORE_APPLICATION_PENDING: '이미 검토 중인 신청이 있습니다.',
  STORE_APPLICATION_APPROVED: '이미 승인된 매장입니다. 화면을 새로 고쳐 주세요.',
  STORE_APPLICATION_NOT_FOUND: '신청을 찾을 수 없습니다.',
  STORE_APPLICATION_NOT_PENDING: '검토 중인 신청만 취소할 수 있습니다.',
  ENROLLMENT_POLICY_REQUIRED: '매장 이용약관 · 개인정보 안내를 확인하고 동의해 주세요.',
  POLICY_UNAVAILABLE: '약관을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  DOCUMENT_REQUIRED: '사업자등록증 파일을 골라 주세요.',
  INVALID_DOCUMENT: 'PDF · PNG · JPEG 파일(8MB 이하)만 올릴 수 있습니다.',
  STORE_APPLICATION_UNAVAILABLE: '지금은 신청을 받을 수 없습니다. 잠시 후 다시 시도해 주세요.',
  SERVICE_MEMBERSHIP_REQUIRED: '승인된 매장만 볼 수 있습니다.',
  PRODUCT_NOT_AVAILABLE: '이 매장에서 볼 수 있는 상품이 아닙니다.',
  INVALID_INPUT: '입력 값을 확인해 주세요.',
};
