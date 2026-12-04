import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';

vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  fetchCurrentUser: vi.fn().mockResolvedValue({
    id: 'u1',
    email: 'store@example.com',
    roles: [],
    memberships: [{ serviceKey: 'kcos-store', status: 'active', role: 'store_owner' }],
  }),
}));

const store = vi.hoisted(() => ({ getProductMaterials: vi.fn() }));
vi.mock('@/lib/store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/store')>()),
  ...store,
}));

vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,QR') },
}));

const MATERIALS = {
  offerId: 'o1',
  productName: '수분 크림',
  productMasterId: 'm1',
  descriptions: [
    { language: 'ko', summary: '하루 종일 촉촉하게', content: '<p>설명</p>', source: 'canonical' },
  ],
  cosmetic: {
    fullIngredients: null,
    skinTypes: ['dry'],
    functionalTypes: ['wrinkle'],
    shelfLifeMonths: null,
    periodAfterOpeningMonths: null,
    usageInstructions: '세안 후 바릅니다.',
    cautions: null,
  },
  signage: [
    {
      id: 'v1',
      name: '제품 소개',
      description: null,
      sourceType: 'youtube',
      sourceUrl: 'https://youtu.be/abcDEF12345',
      embedId: null,
      thumbnailUrl: null,
    },
    {
      id: 'v2',
      name: '사용법',
      description: null,
      sourceType: 'vimeo',
      sourceUrl: 'https://vimeo.com/123456',
      embedId: null,
      thumbnailUrl: null,
    },
  ],
};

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

beforeEach(() => {
  vi.clearAllMocks();
  store.getProductMaterials.mockResolvedValue(MATERIALS);
});

describe('매장 자료 쓰기', () => {
  it('상품 상세에서 매장 화면 · POP 로 간다', async () => {
    renderAt('/products/o1');
    expect(await screen.findByRole('link', { name: '매장 화면으로 재생' })).toHaveAttribute(
      'href',
      '/products/o1/signage',
    );
    expect(screen.getByRole('link', { name: 'POP 만들기' })).toHaveAttribute(
      'href',
      '/products/o1/pop',
    );
  });

  it('매장 화면은 영상을 차례로 재생한다', async () => {
    renderAt('/products/o1/signage');
    const frame = await screen.findByTitle('제품 소개');
    expect(frame.getAttribute('src')).toContain('youtube-nocookie.com/embed/abcDEF12345');
    fireEvent.click(screen.getByRole('button', { name: '다음 영상' }));
    expect(screen.getByTitle('사용법').getAttribute('src')).toContain(
      'player.vimeo.com/video/123456',
    );
  });

  it('POP 에 판매가 · 문구 · QR 을 넣는다', async () => {
    renderAt('/products/o1/pop');
    const preview = await screen.findByRole('article', { name: 'POP 미리 보기' });
    expect(preview).toHaveTextContent('하루 종일 촉촉하게');
    expect(preview).toHaveTextContent('주름 개선');
    fireEvent.change(screen.getByLabelText('매장 판매가(선택)'), { target: { value: '25,000' } });
    expect(preview).toHaveTextContent('25,000원');
    fireEvent.change(screen.getByLabelText('매장 판매가(선택)'), { target: { value: '25.5' } });
    expect(screen.getByText('숫자로 입력해 주세요.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('QR(제품 영상)'), { target: { value: 'v1' } });
    expect(await screen.findByAltText('제품 영상 QR')).toHaveAttribute(
      'src',
      'data:image/png;base64,QR',
    );
  });
});
