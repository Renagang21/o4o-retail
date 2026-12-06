import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';
import { slideSeconds } from '@/lib/public';

const auth = vi.hoisted(() => ({ fetchCurrentUser: vi.fn() }));
vi.mock('@o4o-retail/web-shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@o4o-retail/web-shared/auth')>()),
  ...auth,
}));
const pub = vi.hoisted(() => ({ getPublicProduct: vi.fn(), getPublicPlaylist: vi.fn() }));
vi.mock('@/lib/public', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/public')>()),
  ...pub,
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

beforeEach(() => {
  vi.clearAllMocks();
  auth.fetchCurrentUser.mockResolvedValue(null);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('손님 공개 상품 화면', () => {
  it('매장 이름 · 상품 · 화장품 정보 · 설명 · 영상을 보이고 가격은 없다', async () => {
    pub.getPublicProduct.mockResolvedValue({
      storeName: '새봄 화장품',
      product: {
        name: '수분 크림',
        imageUrl: 'https://cdn.example.com/cream.jpg',
        descriptions: [
          {
            language: 'ko',
            summary: '하루 종일 촉촉하게',
            content: '<p>첫 문단</p><p>둘째 문단</p>',
          },
        ],
        cosmetic: {
          skinTypes: ['dry'],
          functionalTypes: ['wrinkle'],
          usageInstructions: '세안 후 바릅니다.',
        },
        videos: [
          {
            id: 'v1',
            name: '제품 소개',
            sourceType: 'youtube',
            sourceUrl: 'https://youtu.be/abcDEF12345',
            embedId: null,
            thumbnailUrl: null,
          },
          {
            id: 'v2',
            name: '사용법',
            sourceType: 'vimeo',
            sourceUrl: 'https://vimeo.com/123456',
            embedId: null,
            thumbnailUrl: null,
          },
        ],
      },
    });
    renderAt('/q/kabc123');
    expect(await screen.findByRole('heading', { name: '수분 크림' })).toBeInTheDocument();
    expect(pub.getPublicProduct).toHaveBeenCalledWith('kabc123');
    expect(screen.getByText('새봄 화장품')).toBeInTheDocument();
    expect(screen.getByText('건성')).toBeInTheDocument();
    expect(screen.getByText('주름 개선')).toBeInTheDocument();
    expect(screen.getByText('둘째 문단')).toBeInTheDocument();
    expect(screen.getByTitle('제품 소개').getAttribute('src')).toContain(
      'youtube-nocookie.com/embed/abcDEF12345',
    );
    expect(screen.getByRole('link', { name: '사용법' })).toHaveAttribute(
      'href',
      'https://vimeo.com/123456',
    );
    // 계정 메뉴(로그인 · 회원가입)가 없는 공개 화면
    expect(screen.queryByRole('link', { name: '로그인' })).toBeNull();
  });

  it('없는 QR 은 안내만 보인다', async () => {
    pub.getPublicProduct.mockRejectedValue({ response: { status: 404 } });
    renderAt('/q/gone');
    expect(await screen.findByText('지금은 볼 수 없는 상품입니다')).toBeInTheDocument();
  });
});

describe('매장 화면 재생', () => {
  it('재생 목록을 정해진 시간마다 다음 영상으로 넘긴다', async () => {
    pub.getPublicPlaylist.mockResolvedValue({
      name: '입구 모니터',
      items: [
        {
          id: 'i1',
          title: '제품 소개',
          sourceType: 'youtube',
          sourceUrl: 'https://youtu.be/abcDEF12345',
          embedId: null,
        },
        {
          id: 'i2',
          title: '사용법',
          sourceType: 'vimeo',
          sourceUrl: 'https://vimeo.com/123456',
          embedId: null,
        },
        {
          id: 'i3',
          title: '알 수 없는 주소',
          sourceType: 'file',
          sourceUrl: 'https://example.com/a.mp4',
          embedId: null,
        },
      ],
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderAt('/play/p1?sec=15');
    expect(await screen.findByTitle('제품 소개')).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    expect(screen.getByTitle('사용법').getAttribute('src')).toContain(
      'player.vimeo.com/video/123456',
    );
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    expect(screen.getByTitle('제품 소개')).toBeInTheDocument();
  });

  it('게시하지 않았거나 없는 목록은 안내를 보인다', async () => {
    pub.getPublicPlaylist.mockRejectedValue({ response: { status: 404 } });
    renderAt('/play/nope');
    expect(await screen.findByText(/재생 목록을 찾을 수 없습니다/)).toBeInTheDocument();
  });

  it('재생 시간은 15~600초, 아니면 60초', () => {
    expect(slideSeconds('?sec=30')).toBe(30);
    expect(slideSeconds('?sec=5')).toBe(60);
    expect(slideSeconds('')).toBe(60);
  });
});
