/**
 * 화장품 관련자(일반 회원) 이용 신청 — STAGE-5 결정 2.
 * o4o-약국 공통 서비스 가입 경로 `POST /api/v1/auth/services/kcos-store/join`
 *   (`modules/auth/controllers/handoff-catalog.controller.ts`). 새 신청 · 반려 · 정지 뒤 재신청은 모두 승인 대기(pending).
 *   지금은 o4o-약국 설정이 `joinEnabled: false` 라 `JOIN_DISABLED` 를 돌려준다 — 공개 때 o4o-약국이 연다.
 */
import { api } from '@o4o-retail/web-shared/api';
import { SERVICE_KEY } from '@o4o-retail/web-shared/auth';

export interface JoinResult {
  status: string;
  message: string | null;
}

export async function requestServiceJoin(): Promise<JoinResult> {
  const { data } = await api.post(`/api/v1/auth/services/${SERVICE_KEY}/join`, {});
  const body = (data as { data?: { status?: string; message?: string } }).data ?? {};
  return { status: body.status ?? 'pending', message: body.message ?? null };
}

export const JOIN_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  JOIN_DISABLED:
    'K-Cosmetics 일반 회원 신청은 정식 공개 때 열립니다. 매장 · 공급자는 각 화면에서 신청할 수 있습니다.',
  NETURE_MEMBERSHIP_REQUIRED:
    'O4O(Neture) 회원 가입 승인이 먼저 필요합니다. Neture 에서 가입 상태를 확인해 주세요.',
  MEMBERSHIP_WITHDRAWN: '탈퇴 처리된 계정입니다. 운영자에게 문의해 주세요.',
  POLICY_ACCEPTANCE_REQUIRED: '이용약관 동의가 필요합니다. Neture 에서 로그인해 동의해 주세요.',
  AUTH_REQUIRED: '다시 로그인해 주세요.',
};
