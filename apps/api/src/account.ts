import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { deleteTrialStoresOf } from './trial.js';
import { audit } from './audit.js';
import { unlinkKakaoUser } from './kakao-api.js';
import type { Db, DbOrTx } from './db/client.js';
import {
  account,
  creatorNotices,
  creatorProfiles,
  inquiries,
  mailOutbox,
  memberships,
  aiConnectionUsage,
  oauthAccessToken,
  organizations,
  oauthConsent,
  oauthRefreshToken,
  platformAdmins,
  session,
  user,
  userMailPrefs,
  userPreferences,
  userNotices,
  verification,
  communityForumMembers,
  communityForumRequests,
  storeMessages,
} from './db/schema/index.js';
import { conflict, notFound } from './http/errors.js';

/*
 * 회원 탈퇴 (사업체 이용계약 해지·구독 해지와 다르다).
 * - 회원 행은 지우지 않고 익명화한다: 이름·이메일을 바꾸고 로그인 수단·세션·외부 AI 연결을 모두 지운다.
 *   회원 행을 지우면 약관 동의 기록·발주·거래·감사 기록이 함께 사라지거나 끊기기 때문이다.
 * - 원래 이메일·이름은 어디에도 남기지 않는다(개인정보를 가지지 않는 원칙, 2026-12-12).
 *   업무 기록(발주·거래·결제)은 사업체 기준으로, 동의 기록은 회원 번호로 그대로 남는다.
 * - 혼자 경영자인 사업체가 있으면 탈퇴할 수 없다(경영자 넘기기 또는 계약 해지 먼저).
 */
export const WITHDRAW_CONFIRM = '탈퇴';

/**
 * 시험·심사용 계정 만들기(review-seed·시험 도구 전용, 회원가입 경로에는 없음): 메일 없이 이메일 인증을 마친 계정.
 * 같은 이메일이 있으면 만들지 않고 그 계정을 돌려준다(created: false). 비밀번호는 Better Auth 와 같은 방식으로 저장한다.
 */
export async function ensureVerifiedEmailUser(db: Db, input: { email: string; password: string; name: string }) {
  const email = input.email.trim().toLowerCase();
  const found = await db.query.user.findFirst({ where: eq(user.email, email), columns: { id: true, emailVerified: true, withdrawnAt: true } });
  if (found) {
    if (found.withdrawnAt) throw conflict('ACCOUNT_WITHDRAWN', '탈퇴한 계정입니다.');
    return { userId: found.id, created: false, emailVerified: found.emailVerified };
  }
  const now = new Date();
  const userId = randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(user).values({ id: userId, email, name: input.name, emailVerified: true, createdAt: now, updatedAt: now });
    await tx.insert(account).values({ id: randomUUID(), userId, accountId: userId, providerId: 'credential', password: await hashPassword(input.password), createdAt: now, updatedAt: now });
  });
  return { userId, created: true, emailVerified: true };
}

export const anonymizedEmail = (userId: string) => `withdrawn-${userId.toLowerCase().replace(/[^a-z0-9]/g, '')}@withdrawn.invalid`;

