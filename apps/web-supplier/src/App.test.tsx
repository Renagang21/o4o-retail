import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';

const auth = vi.hoisted(() => ({ fetchCurrentUser: vi.fn() }));
vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  ...auth,
}));

const supplier = vi.hoisted(() => ({
  fetchSupplierState: vi.fn(),
  getSupplierEnrollmentPolicies: vi.fn(),
  listSupplierProducts: vi.fn(),
  setKcosSupply: vi.fn(),
}));
vi.mock('@/lib/supplier', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supplier')>()),
  ...supplier,
}));

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const USER = { id: 'u1', email: 'sup@example.com', roles: [] };
const ACTIVE = { id: 's1', name: '뷰티랩', slug: 'beauty-lab', status: 'ACTIVE' };

beforeEach(() => {
  vi.clearAllMocks();
  auth.fetchCurrentUser.mockResolvedValue(USER);
});

describe('로그인', () => {
  it('로그인하지 않았으면 로그인 화면, 계정 만들기는 Neture 계정 센터로', async () => {
    auth.fetchCurrentUser.mockResolvedValue(null);
    renderAt('/products');
    expect(await screen.findByRole('link', { name: '계정 만들기' })).toHaveAttribute(
      'href',
      'https://neture.co.kr/signup',
    );
  });
});

describe('공급자 확인', () => {
  it('공급자가 아니면 등록 화면 — 약관이 없으면 등록할 수 없다', async () => {
    supplier.fetchSupplierState.mockResolvedValue({ kind: 'none' });
    supplier.getSupplierEnrollmentPolicies.mockResolvedValue([]);
    renderAt('/');
    expect(await screen.findByRole('heading', { name: '공급자 등록' })).toBeInTheDocument();
    expect(await screen.findByText(/공급자 약관이 아직 게시되지 않아/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '공급자 등록 신청' })).toBeDisabled();
  });

  it('승인 대기 공급자는 상태만 보고 상품 메뉴가 없다', async () => {
    supplier.fetchSupplierState.mockResolvedValue({
      kind: 'supplier',
      profile: { ...ACTIVE, status: 'PENDING' },
    });
    renderAt('/');
    expect(await screen.findByText('승인 대기')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '상품' })).not.toBeInTheDocument();
  });
});

describe('상품 · 화장품 매장 공급 신청', () => {
  beforeEach(() => {
    supplier.fetchSupplierState.mockResolvedValue({ kind: 'supplier', profile: ACTIVE });
  });

  it('등록 승인된 상품을 공급 신청한다', async () => {
    const product = {
      id: 'offer-1',
      masterId: 'm1',
      masterName: '수분 크림',
      isActive: true,
      isPublic: false,
      distributionType: 'PRIVATE',
      approvalStatus: 'APPROVED',
      priceGeneral: 12000,
      serviceKeys: [],
      serviceApprovals: [],
    };
    supplier.listSupplierProducts.mockResolvedValue({
      items: [product],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    supplier.setKcosSupply.mockResolvedValue({ serviceKeys: ['kcos-store'], serviceApprovals: [] });
    renderAt('/products');
    expect(await screen.findByText('수분 크림')).toBeInTheDocument();
    expect(screen.getByText(/공급가 12,000원/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '공급 신청' }));
    await vi.waitFor(() => expect(supplier.setKcosSupply).toHaveBeenCalled());
    expect(supplier.setKcosSupply.mock.calls[0]).toEqual([product, true]);
  });

  it('등록 승인 전 상품은 신청 버튼이 꺼져 있고, 반려 사유를 보여 준다', async () => {
    supplier.listSupplierProducts.mockResolvedValue({
      items: [
        {
          id: 'offer-2',
          masterId: 'm2',
          masterName: '선크림',
          isActive: true,
          isPublic: false,
          distributionType: 'SERVICE',
          approvalStatus: 'PENDING',
          priceGeneral: 9000,
          serviceKeys: [],
          serviceApprovals: [],
        },
        {
          id: 'offer-3',
          masterId: 'm3',
          masterName: '토너',
          isActive: true,
          isPublic: false,
          distributionType: 'SERVICE',
          approvalStatus: 'APPROVED',
          priceGeneral: 8000,
          serviceKeys: ['kcos-store'],
          serviceApprovals: [
            { serviceKey: 'kcos-store', status: 'rejected', reason: '전성분 누락' },
          ],
        },
      ],
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
    });
    renderAt('/products');
    expect(await screen.findByText('선크림')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '공급 신청' })).toBeDisabled();
    expect(screen.getByText('사유: 전성분 누락')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '다시 신청' })).toBeEnabled();
  });
});
