# STAGE-1 — 배포 기반 (+ 인증 · 관리자 설계를 o4o-약국과 맞춤)

- 시작: 2026-12-05 · 상태: 개발(로그인 · 계정 센터 · 배포 구성 완료, 1회 설정 완료, 콘솔 등록 완료, API 반영 · 운영 검증 남음)
- 원칙(사용자 지시 2026-12-05): **인증 · 관리자 같은 기본 설계는 o4o-약국과 같게 간다.** o4o-화장품도 Google 로그인을 쓴다.

## 조사 결과 (o4o-약국 `main`, 2026-12-05)

### 로그인 수단

- Google · 카카오 · 이메일/비밀번호 모두 지원. 기준 문서 표현은 「Google · 카카오 우선, 이메일 보조」, 계정 자동 병합 없음(연결은 `/auth/social/link/*` 로 명시적으로).
  - 근거: `apps/api-server/src/modules/auth/routes/auth.routes.ts` · `docs/baseline/O4O-UNIFIED-MEMBER-REGISTRATION-V1.md`
- Google: 화면이 Google 버튼으로 idToken 을 받아 `POST /auth/google/login` → 미가입이면 `GOOGLE_SIGNUP_REQUIRED` → 약관 동의 후 `POST /auth/google/signup`. **Google OAuth 클라이언트의 「승인된 JavaScript 원본」에 우리 origin 등록이 필요**(콘솔 작업).
- 카카오: 서버 리다이렉트. `POST /auth/social/kakao/start {returnTo}` → 고정 콜백(`api.neture.co.kr`) → `{origin}/login#…` → `POST /auth/social/kakao/complete`. 각 앱에 `/login` 경로가 있어야 한다.
- 공용 화면 부품: `packages/auth-client`(Google Identity · 카카오 리다이렉트) · `packages/auth-react`(`LoginMethods` · `SignupTermsAgreement` 등). 다른 도메인 서비스 참고 구현: `services/web-store/src/pages/LoginPage.tsx`.

### 가입

- 계정은 하나, 계정 약관은 Neture 약관. **계정 만들기 · 아이디 찾기 · 비밀번호 찾기는 서비스마다 만들지 않고 계정 센터(`neture.co.kr/signup` 등)로 보낸다**(`packages/auth-react/src/LoginMethods.tsx` `O4O_ACCOUNT_LINKS`).
- 서비스 가입 · 승인은 업종별(o4o-화장품은 매장 가입 신청 · 공급자 등록 — 이미 구현).

### 관리자 · 운영자

- `platform:*` · 중앙 관리자(`admin.neture.co.kr`)는 Google 세션만.
- 서비스 운영자(`kcos-store:admin` · `operator`)는 이메일 로그인도 가능.
- 운영자 지정은 **초대 → 본인 수락 → 활성화**: 전체 관리자가 서비스 Admin 을, 서비스 Admin 이 Operator 를 초대(`/api/v1/admin/service-operator-invitations` · `/api/v1/service-operator-invitations`, 수락 `neture.co.kr/operator-invite`). 직접 지정 API 는 남아 있지만 기본 경로가 아니다.

## 이 저장소와 다른 점 → 할 일

- [x] **로그인 화면**: Google · 카카오 · 이메일로 바꿈(`packages/web-shared/src/social.ts` · `LoginPage.tsx`). 처음 오는 Google · 카카오 계정은 Neture 약관 동의 후 가입. 카카오 시작 주소는 `kauth.kakao.com/oauth/authorize` + state 일치일 때만 이동, 돌아온 결과는 시작 기록(5분)과 맞을 때만 받는다. 서버에 Google Client ID · 카카오 설정이 없으면 버튼은 「준비 중」/숨김.
- [x] **계정 만들기 · 찾기**: 대표 진입의 가입 · 이메일 확인 · 비밀번호 찾기/재설정 화면을 지우고 계정 센터(`neture.co.kr`)로 보냄. 예전 주소(`/signup` · `/verify-email` · `/forgot-password` · `/reset-password`)는 같은 경로로 넘기며 쿼리 · fragment 토큰을 그대로 붙인다. o4o-약국 메일 링크는 kcos 가 `SERVICES_WITH_EMAIL_AUTH_PAGES` 에 없으므로 이미 neture 로 간다.
- [x] **운영자 지정 안내**: 권한 없음 안내를 초대 → 수락 흐름으로 바꿈.
- [ ] 서비스 Admin 이 Operator 를 초대하는 화면을 운영자 화면에 둘지 — 3단계(운영 권한)로 넘김.
- [~] **카카오 교차 도메인**: o4o-약국 #1669 에 kcos-store 콜백을 `api.cosmecare.co.kr` 로 보내는 수정 포함(병합 · 배포 대기). 카카오 콘솔 Redirect URI 등록 완료(2026-12-05).
- [x] **Google 콘솔**(2026-12-05 완료): 승인된 JavaScript 원본에 `cosmecare.co.kr` · `store.` · `supplier.` · `admin.` 추가, 승인된 도메인 · 소유 확인 · 브랜드 확인(사용자 — 콘솔).
- [x] **배포 구성**(2026-12-05 결정: 프로젝트는 o4o-약국과 같이, 웹서버는 따로 — Cloud Run 서비스 하나 `cosmecare-web` 이 주소별로 화면 네 개를 서빙): `deploy/web/`(Dockerfile · nginx) · `.github/workflows/deploy.yml`(main CI 통과 → 배포, Secrets 없으면 건너뜀). 로컬 이미지로 주소별 화면 · www 이동 · 없는 파일 404 · 보안 헤더 · API 주소 확인.
- [x] **1회 설정**(통합 담당 · GCP): `docs/deploy/CLOUD-RUN-SETUP.md` 1~7 완료(2026-12-05). 인증서 ACTIVE, 네 주소 모두 `/health` 응답 확인. 1~7 — 서비스 계정 · WIF provider · 첫 배포 · Secrets · 로드밸런서 · 인증서 · Gabia DNS.
- [ ] API: 도메인 변경(o4o-약국 #1669) 병합 · 배포 확인, seed · migration · 약관 · 이메일 인증 화면 목록(통합 담당 로컬).

## 결정 (2026-12-05)

1. 계정 만들기 · 찾기 → (a) 계정 센터(`neture.co.kr`). o4o-약국과 같은 설계.
2. 카카오 로그인 → 넣는다(Google · 카카오 · 이메일).

## 확인된 문제

- **카카오 교차 도메인(코드로 확인)**: o4o-약국 카카오 콜백은 시작 요청 때 심은 바인딩 쿠키를 검사한다. 쿠키는 시작을 받은 호스트(`api.cosmecare.co.kr`)에만 있고 콜백은 `api.neture.co.kr` 로 오므로, 지금 그대로면 o4o-화장품에서 카카오 로그인이 실패한다. o4o-약국 쪽 수정(호스트별 redirect URI 등) + 카카오 콘솔 등록이 필요 — 도메인 변경(#1669)과 함께 묶어 처리한다. 그 전까지 화면은 서버 설정을 따르므로 카카오 버튼이 보여도 완료 단계에서 실패할 수 있다.

## 검증 방법 · 결과

- 운영 주소 네 곳에서 Google · (카카오) · 이메일 로그인, 영역 사이 로그인 유지, 로그아웃.

## PR · 배포

- o4o-화장품: 로그인 · 계정 센터 정리 #14(병합) · 배포 구성(이 PR)
- o4o-약국: 도메인 변경 #1669(보류 · 카카오 수정과 묶음)