export async function withdrawAccount(
  db: Db,
  userId: string,
  input: { processedBy: string; actorUserId: string; reason?: string; kakaoAdminKey?: string | null },
  now = new Date(),
) {
  const u = await db.query.user.findFirst({ where: eq(user.id, userId) });
  if (!u) throw notFound('회원');
  if (u.withdrawnAt) throw conflict('ALREADY_WITHDRAWN', '이미 탈퇴한 회원입니다.');
  const admin = await db.query.platformAdmins.findFirst({ where: and(eq(platformAdmins.userId, userId), isNull(platformAdmins.revokedAt)) });
  if (admin) throw conflict('ADMIN_ACCOUNT', '관리자·운영자 계정은 탈퇴할 수 없습니다.', '관리자 화면에서 관리자·운영자 지정을 먼저 해제하세요.');
  const sole = await soleOwnedOrgs(db, userId);
  if (sole.length > 0) {
    throw conflict(
      'LAST_OWNER',
      `혼자 경영자로 있는 사업체가 있어 탈퇴할 수 없습니다: ${sole.map((o) => o.name).join(', ')}`,
      '구성원 화면에서 경영자를 넘기거나, ‘계약·해지’에서 이용계약 해지를 먼저 신청하세요.',
    );
  }
  // 본인이 만든 체험 매장과 그 자료는 지운다(trial.ts)
  await deleteTrialStoresOf(db, userId);
  let kakaoIds: string[] = [];
  await db.transaction(async (tx) => {
    // 경영자 넘기기와 겹치지 않게 이 회원이 속한 사업체의 구성원 행을 잠근 뒤 다시 확인한다(넘기기도 같은 행을 잠근다)
    const orgIds = (await tx.select({ orgId: memberships.orgId }).from(memberships).where(eq(memberships.userId, userId))).map((r) => r.orgId);
    if (orgIds.length) await tx.select({ id: memberships.id }).from(memberships).where(inArray(memberships.orgId, orgIds)).for('update');
    const soleNow = await soleOwnedOrgs(tx, userId);
    if (soleNow.length > 0) {
      throw conflict('LAST_OWNER', `혼자 경영자로 있는 사업체가 있어 탈퇴할 수 없습니다: ${soleNow.map((o) => o.name).join(', ')}`, '구성원 화면에서 경영자를 넘기거나, ‘계약·해지’에서 이용계약 해지를 먼저 신청하세요.');
    }
    await tx
      .update(user)
      .set({ name: '탈퇴 회원', email: anonymizedEmail(userId), emailVerified: false, image: null, withdrawnAt: now, updatedAt: now })
      .where(eq(user.id, userId));
    // 로그인 수단·세션·외부 AI 연결을 모두 끊는다
    await tx.delete(session).where(eq(session.userId, userId));
    kakaoIds = (await tx.delete(account).where(eq(account.userId, userId)).returning({ providerId: account.providerId, accountId: account.accountId }))
      .filter((a) => a.providerId === 'kakao')
      .map((a) => a.accountId);
    // 인증 코드: 비밀번호 재설정은 value=회원 ID, 이메일 기준 코드는 identifier=이메일(정확 일치. LIKE 는 _·% 가 와일드카드라 쓰지 않음)
    await tx.delete(verification).where(or(eq(verification.value, userId), eq(verification.identifier, u.email)));
    await tx.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, userId));
    await tx.delete(oauthRefreshToken).where(eq(oauthRefreshToken.userId, userId));
    await tx.delete(oauthConsent).where(eq(oauthConsent.userId, userId));
    await tx.delete(aiConnectionUsage).where(eq(aiConnectionUsage.userId, userId));
    // 사업체 구성원 권한 해제(기록은 남긴다)
    await tx.update(memberships).set({ status: 'revoked', revokedAt: now, updatedAt: now }).where(and(eq(memberships.userId, userId), ne(memberships.status, 'revoked')));
    // 크리에이터 공개 정보 숨김·비우기
    await tx
      .update(creatorProfiles)
      .set({ displayName: '탈퇴 회원', bio: '', channels: [], workLinks: [], selfMetrics: '', hiddenAt: now, updatedAt: now })
      .where(eq(creatorProfiles.userId, userId));
    await tx.delete(userMailPrefs).where(eq(userMailPrefs.userId, userId));
    await tx.delete(userPreferences).where(eq(userPreferences.userId, userId));
    await tx.delete(creatorNotices).where(eq(creatorNotices.userId, userId));
    await tx.delete(userNotices).where(eq(userNotices.userId, userId));
    // 매장에 보낸 문의·받은 답변
    await tx.delete(storeMessages).where(eq(storeMessages.userId, userId));
    // 커뮤니티: 쓴 글은 남기되(작성자 이름은 익명화) 회원 전용 포럼 자격과 대기 중 개설 요청은 정리한다
    await tx.delete(communityForumMembers).where(eq(communityForumMembers.userId, userId));
    await tx.update(communityForumRequests).set({ status: 'rejected', reviewComment: '회원 탈퇴' }).where(and(eq(communityForumRequests.requesterId, userId), eq(communityForumRequests.status, 'pending')));
    // 아직 안 보낸 메일은 보내지 않는다. 보낸 기록의 받는 주소도 익명 주소로 바꾼다
    await tx.update(mailOutbox).set({ status: 'skipped', lastError: '회원 탈퇴', bodyText: null, bodyHtml: null }).where(and(eq(mailOutbox.userId, userId), eq(mailOutbox.status, 'pending')));
    await tx.update(mailOutbox).set({ toEmail: anonymizedEmail(userId) }).where(eq(mailOutbox.userId, userId));
    await tx.update(inquiries).set({ status: 'closed' }).where(and(eq(inquiries.userId, userId), eq(inquiries.category, 'withdrawal'), inArray(inquiries.status, ['open', 'answered'])));
    await audit(tx, { actorUserId: input.actorUserId, action: 'account.withdrawn', targetType: 'user', targetId: userId, detail: { processedBy: input.processedBy, ...(input.reason ? { reason: input.reason } : {}) } });
  });
  // 탈퇴가 확정된 뒤 카카오 쪽 앱 연결도 끊는다(카카오 정책: 서비스 탈퇴 시 연결 끊기). 실패해도 탈퇴는 그대로이고 감사 기록에 남는다
  for (const kakaoUserId of kakaoIds) await unlinkKakaoUser(db, input.kakaoAdminKey, { kakaoUserId, userId, reason: 'withdraw' });
  return { withdrawn: true };
}

/** 이 사용자가 마지막 경영자로 남아 있는(아직 해지되지 않은) 사업체 */
export async function soleOwnedOrgs(db: DbOrTx, userId: string) {
  return db
    .select({ id: organizations.id, name: organizations.name })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(
      and(
        eq(memberships.userId, userId),
        eq(memberships.role, 'owner'),
        eq(memberships.status, 'active'),
        ne(organizations.status, 'closed'),
        // 체험 매장은 탈퇴를 막지 않는다(탈퇴할 때 함께 지운다)
        isNull(organizations.trialExpiresAt),
        sql`not exists (select 1 from ${memberships} o where o.org_id = ${memberships.orgId} and o.role = 'owner' and o.status = 'active' and o.user_id <> ${userId})`,
      ),
    );
}
