# RETAIL-CORE-REGISTRY-V1 — Retail Core 등록부와 계층 규칙

- 작성: 2026-12-11. 근거: [IR-O4O-RETAIL-CORE-EXTENSION-ADOPTION-V1](../investigations/IR-O4O-RETAIL-CORE-EXTENSION-ADOPTION-V1.md)
- 약국 O4O 의 Core 등록부(`O4O-CORE-REGISTRY-V1`)·공용 모듈 변경 절차를 Retail 크기에 맞게 줄였다. 약국은 계층 방향을 문서로만 정했지만 Retail 은 **CI 가 막는다**(`scripts/check-structure.mjs`, CI 'Structure check').
- 기계용 목록은 `scripts/core-paths.mjs` 하나다. 이 문서 3장 표와 다르면 CI 가 실패한다.

## 1. 계층

```
packages/shared (화면·API 공통 계약: zod·종류·문구)
   ↓
apps/api 기반      db · http(context·permissions·service-gate·coop-access·errors·…) · policy · contract · notify · audit ·
                   mail · storage · billing · content(정제·틀) · design · auth · account · jobs · ai/gemini·knowledge·voice
   ↓
apps/api 업무 모듈  modules/*.ts (발주·상품·거래장·콘텐츠·협력·협업체·약관 경로 …)
   ↓
연결 통로          app.ts(경로 등록)·server.ts · mcp.ts·mcp/*(외부 AI: 연결·공통 등록·영역별 도구) · modules/ai.ts·ai/tools.ts·ai/pending.ts(내장 AI) ·
                   scripts/*(정기 작업·운영 도구) · reference.ts·mcp-reference.ts(참고 문서 생성)
```

| 규칙 | 내용 |
| --- | --- |
| 아래로만 | 기반은 업무 모듈·통로를 가져오지 않는다. 업무 모듈은 통로를 가져오지 않는다. 통로는 무엇이든 가져온다 |
| 업무 모듈끼리 | `MODULE_LINKS`(check-structure.mjs)에 적은 관계만. 순환 금지. 쓰지 않는 관계는 지운다. 새 관계는 같은 기능을 두 번 쓰지 않으려는 이유가 있을 때만 |
| 패키지 | `packages/shared` 는 앱을 가져오지 않는다. 웹은 API 소스를 가져오지 않는다(계약은 shared 로) |
| 업무 함수 한 곳 | 화면 경로·내장 AI·외부 AI 는 같은 업무 함수를 부른다(ARCH "Business core"). AI 는 조회·초안까지, 확정·결제·삭제는 사람(승인 대기) |
| 기능 켜기 | 업무 모듈 안에 `if (사업체 = 특정 회사)` 같은 예외를 두지 않는다. 차이는 사업체 종류·역할(`shared/permissions.ts`), 구독 상태(`service-gate.ts`), 협업체 기능 설정(`CoopFeatures`, 판정은 `http/coop-access.ts` 한 곳)으로 |

## 2. 등급

| 등급 | 뜻 | 절차 |
| --- | --- | --- |
| A | 일반 개발(Core 목록 밖 전부) | 보통 절차 |
| B | Core: 여러 업무가 기대는 계약 | 고치는 것은 자유. **계약**(표 구조·API 응답 모양·권한 의미·내보낸 함수 모양·상태 값)이 바뀌면 PR 설명과 CHECK 에 'Core 계약 변경'과 소비처 표를 적는다. 버그·시험·문서처럼 계약이 그대로면 보통 절차 |

- 소비처 표: 바뀐 이름·API 주소·화면 주소를 `rg` 로 찾아 가져오는 파일·시험·화면을 적고, 적어도 두 곳(화면 1·API 시험 1)을 실제로 확인한다(약국 공용 모듈 변경 절차의 간소판).
- 표 구조 변경은 넓히기 → 옮기기 → 좁히기 순서로 나눈다(옛 칸을 바로 지우지 않는다).
- CI 는 PR 에서 바뀐 Core 경로를 실행 요약에 표시한다. 막지는 않는다.

## 3. Core 영역 (B)

| 영역 | 경로 | 계약 |
| --- | --- | --- |
| identity | `apps/api/src/auth.ts`, `apps/api/src/admin-auth.ts`, `apps/api/src/http/session-cookies.ts`, `apps/api/src/account.ts` | 로그인(Better Auth)·소셜 연결·관리자 12시간 로그인·쿠키 범위·탈퇴 익명화·마지막 경영자 확인 |
| organization | `apps/api/src/http/context.ts`, `apps/api/src/http/permissions.ts`(다시 내보내기), `packages/shared/src/permissions.ts`(권한 표 원본, 웹 메뉴·단추도 씀), `apps/api/src/http/service-gate.ts`, `apps/api/src/http/coop-access.ts`(협업체 회원 자격·제공 기능 판정), `packages/shared/src/spaces.ts`(주소 공간·업무 항목 id), `packages/shared/src/admin-work.ts`(관리자 업무·화면 등록부: 전체 관리자·업무 운영자 판정, `requireAdminWork`) | 사업체 범위(`requireOrg`·`orgFromQuery`)·역할별 권한 표·구독 상태 제한·협업체 회원 자격(승인 회원 + 운영 중 + 기능 켜짐)·주소 공간·관리자 업무 권한 |
| policy | `apps/api/src/policy.ts`, `apps/api/src/contract.ts`, `packages/shared/src/legal.ts` | 약관 판 수명주기·동의 기록(추가만)·개정 통지·이용계약 해지 |
| billing | `apps/api/src/billing/` | 구독·결제·환불·결제수단 암호화 |
| record | `apps/api/src/audit.ts`, `apps/api/src/notify.ts`, `apps/api/src/mail/outbox.ts`, `apps/api/src/jobs.ts` | 감사 기록·알림(업무 처리 단위)·메일 보낼 함·정기 작업 실행 기록 |
| schema | `apps/api/src/db/schema/`, `apps/api/drizzle/` | 표 구조·마이그레이션(마이그레이션 일치는 CI 'Migration consistency') |

## 4. 약국과 다르게 한 것

- 매니페스트·수명주기·동적 로더·확장 등록부는 두지 않는다(약국도 쓰지 않아 철거함). 경로는 `app.ts` 에 손으로 등록한다.
- PR 표시는 라벨이 아니라 CI 실행 요약으로 한다(저장소 권한을 늘리지 않음). CODEOWNERS 는 두지 않는다(개발 세션 하나).
- 계층 방향을 CI 로 막는다(약국은 문서만).
