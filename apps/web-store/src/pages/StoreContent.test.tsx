import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

const content = vi.hoisted(() => ({
  getProductQr: vi.fn(),
  listPlaylists: vi.fn(),
  createPlaylist: vi.fn(),
  updatePlaylist: vi.fn(),
  deletePlaylist: vi.fn(),
  listPlaylistItems: vi.fn(),
  addPlaylistVideo: vi.fn(),
  reorderPlaylist: vi.fn(),
  removePlaylistItem: vi.fn(),
}));
vi.mock('@/lib/content', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/content')>()),
  ...content,
}));

const qrcode = vi.hoisted(() => ({ toDataURL: vi.fn() }));
vi.mock('qrcode', () => ({ default: qrcode }));

const PLAYLIST = {
  id: 'p1',
  name: '입구 모니터',
  publishStatus: 'draft',
  itemCount: 2,
  updatedAt: '2026-12-06T00:00:00Z',
};
const ITEMS = [
  {
    id: 'i1',
    title: '수분 크림 — 제품 소개',
    sourceType: 'youtube',
    sourceUrl: 'https://youtu.be/abcDEF12345',
    embedId: null,
    thumbnailUrl: null,
    offerId: 'o1',
    displayOrder: 0,
  },
  {
    id: 'i2',
    title: '수분 크림 — 사용법',
    sourceType: 'vimeo',
    sourceUrl: 'https://vimeo.com/123456',
    embedId: null,
    thumbnailUrl: null,
    offerId: 'o1',
    displayOrder: 1,
  },
];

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
  qrcode.toDataURL.mockImplementation(async (url: string) => `data:qr,${url}`);
  content.getProductQr.mockResolvedValue({ slug: 'kabc123', createdAt: '2026-12-06T00:00:00Z' });
  content.listPlaylists.mockResolvedValue([PLAYLIST]);
  content.listPlaylistItems.mockResolvedValue(ITEMS);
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
    // 기본 QR 은 손님용 상품 화면
    expect(await screen.findByAltText('손님용 상품 화면 QR')).toHaveAttribute(
      'src',
      'data:qr,https://cosmecare.co.kr/q/kabc123',
    );
    fireEvent.change(screen.getByLabelText('QR'), { target: { value: 'v1' } });
    expect(await screen.findByAltText('제품 영상 QR')).toHaveAttribute(
      'src',
      'data:qr,https://youtu.be/abcDEF12345',
    );
    fireEvent.change(screen.getByLabelText('QR'), { target: { value: '' } });
    expect(screen.queryByAltText('제품 영상 QR')).toBeNull();
  });

  it('손님용 QR 을 만들고, 영상을 재생 목록에 넣는다', async () => {
    content.addPlaylistVideo.mockResolvedValue(ITEMS[0]);
    renderAt('/products/o1');
    fireEvent.click(await screen.findByRole('button', { name: 'QR 보기' }));
    expect(await screen.findByText('https://cosmecare.co.kr/q/kabc123')).toBeInTheDocument();
    expect(content.getProductQr).toHaveBeenCalledWith('o1');

    fireEvent.click(await screen.findByRole('button', { name: '사용법 재생 목록에 넣기' }));
    expect(await screen.findByText('넣었습니다.')).toBeInTheDocument();
    expect(content.addPlaylistVideo).toHaveBeenCalledWith('p1', { offerId: 'o1', mediaId: 'v2' });
  });

  it('재생 목록이 없으면 만들러 가는 안내를 보인다', async () => {
    content.listPlaylists.mockResolvedValue([]);
    renderAt('/products/o1');
    expect((await screen.findAllByRole('link', { name: '재생 목록' }))[0]).toBeInTheDocument();
  });
});

describe('재생 목록', () => {
  it('만들고, 순서를 바꾸고, 빼고, 게시하면 매장 화면 주소를 보인다', async () => {
    content.createPlaylist.mockResolvedValue({ ...PLAYLIST, id: 'p2', name: '계산대' });
    content.reorderPlaylist.mockResolvedValue(undefined);
    content.removePlaylistItem.mockResolvedValue(undefined);
    content.updatePlaylist.mockResolvedValue({ ...PLAYLIST, publishStatus: 'published' });
    renderAt('/playlists');

    fireEvent.change(await screen.findByLabelText('새 재생 목록 이름'), {
      target: { value: ' 계산대 ' },
    });
    fireEvent.click(screen.getByRole('button', { name: '만들기' }));
    await waitFor(() => expect(content.createPlaylist).toHaveBeenCalledWith('계산대'));

    expect(await screen.findByText('수분 크림 — 제품 소개')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '수분 크림 — 제품 소개 위로' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '수분 크림 — 제품 소개 아래로' }));
    await waitFor(() => expect(content.reorderPlaylist).toHaveBeenCalledWith('p1', ['i2', 'i1']));
    fireEvent.click(screen.getByRole('button', { name: '수분 크림 — 사용법 빼기' }));
    await waitFor(() => expect(content.removePlaylistItem).toHaveBeenCalledWith('p1', 'i2'));

    expect(screen.queryByRole('link', { name: '매장 화면으로 열기' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '게시하기' }));
    await waitFor(() =>
      expect(content.updatePlaylist).toHaveBeenCalledWith('p1', { publishStatus: 'published' }),
    );
  });

  it('게시 중인 목록은 매장 화면 주소로 연다', async () => {
    content.listPlaylists.mockResolvedValue([{ ...PLAYLIST, publishStatus: 'published' }]);
    renderAt('/playlists');
    expect(await screen.findByRole('link', { name: '매장 화면으로 열기' })).toHaveAttribute(
      'href',
      'https://cosmecare.co.kr/play/p1',
    );
  });
});

describe('함께 쓰는 서비스', () => {
  it('강의 · 펀딩은 Neture 회원 가입 승인이 필요하다고 알린다', async () => {
    renderAt('/services');
    expect(await screen.findByRole('link', { name: '강의 열기 (새 창)' })).toHaveAttribute(
      'href',
      'https://study.neture.co.kr',
    );
    expect(screen.getByRole('link', { name: '인플루언서 캠페인 열기 (새 창)' })).toHaveAttribute(
      'href',
      'https://campaign.neture.co.kr',
    );
    expect(screen.getAllByText('필요: Neture 회원 가입 승인')).toHaveLength(2);
  });
});
