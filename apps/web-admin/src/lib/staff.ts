/**
 * 화장품 운영자 관리 — 화장품 Admin(`kcos-store:admin` + 활성 멤버십)만.
 * o4o-약국 `services/admin/service-operator-management.service.ts` (범위 `kcos-store`, o4o-약국 #1683 부터)
 *   GET    /api/v1/service-operator-management/kcos-store?q=   운영자 · 대기 초대 · 후보(q 2자 이상)
 *   POST   /api/v1/service-operator-management/kcos-store/operators/:userId   초대(본문 없음 — 역할은 서버가 정한다)
 *   DELETE /api/v1/service-operator-management/kcos-store/operators/:userId   해제
 *   POST   /api/v1/service-operator-invitations/manage/:id/resend|cancel     대기 초대 다시 보내기 · 취소
 * 초대받은 사람은 Neture 계정 센터(`/operator-invite`)에서 수락한 뒤 다시 로그인하면 운영자 화면을 쓴다.
 */
import { api } from '@o4o-retail/web-shared/api';
import type { AuthUser } from '@o4o-retail/web-shared/auth';

const MANAGE = '/api/v1/service-operator-management/kcos-store';
const INVITES = '/api/v1/service-operator-invitations/manage';

/** 운영자 관리 메뉴를 보일지 — 화장품 Admin 이거나 플랫폼 관리자. 권한 판정은 서버가 다시 한다. */
export function canManageOperators(user: AuthUser | null): boolean {
  const roles = user?.roles ?? [];
  return roles.includes('kcos-store:admin') || roles.includes('platform:super_admin');
}

export interface StaffOperator {
  userId: string;
  name: string | null;
  email: string;
  membershipStatus: string | null;
  assignedAt: string | null;
  effective: boolean;
}

export interface StaffCandidate {
  userId: string;
  name: string | null;
  email: string;
}

export interface StaffInvitation {
  id: string;
  invited_email: string;
  role: string;
  status: string;
  expires_at: string;
}

export interface StaffOverview {
  operators: StaffOperator[];
  invitations: StaffInvitation[];
  candidates: StaffCandidate[];
  truncated: boolean;
}

export async function getStaff(q = ''): Promise<StaffOverview> {
  const { data } = await api.get(MANAGE, { params: q.trim() ? { q: q.trim() } : {} });
  const body = (data as { data?: Partial<StaffOverview> }).data ?? {};
  return {
    operators: body.operators ?? [],
    invitations: body.invitations ?? [],
    candidates: body.candidates ?? [],
    truncated: Boolean(body.truncated),
  };
}

export async function inviteOperator(userId: string) {
  await api.post(`${MANAGE}/operators/${encodeURIComponent(userId)}`);
}

export async function removeOperator(userId: string) {
  await api.delete(`${MANAGE}/operators/${encodeURIComponent(userId)}`);
}

export async function manageInvitation(id: string, action: 'resend' | 'cancel') {
  await api.post(`${INVITES}/${encodeURIComponent(id)}/${action}`, {});
}

export const STAFF_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  SERVICE_ADMIN_REQUIRED: '화장품 Admin 만 운영자를 관리할 수 있습니다.',
  OPERATOR_SCOPE_NOT_FOUND:
    '운영자 관리가 아직 준비되지 않았습니다(o4o-약국 서버 반영 대기 — 통합 담당 확인).',
  ACTIVE_SERVICE_MEMBER_REQUIRED:
    '화장품 서비스에 가입이 승인된 회원만 운영자로 초대할 수 있습니다.',
  SELF_OPERATOR_CHANGE_FORBIDDEN: '내 권한은 다른 Admin 에게 요청해 주세요.',
  OPERATOR_ALREADY_ACTIVE: '이미 운영자입니다.',
  INVITATION_ALREADY_PENDING:
    '확인 대기 중인 초대가 있습니다. 아래 대기 초대에서 다시 보내거나 취소해 주세요.',
  INVITATION_NOT_PENDING: '이미 수락되거나 취소된 초대입니다. 화면을 새로 고쳐 주세요.',
  INVITATION_MAIL_FAILED:
    '초대는 저장됐지만 메일 발송을 확인하지 못했습니다. 1분 뒤 다시 보내기를 눌러 주세요.',
  OPERATOR_ROLE_SCHEDULE_REVIEW_REQUIRED:
    '기간이 정해진 권한입니다. 플랫폼 관리자에게 확인을 요청해 주세요.',
  CENTRAL_OPERATOR_MANAGEMENT_REQUIRED:
    '중앙에서 지정한 운영자입니다. 플랫폼 관리자에게 요청해 주세요.',
};
