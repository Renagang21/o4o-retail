/**
 * 화장품 상품 정보 제안 — o4o-약국 `controllers/supplier-cosmetic-extension.controller.ts` @ 0471cc5f.
 * 공급자는 제안만 한다. 적용은 공용 상품 DB 관리자 검토(승인 = 전체 교체).
 * 입력 규칙 출처: `services/product-cosmetic-extension.service.ts` (cosmeticExtensionInput · strict).
 */
import { api } from '@o4o-retail/web-shared/api';
import { getSupplierOrganizationId } from './supplier';

const BASE = '/api/v1/kcos-store/supplier/cosmetic-extensions';

function headers(): Record<string, string> {
  const id = getSupplierOrganizationId();
  return id ? { 'X-Organization-Id': id } : {};
}

export const SKIN_TYPES = [
  ['dry', '건성'],
  ['oily', '지성'],
  ['combination', '복합성'],
  ['sensitive', '민감성'],
  ['normal', '중성'],
] as const;

export const FUNCTIONAL_TYPES = [
  ['whitening', '미백'],
  ['wrinkle', '주름 개선'],
  ['uv_protection', '자외선 차단'],
  ['hair_color', '염모'],
  ['hair_removal', '제모'],
  ['hair_loss', '탈모 증상 완화'],
  ['acne', '여드름성 피부 완화'],
  ['atopic_dryness', '아토피성 피부 건조 완화'],
  ['stretch_marks', '튼살 붉은 선 완화'],
] as const;

export interface CosmeticExtensionInput {
  fullIngredients: string | null;
  skinTypes: string[];
  functionalTypes: string[];
  shelfLifeMonths: number | null;
  periodAfterOpeningMonths: number | null;
  usageInstructions: string | null;
  cautions: string | null;
}

export type CosmeticExtension = Partial<CosmeticExtensionInput> & { updatedAt?: string | null };

export interface CosmeticProposal {
  id: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  payload: Partial<CosmeticExtensionInput>;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const PROPOSAL_STATUS_LABEL: Record<CosmeticProposal['status'], string> = {
  pending: '검토 대기',
  approved: '적용됨',
  rejected: '반려',
  withdrawn: '철회',
};

export const COSMETIC_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  SUPPLIER_MEMBERSHIP_REQUIRED: '승인된 공급자만 제안할 수 있습니다.',
  INVALID_INPUT: '입력 값을 확인해 주세요. (기간은 1~120개월)',
  PRODUCT_NOT_SUPPLIED: '내가 공급하는 제품만 제안할 수 있습니다.',
  PROPOSAL_NOT_FOUND: '철회할 수 있는 제안이 없습니다.',
};

export async function getCosmeticInfo(
  masterId: string,
): Promise<{ extension: CosmeticExtension | null; proposals: CosmeticProposal[] }> {
  const { data } = await api.get(`${BASE}/${encodeURIComponent(masterId)}`, { headers: headers() });
  const body = (
    data as {
      data?: { extension?: CosmeticExtension | null; proposals?: CosmeticProposal[] } | null;
    }
  ).data;
  return { extension: body?.extension ?? null, proposals: body?.proposals ?? [] };
}

export async function proposeCosmeticInfo(masterId: string, input: CosmeticExtensionInput) {
  const { data } = await api.post(`${BASE}/${encodeURIComponent(masterId)}/proposals`, input, {
    headers: headers(),
  });
  return (data as { data: CosmeticProposal }).data;
}

export async function withdrawCosmeticProposal(id: string) {
  await api.post(
    `${BASE}/proposals/${encodeURIComponent(id)}/withdraw`,
    {},
    { headers: headers() },
  );
}

/** 빈 칸은 null, 개월 수는 1~120 정수. 형식이 틀리면 'invalid'. */
export function parseMonths(value: string): number | null | 'invalid' {
  const v = value.trim();
  if (!v) return null;
  if (!/^\d+$/.test(v)) return 'invalid';
  const n = Number(v);
  return n >= 1 && n <= 120 ? n : 'invalid';
}
