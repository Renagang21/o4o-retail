/**
 * 상품에 붙이는 매장 자료(D5) — 매장용 설명 · 사이니지 영상.
 * 매장은 승인된 상품의 자료로만 본다(o4o-약국 `/api/v1/kcos-store/store/products/:offerId/materials`).
 *
 * 매장용 설명: o4o-약국 `modules/neture/controllers/supplier-store-description.controller.ts` @ 0471cc5f
 *   임시저장(draft) / 검수 요청(needs_review) → 운영자 검수 → 매장 노출(canonical).
 * 사이니지 영상: o4o-약국 `routes/kpa/controllers/supplier-signage-media.controller.ts` (kcos-store · 승인 상품 필수)
 *   draft → 게시(active) → 보관(archived) → draft.
 */
import { api } from '@o4o-retail/web-shared/api';
import { getSupplierOrganizationId } from './supplier';

const DESCRIPTIONS = '/api/v1/neture/supplier/store-descriptions';
const SIGNAGE = '/api/v1/kcos-store/supplier/signage/media';

function headers(): Record<string, string> {
  const id = getSupplierOrganizationId();
  return id ? { 'X-Organization-Id': id } : {};
}

// ── 매장용 설명 ─────────────────────────────────────────────

export type DescriptionStatus =
  | 'draft'
  | 'candidate'
  | 'canonical'
  | 'hidden'
  | 'needs_review'
  | 'revision_requested'
  | 'deprecated';

export interface StoreDescription {
  id: string;
  masterId: string;
  language: string | null;
  status: DescriptionStatus;
  summary: string | null;
  content: string;
  submittedAt: string | null;
  updatedAt: string;
  reviewNote: string | null;
  revisionDueAt: string | null;
}

export const DESCRIPTION_STATUS_LABEL: Record<DescriptionStatus, string> = {
  draft: '임시저장',
  candidate: '검토 후보',
  canonical: '매장에 보이는 중',
  hidden: '숨김',
  needs_review: '검수 대기',
  revision_requested: '수정 요청 받음',
  deprecated: '보관',
};

/** 공급자가 고치거나 철회할 수 있는 상태(서버 upsert · 철회 대상과 같다). */
export const EDITABLE_DESCRIPTION_STATUSES: readonly DescriptionStatus[] = [
  'draft',
  'needs_review',
  'revision_requested',
];

export async function listStoreDescriptions(masterId: string): Promise<StoreDescription[]> {
  const { data } = await api.get(DESCRIPTIONS, { headers: headers(), params: { masterId } });
  return (data as { data?: { items?: StoreDescription[] } }).data?.items ?? [];
}

export async function saveStoreDescription(input: {
  offerId: string;
  content: string;
  summary: string;
  submit: boolean;
}) {
  await api.post(
    DESCRIPTIONS,
    {
      offerId: input.offerId,
      content: input.content,
      summary: input.summary,
      language: 'ko',
      submit: input.submit,
    },
    { headers: headers() },
  );
}

