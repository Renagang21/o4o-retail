# CHATGPT-REVIEW-DEMO-USER-FLOW-V1 — 심사 시연용 사용자 화면·이용 흐름 (개발 2)

- 작성: 2026-12-12, 개발 2. WO-O4O-RETAIL-ONBOARDING-FOLLOWUP-AND-VALIDATION-V1 7장.
- 범위: **O4O 웹 화면 쪽** 시연 순서와 캡처 목록. 실제 심사 제출 시나리오·도구 사례·Review details 는 개발 1([CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2](CHATGPT-PLUGIN-CONNECTION-AND-REVIEW-V2.md), [CHATGPT-SUBMISSION-TOOLS](../reference/CHATGPT-SUBMISSION-TOOLS.md))가 정하고, 이 문서는 그 앞뒤의 웹 화면만 맞춘다.
- 원칙: **아직 실행하지 않은 ChatGPT 업무를 성공한 것으로 보이지 않는다.** 아래 '확인'은 자동 시험(가상 자료)으로 본 것이고, 실제 ChatGPT 대화 결과는 심사 환경에서 개발 1·대표자가 확인한다(CHECK 4-2).
- ChatGPT 와 PC 연결은 이용 조건이 아니다. 화면은 둘 다 '선택'으로 보인다.

## 1. 시연 순서 (웹 화면)

| # | 장면 | 주소(운영) | 보여 줄 것 | 자동 확인 |
| --- | --- | --- | --- | --- |
| 1 | 공개 AI 안내 | `/ai` | 앱 공개 전·후 표시(`CHATGPT_APP_URL`), ‘허용하면 내 역할 업무 전체가 연결되고 거부하면 아무것도 연결되지 않음’, PC 업무는 ChatGPT 에 없음, 회원가입 → `/my/ai` 로 돌아옴 | e2e `onboarding.spec.ts`(공개 전), `consent.spec.ts`(연결 중 가입 → 동의) |
| 2 | 가입·처음 시작하기 | `/signup?next=/my/ai` → `/my/start` | 개인 안내(사업 참여·AI 연결), 사업체가 없으면 ChatGPT 로 할 업무가 없다는 안내, ‘나중에·해당 없음’ | e2e(다른 기기 유지 포함) |
| 3 | 동의 화면 | `/consent` (ChatGPT 연결 중) | 연결 계정·요청한 AI 서비스(chatgpt.com)·허용/거부·다른 계정 | e2e `consent.spec.ts`(개발 1) |
| 4 | 연결 확인 | `/my/ai` | 연결된 AI 목록, ‘연결 상태(지금)’와 ‘마지막 이용 기록’(연결 직후 ‘연결됨’ + ‘이용 미확인’ → ChatGPT 요청 뒤 ‘최근 정상 이용’, 기록은 최대 1분 늦을 수 있음), 해제 | e2e(연결 → 미확인 → 해제), 요청 뒤 표시는 **운영 확인** |
| 5 | 매장 경영자 업무 | `store.` 사업체 홈 | 처음 해 둘 일(실제 자료로 판단), ‘처음 해 볼 업무’의 ChatGPT 에게 할 말과 웹 마무리, 발주 보내기는 웹 | e2e·API 시험 |
| 6 | 공급자 업무 | `supplier.` 사업체 홈 | 상품 검사·공급 상품·받은 발주 조회 안내, 접수·출고는 웹 | API 시험 |
| 7 | 협업체 업무 | `coop.` 사업체 홈 | 참여 매장·공급 제안·발주 집계 조회 안내, 승인·공지 보내기는 웹, 화면 아래 ChatGPT 안내 | API 시험·캡처 |
| 8 | 오류 안내 | `/my/ai` ‘연결이 안 될 때’ | 해제·권한·구독·요청 한도·PC 업무 요청·취급할 수 없는 상품·사업체 없음 | 화면 문구 |
| 9 | 휴대폰 | 위 2·4·5 를 390px | 카드 보기·가로 넘침 없음 | e2e 화면 폭, 캡처 |

## 2. 캡처 목록 (PC 1280 · 휴대폰 390)

가상 계정(시험 서버)으로 찍는다. 운영 심사 환경에서는 승인된 심사용 사업체([심사용])로만 다시 찍는다.

`anon-ai`, `member-start`, `member-ai`, `owner-start`, `owner-home`, `owner-pc`, `staff-home`, `staff-start`, `supplier-home`, `coop-home`, `admin-system`(사용자 연결 현황, 숫자만) — 각 `-pc`·`-mobile`.

## 3. 심사 전 개발 1 과 맞출 것

| 항목 | 웹 화면(개발 2) | 개발 1 |
| --- | --- | --- |
| ChatGPT 도구 목록 | 첫 업무·업무별 안내는 R1·R2 의 ChatGPT 도구(55개, PC 없음)로 할 수 있는 말만 | R1(#68)·R2(#70) 병합됨 |
| 취급할 수 없는 상품 안내 | ‘연결이 안 될 때’에 문구·코드(PRODUCT_EXCLUDED·AI_PRODUCT_RESTRICTED) | R1-12 병합됨 |
| 이용 상태 | #71 계약으로 연결(6가지 상태) | #71 병합됨, 실제 호출 기록은 운영 확인 |
| 시연 계정 | 심사용 사업체의 처음 해 둘 일이 너무 길지 않게(목적 선택) | `review-seed` |
