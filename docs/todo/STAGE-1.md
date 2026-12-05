# STAGE-1 — 배포 기반 (+ 인증 · 관리자 설계를 o4o-약국과 맞춤)

- 시작: 2026-12-05 · 상태: 조사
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

- [ ] **로그인 화면**: 이메일만 → Google · 카카오 · 이메일(o4o-약국 `LoginMethods` 구성)으로. 공용 부품은 참고해서 `packages/web-shared` 에 새로 쓴다.
- [ ] **계정 만들기 · 찾기**: 대표 진입(`cosmecare.co.kr`)에 직접 만든 가입 · 이메일 확인 · 비밀번호 찾기 화면을 계정 센터 연결로 바꿀지 결정(아래 「결정 필요」).
- [ ] **운영자 지정**: 운영자 화면 안내 · 기획 문서를 초대 → 수락 흐름으로. 서비스 Admin 이 Operator 를 초대하는 화면을 운영자 화면에 둘지 확인.
- [ ] **카카오 교차 도메인**: 바인딩 쿠키가 `api.neture.co.kr` 콜백에서 우리 API 호스트(`api.cosmecare.co.kr`)로 시작한 요청과 맞물리는지 확인(실패 가능성 — 미검증). 필요하면 o4o-약국 수정.
- [ ] **Google 콘솔**: 승인된 JavaScript 원본에 `cosmecare.co.kr` · `store.` · `supplier.` · `admin.` 추가, 승인된 도메인 · 소유 확인 · 브랜드 확인(사용자 — 콘솔).
- [ ] 배포 workflow · Cloud Run · DNS · 인증서(일정 1단계 본문).
- [ ] API: 도메인 변경(o4o-약국 #1669) 병합 · 배포 확인, seed · migration · 약관 · 이메일 인증 화면 목록(통합 담당 로컬).

## 결정 필요

1. 대표 진입의 계정 만들기 · 비밀번호 찾기: (a) o4o-약국처럼 계정 센터(`neture.co.kr`)로 보낸다 — 설계 일치 · 코드 줄어듦, 다른 도메인으로 넘어감 / (b) 지금처럼 `cosmecare.co.kr` 안에서 한다.
2. 카카오 로그인도 같이 넣을지(o4o-약국은 Google · 카카오 · 이메일).

## 검증 방법 · 결과

- 운영 주소 네 곳에서 Google · (카카오) · 이메일 로그인, 영역 사이 로그인 유지, 로그아웃.

## PR · 배포

- (진행하며 적는다)
