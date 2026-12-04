/**
 * 공급자 API — o4o-약국 API 서버의 공급자 경로(`/api/v1/neture/supplier/*`)와
 * o4o-화장품 공급 신청(`serviceKeys: ['kcos-store']`)을 부른다.
 *
 * 근거: o4o-약국 @ 0471cc5f
 * - 등록 · 상태: `modules/neture/controllers/supplier-management*` · `services/supplier-business.service.ts`
 * - 상품 · 공급 대상: `controllers/supplier-product.controller.ts` · `services/supplier-offer-distribution.service.ts`
 * - 공급자 선택: `middleware/supplier-context.resolver.ts` (`X-Organization-Id` = 공급자 **조직** id)
 */
import { api } from '@o4o-retail/web-shared/api';
import { SERVICE_KEY } from '@o4o-retail/web-shared/auth';

const SUPPLIER = '/api/v1/neture/supplier';

// ── 공급자 선택(한 계정이 여러 공급자에 속할 때) ─────────────────────────────
const CONTEXT_STORAGE_KEY = 'kcos-supplier-organization-id';

export function getSupplierOrganizationId(): string | null {
  try {
    return window.sessionStorage.getItem(CONTEXT_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setSupplierOrganizationId(organizationId: string | null): void {
  try {
    if (organizationId) window.sessionStorage.setItem(CONTEXT_STORAGE_KEY, organizationId);
    else window.sessionStorage.removeItem(CONTEXT_STORAGE_KEY);
  } catch {
    // 저장소를 못 쓰면 매번 고른다.
  }
}

function contextHeaders(): Record<string, string> {
  const id = getSupplierOrganizationId();
  return id ? { 'X-Organization-Id': id } : {};
}

function dataOf<T>(body: unknown): T {
  return (body as { data?: T } | undefined)?.data as T;
}

// ── 등록 · 상태 ──────────────────────────────────────────────────────────────
export type SupplierStatus = 'PENDING' | 'ACTIVE' | 'INACTIVE' | 'REJECTED';

export interface SupplierProfile {
  id: string;
  name: string;
  slug: string;
  status: SupplierStatus;
  profileComplete?: boolean;
  activationReady?: boolean;
  missingActivationFields?: string[];
}

export interface SupplierContextCandidate {
  supplierId: string;
  organizationId: string;
  status: string;
  organizationName: string;
}

export type SupplierState =
  | { kind: 'supplier'; profile: SupplierProfile }
  | { kind: 'none' }
  | { kind: 'choose'; candidates: SupplierContextCandidate[] };

interface ErrorBody {
  error?: string | { code?: string };
  code?: string;
  candidates?: SupplierContextCandidate[];
}

function errorCode(body: ErrorBody | undefined): string | null {
  if (!body) return null;
  if (body.error && typeof body.error === 'object') return body.error.code ?? body.code ?? null;
  return body.code ?? (typeof body.error === 'string' ? body.error : null);
}

/** 내 공급자 상태. 공급자가 아니면 `none`, 여러 공급자 중 골라야 하면 `choose`. */
export async function fetchSupplierState(): Promise<SupplierState> {
  try {
    const { data } = await api.get(`${SUPPLIER}/profile`, { headers: contextHeaders() });
    return { kind: 'supplier', profile: dataOf<SupplierProfile>(data) };
  } catch (error) {
    const response = (error as { response?: { status: number; data?: ErrorBody } }).response;
    const code = errorCode(response?.data);
    if (response?.status === 403 && code === 'NO_SUPPLIER') return { kind: 'none' };
    if (response?.status === 409 && code === 'SUPPLIER_CONTEXT_REQUIRED') {
      return { kind: 'choose', candidates: response.data?.candidates ?? [] };
    }
    if (response?.status === 403 && code === 'SUPPLIER_CONTEXT_FORBIDDEN') {
      setSupplierOrganizationId(null);
    }
    throw error;
  }
}

export interface EnrollmentPolicy {
  policyDocumentId: string;
  documentType: 'terms' | 'privacy';
  version: number;
  title: string;
  content: string;
}

/** 공급자 이용약관 · 개인정보 안내(공급자 공통 — 업종과 무관). */
export async function getSupplierEnrollmentPolicies(): Promise<EnrollmentPolicy[]> {
  const { data } = await api.get('/api/v1/public/services/supplier/enrollment-policies');
  return dataOf<EnrollmentPolicy[]>(data) ?? [];
}

export interface SupplierRegistrationInput {
  name: string;
  slug: string;
  contactEmail?: string;
  policies: EnrollmentPolicy[];
}

export async function registerSupplier(input: SupplierRegistrationInput): Promise<SupplierProfile> {
  const { data } = await api.post(`${SUPPLIER}/register`, {
    name: input.name,
    slug: input.slug,
    ...(input.contactEmail && { contactEmail: input.contactEmail }),
    policyReferences: input.policies.map(({ policyDocumentId, version, documentType }) => ({
      policyDocumentId,
      version,
      documentType,
    })),
  });
  return dataOf<SupplierProfile>(data);
}

export const SUPPLIER_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  NETURE_MEMBERSHIP_REQUIRED:
    'O4O(Neture) 회원 가입 승인이 끝난 계정만 공급자로 등록할 수 있습니다. 회원 가입 신청 상태를 확인해 주세요.',
  MISSING_NAME: '공급자 이름을 입력해 주세요.',
  INVALID_SLUG: '주소 이름은 영문 소문자 · 숫자 · 하이픈(-)만 쓸 수 있습니다.',
  USER_ALREADY_HAS_SUPPLIER: '이미 공급자로 등록한 계정입니다.',
  SLUG_ALREADY_EXISTS: '이미 쓰이는 주소 이름입니다. 다른 이름을 입력해 주세요.',
  ENROLLMENT_POLICY_REQUIRED: '공급자 이용약관 · 개인정보 안내를 확인하고 동의해 주세요.',
  SUPPLIER_NOT_ACTIVE: '공급자 승인이 끝난 뒤 쓸 수 있습니다.',
  NO_SUPPLIER: '공급자로 등록한 뒤 쓸 수 있습니다.',
  PRODUCT_NOT_APPROVED: '상품 등록 승인이 끝난 상품만 화장품 매장에 공급 신청할 수 있습니다.',
  PRODUCT_INACTIVE: '판매 중지된 상품입니다. 먼저 판매를 켜 주세요.',
  PRICE_REQUIRED: '공급가를 먼저 입력해 주세요.',
  OFFER_NOT_FOUND: '상품을 찾을 수 없습니다.',
  NOT_OWNED: '내 상품이 아닙니다.',
  MASTER_NOT_FOUND: '표준 제품을 찾을 수 없습니다.',
  MASTER_NOT_ACTIVE: '지금은 쓸 수 없는 표준 제품입니다.',
  OFFER_ALREADY_EXISTS: '이미 등록한 제품입니다.',
  OFFER_IN_RECYCLE_BIN: '휴지통에 있는 상품입니다. o4o 공급자 화면에서 복구해 주세요.',
};

// ── 상품 · 화장품 매장 공급 신청 ────────────────────────────────────────────
export type ServiceApprovalStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface ServiceApproval {
  serviceKey: string;
  status: ServiceApprovalStatus | string;
  reason?: string | null;
}

export interface SupplierProduct {
  id: string;
  masterId: string | null;
  masterName: string | null;
  isActive: boolean;
  isPublic: boolean;
  distributionType: 'PUBLIC' | 'SERVICE' | 'PRIVATE';
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  registrationRejectionReason?: string | null;
  priceGeneral: number | null;
  consumerReferencePrice?: number | null;
  stockQuantity?: number | null;
  serviceKeys: string[];
  serviceApprovals: ServiceApproval[];
  primaryImageUrl?: string | null;
  regulatoryType?: string | null;
}

export interface Page<T> {
  items: T[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export async function listSupplierProducts(params: {
  page: number;
  keyword?: string;
}): Promise<Page<SupplierProduct>> {
  const { data } = await api.get(`${SUPPLIER}/products`, {
    headers: contextHeaders(),
    params: {
      page: String(params.page),
      limit: '20',
      ...(params.keyword && { keyword: params.keyword }),
    },
  });
  const body = data as {
    data?: SupplierProduct[];
    pagination?: Page<SupplierProduct>['pagination'];
  };
  const items = body.data ?? [];
  return {
    items,
    pagination: body.pagination ?? {
      page: 1,
      limit: items.length,
      total: items.length,
      totalPages: 1,
    },
  };
}

/** 이 상품의 화장품 매장 공급 상태. 신청하지 않았으면 null. */
export function kcosApprovalOf(product: SupplierProduct): ServiceApproval | null {
  return product.serviceApprovals?.find((a) => a.serviceKey === SERVICE_KEY) ?? null;
}

/** 공급 신청 상태를 바꿀 수 있는 서비스 키(o4o-약국 `approval-service-keys.ts`). */
const APPROVAL_SERVICE_KEYS = ['pharmacy-store', SERVICE_KEY];

/**
 * 화장품 매장 공급 신청 · 철회. 서버는 `serviceKeys` 를 승인 대상 전체로 **교체**하므로,
 * 다른 업종(약국 매장) 공급 대상은 그대로 두고 `kcos-store` 만 더하거나 뺀다.
 */
export async function setKcosSupply(product: SupplierProduct, enabled: boolean) {
  const others = (product.serviceKeys ?? []).filter(
    (key) => APPROVAL_SERVICE_KEYS.includes(key) && key !== SERVICE_KEY,
  );
  const serviceKeys = enabled ? [...others, SERVICE_KEY] : others;
  const { data } = await api.patch(
    `${SUPPLIER}/products/${encodeURIComponent(product.id)}/distribution`,
    { serviceKeys },
    { headers: contextHeaders() },
  );
  return dataOf<{ serviceKeys: string[]; serviceApprovals: ServiceApproval[] }>(data);
}

export interface ProductMaster {
  id: string;
  name: string;
  barcode?: string | null;
  manufacturerName?: string | null;
  specification?: string | null;
  regulatoryType?: string | null;
  brand?: { id: string; name: string } | null;
  primaryImageUrl?: string | null;
}

/** 표준 제품(공용 상품 DB) 검색. */
export async function searchProductMasters(q: string): Promise<ProductMaster[]> {
  const { data } = await api.get('/api/v1/neture/products/library/search', {
    params: { q, page: 1, limit: 20 },
  });
  return dataOf<ProductMaster[]>(data) ?? [];
}

/** 표준 제품에 내 공급 상품 등록(등록 승인 대기 · 비공개로 시작). */
export async function createProductFromMaster(input: {
  masterId: string;
  priceGeneral: number;
  consumerReferencePrice?: number;
  stockQuantity?: number;
}): Promise<SupplierProduct> {
  const { data } = await api.post(`${SUPPLIER}/products/from-master`, input, {
    headers: contextHeaders(),
  });
  return dataOf<SupplierProduct>(data);
}
