import { ORG_HEADER, type ApiError, type MemberRole, type MemberStatus, type OrgKind, type OrgStatus } from '@o4o-retail/shared';
import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { createAuthClient } from 'better-auth/react';

// oauthProviderClient: 외부 AI 연결 중(주소에 서명된 요청 값이 있을 때) 로그인·동의 요청에 그 값을 붙인다.
export const authClient = createAuthClient({
  baseURL: window.location.origin,
  basePath: '/api/auth',
  plugins: [oauthProviderClient()],
});

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly nextAction?: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** 업무 API 호출. 활성 사업체가 있으면 헤더로 보낸다. */
export async function api<T>(path: string, opts: { method?: 'GET' | 'POST'; body?: unknown; org?: string | null } = {}) {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.org) headers[ORG_HEADER] = opts.org;
  const res = await fetch(path, {
    method: opts.method ?? 'GET',
    headers,
    credentials: 'include',
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiError | null)?.error;
    throw new ApiFailure(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `요청 실패 (${res.status})`, err?.nextAction, err?.details);
  }
  return data as T;
}

export interface MembershipView {
  orgId: string;
  kind: OrgKind;
  name: string;
  orgStatus: OrgStatus;
  role: MemberRole;
  memberStatus: MemberStatus;
}

export interface Me {
  user: { userId: string; email: string; name: string };
  isPlatformAdmin: boolean;
  memberships: MembershipView[];
  /** 외부 AI에 넣을 MCP 주소 */
  mcpUrl: string;
  /** 동의가 필요한 약관 판. 있으면 작업공간 전에 동의를 받는다 */
  pendingPolicies: { id: string; kind: 'terms' | 'privacy'; version: number; title: string; effectiveDate: string; changeReason: string }[];
}

export interface Product {
  id: string;
  name: string;
  barcode: string | null;
  brand: string | null;
  status: 'unverified' | 'verified' | 'rejected';
}

export const kindLabel: Record<OrgKind, string> = { store: '매장', supplier: '공급자', cooperative: '협동조합' };
export const roleLabel: Record<MemberRole, string> = { owner: '경영자', manager: '관리자', staff: '직원' };
export const orgStatusLabel: Record<OrgStatus, string> = {
  pending: '승인 대기',
  active: '이용 중',
  suspended: '이용 정지',
  closed: '종료',
};
