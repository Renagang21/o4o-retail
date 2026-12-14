-- 이메일 인증 필수(2026-12-14): 인증을 마치지 않은 회원에게 남아 있던 로그인 세션을 끊는다(이후 새 세션은 만들지 않는다)
DELETE FROM "auth_session" WHERE "user_id" IN (SELECT "id" FROM "auth_user" WHERE NOT "email_verified");