export async function withdrawStoreDescription(id: string) {
  await api.delete(`${DESCRIPTIONS}/${encodeURIComponent(id)}`, { headers: headers() });
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** 입력한 글을 문단(빈 줄) · 줄바꿈만 살린 HTML 로 바꾼다. 서버가 한 번 더 정화한다. */
export function textToHtml(text: string): string {
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${para.replace(/[&<>"']/g, (c) => ESCAPES[c]).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** 저장된 HTML 을 편집용 글로 되돌린다(문단은 빈 줄, <br> 은 줄바꿈, 나머지 태그는 뺀다). */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li)>/gi, '\n\n')
      .replace(/<li[^>]*>/gi, '· '),
    'text/html',
  );
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

// ── 사이니지 영상 ─────────────────────────────────────────────

export type SignageStatus = 'draft' | 'active' | 'archived';

export interface SignageMedia {
  id: string;
  name: string;
  description: string | null;
  sourceType: 'youtube' | 'vimeo' | string;
  sourceUrl: string;
  thumbnailUrl: string | null;
  status: SignageStatus | string;
  productMasterId: string | null;
  updatedAt: string;
}

export const SIGNAGE_STATUS_LABEL: Record<string, string> = {
  draft: '준비 중',
  active: '게시 중',
  archived: '보관',
};

export async function listSignageMedia(): Promise<SignageMedia[]> {
  const { data } = await api.get(SIGNAGE, { headers: headers() });
  return (data as { data?: SignageMedia[] }).data ?? [];
}

export async function createSignageMedia(input: {
  name: string;
  sourceUrl: string;
  description: string;
  productMasterId: string;
}): Promise<SignageMedia> {
  const { data } = await api.post(
    SIGNAGE,
    {
      name: input.name,
      sourceUrl: input.sourceUrl,
      description: input.description || null,
      productMasterId: input.productMasterId,
    },
    { headers: headers() },
  );
  return (data as { data: SignageMedia }).data;
}

export type SignageAction = 'publish' | 'archive' | 'unarchive';

export async function changeSignageStatus(id: string, action: SignageAction) {
  await api.post(`${SIGNAGE}/${encodeURIComponent(id)}/${action}`, {}, { headers: headers() });
}

export async function deleteSignageMedia(id: string) {
  await api.delete(`${SIGNAGE}/${encodeURIComponent(id)}`, { headers: headers() });
}

/** 지금 상태에서 할 수 있는 일(서버 전이 표와 같다). */
export function signageActionsOf(status: string): { action: SignageAction; label: string }[] {
  if (status === 'draft') return [{ action: 'publish', label: '게시' }];
  if (status === 'active') return [{ action: 'archive', label: '보관' }];
  if (status === 'archived') return [{ action: 'unarchive', label: '보관 해제' }];
  return [];
}

/** YouTube · Vimeo 주소만 받는다(서버와 같은 기준의 가벼운 사전 확인). */
export function isVideoUrl(value: string): boolean {
  const v = value.trim();
  if (!/^https?:\/\//i.test(v)) return false;
  return /(youtube\.com\/|youtu\.be\/|vimeo\.com\/)/i.test(v);
}

export const MATERIAL_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  SUPPLIER_MEMBERSHIP_REQUIRED: '승인된 공급자만 쓸 수 있습니다.',
  OFFER_NOT_FOUND: '내 상품을 찾을 수 없습니다.',
  MASTER_NOT_LINKED: '표준 제품에 연결되지 않은 상품이라 설명을 붙일 수 없습니다.',
  CONTENT_EMPTY: '설명 본문을 입력해 주세요.',
  CONTENT_EMPTY_AFTER_SANITIZE: '설명 본문에 쓸 수 있는 내용이 없습니다.',
  CONTENT_TOO_LONG: '설명 본문이 너무 깁니다.',
  WITHDRAW_FORBIDDEN_STATUS: '검수가 끝난(매장에 보이는) 설명은 철회할 수 없습니다.',
  STORE_DESC_NOT_FOUND: '철회할 설명을 찾을 수 없습니다.',
  INVALID_VIDEO_URL: 'YouTube 또는 Vimeo 영상 주소를 넣어 주세요.',
  PRODUCT_REQUIRED: '영상을 붙일 제품이 필요합니다.',
  PRODUCT_NOT_APPROVED: '화장품 매장 공급이 승인된 상품에만 영상을 붙일 수 있습니다.',
  SIGNAGE_MEDIA_NOT_FOUND: '영상을 찾을 수 없습니다.',
  INVALID_STATUS_TRANSITION: '지금 상태에서는 바꿀 수 없습니다. 화면을 새로 고쳐 주세요.',
  SIGNAGE_MEDIA_IN_USE: '매장에서 쓰는 중인 영상이라 삭제할 수 없습니다. 보관해 주세요.',
  DELETE_BLOCKED_ACTIVE: '게시 중인 영상은 먼저 보관해야 삭제할 수 있습니다.',
  VALIDATION_ERROR: '입력 값을 확인해 주세요.',
};
