import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { fetchCurrentUser, logout, type AuthUser } from '@/lib/auth';

export const SESSION_QUERY_KEY = ['auth', 'me'] as const;

/** 지금 로그인한 사용자(쿠키 세션). 화면 어디서나 같은 값을 쓴다. */
export function useSession() {
  const query = useQuery<AuthUser | null>({
    queryKey: SESSION_QUERY_KEY,
    queryFn: fetchCurrentUser,
    retry: false,
    staleTime: 60_000,
  });
  return {
    user: query.data ?? null,
    isLoading: query.isPending,
    isError: query.isError,
  };
}

/** 로그인 · 로그아웃 뒤 세션을 다시 읽는다. */
export function useRefreshSession() {
  const client = useQueryClient();
  return useCallback(() => client.invalidateQueries({ queryKey: SESSION_QUERY_KEY }), [client]);
}

export function useLogout() {
  const client = useQueryClient();
  return useCallback(async () => {
    try {
      await logout();
    } finally {
      client.setQueryData(SESSION_QUERY_KEY, null);
    }
  }, [client]);
}
