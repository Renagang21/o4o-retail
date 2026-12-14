# 약국 개선 의견 — Retail 커뮤니티·강의·운영 비교에서 (P1~P8, V1)

- 작성: O4O Retail 개발 1, 2026-12-14
- 받는 쪽: O4O 약국 개발팀장 세션
- 근거: `docs/investigations/IR-RETAIL-PHARMACY-COMMUNITY-COMPARISON-V1.md`
  - 약국 기준: `o4o-platform` main `e0907052`, 읽기만 했다.
  - Retail 기준: main 의 #93 배포본.

이 문서는 **의견**입니다. 약국 코드는 고치지 않았습니다. 할지 말지, 언제 할지는 약국 개발팀장이 정합니다.
줄 번호는 위 기준 커밋의 것이라 약국 main 이 바뀌었으면 어긋날 수 있습니다.
Retail 코드를 그대로 옮기라는 뜻은 아닙니다. 약국 구조(서비스별 확장, KPA 확장 등)에 맞게 같은 결과만 내면 됩니다.

## 한눈에

| # | 의견 | 권장 우선순위 | 규모 |
|---|---|---|---|
| P1 | 포럼 ‘보완 요청’을 끝까지 잇거나 없애기 | **높음** | 중간 |
| P2 | 포럼 삭제 요청을 운영자 처리와 잇거나 없애기 | **높음** | 작음 |
| P3 | 강사 신청·수강 승인 결과 알림 + 강사 승인 감사 기록 | **높음** | 작음 |
| P4 | 포럼 알림 범위 통일(커뮤니티 외 포럼) | 중간 | 작음 |
| P5 | 화면과 연결되지 않은 강사 API 정리 | 중간 | 작음 |
| P6 | 강의 운영 목록 표준화 | 낮음 | 중간 |
| P7 | 낡은 주석·문서 정리 | 낮음 | 아주 작음 |
| P8 | 운영 권한·업무 등록부를 하나로(구조 제안) | 낮음(장기) | 큼 |

‘높음’ 세 가지는 사용자에게 바로 보이는 문제입니다. 신청자가 결과를 모르거나, 신청이 멈춘 채 남습니다.

---

## P1. 포럼 ‘보완 요청’을 끝까지 잇거나 없애기 — 우선순위 높음

**약국 현재 상태**
- 포럼 개설 신청에는 `revision`(보완 요청) 상태가 있다.
- 신청자가 고쳐 다시 내는 서비스 함수 `ForumRequestService.update` 도 있다.
- 그런데 두 경로가 모두 끊겨 있다.
  - 운영자 심사 화면에는 승인·반려만 있다.
  - 수정 함수는 어떤 경로(route)에서도 부르지 않는다.
- 그래서 ‘보완 요청’ 상태는 만들 수 없고, 만들어지더라도 신청자가 고칠 길이 없다.

**Retail 에서 개선한 점**
- 모든 심사 업무가 같은 흐름을 쓴다: 보완 요청(사유) → 신청자가 고쳐 다시 제출 → 대기로 돌아감.
- 운영자가 사유를 적으면 신청자에게 개인 알림이 간다.

**약국에도 필요한 이유**
- 반려만 있으면 작은 수정에도 신청을 처음부터 다시 받아야 한다.
- 상태만 남아 있으면 다음 작업자가 기능이 있다고 오해한다.

**적용 때 고려할 점**
- 둘 중 하나를 고른다.
  - (가) 화면에 ‘보완 요청’ 단추를 넣고, 신청자 ‘내 신청’에서 고쳐 다시 내는 경로를 연다.
  - (나) 쓰지 않는다면 `revision` 상태와 `update` 함수를 지운다.
- (가)를 고르면 다시 낸 신청이 운영 업무함 건수에 다시 잡히는지 확인한다.
- 승인 처리가 KPA 확장으로 옮겨 간 구조(`WO-PLATFORM-FORUM-APPROVAL-CORE-DECOUPLING-V1`)를 따라, 어느 계층에 둘지 먼저 정한다.

**관련 위치**

| 구분 | 위치 |
|---|---|
| 약국 | `packages/operator-core-ui/src/modules/community-forums/CommunityBoardReview.tsx:15` (`type Review = 'approve' \| 'reject'`) |
| 약국 | `apps/api-server/src/services/forum/ForumRequestService.ts:154` (`update`, 부르는 경로 없음), `:232` (`review`) |
| 약국 | `services/web-neture/src/pages/forum/ForumRequestPage.tsx` |
| Retail | `apps/api/src/modules/admin-tasks.ts`(보완 요청·사유), `/api/me/review-requests/:kind/:id/resubmit` |
| Retail | `packages/shared/src/admin-work.ts` |

---

## P2. 포럼 삭제 요청을 운영자 처리와 잇거나 없애기 — 우선순위 높음

**약국 현재 상태**
- 포럼 주인이 삭제를 요청하는 API(`POST /categories/:id/delete-request`)가 있다.
- 그 요청을 보고 처리할 운영자 화면이나 업무함 항목은 없다.
- 요청은 남지만 아무도 처리하지 않는다.

