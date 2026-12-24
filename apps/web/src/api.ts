import { hasPermission, ORG_HEADER, policyPath, type Permission, type ApiError, type CoopFeatures, type ProductCategory, type TaxType, type MemberRole, type MemberStatus, type OrgKind, type OrgStatus, type PolicyAudience, type PolicyChangeType, type PolicyKind, type PolicyPhase, type PolicyResponseState } from '@o4o-retail/shared';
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

/** 업무 API 가 401(로그인 필요)을 받으면 window 에 보내는 이벤트 이름 */
export const UNAUTHENTICATED_EVENT = 'o4o:unauthenticated';

/** 업무 API 호출. 활성 사업체가 있으면 헤더로 보낸다. */
export async function api<T>(path: string, opts: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown; org?: string | null } = {}) {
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
    // 로그인이 끝났다는 신호(관리자 화면이 받아 다시 로그인 안내를 띄운다)
    if (res.status === 401) window.dispatchEvent(new CustomEvent(UNAUTHENTICATED_EVENT, { detail: { code: err?.code ?? 'UNAUTHENTICATED' } }));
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
  /** 매장 구독이 없거나 끝나 업무가 제한됨(조회·내보내기·재구독은 된다) */
  serviceLimited?: boolean;
  /** 체험 매장(본인 계정, 서비스마다 하나). 상품 취급·콘텐츠 초안만 저장되고 기간이 지나면 지워진다 */
  trial?: boolean;
  trialExpiresAt?: string | null;
  /** 협업체 제공 기능(협업체 소속만). 끈 기능의 운영진 메뉴를 숨긴다 */
  coopFeatures?: CoopFeatures;
}

export interface Me {
  user: { userId: string; email: string; name: string };
  isPlatformAdmin: boolean;
  memberships: MembershipView[];
  /** 외부 AI에 넣을 MCP 주소 */
  mcpUrl: string;
  /** 체험 매장 열기를 보여 줄지(서버 TRIAL_STORE, 기본 꺼짐) */
  trialStoreEnabled?: boolean;
  /** 처음 가입한 회원이 아직 동의하지 않은 약관. 있으면 작업공간 전에 동의를 받는다 */
  pendingPolicies: PolicyBrief[];
  /** 만 14세 이상 확인을 아직 하지 않았다(소셜 가입·이전 가입자). 작업공간 전에 받는다 */
  ageConfirmRequired?: boolean;
  /** 응답하지 않은 약관 개정 안내. 막지 않고 화면 위 안내 띠로 보인다 */
  policyChanges: (PolicyBrief & { state: PolicyResponseState })[];
  /** 내 알림(구성원 승인·해제·역할 변경) 중 안 읽은 수 */
  noticesUnread?: number;
}

/** 약관 판 요약 (서버 policyBrief) */
export interface PolicyBrief {
  id: string;
  kind: PolicyKind;
  audience: PolicyAudience;
  version: number;
  title: string;
  effectiveDate: string;
  effectiveTo: string | null;
  changeType: PolicyChangeType;
  changeReason: string;
  publishedAt: string | null;
  phase: PolicyPhase;
}

/** 공개 주소 (대상이 '전체'가 아니면 audience 를 붙인다) */
export const policyHref = (d: { kind: PolicyKind; audience: PolicyAudience; version?: number }, extra = '') => {
  const q = new URLSearchParams();
  if (d.audience !== 'all') q.set('audience', d.audience);
  if (d.version) q.set('version', String(d.version));
  const qs = q.toString() + (extra ? `${q.toString() ? '&' : ''}${extra}` : '');
  return `${policyPath[d.kind]}${qs ? `?${qs}` : ''}`;
};
/** 공개 API 주소 */
export const policyApi = (d: { kind: PolicyKind; audience: PolicyAudience; version: number }, tail = '') =>
  `/api/public/policies/${d.kind}/versions/${d.version}${tail}${d.audience !== 'all' ? `?audience=${d.audience}` : ''}`;

export interface Product {
  id: string;
  name: string;
  barcode: string | null;
  brand: string | null;
  category?: ProductCategory | null;
  spec?: string | null;
  taxType?: TaxType | null;
  status: 'unverified' | 'verified' | 'rejected';
}

export { orgKindLabel as kindLabel, memberRoleLabel as roleLabel } from '@o4o-retail/shared';

/** 이 소속이 그 업무 권한을 갖는지(서버와 같은 권한 표). 단추·메뉴 표시용, 최종 거절은 서버 */
export const can = (m: Pick<MembershipView, 'kind' | 'role'>, p: Permission) => hasPermission(m.kind, m.role, p);
export const orgStatusLabel: Record<OrgStatus, string> = {
  pending: '승인 대기',
  active: '이용 중',
  suspended: '이용 정지',
  closed: '종료',
};

/** 로그인·사업체 헤더를 붙여 파일(CSV 등)을 내려받는다 */
export async function downloadFile(path: string, org: string | null, filename: string) {
  const res = await fetch(path, { headers: org ? { [ORG_HEADER]: org } : {}, credentials: 'include' });
  if (!res.ok) throw new ApiFailure(res.status, 'HTTP_ERROR', `내려받기 실패 (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  // 문서에 붙여야 브라우저가 파일 이름을 지킨다
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
