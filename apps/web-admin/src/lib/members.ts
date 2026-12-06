/**
 * 회원 이용 신청 승인 — 화장품 관련자(일반 회원)가 내 계정에서 낸 K-Cosmetics 이용 신청(STAGE-5 결정 2).
 * o4o-약국 공통 운영자 회원 경로 `routes/operator/membership.routes.ts` (`/api/v1/operator/members`)
 *   GET   /?serviceKey=kcos-store&status=&search=&page=&limit=   회원 목록(이 서비스 멤버십이 있는 사람)
 *   PATCH /:membershipId/approve                                 승인(pending → active)
 *   PATCH /:membershipId/reject   { reason }                     반려
 * 지금 o4o-약국 허용 역할에 `kcos-store:*` 가 없어 403 이다 — o4o-약국 요청(STAGE-5).
 */
import { api } from '@o4o-retail/web-shared/api';
import { SERVICE_KEY } from '@o4o-retail/web-shared/auth';

const BASE = '/api/v1/operator/members';

export type MemberStatusFilter = 'pending' | 'active' | 'rejected' | 'suspended' | 'all';

export interface MemberMembership {
  id: string;
  serviceKey: string;
  status: string;
  role: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

export interface Member {
  id: string;
  email: string;
  name: string | null;
  company: string | null;
  /** 이 서비스(kcos-store) 멤버십 — 승인 · 반려 대상 */
  membership: MemberMembership | null;
  createdAt: string;
}

export interface MemberPage {
  members: Member[];
  page: number;
  totalPages: number;
  total: number;
}

interface RawUser {
  id: string;
  email: string;
  name?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  nickname?: string | null;
  company?: string | null;
  memberships?: MemberMembership[];
  createdAt: string;
}

function displayName(u: RawUser): string | null {
  const full = [u.lastName, u.firstName].filter(Boolean).join('');
  return u.name || full || u.nickname || null;
}

export async function listMembers(input: {
  status: MemberStatusFilter;
  search?: string;
  page?: number;
}): Promise<MemberPage> {
  const params: Record<string, string | number> = {
    serviceKey: SERVICE_KEY,
    status: input.status,
    page: input.page ?? 1,
    limit: 20,
  };
  if (input.search?.trim()) params.search = input.search.trim();
  const { data } = await api.get(BASE, { params });
  const body = data as {
    users?: RawUser[];
    pagination?: { page?: number; totalPages?: number; total?: number };
  };
  return {
    members: (body.users ?? []).map((u) => ({
      id: u.id,
      email: u.email,
      name: displayName(u),
      company: u.company ?? null,
      membership: u.memberships?.find((m) => m.serviceKey === SERVICE_KEY) ?? null,
      createdAt: u.createdAt,
    })),
    page: body.pagination?.page ?? 1,
    totalPages: body.pagination?.totalPages ?? 1,
    total: body.pagination?.total ?? 0,
  };
}

export async function approveMembership(membershipId: string): Promise<void> {
  await api.patch(
    `${BASE}/${encodeURIComponent(membershipId)}/approve`,
    {},
    { params: { serviceKey: SERVICE_KEY } },
  );
}

export async function rejectMembership(membershipId: string, reason: string): Promise<void> {
  await api.patch(
    `${BASE}/${encodeURIComponent(membershipId)}/reject`,
    { reason },
    { params: { serviceKey: SERVICE_KEY } },
  );
}

export const MEMBER_STATUS_LABEL: Readonly<Record<string, string>> = {
  pending: '승인 대기',
  active: '이용 중',
  rejected: '반려',
  suspended: '이용 정지',
  withdrawn: '탈퇴',
};

export const MEMBER_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  SERVICE_SCOPE_FORBIDDEN: '이 서비스의 회원을 볼 권한이 없습니다.',
  SERVICE_KEY_REQUIRED: '대상 서비스를 지정해야 합니다.',
  PLATFORM_ADMIN_SCOPE_REQUIRED: '대상 서비스를 지정해야 합니다.',
  FORBIDDEN: '화장품 운영자의 회원 승인 권한이 아직 열리지 않았습니다(o4o-약국 설정).',
  INSUFFICIENT_PERMISSIONS:
    '화장품 운영자의 회원 승인 권한이 아직 열리지 않았습니다(o4o-약국 설정).',
};
