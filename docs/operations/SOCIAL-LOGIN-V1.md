# SOCIAL-LOGIN-V1 — 카카오·Google 소셜로그인 (설정 목록·개인정보 사실·동작 정책)

- 작성: 2026-12-08, WO-O4O-RETAIL-SOCIAL-AUTH-V1
- 코드: `apps/api/src/auth.ts`(Better Auth 설정), `apps/web/src/pages/SocialLogin.tsx`(버튼·로그인 수단 관리), 시험 `apps/api/test/social-auth.test.ts`
- Retail 전용 카카오 앱·Google OAuth 클라이언트를 쓴다. 약국(o4o-platform)과 회원·OAuth 정보·세션·DB 를 공유하지 않는다.
- **비밀값(Client Secret)은 GitHub·채팅에 올리지 않는다.** Secret Manager 에만 넣는다.

## 1. 대표자가 할 일 (한 목록)

운영 주소는 `https://o4o-retail.co.kr` 기준이다(www 아님, 끝에 `/` 없음). 주소가 한 글자라도 다르면 로그인이 실패한다.

### 1-1. 카카오 (developers.kakao.com)

| 순서 | 할 일 | 넣을 값 |
| --- | --- | --- |
| 1 | **새 애플리케이션 만들기**(약국 앱 재사용 금지) | 앱 이름 `O4O Retail`, 회사명은 사업자 정보대로 |
| 2 | 앱 키 → **REST API 키** 확인 | GitHub 저장소 변수 `KAKAO_CLIENT_ID` 에 넣는다(공개돼도 되는 값) |
| 3 | 플랫폼 → Web → 사이트 도메인 | `https://o4o-retail.co.kr` |
| 4 | 카카오 로그인 → **활성화 ON** | |
| 5 | 카카오 로그인 → **Redirect URI** | `https://o4o-retail.co.kr/api/auth/callback/kakao` |
| 6 | 카카오 로그인 → 보안 → **Client Secret 코드 발급**, 활성화 상태 **사용함** | 값은 Secret Manager `retail-kakao-client-secret` 에만 넣는다 |
| 7 | 동의항목 → **닉네임**(profile_nickname) | 필수 동의. 목적: “회원 이름 표시” |
| 8 | 동의항목 → **카카오계정(이메일)**(account_email) | **필수 동의**로 둔다. 목적: “회원 식별·연락”. 필수로 두려면 **비즈 앱 전환**(앱 설정 → 비즈니스 → 사업자 정보 등록)이 먼저 필요하다 |
| 9 | 동의항목 → 프로필 사진 등 나머지 | **설정하지 않는다**(서비스는 요청하지 않음) |
| 10 | 앱 설정에 서비스 약관·개인정보처리방침 주소 칸이 있으면 | `https://o4o-retail.co.kr/terms`, `https://o4o-retail.co.kr/privacy` |

- 비즈 앱 전환 전이면 이메일은 ‘선택 동의’만 고를 수 있다. 이때 회원이 이메일 제공을 끄면 가입하지 않고 “이메일 제공에 동의해야 가입할 수 있습니다”라고 안내한다(`email_not_found`).
- 카카오가 ‘인증된 이메일’로 확인하지 않은 주소로는 새 회원을 만들지 않는다(다른 사람 이메일 선점 방지, `email_not_verified`).

### 1-2. Google (Google Cloud 콘솔, Retail 운영 프로젝트)

| 순서 | 할 일 | 넣을 값 |
| --- | --- | --- |
| 1 | Google Auth Platform → **브랜딩**(OAuth 동의 화면) | 앱 이름 `O4O Retail`, 사용자 지원 이메일, 앱 홈페이지 `https://o4o-retail.co.kr/about`, 개인정보처리방침 `https://o4o-retail.co.kr/privacy`, 서비스 약관 `https://o4o-retail.co.kr/terms`, 승인된 도메인 `o4o-retail.co.kr`, 개발자 연락처 |
| 2 | 대상 | **외부**. 시험 중에는 ‘테스트’ 상태(등록한 테스트 사용자만 로그인), 운영 시작 때 **프로덕션으로 게시** |
| 3 | 데이터 액세스(범위) | `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` 세 개만(민감 범위 아님) |
| 4 | 클라이언트 → 만들기 → **웹 애플리케이션** | 이름 `O4O Retail Web` |
| 5 | 승인된 JavaScript 원본 | `https://o4o-retail.co.kr` |
| 6 | 승인된 리디렉션 URI | `https://o4o-retail.co.kr/api/auth/callback/google` |
| 7 | 클라이언트 ID | GitHub 저장소 변수 `GOOGLE_CLIENT_ID` |
| 8 | 클라이언트 보안 비밀 | Secret Manager `retail-google-client-secret` 에만 |

### 1-3. 넣는 곳 정리 (병합·배포 세션과 함께)

