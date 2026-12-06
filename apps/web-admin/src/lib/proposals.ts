/**
 * 화장품 상품 정보 제안 검토 — 화장품 운영자(o4o-약국 #1683 부터).
 * `/api/v1/kcos-store/operator/cosmetic-extension-proposals` — 제안한 공급자의 같은 상품이 화장품에서 승인된 제안만 보인다.
 * 승인하면 그 상품의 화장품 상품 정보가 제안 내용으로 **전체 교체**된다. 검토 뒤 공급자가 다시 냈으면 409 PROPOSAL_CHANGED.
 */
import { api } from '@o4o-retail/web-shared/api';
import type { CosmeticExtensionInput } from '@o4o-retail/web-shared/cosmetic';
import type { Pagination } from './operator';

const BASE = '/api/v1/kcos-store/operator/cosmetic-extension-proposals';

export type ProposalStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';

export interface CosmeticProposal {
  id: string;
  productMasterId: string;
  productName: string | null;
  supplierId: string;
  supplierName: string | null;
  payload: Partial<CosmeticExtensionInput>;
  status: ProposalStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  revision: string;
}

export const PROPOSAL_STATUS_LABEL: Record<ProposalStatus, string> = {
  pending: '검토 대기',
  approved: '적용',
  rejected: '반려',
  withdrawn: '공급자 철회',
};

export async function listProposals(params: {
  status: ProposalStatus;
  page: number;
}): Promise<{ items: CosmeticProposal[]; pagination: Pagination }> {
  const { data } = await api.get(BASE, {
    params: { status: params.status, page: params.page, limit: 20 },
  });
  const body = data as {
    data?: CosmeticProposal[];
    pagination?: { page: number; limit: number; total: number };
  };
  const items = body.data ?? [];
  const p = body.pagination ?? { page: params.page, limit: 20, total: items.length };
  return { items, pagination: { ...p, totalPages: Math.max(1, Math.ceil(p.total / p.limit)) } };
}

export async function approveProposal(id: string, revision: string, note: string) {
  await api.post(`${BASE}/${encodeURIComponent(id)}/approve`, {
    expectedRevision: revision,
    ...(note && { note }),
  });
}

export async function rejectProposal(id: string, reason: string) {
  await api.post(`${BASE}/${encodeURIComponent(id)}/reject`, { reason });
}

export const PROPOSAL_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  PROPOSAL_NOT_FOUND: '제안을 찾을 수 없습니다. 화면을 새로 고쳐 주세요.',
  PROPOSAL_NOT_PENDING: '이미 처리된 제안입니다. 화면을 새로 고쳐 주세요.',
  PROPOSAL_CHANGED:
    '검토하는 사이 공급자가 내용을 고쳤습니다. 화면을 새로 고쳐 다시 확인해 주세요.',
  MASTER_NOT_FOUND: '상품을 찾을 수 없습니다.',
  INVALID_INPUT: '반려 사유를 입력해 주세요(1000자 이내).',
};
