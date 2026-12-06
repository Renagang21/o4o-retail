# STAGE-6 — 공개 뒤 운영: ChatGPT 화장품 플러그인 · 알림 · 문의 · 현황

- 시작: 2026-12-06 · 상태: 결정 완료 · 개발
- 기준: o4o-약국 `main` @ dfc292b1 (2026-12-06, 읽기만)
- 일정표(SCHEDULE)는 5단계에서 끝난다. 이 단계는 공개 뒤 운영에 필요한 것을 모은다.

## 조사 결과

### A. ChatGPT 플러그인 — 화장품은 o4o-약국과 따로 (사용자 2026-12-06: 「서비스 주소도 다르고 ChatGPT 플러그인도 다르다」)

기획 §7-5 의 「ChatGPT 운영자 플러그인은 업종 공통 하나」는 이 말과 맞지 않는다 → 결정 1 로 고친다.

o4o-약국 지금 구조:

- MCP 서버가 둘 있고, 둘 다 `api.neture.co.kr` 한 호스트에 있다.
  - 공개 사용자 앱: `/api/external-ai/mcp`, 이름 「O4O Pharmacy」(약국 · 공급자용). 도구 58개.
  - 운영자 앱: `/api/operator-ai/mcp`, 읽기 전용. 아직 꺼져 있고 등록 · 제출하지 않았다.
- 로그인: OAuth 2.1(동적 클라이언트 등록 · PKCE).
  - 앱 종류는 client_id 접두어로 나눈다(`oauth-app-family.ts`). 토큰과 앱 종류가 다르면 거부한다.
  - 동의 화면은 `neture.co.kr` 에 있다.
  - MCP 호스트와 발급자(issuer) 호스트가 같아야 한다.
- **serviceKey · 도메인별 구분이 없다.** 화장품(`kcos-store` · `cosmecare`) 언급도 없다. 옛 K-Cosmetics 는 「퇴역 서비스」로 안내된다(`onboarding-intro.ts`).
- 화장품에 쓸 만한 도구는 약국에 묶여 있다:
  - POP 도구 · 매장 조회 · 업무 공간 요약: `kpa` 고정.
  - 캠페인 도구: `neture` 고정.
  - 복구 안내 링크 · 문구: `neture.co.kr` · 약국 말투.
- 새 플러그인을 끼우는 틀은 있다(`McpSurfaceBoundary` · `OAuthProviderBoundary`). 운영자 앱이 이 틀로 만들어졌다.

화장품 플러그인에 필요한 것(대부분 o4o-약국 API 쪽):

1. 화장품 전용 MCP 주소와 OAuth 앱 종류. 예: `api.cosmecare.co.kr/api/kcos-ai/mcp`, 새 client_id 접두어, 화장품 동의 화면. 지금은 발급자 설정이 환경 값 한 벌뿐이라, 서비스(surface)마다 따로 만들게 바꿔야 한다.
2. 따로 내는 앱 제출: 이름 · 설명 · 도구 목록 · 아이콘 · 리디렉트 주소.
3. 도구가 serviceKey 를 인자로 받게 바꾸고, 약국 전용 도구(장바구니 · 병원 · PC · 주문서 등)는 뺀다. 토큰이 어느 업종 것인지는 앱 종류로 정한다(사용자 입력으로 정하지 않는다).
4. 화장품 쪽 문구: 안내 · 복구 링크 · 서비스 소개(`service-query.extension.ts` 에 화장품 설명 한 줄은 이미 있다).

o4o-화장품(이 저장소)에서 할 수 있는 것:

- 동의 화면(`cosmecare.co.kr/oauth/consent` 등)을 화장품 쪽에 둘 경우 그 화면.
- 「ChatGPT 연결 안내」 화면(매장 · 운영자).

### B. 알림

- 공통 알림 API(`/api/v1/notifications`, `serviceKey` 로 거르기 · 실시간 연결)가 있다.
- 그러나 화장품 일(매장 가입 신청 · 승인 · 주문 · 공급 승인)에서 알림을 만드는 곳이 없다. o4o-화장품 화면에도 알림 표시가 없다.

### C. 문의

- 공통 문의 접수(`POST /api/v1/public/services/:key/contact-inquiries`) · 운영자 알림 · 자동 회신이 있다.
- 대상 서비스 목록(`CONTACT_SERVICES`)에 `kcos-store` 가 없다 → 지금은 고객센터 전화 · 메일 표시만 된다(5단계).

### D. 현황

- 운영자 현황은 대기 건수 · 주문 합계뿐이다. 기간별 주문 · 매장 · 공급자 추이, QR 스캔 수는 없다.

