-- 약관·사업 참여 현황 건수 조회 (읽기 전용, 개인정보 출력 없음)
-- 사용: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f policy-scope-counts-readonly.sql
-- 한 읽기 전용 거래 안에서만 돈다. 쓰기 문이 섞이면 PostgreSQL 이 거부한다.
-- 결과는 건수뿐이다(이메일·이름·사업체명·IP 를 출력하지 않는다).
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '30s';

-- 회원 분류(시험·내부 추정). 우선순위: 탈퇴 > 운영자 > 심사용 > 시험 패턴 > 외부 후보
-- 읽기 전용 거래에서는 임시 뷰도 만들 수 없어, 각 조회 앞에 :cls 로 붙인다.
\set cls 'WITH _cls AS (SELECT u.id, CASE WHEN u.withdrawn_at IS NOT NULL THEN ''5 탈퇴'' WHEN EXISTS (SELECT 1 FROM platform_admins a WHERE a.user_id = u.id) THEN ''1 운영자'' WHEN EXISTS (SELECT 1 FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = u.id AND o.name LIKE ''[심사용]%'') THEN ''2 심사용'' WHEN lower(u.email) ~ ''@(example\.(com|org|net|test)|[^@]*\.(test|invalid|example|local))$'' OR lower(split_part(u.email, ''@'', 1)) ~ ''(test|e2e|demo|sample|qa|dummy)'' OR EXISTS (SELECT 1 FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = u.id AND o.name ~* ''(시험|테스트|test|demo|샘플|sample|가상|더미)'') THEN ''3 시험 패턴'' ELSE ''4 외부 후보'' END AS cls FROM auth_user u)'

\echo '== 1. 회원 수(분류별) =='
:cls SELECT cls AS 분류, count(*) AS 회원 FROM _cls GROUP BY 1 ORDER BY 1;

\echo '== 2. 게시된 약관 판 =='
SELECT kind, audience, version, status, effective_date, effective_to, change_type
  FROM policy_documents WHERE status <> 'draft' ORDER BY 1, 2, 3;

\echo '== 3. 약관별 동의·거절 기록(분류별) =='
:cls SELECT d.kind, d.audience, d.version, c.cls AS 분류, a.method, a.decision,
       count(*) AS 기록, count(DISTINCT a.user_id) AS 회원
  FROM policy_acceptances a
  JOIN policy_documents d ON d.id = a.document_id
  JOIN _cls c ON c.id = a.user_id
 GROUP BY 1, 2, 3, 4, 5, 6 ORDER BY 1, 2, 3, 4, 5, 6;
SELECT count(*) AS 개정_개별통지 FROM policy_notices;

\echo '== 4. 사업 참여 신청·승인(사업체, 신청자 분류별) =='
:cls SELECT o.kind, o.status, c.cls AS 신청자_분류, count(*) AS 사업체
  FROM organizations o JOIN _cls c ON c.id = o.created_by
 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
:cls SELECT c.cls AS 분류, count(*) AS 크리에이터_등록
  FROM creator_profiles p JOIN _cls c ON c.id = p.user_id GROUP BY 1 ORDER BY 1;

\echo '== 5. 사업 참여 약관 동의 없이 신청한 건 =='
-- 사업체: 신청자가 그 사업체로 남긴 사업 참여 동의(method=participation, org_id=사업체) 가 없는 것
:cls SELECT o.kind, o.status, c.cls AS 신청자_분류, count(*) AS 동의없는_신청
  FROM organizations o JOIN _cls c ON c.id = o.created_by
 WHERE NOT EXISTS (SELECT 1 FROM policy_acceptances a
                    WHERE a.org_id = o.id AND a.kind = 'participation' AND a.decision = 'accepted')
 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
-- 크리에이터: 사업 참여 동의 기록이 하나도 없는 등록
:cls SELECT c.cls AS 분류, count(*) AS 동의없는_크리에이터
  FROM creator_profiles p JOIN _cls c ON c.id = p.user_id
 WHERE NOT EXISTS (SELECT 1 FROM policy_acceptances a
                    WHERE a.user_id = p.user_id AND a.kind = 'participation' AND a.decision = 'accepted')
 GROUP BY 1 ORDER BY 1;

\echo '== 6. 유료 구독·결제·계약 =='
:cls SELECT s.status, (s.billing_key_enc IS NOT NULL) AS 결제수단_등록, c.cls AS 경영자_분류, count(*) AS 구독
  FROM subscriptions s JOIN organizations o ON o.id = s.org_id JOIN _cls c ON c.id = o.created_by
 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
:cls SELECT p.status, c.cls AS 경영자_분류, count(*) AS 결제, coalesce(sum(p.amount_won), 0) AS 금액_원
  FROM payments p JOIN organizations o ON o.id = p.org_id JOIN _cls c ON c.id = o.created_by
 GROUP BY 1, 2 ORDER BY 1, 2;
SELECT count(*) AS 이용료_개정_동의응답 FROM subscription_price_consents;
SELECT o.status, count(*) AS 계약해지_진행 FROM organizations o WHERE o.contract_ends_on IS NOT NULL GROUP BY 1;

ROLLBACK;
