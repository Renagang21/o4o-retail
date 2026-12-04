import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';

vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  fetchCurrentUser: vi.fn().mockResolvedValue({ id: 'u1', email: 'a@b.co', roles: [] }),
}));
vi.mock('@/lib/supplier', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supplier')>()),
  fetchSupplierState: vi.fn().mockResolvedValue({
    kind: 'supplier',
    profile: { id: 'sup-1', name: '뷰티랩', slug: 'beauty-lab', status: 'ACTIVE' },
  }),
  listSupplierProducts: vi.fn().mockResolvedValue({
    items: [],
    pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
  }),
}));

const direct = vi.hoisted(() => ({ createDirectProduct: vi.fn(), uploadProductImage: vi.fn() }));
vi.mock('@/lib/directProduct', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/directProduct')>()),
  ...direct,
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

const png = (name: string, size = 10) =>
  new File([new Uint8Array(size)], name, { type: 'image/png' });

beforeEach(() => vi.clearAllMocks());

describe('제품 직접 등록', () => {
  it('사진을 올리고 대표 사진을 바꾼 뒤 등록 신청한다', async () => {
    direct.uploadProductImage
      .mockResolvedValueOnce('https://cdn.example/a.png')
      .mockResolvedValueOnce('https://cdn.example/b.png');
    direct.createDirectProduct.mockResolvedValue({ id: 'offer-9' });
    renderAt('/products/new/direct');

    fireEvent.change(await screen.findByLabelText('상품명'), { target: { value: ' 수분 크림 ' } });
    fireEvent.change(screen.getByLabelText('규격(선택)'), { target: { value: '50ml' } });
    fireEvent.change(screen.getByLabelText(/사진 올리기|올리는 중/), {
      target: { files: [png('a.png'), png('b.png')] },
    });
    expect(await screen.findByAltText('상품 사진 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '사진 2 대표로' }));
    fireEvent.change(screen.getByLabelText('상세 설명(선택)'), { target: { value: '첫\n\n둘' } });
    fireEvent.change(screen.getByLabelText('공급가(원)'), { target: { value: '12,000' } });
    fireEvent.change(screen.getByLabelText('재고 수량(선택)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: '등록 신청' }));

    await vi.waitFor(() => expect(direct.createDirectProduct).toHaveBeenCalled());
    expect(direct.createDirectProduct.mock.calls[0][0]).toEqual({
      productName: '수분 크림',
      specification: '50ml',
      manufacturerName: null,
      regulatoryType: 'COSMETIC',
      imageUrls: ['https://cdn.example/b.png', 'https://cdn.example/a.png'],
      consumerShortDescription: null,
      consumerDetailDescription: '<p>첫</p><p>둘</p>',
      priceGeneral: 12000,
      consumerReferencePrice: null,
      stockQuantity: 0,
    });
  });

  it('상품명 · 공급가가 없으면 보내지 않는다', async () => {
    renderAt('/products/new/direct');
    fireEvent.click(await screen.findByRole('button', { name: '등록 신청' }));
    expect(await screen.findByText('상품명을 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByText('공급가를 1원 이상 숫자로 입력해 주세요.')).toBeInTheDocument();
    expect(direct.createDirectProduct).not.toHaveBeenCalled();
  });

  it('사진 형식 · 크기가 맞지 않으면 올리지 않는다', async () => {
    renderAt('/products/new/direct');
    const input = await screen.findByLabelText('사진 올리기');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] },
    });
    expect(
      await screen.findByText('JPEG · PNG · WebP · GIF 사진만 올릴 수 있습니다.'),
    ).toBeInTheDocument();
    fireEvent.change(input, { target: { files: [png('big.png', 10 * 1024 * 1024 + 1)] } });
    expect(await screen.findByText('사진은 10MB 까지 올릴 수 있습니다.')).toBeInTheDocument();
    expect(direct.uploadProductImage).not.toHaveBeenCalled();
  });
});