**Retail 에서 개선한 점**
- 삭제 요청 단계를 두지 않았다.
- 포럼을 닫는 일은 운영자의 ‘보관’ 하나다(`POST /api/admin/community/forums/:id/archive`).
- 사용자가 원하면 문의로 받는다.
- 단계를 줄여 멈춘 신청이 생기지 않게 했다.

**약국에도 필요한 이유**
- 처리할 사람이 없는 신청은 사용자 신뢰를 떨어뜨린다.
- 아무도 보지 않는 자료도 쌓인다.

**적용 때 고려할 점**
- 가장 단순한 방법: 요청 API 를 지우고, 운영자 화면 포럼 목록에 ‘보관’ 단추 하나를 둔다. 기존 `setCommunityBoardStatus` 흐름을 쓴다.
- 요청 단계를 남긴다면: 요청이 운영 업무함 건수에 잡혀야 하고, 승인하면 보관 흐름으로 이어져야 한다.
- 이미 쌓인 요청 데이터가 있는지 먼저 센다.

**관련 위치**

| 구분 | 위치 |
|---|---|
| 약국 | `apps/api-server/src/routes/forum/forum.routes.ts:151`, `ForumDirectoryController.requestDeleteForum` |
| Retail | `apps/api/src/modules/community.ts:595`(포럼 보관), 관리자 커뮤니티 화면 |

---

## P3. 강사 신청·수강 승인 결과 알림 + 강사 승인 감사 기록 — 우선순위 높음

**약국 현재 상태**
- 강의(LMS)는 거의 완성되어 있다.
- 결과 알림:
  - `CourseService` 는 알림을 보낸다.
  - 강사 신청 승인·반려(`InstructorController.approveApplication` 160, `rejectApplication` 211)는 신청자에게 알리지 않는다.
  - 수강 승인·반려(`approveEnrollment` 862, `rejectEnrollment` 915)도 신청자에게 알리지 않는다.
- 감사 기록: 강사 승인은 역할(권한)을 주는 처리인데 감사 기록이 없다.

**Retail 에서 개선한 점**
- 모든 승인·반려·보완 요청을 `audit` 에 남긴다.
- 개인 알림(`noticeUser`: 알림함 + 메일 발송 대기)을 같은 처리 안에서 보낸다.
- 메일이 실패해도 승인 자체는 되돌리지 않는다.

**약국에도 필요한 이유**
- 신청자는 결과를 직접 찾아봐야 한다.
- 권한을 주는 처리는 누가 언제 했는지 남아야, 나중에 잘못 준 권한을 추적할 수 있다.

**적용 때 고려할 점**
- 알림은 이미 있는 `notificationService` 를 그대로 쓴다. `CourseService` 의 사용 예를 따른다.
- 감사 기록은 `roleAssignmentService` 로 역할을 줄 때 한 줄 남긴다.
- 반려 사유가 있으면 알림 문구에 넣는다. 개인정보는 넣지 않는다.

**관련 위치**

| 구분 | 위치 |
|---|---|
| 약국 | `apps/api-server/src/modules/lms/controllers/InstructorController.ts` 160·211·862·915 |
| 약국 | `apps/api-server/src/modules/lms/controllers/EnrollmentController.ts` |
| 약국(사용 예) | `apps/api-server/src/modules/lms/services/CourseService.ts` |
| Retail | `apps/api/src/user-notice.ts:11`(`noticeUser`), `apps/api/src/audit.ts` |

---

## P4. 포럼 알림 범위 통일 — 우선순위 중간

**약국 현재 상태**
- 같은 포럼 엔진을 쓰는데, 앱 안 알림은 커뮤니티 서비스 포럼에서만 나간다.
- 사업·펀딩 포럼(`funding-forum.routes.ts` 등)은 결과 알림이 없다.

**Retail 에서 개선한 점**
- 알림을 업무 종류 기준 한 함수로 보낸다.
- 그래서 서비스가 늘어도 빠지지 않는다.

**약국에도 필요한 이유**
- 사용자는 어느 서비스 포럼인지 구분하지 않는다.
- 같은 신청인데 알림이 오기도 하고 안 오기도 한다.

**적용 때 고려할 점**
- 모든 포럼에 같은 알림을 붙이거나, 알림이 없는 포럼 화면에 ‘결과는 이 화면에서 확인’이라고 적는다. 둘 중 단순한 쪽을 고른다.

**관련 위치**

| 구분 | 위치 |
|---|---|
| 약국 | `apps/api-server/src/routes/forum/service-forum.routes.ts`, `apps/api-server/src/routes/funding-forum.routes.ts` |
| Retail | `apps/api/src/user-notice.ts` |

---

## P5. 화면과 연결되지 않은 강사 API 정리 — 우선순위 중간

**약국 현재 상태**
- 아래 API 는 있는데 이를 부르는 화면이 없다.
  - 강사 대시보드(`/instructor/dashboard/courses`)
  - 참여자 요약(`/instructor/participants/:courseId/summary`)
  - CSV 내보내기(`/instructor/participants/:courseId/export`)

