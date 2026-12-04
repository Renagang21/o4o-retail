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

const store = vi.hoisted(() => ({
  getMyStoreApplication: vi.fn(),
  getStorePolicies: vi.fn(),
  uploadBusinessDocument: vi.fn(),
  applyForStore: vi.fn(),
  cancelStoreApplication: vi.fn(),
  listCatalog: vi.fn(),
  getProductMaterials: vi.fn(),
}));
vi.mock('@/lib/store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/store')>()),
  ...store,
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

const USER = { id: 'u1', email: 'store@example.com', roles: [], memberships: [] };
const ACTIVE_USER = {
  ...USER,
  memberships: [{ serviceKey: 'kcos-store', status: 'active', role: 'store_owner' }],
};
const POLICIES = [
  {
    policyDocumentId: '11111111-1111-4111-8111-111111111111',
    serviceKey: 'kcos-store',
    documentType: 'terms',
    version: 1,
    title: '매장 이용약관',
    content: '약관',
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  store.getStorePolicies.mockResolvedValue(POLICIES);
  store.listCatalog.mockResolvedValue({
    items: [],
    pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
  });
});

describe('매장 가입', () => {
  it('로그인하지 않았으면 로그인 화면으로 보낸다', async () => {
    auth.fetchCurrentUser.mockResolvedValue(null);
    renderAt('/');
    expect(await screen.findByText(/매장 화면에 로그인합니다/)).toBeInTheDocument();
  });

  it('신청이 없으면 가입 신청서를 채워 보낸다', async () => {
    auth.fetchCurrentUser.mockResolvedValue(USER);
    store.getMyStoreApplication.mockResolvedValue(null);
    store.uploadBusinessDocument.mockResolvedValue({ id: 'doc-1', fileName: 'reg.pdf' });
    store.applyForStore.mockResolvedValue({ id: 'a1', status: 'pending' });
    renderAt('/');

    const fill = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await screen.findByLabelText('상호(매장 이름)');
    fill('상호(매장 이름)', '강남 뷰티');
    fill('사업자등록번호', '123-45-67890');
    fill('대표자 이름', '김대표');
    fill('우편번호', '06000');
    fill('매장 주소', '서울 강남구');
    fill('연락처', '010-0000-0000');
    fireEvent.change(screen.getByLabelText('사업자등록증 올리기'), {
      target: { files: [new File(['%PDF'], 'reg.pdf', { type: 'application/pdf' })] },
    });
    expect(await screen.findByText('올린 파일: reg.pdf')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '가입 신청' }));
    expect(await screen.findByText('약관에 동의해 주세요.')).toBeInTheDocument();
    expect(store.applyForStore).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText(/위 매장 약관에 동의합니다/));
    fireEvent.click(screen.getByRole('button', { name: '가입 신청' }));
    await vi.waitFor(() => expect(store.applyForStore).toHaveBeenCalled());
    expect(store.applyForStore.mock.calls[0]).toEqual([
      {
        businessName: '강남 뷰티',
        businessNumber: '1234567890',
        representativeName: '김대표',
        zipCode: '06000',
        address: '서울 강남구',
        addressDetail: '',
        contactPhone: '010-0000-0000',
        businessRegistrationDocumentId: 'doc-1',
      },
      POLICIES,
    ]);
  });

  it('사업자등록번호가 10자리가 아니면 보내지 않는다', async () => {
    auth.fetchCurrentUser.mockResolvedValue(USER);
    store.getMyStoreApplication.mockResolvedValue(null);
    renderAt('/');
    fireEvent.change(await screen.findByLabelText('사업자등록번호'), {
      target: { value: '123-45' },
    });
    fireEvent.click(screen.getByRole('button', { name: '가입 신청' }));
    expect(await screen.findByText('사업자등록번호 10자리를 입력해 주세요.')).toBeInTheDocument();
    expect(store.applyForStore).not.toHaveBeenCalled();
  });

  it('반려됐으면 사유를 보이고 지난 값으로 채운다', async () => {
    auth.fetchCurrentUser.mockResolvedValue(USER);
    store.getMyStoreApplication.mockResolvedValue({
      id: 'a0',
      status: 'rejected',
      fields: { businessName: '강남 뷰티' },
      organizationId: null,
      reviewReason: '사업자등록증이 흐립니다',
      reviewedAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-02T00:00:00Z',
    });
    renderAt('/');
    expect(await screen.findByText(/사업자등록증이 흐립니다/)).toBeInTheDocument();
    expect(screen.getByLabelText('상호(매장 이름)')).toHaveValue('강남 뷰티');
  });

  it('검토 중이면 대기 안내와 신청 취소를 보인다', async () => {
    auth.fetchCurrentUser.mockResolvedValue(USER);
    store.getMyStoreApplication.mockResolvedValue({
      id: 'a1',
      status: 'pending',
      fields: { businessName: '강남 뷰티' },
      organizationId: null,
      reviewReason: null,
      reviewedAt: null,
      createdAt: '2026-12-04T00:00:00Z',
      updatedAt: '2026-12-04T00:00:00Z',
    });
    store.cancelStoreApplication.mockResolvedValue(undefined);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAt('/');
    expect(await screen.findByText('가입 신청을 검토하고 있습니다')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '신청 취소' }));
    await vi.waitFor(() => expect(store.cancelStoreApplication).toHaveBeenCalledWith('a1'));
  });

  it('멤버십이 멈춰 있으면 안내만 한다', async () => {
    auth.fetchCurrentUser.mockResolvedValue({
      ...USER,
      memberships: [{ serviceKey: 'kcos-store', status: 'suspended' }],
    });
    renderAt('/');
    expect(await screen.findByText(/이용이 멈춰 있습니다/)).toBeInTheDocument();
    expect(store.getMyStoreApplication).not.toHaveBeenCalled();
  });
});

