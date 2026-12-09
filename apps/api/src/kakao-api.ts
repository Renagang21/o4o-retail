import { audit } from './audit.js';
import type { DbOrTx } from './db/client.js';

/** 카카오 연결 끊기 API (developers.kakao.com 카카오 로그인 → REST API → 연결 끊기, 어드민 키 방식) */
export const KAKAO_UNLINK_API = 'https://kapi.kakao.com/v1/user/unlink';

/**
 * O4O 쪽에서 카카오 로그인 연결을 지웠을 때(회원 탈퇴·내 계정에서 카카오 해제) 카카오 쪽 앱 연결도 끊는다.
 * - 그래야 사용자의 카카오계정 '연결된 서비스'에서 O4O Retail 이 사라지고, 다시 로그인할 때 동의를 새로 받는다.
 * - 서비스가 이 API 로 끊으면 카카오는 연결 해제 웹훅을 보내지 않는다(되돌아오는 요청 없음).
 * - 대표 어드민 키(KAKAO_ADMIN_KEY)가 없으면 하지 않는다. 실패해도 O4O 처리(탈퇴·해제)는 되돌리지 않고 감사 기록에 결과를 남긴다.
 */
export async function unlinkKakaoUser(
  db: DbOrTx,
  adminKey: string | null | undefined,
  target: { kakaoUserId: string; userId: string; reason: 'withdraw' | 'self_unlink' },
): Promise<boolean> {
  if (!adminKey || !/^\d{1,30}$/.test(target.kakaoUserId)) return false;
  let status = 0;
  try {
    const res = await globalThis.fetch(KAKAO_UNLINK_API, {
      method: 'POST',
      headers: { authorization: `KakaoAK ${adminKey}`, 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams({ target_id_type: 'user_id', target_id: target.kakaoUserId }).toString(),
      signal: AbortSignal.timeout(5000),
    });
    status = res.status;
    await res.body?.cancel().catch(() => undefined);
  } catch {
    status = 0;
  }
  const ok = status === 200;
  await audit(db, {
    actorUserId: null,
    action: 'auth.kakao_unlink_api',
    targetType: 'user',
    targetId: target.userId,
    detail: { reason: target.reason, ok, status },
  }).catch(() => undefined);
  return ok;
}