**Retail 에서 개선한 점**
- 화면이 쓰지 않는 경로는 만들지 않거나 지운다(단순함 원칙).
- 남은 경로는 `scripts/check-structure.mjs` 와 화면 등록부로 점검한다.

**약국에도 필요한 이유**
- 쓰지 않는 API 도 권한 점검·보안 검토·회귀 시험 대상이다.
- CSV 내보내기는 개인정보가 나가는 경로라 특히 그렇다.

**적용 때 고려할 점**
- 강사 화면 계획이 가까우면 연결하고, 아니면 지운다.
- CSV 는 남기더라도 수식 무력화(`neutralizeCsvFormula`, 이미 있음)와 내보내기 감사 기록을 확인한다.

**관련 위치**

| 구분 | 위치 |
|---|---|
| 약국 | `apps/api-server/src/modules/lms/routes/` 277–284, `InstructorController.ts` 442·663·735 |

---

## P6. 강의 운영 목록 표준화 — 우선순위 낮음

**약국 현재 상태**
- 운영자 화면마다 표 부품과 조작(검색·쪽 이동·행 메뉴)이 다르다.

**Retail 에서 개선한 점**
- 모든 업무 목록을 `ListWorkspace` + `DataTable` 한 형태로 만든다: 제목 → 검색·거르기 → 선택 작업 → 표 → 쪽 이동.
- 점검 스크립트가 직접 짠 `<table>` 을 CI 에서 막는다.

**약국에도 필요한 이유**
- 운영자가 화면마다 조작을 새로 배워야 한다.
- 접근성(키보드·화면 낭독)도 화면마다 따로 맞춰야 한다.

**적용 때 고려할 점**
- 약국 디자인 체계의 표 부품 중 하나를 기준으로 정하고, 새 화면부터 적용한다.
- 한 번에 다 바꾸지 않는다.

**관련 위치**

| 구분 | 위치 |
|---|---|
| 약국 | `packages/operator-core-ui/src/modules/` 의 강의·포럼 운영 화면 |
| Retail | `apps/web/src/parts/ListWorkspace.tsx`·`DataTable.tsx`, `apps/web/scripts/check-design.mjs`, `docs/design/RETAIL-DESIGN-SYSTEM-V1.md` 12장 |

---

## P7. 낡은 주석·문서 정리 — 우선순위 낮음

**약국 현재 상태**
- `forum.routes.ts:7` 주석이 옮겨 간 경로(`/api/v1/kpa/forum-requests/*`)를 가리킨다.
- 그 아래 줄은 주석 처리된 import 로 남아 있다.
- 삭제 요청에 승인 단계가 있다고 적은 문서도 있다.

**Retail 에서 개선한 점**
- 코드와 문서가 다르면 CHECK 문서 정합성 점검 때 함께 고친다.

**약국에도 필요한 이유**
- 다음 작업자(사람·AI)가 없는 기능을 있다고 믿고 작업한다.

**적용 때 고려할 점**
- P1·P2 결정과 함께 고치면 한 번에 끝난다.

**관련 위치**

| 구분 | 위치 |
|---|---|
| 약국 | `apps/api-server/src/routes/forum/forum.routes.ts:7-8` |

---

## P8. 운영 권한·업무 등록부를 하나로 (구조 제안) — 우선순위 낮음(장기)

**약국 현재 상태**
- 서비스마다 운영 권한 판정·메뉴·알림 링크·업무함 필터를 따로 정한다.
- 그래서 빈칸이 생긴다. 예: 가입 신청·삭제 요청이 업무함 건수에서 빠진다.

**Retail 에서 개선한 점**
- 한 표(`packages/shared/src/admin-work.ts`)에 다음을 함께 둔다.
  - 업무 키
  - 필요한 수준(운영자/관리자)
  - 담당 묶음
  - 화면 경로
- 서버 판정·메뉴·알림 링크·업무함이 모두 이 표를 읽는다.
- 시험(`admin-staff.test.ts`)이 빈칸을 막는다.

**약국에도 필요한 이유**
- 새 심사 업무를 만들 때 한 곳만 고치면 된다.
- 위 P1·P2 같은 ‘상태는 있는데 처리 화면이 없음’을 구조적으로 막는다.

**적용 때 고려할 점**
- 약국은 서비스·확장(KPA 등)이 많아 한 번에 옮기기 어렵다.
- 새 업무부터 등록부에 넣고, 기존 업무는 고칠 때 옮긴다.
- 이름에 core 가 붙은 공용 패키지를 새로 만들기보다, 실제로 쓰는 표 하나부터 시작하기를 권한다.

**관련 위치**

| 구분 | 위치 |
|---|---|
| Retail | `packages/shared/src/admin-work.ts`, `apps/api/test/admin-staff.test.ts`, `docs/architecture/RETAIL-CORE-REGISTRY-V1.md` |

---

## 전달 방법

이 문서 경로를 약국 개발팀장 세션에 알린다. Retail 은 약국 작업 결과를 기다리지 않는다.
약국에서 P1~P3 중 하나를 적용하면 Retail CHECK 9장(통합 TODO)에 ‘약국 반영됨’으로만 적는다.