describe('공급 상품', () => {
  it('승인된 매장은 공급 상품 목록을 본다', async () => {
    auth.fetchCurrentUser.mockResolvedValue(ACTIVE_USER);
    store.listCatalog.mockResolvedValue({
      items: [
        {
          offerId: 'o1',
          supplierId: 's1',
          supplierName: '뷰티랩',
          productName: '수분 크림',
          unitPrice: 12000,
          hasServicePrice: false,
          trackInventory: true,
          availableQuantity: 0,
          approvedAt: null,
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    renderAt('/');
    expect(await screen.findByText('수분 크림')).toBeInTheDocument();
    expect(screen.getByText('뷰티랩 · 품절')).toBeInTheDocument();
    expect(screen.getByText('12,000원')).toBeInTheDocument();
    expect(store.getMyStoreApplication).not.toHaveBeenCalled();
  });

  it('상세는 화장품 정보 · 매장용 설명 · 영상을 글로 보인다', async () => {
    auth.fetchCurrentUser.mockResolvedValue(ACTIVE_USER);
    store.getProductMaterials.mockResolvedValue({
      offerId: 'o1',
      productName: '수분 크림',
      productMasterId: 'm1',
      descriptions: [
        {
          language: 'ko',
          summary: '촉촉한 크림',
          content: '<p>첫 문단<script>x</script></p><p>둘째 &amp; 문단</p>',
          source: 'canonical',
        },
      ],
      cosmetic: {
        fullIngredients: '정제수, 글리세린',
        skinTypes: ['dry', 'sensitive'],
        functionalTypes: [],
        shelfLifeMonths: 30,
        periodAfterOpeningMonths: null,
        usageInstructions: null,
        cautions: null,
      },
      signage: [
        {
          id: 'v1',
          name: '사용법 영상',
          description: null,
          sourceType: 'youtube',
          sourceUrl: 'https://www.youtube.com/watch?v=abc',
          embedId: 'abc',
          thumbnailUrl: null,
        },
      ],
    });
    renderAt('/products/o1');
    expect(await screen.findByRole('heading', { name: '수분 크림' })).toBeInTheDocument();
    expect(screen.getByText('건성 · 민감성')).toBeInTheDocument();
    expect(screen.getByText('제조 후 30개월')).toBeInTheDocument();
    expect(screen.getByText('정제수, 글리세린')).toBeInTheDocument();
    expect(screen.getByText('둘째 & 문단')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '영상 보기' })).toHaveAttribute(
      'href',
      'https://www.youtube.com/watch?v=abc',
    );
  });
});