| 이름 | 종류 | 위치 |
| --- | --- | --- |
| `KAKAO_CLIENT_ID` | 공개 값 | GitHub 저장소 변수(Settings → Variables) |
| `GOOGLE_CLIENT_ID` | 공개 값 | GitHub 저장소 변수 |
| `retail-kakao-client-secret` | **비밀값** | Secret Manager(실행 서비스 계정에 읽기 권한) |
| `retail-google-client-secret` | **비밀값** | Secret Manager(실행 서비스 계정에 읽기 권한) |
| `KAKAO_APP_ID` | 공개 값 | GitHub 저장소 변수. 있으면 연결 해제 웹훅을 켠다(1-4) |
| `retail-kakao-admin-key` | **비밀값** | Secret Manager(실행 서비스 계정에 읽기 권한). 대표 어드민 키 |

- `deploy.yml` 은 변수(ID)가 있을 때만 해당 로그인을 켜고 같은 이름의 비밀값을 붙인다. 비밀값을 먼저 만들고 변수를 넣는다(변수만 있고 비밀값이 없으면 배포가 실패한다).
- 하나만 준비되면 그 버튼만 보인다. 둘 다 없으면 지금처럼 이메일 로그인만 보인다.
- 로그인 화면 버튼은 `/api/public/features` 의 `social` 값으로 켜진다.

### 1-4. 카카오 연결 해제 웹훅 (2026-12-09 구현)

카카오 공식 문서(카카오 로그인 → 연결 해제 웹훅, 2026-12-09 확인) 기준이다.

- **언제 오나**: 사용자가 **서비스 밖에서** 앱 연결을 끊었을 때 온다. 경로는 다음과 같다.
  - 카카오계정 관리·카카오톡 '연결된 서비스 관리'에서 연결 끊기
  - 카카오계정 탈퇴
  - 고객센터 요청
  - 가입 미완료 사용자 정리
  - O4O 화면에서 '연결 해제'를 누른 경우에는 오지 않는다(카카오 규격).
- **받는 내용**: GET(쿼리) 또는 POST(form). 칸은 `app_id`, `user_id`(카카오 회원번호), `referrer_type`(`UNLINK_FROM_APPS`·`ACCOUNT_DELETE`·`FORCED_ACCOUNT_DELETE`·`UNLINK_FROM_ADMIN`·`INCOMPLETE_SIGN_UP`)이다. 인증 헤더는 `Authorization: KakaoAK {대표 어드민 키}` 다. 3초 안에 200 으로 답해야 한다.
- **O4O 처리**(`apps/api/src/modules/kakao-unlink.ts`)
  - 어드민 키가 틀리면 401 이고, 아무것도 바꾸지 않는다.
  - 그 카카오 회원번호의 **로그인 연결만** 지운다. 회원과 업무 자료는 그대로 둔다.
  - 그것이 마지막 로그인 수단이면 열린 세션을 끝낸다. 그 회원은 고객센터나 비밀번호 재설정으로 다시 들어온다.
  - 감사 기록 `auth.kakao_unlinked` 를 남긴다(경로·남은 로그인 수단 수).
  - 모르는 회원번호, 다른 앱 ID, 형식 오류에도 200 으로 답한다(카카오 규격).
  - 대표 주소에서만 받는다. 공간 주소에서는 404 다.
- **등록 (대표자, 순서대로)**
  1. 카카오 디벨로퍼스 → 앱 → **앱 키**에서 **어드민 키**(대표 어드민 키)를 확인한다. 이 값은 비밀값이다. 채팅·GitHub 에 올리지 않는다.
  2. Secret Manager 에 `retail-kakao-admin-key` 로 넣고, 실행 서비스 계정 `o4o-retail-run` 에 읽기 권한을 준다.
  3. 앱 → 앱 설정의 **앱 ID**(숫자)를 GitHub 저장소 변수 `KAKAO_APP_ID` 에 넣는다. 공개 값이다. 2번보다 먼저 넣으면 배포가 실패한다.
  4. 병합·배포 세션이 다시 배포한다.
  5. 카카오 디벨로퍼스 → 앱 → **웹훅 → 연결 해제 웹훅**에 `https://o4o-retail.co.kr/api/kakao/unlink` 를 등록한다. 메서드는 POST 를 권한다(GET 도 받는다).
- `KAKAO_APP_ID` 가 없으면 배포가 어드민 키를 붙이지 않는다. 이때 웹훅 주소는 열리지 않고 404 다. 카카오 로그인 자체에는 영향이 없다.

## 2. 기획 세션 전달 — 실제 수집 항목·목적·외부 연계 (코드 기준)

| 제공자 | 요청하는 범위 | 서비스가 받는 항목 | 저장하는 것 | 저장하지 않는 것 |
| --- | --- | --- | --- | --- |
| 카카오 | `account_email`, `profile_nickname` | 카카오 회원번호, 이메일, 이메일 인증 여부, 닉네임 | 이메일·인증 여부·이름(처음 가입 때 닉네임) → `auth_user`, 카카오 회원번호 → `auth_account.account_id` | 프로필 사진(요청 안 함), 카카오 접근·갱신 토큰(로그인 확인 직후 버림) |
| Google | `openid`, `email`, `profile` | Google 계정 고유 ID(sub), 이메일, 이메일 인증 여부, 이름, 프로필 사진 주소 | 이메일·인증 여부·이름 → `auth_user`, 고유 ID → `auth_account.account_id` | 프로필 사진 주소(받지만 버림), Google 토큰·ID 토큰 |

