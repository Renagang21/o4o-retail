# IR-O4O-RETAIL-USER-ONBOARDING-AND-CONNECTION-V1 — 처음 사용자 환경·연결 안내

- 작성: 2026-12-12, 개발 2 세션. WO-O4O-RETAIL-USER-ONBOARDING-AND-CONNECTION-V1 의 조사·설계·개발 결과.
- 범위: 가입·사업 참여 → ChatGPT 연결 → PC 연결 → 업무 프로그램 매뉴얼 → 첫 업무까지 처음 사용자가 따라가는 화면과, 그 진행을 **실제 서버 상태**로 판정하는 기능.
- 하지 않은 것: 실제 OpenAI 심사 신청, 운영 환경 변경, OAuth 서버·MCP 도구·응답·연결 종류 판정(`aiChannelOf`)·요청 한도·PC 서버·정기 작업·로그인 화면 변경(개발 1 전담), 새 범용 PC 실행기·ChatGPT 용 PC 도구.
- 기준: ChatGPT 앱 공개 경로는 OpenAI 공지(openai.com/index/developers-can-now-submit-apps-to-chatgpt, 2026-12-12 확인) — 공개 뒤에는 앱 목록(chatgpt.com/apps) 직접 링크나 이름 검색, 개발자 모드는 시험용.

---

## 1. 기존 기능 조사

| 영역 | 있던 것 | 빈 곳 |
| --- | --- | --- |
| 공개 홈·`/ai` | 외부 AI 소개 카드 | ChatGPT 앱의 공개 전·후 구분 없음, 가입 뒤 연결 화면으로 돌아오는 길 없음 |
| My Home | 사업체 목록·알림·AI 연결 화면(`/my/ai`) | 처음 할 일 목록 없음. AI 연결 화면이 **개발자 모드 안내 중심**이라 공개 전 앱을 쓸 수 있는 것처럼 읽힘 |
| 사업체 홈 | `/api/org/onboarding` 단계 카드, 숨김은 **브라우저 localStorage** | 다른 기기에서 다시 나옴, 사용자별·서버 기록 없음. PC 단계가 **등록만 해도 완료** |
| AI 연결 상태 | `/oauth2/get-consents`(연결 앱·범위·날짜), 해제 | 실제 호출 성공·최근 이용 기록이 서버에 없음(접근 토큰은 JWT 라 저장 안 함, 감사 기록은 쓰기만) |
| PC | `/api/org/pc` 기기 목록(online·lastSeenAt·updateError), 작업 목록 | 점검 화면·재점검 안내·멈춘 작업 설명 없음 |
| 업무 프로그램 매뉴얼 | 없음 | — |
| 관리자 | 시스템 상태 | 사용자 연결 현황 없음 |

약국(`o4o-platform`, 읽기만) 비교: `external_ai_requests`·`external_ai_errors` 표로 호출 성공·오류를 기록하고 ChatGPT 안내 화면이 따로 있다. Retail 은 같은 기록이 없으므로 **호출 상태는 개발 1 에 API 로 요청**하고, 그 전에는 "확인 준비 중"으로만 보인다(정상으로 보이지 않게).

## 2. 설계

### 2-1. 처음 시작하기 (`/my/start`, My Home 요약, 사업체 홈 카드)
- 상태 6가지: 시작 전·진행 중·완료·나중에 진행·해당 없음·재점검 필요.
- **완료·재점검은 서버 상태로만** 정한다. 사용자가 누를 수 있는 것은 '나중에'·'해당 없음'·'접기(다시 안내 받기)'뿐이고, 이 표시는 시작 전·진행 중 위에만 적용된다(완료를 덮지 않음).
- 표시는 새 표 `onboarding_marks`(사용자·범위·항목)에 둔다. 범위는 `me` 또는 사업체 ID 이며, 사업체 범위는 `resolveOrgScope` 로 소속을 확인한다.
- 사용자 유형별 항목
  - 개인(일반 회원 포함): 사업 참여(활성 소속 → 완료, 신청 대기 → 진행 중), ChatGPT 연결(쓸 수 있는 연결 → 완료, 연결 앱이 막혔으면 재점검).
  - 매장 경영자·직원·공급자·협업체 운영자: 기존 `onboardingSteps`(workspace) 를 그대로 쓰고 PC·매뉴얼 항목을 더한다. 경영자·관리자는 사업체 PC 전체, 직원은 자기 PC 만 본다.
  - PC: 등록 기기 없음 → 시작 전, 통신 기록 없음 → 진행 중, 7일 넘게 통신 없음 → 재점검, 그 밖 → 완료(마지막 통신 표시). **등록만으로 완료가 되지 않는다**(workspace 의 PC 단계도 같게 고침).
- 다 끝냈거나 접은 안내는 홈에 다시 나오지 않고, `/my/start` 에서 언제든 다시 볼 수 있다.

### 2-2. 첫 업무 (사업체 종류별)
- 구현된 업무만 권한별로 보인다(매장 6·공급자 4·협업체 4). 각 업무에 'ChatGPT 에 이렇게 말하기'와 '웹에서 마무리할 것'을 나눠 적고, PC 업무는 웹 전용으로 표시한다.

