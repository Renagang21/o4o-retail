import { beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('./api', () => ({ api: http }));

import { fetchCurrentUser, serviceMembershipOf } from './auth';

function status(code: number) {
  return Object.assign(new Error(String(code)), {
    isAxiosError: true,
    response: { status: code, data: {} },
  });
}

beforeEach(() => vi.clearAllMocks());

describe('세션 읽기', () => {
  it('401 이면 refresh 한 번 뒤 다시 읽는다', async () => {
    const user = { id: 'u1', email: 'a@b.co', roles: [] };
    http.get.mockRejectedValueOnce(status(401)).mockResolvedValueOnce({ data: { data: { user } } });
    http.post.mockResolvedValueOnce({ data: {} });
    await expect(fetchCurrentUser()).resolves.toEqual(user);
    expect(http.post).toHaveBeenCalledWith('/api/v1/auth/refresh', {});
  });

  it('refresh 도 거절되면 로그인하지 않은 상태(null)', async () => {
    http.get.mockRejectedValueOnce(status(401));
    http.post.mockRejectedValueOnce(status(401));
    await expect(fetchCurrentUser()).resolves.toBeNull();
    expect(http.get).toHaveBeenCalledTimes(1);
  });

  it('서버 오류는 로그인하지 않은 것으로 덮지 않는다', async () => {
    http.get.mockRejectedValueOnce(status(500));
    await expect(fetchCurrentUser()).rejects.toThrow();
  });
});

it('kcos-store 가입만 이 서비스 이용 상태로 본다', () => {
  expect(
    serviceMembershipOf({
      id: 'u',
      email: null,
      roles: [],
      memberships: [
        { serviceKey: 'neture', status: 'active' },
        { serviceKey: 'kcos-store', status: 'active' },
      ],
    })?.serviceKey,
  ).toBe('kcos-store');
  expect(
    serviceMembershipOf({
      id: 'u',
      email: null,
      roles: [],
      memberships: [{ serviceKey: 'neture', status: 'active' }],
    }),
  ).toBeNull();
});
