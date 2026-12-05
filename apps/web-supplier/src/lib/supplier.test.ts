import { beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('@o4o-retail/web-shared/api', () => ({ api: http }));

import {
  fetchSupplierState,
  registerSupplier,
  setKcosSupply,
  setSupplierOrganizationId,
  type SupplierProduct,
} from './supplier';

function rejectWith(status: number, data: unknown) {
  return Object.assign(new Error(String(status)), {
    isAxiosError: true,
    response: { status, data },
  });
}

const product = (over: Partial<SupplierProduct> = {}): SupplierProduct => ({
  id: 'offer-1',
  masterId: 'm1',
  masterName: '수분 크림',
  isActive: true,
  isPublic: false,
  distributionType: 'SERVICE',
  approvalStatus: 'APPROVED',
  priceGeneral: 10000,
  serviceKeys: [],
  serviceApprovals: [],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  setSupplierOrganizationId(null);
});

describe('화장품 매장 공급 신청', () => {
  it('지금 공급 대상은 그대로 두고 kcos-store 만 더한다(거르기는 서버가 한다)', async () => {
    http.patch.mockResolvedValue({ data: { data: { serviceKeys: [], serviceApprovals: [] } } });
    await setKcosSupply(product({ serviceKeys: ['pharmacy-store', 'neture'] }), true);
    expect(http.patch).toHaveBeenCalledWith(
      '/api/v1/neture/supplier/products/offer-1/distribution',
      { serviceKeys: ['pharmacy-store', 'neture', 'kcos-store'] },
      { headers: {} },
    );
  });

  it('철회는 kcos-store 만 뺀다', async () => {
    http.patch.mockResolvedValue({ data: { data: {} } });
    await setKcosSupply(product({ serviceKeys: ['kcos-store', 'pharmacy-store'] }), false);
    expect(http.patch.mock.calls[0][1]).toEqual({ serviceKeys: ['pharmacy-store'] });
  });

  it('고른 공급자 조직을 X-Organization-Id 로 보낸다', async () => {
    setSupplierOrganizationId('org-9');
    http.patch.mockResolvedValue({ data: { data: {} } });
    await setKcosSupply(product(), true);
    expect(http.patch.mock.calls[0][2]).toEqual({ headers: { 'X-Organization-Id': 'org-9' } });
  });
});

describe('공급자 상태', () => {
  it('공급자가 아니면 none (응답 모양 두 가지)', async () => {
    http.get.mockRejectedValueOnce(rejectWith(403, { error: { code: 'NO_SUPPLIER' } }));
    await expect(fetchSupplierState()).resolves.toEqual({ kind: 'none' });
    http.get.mockRejectedValueOnce(rejectWith(403, { success: false, error: 'NO_SUPPLIER' }));
    await expect(fetchSupplierState()).resolves.toEqual({ kind: 'none' });
  });

  it('여러 공급자면 후보를 돌려준다', async () => {
    const candidates = [
      { supplierId: 's1', organizationId: 'o1', status: 'ACTIVE', organizationName: 'A' },
    ];
    http.get.mockRejectedValueOnce(
      rejectWith(409, { error: { code: 'SUPPLIER_CONTEXT_REQUIRED' }, candidates }),
    );
    await expect(fetchSupplierState()).resolves.toEqual({ kind: 'choose', candidates });
  });

  it('다른 오류는 그대로 던진다', async () => {
    http.get.mockRejectedValueOnce(rejectWith(500, {}));
    await expect(fetchSupplierState()).rejects.toThrow();
  });
});

it('공급자 등록은 약관 판 · 종류만 근거로 보낸다', async () => {
  http.post.mockResolvedValue({ data: { data: { id: 's1', status: 'PENDING' } } });
  await registerSupplier({
    name: '뷰티랩',
    slug: 'beauty-lab',
    policies: [
      { policyDocumentId: 't', documentType: 'terms', version: 2, title: 'T', content: '…' },
      { policyDocumentId: 'p', documentType: 'privacy', version: 1, title: 'P', content: '…' },
    ],
  });
  expect(http.post).toHaveBeenCalledWith('/api/v1/neture/supplier/register', {
    name: '뷰티랩',
    slug: 'beauty-lab',
    policyReferences: [
      { policyDocumentId: 't', version: 2, documentType: 'terms' },
      { policyDocumentId: 'p', version: 1, documentType: 'privacy' },
    ],
  });
});