- **처리 목적**: 회원 가입·로그인(본인 식별), 하나의 회원 계정에 여러 로그인 수단 연결, 이메일은 기존 목적(알림·약관 통지·고객 응대)과 같다.
- **외부 연계**: 회원이 고른 로그인 수단으로 카카오(주식회사 카카오)·Google(Google LLC)에 인증을 요청하고 결과를 받는다. 서비스가 회원 정보를 그쪽으로 보내지는 않는다(로그인 요청과 인증 코드 교환만). 방침에서 ‘수집 방법(소셜 로그인 시 제공자로부터 제공받음)’으로 적을지, 다른 항목으로 적을지는 기획 세션·전문가 판단.
- **보존·파기**: 연결 정보(`auth_account`)는 회원 탈퇴·연결 해제 때 지운다. 연결·해제 사실(제공자 이름만)은 감사 기록 `auth.social_linked`·`auth.social_unlinked` 로 남고 감사 기록 보존기간(2년, PRIVACY-FACTS 3장)을 따른다.
- **바뀌지 않는 것**: 가입 뒤 카카오·Google 쪽 이름·이메일이 바뀌어도 서비스 회원 정보는 자동으로 바뀌지 않는다.
- 약관·방침 본문은 코드에 넣지 않는다. 위 사실을 [PRIVACY-FACTS-V1](PRIVACY-FACTS-V1.md) 1·2장에도 반영했다.

## 3. 동작 정책 (구현됨, 자동 시험)

| 상황 | 동작 |
| --- | --- |
| 처음 소셜 로그인 | 새 회원으로 등록 → 작업공간 전에 **약관 동의 화면**(동의 기록이 없는 회원). 사업 참여(매장·공급자·협동조합·크리에이터)는 기존 신청·승인 절차 그대로. 운영자 권한도 기존 방식(운영자 지정)만 |
| 같은 이메일로 가입한 회원이 이미 있음 | **자동으로 합치지 않음.** “이메일로 로그인한 뒤 내 계정 → 로그인 수단에서 연결하세요” 안내(`account_not_linked`) |
| 기존 회원이 연결 | 내 계정 → 로그인 수단 → ‘카카오/Google 계정 연결’. **최근 10분 안에 로그인한 세션만**(아니면 다시 로그인, `REAUTH_REQUIRED`). 소셜 계정의 이메일이 달라도 연결 가능(본인이 로그인 + 소셜 인증까지 마쳤으므로). 연결해도 회원 이름·이메일은 그대로 |
| 여러 소셜 계정 | 이메일·카카오·Google 을 한 회원에 함께 연결 |
| 이미 다른 회원에 연결된 소셜 계정 | 연결 거절(`account_already_linked_to_different_user`) |
| 연결 해제 | 최근 로그인 세션만. **마지막 로그인 수단은 해제 거절**(`FAILED_TO_UNLINK_LAST_ACCOUNT`), 화면에도 ‘유일한 로그인 수단’ 표시 |
| 소셜로만 가입한 회원의 비밀번호 | ‘비밀번호를 잊으셨나요?’ 메일로 비밀번호를 만들면 이메일 로그인이 더해진다 |
| 외부 AI 연결(OAuth) 중 | 로그인 화면에서 소셜 로그인 → 동의 화면으로 이어짐. 약관 동의가 없는 새 회원은 동의 화면 전에 약관 동의 |
| 취소·만료·기타 오류 | 로그인 화면(연결은 내 계정 화면)으로 돌아와 한국어 안내. 외부 AI 연결 중이면 그 요청 값을 유지해 다시 시도 가능 |
| 제공자 토큰 | 저장하지 않음(로그인·연결 확인에만 쓰고 버림) |

## 4. 실제 운영에서 확인할 것 (통합 운영 검증 때)

1. 실제 카카오 계정: 새 가입·재로그인·이메일 선택 동의 해제 시 안내·비즈 앱 필수 동의 화면
2. 실제 Google 계정: 테스트 상태 → 프로덕션 게시 후 일반 계정 로그인, 계정 선택 화면
3. 기존 이메일 회원 → 두 제공자 연결 → 해제, 마지막 수단 해제 거절
4. 휴대폰(카카오톡 앱 설치·미설치)에서 카카오 로그인 이동·복귀
5. 외부 AI(ChatGPT·Claude) 연결 중 소셜 로그인 → 동의 → 연결 완료
6. www 주소로 들어온 경우 로그인 복귀 주소(www → 대표 주소 이동 확인)
7. 카카오 연결 해제 웹훅: 시험 계정으로 카카오계정 관리에서 'O4O Retail' 연결 끊기 → 운영자 화면 활동 기록의 `auth.kakao_unlinked`, 그 계정의 로그인 수단에서 카카오 사라짐 확인
