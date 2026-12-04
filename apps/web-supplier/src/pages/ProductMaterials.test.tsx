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
}));

const materials = vi.hoisted(() => ({
  listStoreDescriptions: vi.fn(),
  saveStoreDescription: vi.fn(),
  withdrawStoreDescription: vi.fn(),
  listSignageMedia: vi.fn(),
  createSignageMedia: vi.fn(),
  changeSignageStatus: vi.fn(),
  deleteSignageMedia: vi.fn(),
}));
vi.mock('@/lib/materials', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/materials')>()),
  ...materials,
}));

const PATH = '/products/offer-1/materials?masterId=master-1&name=%EC%88%98%EB%B6%84';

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

const VIDEO = {
  id: 'v1',
  name: '수분 크림 사용법',
  description: null,
  sourceType: 'youtube',
  sourceUrl: 'https://www.youtube.com/watch?v=abc',
  thumbnailUrl: null,
  status: 'draft',
  productMasterId: 'master-1',
  updatedAt: '2026-12-04T00:00:00Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  materials.listStoreDescriptions.mockResolvedValue([]);
  materials.listSignageMedia.mockResolvedValue([]);
});

describe('매장용 설명', () => {
  it('글을 HTML 로 바꿔 검수 요청을 보낸다', async () => {
    materials.saveStoreDescription.mockResolvedValue(undefined);
    renderAt(PATH);
    fireEvent.change(await screen.findByLabelText('한 줄 요약'), {
      target: { value: ' 촉촉한 크림 ' },
    });
    fireEvent.change(screen.getByLabelText('설명 본문'), { target: { value: '첫 문단\n\n둘째' } });
    fireEvent.click(screen.getByRole('button', { name: '검수 요청' }));
    await vi.waitFor(() => expect(materials.saveStoreDescription).toHaveBeenCalled());
    expect(materials.saveStoreDescription.mock.calls[0][0]).toEqual({
      offerId: 'offer-1',
      content: '<p>첫 문단</p><p>둘째</p>',
      summary: '촉촉한 크림',
      submit: true,
    });
  });

  it('본문이 비면 보내지 않는다', async () => {
    renderAt(PATH);
    fireEvent.click(await screen.findByRole('button', { name: '임시저장' }));
    expect(await screen.findByText('설명 본문을 입력해 주세요.')).toBeInTheDocument();
    expect(materials.saveStoreDescription).not.toHaveBeenCalled();
  });

  it('수정 요청 받은 설명은 사유를 보이고 그 내용으로 채운다', async () => {
    materials.listStoreDescriptions.mockResolvedValue([
      {
        id: 'd1',
        masterId: 'master-1',
        language: 'ko',
        status: 'revision_requested',
        summary: '요약',
        content: '<p>예전 글</p>',
        submittedAt: null,
        updatedAt: '2026-12-04T00:00:00Z',
        reviewNote: '효능 표현을 줄여 주세요',
        revisionDueAt: '2027-01-03T00:00:00Z',
      },
    ]);
    renderAt(PATH);
    expect(await screen.findByText(/효능 표현을 줄여 주세요/)).toBeInTheDocument();
    expect(screen.getByLabelText('설명 본문')).toHaveValue('예전 글');
  });
});

describe('사이니지 영상', () => {
  it('이 제품의 영상만 보이고, 준비 중이면 게시한다', async () => {
    materials.listSignageMedia.mockResolvedValue([
      VIDEO,
      { ...VIDEO, id: 'v2', name: '다른 제품 영상', productMasterId: 'master-2' },
    ]);
    materials.changeSignageStatus.mockResolvedValue(undefined);
    renderAt(PATH);
    expect(await screen.findByText('수분 크림 사용법')).toBeInTheDocument();
    expect(screen.queryByText('다른 제품 영상')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '게시' }));
    await vi.waitFor(() =>
      expect(materials.changeSignageStatus).toHaveBeenCalledWith('v1', 'publish'),
    );
  });

  it('영상 주소가 YouTube · Vimeo 가 아니면 보내지 않고, 맞으면 이 제품으로 추가한다', async () => {
    materials.createSignageMedia.mockResolvedValue(VIDEO);
    renderAt(PATH);
    fireEvent.change(await screen.findByLabelText('제목'), { target: { value: '사용법' } });
    fireEvent.change(screen.getByLabelText('영상 주소'), {
      target: { value: 'https://example.com/a.mp4' },
    });
    fireEvent.click(screen.getByRole('button', { name: '영상 추가' }));
    expect(
      await screen.findByText('YouTube 또는 Vimeo 영상 주소를 넣어 주세요.'),
    ).toBeInTheDocument();
    expect(materials.createSignageMedia).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('영상 주소'), {
      target: { value: 'https://youtu.be/abc' },
    });
    fireEvent.click(screen.getByRole('button', { name: '영상 추가' }));
    await vi.waitFor(() => expect(materials.createSignageMedia).toHaveBeenCalled());
    expect(materials.createSignageMedia.mock.calls[0][0]).toEqual({
      name: '사용법',
      sourceUrl: 'https://youtu.be/abc',
      description: '',
      productMasterId: 'master-1',
    });
  });
});