### 2-3. ChatGPT 연결 안내 부품 (`ChatGptConnect`)
- 공개 화면(`/ai`)·My Home AI 연결·사업체 홈에서 같은 부품을 쓴다(variant public·full·brief).
- 공개 여부는 배포 변수 `CHATGPT_APP_URL`(chatgpt.com 주소만 허용). 비어 있으면 '심사·공개 전'으로 보이고 앱 링크를 내지 않는다. 개발자 모드 안내는 공개 전에만, 접힌 시험용 안내로 둔다.
- 계정 상태: 미연결·연결함·연결 오류·해제(다시 연결 필요)·확인 중. 실제 호출 상태는 개발 1 API 가 생기면 표시하고, 그 전에는 "이용 상태 확인 준비 중".
- 자동 설치·자동 등록은 공식 지원이 없으므로 만들지 않았다.

### 2-4. PC 연결 점검 (`/org/…/pc`)
- 기존 `/api/org/pc`·`/api/org/pc/jobs` 만 쓴다. 기기별 상태(연결됨·통신 기록 없음·꺼짐·재점검 필요), 작업 진행(대기·실행 중·멈춤 의심), 멈춘 작업은 **정기 정리·PC 신호로 최대 약 10분 뒤 정리된다**고 안내, '다시 확인' 버튼, 설치 순서·문제 해결.

### 2-5. 업무 프로그램 매뉴얼
- 새 표 `program_manuals`(사업체별, 프로그램 이름·버전·제목·본문·출처 메모, 보관 처리). 사업체당 200개·본문 3만 자.
- 선택 항목이며 건너뛸 수 있다. 화면과 서버 모두 주민번호·비밀번호 값·카드번호·개인 키 모양을 막고(400 `MANUAL_SENSITIVE`), 환자 정보·인증서를 넣지 말라고 안내한다.
- 권한: 보기·등록 `pc.use`, 고치기·지우기는 쓴 사람 또는 `pc.manage`. 감사 기록 `program_manual.*`, 자료 묶음에 `PC프로그램매뉴얼.csv` 추가.

### 2-6. 관리자 지원
- `GET /api/admin/connections`(`admin.system`): 숫자만 — AI 연결 사용자·연결 수·막힌 연결, PC 활성·통신 없음·24시간 안 통신·7일 넘음, 매뉴얼 수, 처음 시작 미소속·승인 대기. 이메일·토큰·PC 내부 자료 없음. 호출 성공률은 기록이 없어 '준비 중'.

## 3. 개발 1 에 요청한 API 계약 (구현 전, 개발 1 담당)

1. `GET /api/me/ai-connections` — 연결마다 consentId, clientName, channel(`aiChannelOf`), scopes, connectedAt, clientDisabled, tokenState, lastTokenAt, lastCallAt, lastCallOk, lastErrorCode.
2. MCP 호출 때 (사용자, 클라이언트)별 최근 호출 시각·성공 여부 기록.
3. `GET /api/admin/ai-connections/summary` — 숫자만.

웹 부품은 1번을 먼저 불러 보고, 없으면(404 등) 지금 정보로만 보인다. API 가 생기면 화면 수정 없이 상태가 채워진다.

## 4. 개발 1 범위와 충돌 확인 (바꾼 파일 기준)

| 파일 | 개발 1 영역 | 판정 |
| --- | --- | --- |
| `apps/api/src/app.ts` | 통로(공용) | 라우트 등록 2줄만. 충돌 시 양쪽 유지 |
| `apps/api/src/env.ts` | 공용 | 선택 변수 1개 추가 |
| `scripts/check-structure.mjs` `MODULE_LINKS` | 공용 | 1줄 추가 |
| `apps/api/src/db/schema/*`, `drizzle/0037_*` | 공용(Core) | 새 표 2개, 넓히기만. **번호 0037 은 병합 순서에 따라 다시 받을 수 있음** |
| `docs/reference/*` | 자동 생성 | 병합 뒤 `pnpm docs:reference` 다시 실행 |
| `apps/api/src/modules/workspace.ts` | 개발 2 쪽 공용 | PC 단계 완료 조건만 |
| `packages/shared/src/activity.ts`, `index.ts`, `apps/web/e2e/design.spec.ts`·`helpers.ts`·`spaces.spec.ts` | 공용 | 줄 추가만 |
| `mcp.ts`·`mcp/tools`·`auth.ts`·OAuth·`pc.ts`·요청 한도·정기 작업·로그인 화면·`permissions.ts` | **개발 1** | **바꾸지 않음** |

## 5. 확인하지 못한 것 (운영)

- `CHATGPT_APP_URL` 을 넣은 뒤 공개 화면·My Home 이 '공개됨'과 앱 링크로 바뀌는지(앱 공개 뒤).
- 실제 Windows PC 를 연결·끄고 켰을 때 점검 화면의 상태 변화와 멈춘 작업 정리 시각.
- 개발 1 API 가 생긴 뒤 이용 상태 표시.
- 실제 휴대폰에서 처음 시작하기·매뉴얼 등록 화면 사용감.