## 결정 (2026-12-06)

1. 6단계는 **ChatGPT 화장품 플러그인**부터 한다. 알림 · 문의 접수 · 운영 현황 확장은 다음으로 미룬다.
2. 대상: **매장 경영자 · 공급자 · 운영자** 모두. 연결(로그인 위임)은 하나이고, 도구를 부를 때마다 그 사람의 화장품 역할로 판정한다(o4o-약국 설계 D1 · D2 와 같은 방식).
3. 주소: **`api.cosmecare.co.kr`**. 로그인 · 동의 화면도 `cosmecare.co.kr`. 기획 §7-5 「업종 공통 플러그인 하나」는 버린다.

## o4o-약국 요청 (이 저장소에서 하지 않음 — 사용자에게 전달)

ChatGPT 화장품 플러그인 — API 쪽. 아래 주소 · 형태는 **제안**이다. 바뀌면 o4o-화장품 화면을 맞춘다.

- [ ] 화장품 MCP 서버: `https://api.cosmecare.co.kr/api/kcos-ai/mcp`.
  - 새 OAuth 앱 종류: client_id 접두어 예 `o4o-kcos-`. 토큰 종류가 다르면 거부한다.
  - 발급자 = `https://api.cosmecare.co.kr`. 발급자 설정을 서비스(surface)별로 만든다(지금은 환경 값 한 벌).
  - 동의 화면 주소: `https://cosmecare.co.kr/chatgpt/connect?request=<id>`.
  - 서버 이름 · 자원 이름은 화장품용.
- [ ] 동의 · 연결 관리 API(브라우저 쿠키 세션, `cosmecare.co.kr` 에서 부름). 지금 공개 앱의 `/api/external-ai/*` 와 같은 형태:
  - `GET  /api/kcos-ai/consent?request=` → `{ clientName, existingConnections, roles: string[] }` (roles: 그 사람의 화장품 역할 — 매장 경영자 · 공급자 · 운영자. 안내용)
  - `POST /api/kcos-ai/consent` `{ request, replaceExisting? }` → `{ redirectUrl }`
  - `POST /api/kcos-ai/consent/deny` `{ request }` → `{ redirectUrl }`
  - `GET  /api/kcos-ai/connections` → `[{ id, clientName, createdAt, expiresAt }]` (화장품 앱 연결만)
  - `DELETE /api/kcos-ai/connections/:id` → 연결 끊기
- [ ] 도구(첫 버전, `kcos-store` 범위만, 역할은 호출마다 판정):
  - 매장 경영자: 공급 상품 찾기 · 상품 화장품 정보 · 매장용 설명 요약 · POP 문구 만들기 · 주문 현황.
  - 공급자: 받은 주문 · 처리 상태, 내 상품 공급 승인 상태, 매장 자료 상태.
  - 운영자: 가입 · 공급 승인 대기, 주문 현황(읽기 전용).
  - 효능 · 성분 · 인증은 근거 없이 만들지 않는다(`service-query.extension.ts` 의 화장품 설명과 같다).
- [ ] 화장품 앱 제출 자료: 이름 · 설명 · 도구 목록 · 아이콘 · 리디렉트 주소 · 개인정보 안내 링크.
- [ ] 화장품 문구: 안내 · 복구 링크는 `cosmecare.co.kr`, 약국 말투는 빼기.

## 할 일 (이 저장소)

- [x] 결정 1 · 2 · 3
- [x] 대표 진입 `/chatgpt/connect` — ChatGPT 연결 동의 화면(로그인 필요 · 앱 이름 · 내 화장품 역할 · 이미 연결한 수 · 허용/거부)
- [x] 내 계정 — ChatGPT 연결 목록 · 끊기
- [x] 이용 안내 — 「ChatGPT 로 쓰기」(역할별 할 수 있는 일 · 연결 방법 · 연결 주소)
- [x] 기획 §7-5 고치기(업종별 플러그인)
- [ ] 검증(배포 주소): o4o-약국 API 반영 뒤 ChatGPT 에서 연결 → 동의 → 도구 호출

## 검증 방법 · 결과

- `pnpm run verify` — 동의(허용 · 거부 · 기존 연결 바꾸기 · 로그인으로 보내기 · 서버 없음 404 → 준비 중) · 연결 목록 · 끊기 · 이용 안내 테스트.
- 돌아갈 주소(redirectUrl)는 https 만 따른다. `/chatgpt/` 는 검색 제외.
- 배포 주소 검증은 o4o-약국 API 반영 뒤.

## PR · 배포
