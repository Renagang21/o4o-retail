# PHARMACY-HANDOVER-ADMIN-OPERATOR-V1 — 관리자·운영자 체계 약국 역도입 후보 인계 (A6)

- 작성: 2026-12-12, Retail 개발 세션. 근거: [IR-O4O-RETAIL-ADMIN-OPERATOR-FULL-RESTRUCTURE-V1](../investigations/IR-O4O-RETAIL-ADMIN-OPERATOR-FULL-RESTRUCTURE-V1.md) 1장(약국 조사)·10장(역도입 후보), [WO](../work-orders/WO-O4O-RETAIL-ADMIN-OPERATOR-RESTRUCTURE-V1.md) A1~A5 결과(CHECK 1-12).
- **임시 문서.** 약국 O4O 역도입 개발을 위한 인계 문서다. 약국에서 해당 개발·검증이 끝나면 Retail 저장소에서 지우고 링크를 정리한다. 그전까지는 인계에 필요하므로 유지한다.
- 받는 곳: 약국 O4O(`o4o-platform`) 개발 세션
- 원칙
  - **Retail 개발 세션은 약국 저장소를 읽기만 했고 고치지 않았다.** 이 문서는 제안이며, 진행 여부와 순서는 약국 세션과 대표자가 정한다.
  - 약국과 Retail 은 저장소·DB·인증·운영을 나눈다. Retail 코드·패키지를 실행 중에 의존하지 말고 같은 생각을 약국 코드 안에 독립적으로 만든다.
  - 이 문서는 공개 저장소에 있으므로 **약국의 내부 코드 위치·보안 취약점·개인정보를 적지 않는다.** 약국의 보안 관련 발견은 대표자에게 따로 보고했다. 아래 '약국 현재'는 IR 1-6 의 일반 서술 수준이다.
  - 각 항목은 약국 세션이 현재 코드로 다시 확인한 뒤 진행한다. 표 구조·핵심 계약을 바꾸는 항목은 약국 쪽 승인 절차를 따른다.

## 1. Retail 이 한 것(요약)

| 단계 | 결과 | 시험 |
| --- | --- | --- |
| A1 권한 기반 | 전체 관리자·업무 운영자 2단계, 담당 업무 묶음 6개(기본 미선택), 업무 키 등록부 하나를 서버 가드·세션·메뉴가 함께 씀, 이메일 초대(7일)·수락, 마지막 전체 관리자 보호, 지정·해제 알림·감사 기록, 관리자 세션 연장 쿠키 누락(재로그인 원인) 수정 | `admin-staff.test.ts`, `spaces.test.ts`, `reference.test.ts`(모든 관리자 API 에 업무 키) |
| A2 두 업무환경 | `/admin`(전체 관리자)·`/operations`(업무 운영) 주소, 화면 등록부 하나가 메뉴·주소·알림 링크·할 일 링크를 만듦, 담당 업무만 메뉴·건수·알림 | e2e `design.spec.ts`(등록부 모든 화면 폭·입력칸 이름) |
| A3 업무 화면 표준화 | 처리 업무 상태(대기·확인 중·보류·보완 요청 중 → 완료), 대상별 처리 이력, 보완 요청과 신청자 답변, 반려·거절·즉시 해지 사유 필수, 상세 서랍, 일괄 처리 결과, 쪽 나누기 | `admin-tasks.test.ts` |
| A4 관리 기능 | 감사 기록 조회, 시스템 상태, 최종 삭제 3구분(미리 보기·사유·확인 글·건수 대조, OAuth 연결 설정은 남김), 막아 둔 QR 목록, 지원사업 기간 고치기, 할 일 요약 보강 | `admin-system.test.ts`, `billing.test.ts` |
| A5 재점검 | 담당 업무 하나만 맡은 운영자로 볼 수 있는 모든 화면을 열어 권한 오류(403)가 없는지 자동 점검, 문의함 쪽 나누기 | e2e `operator.spec.ts`, `support.test.ts` |

## 2. 인계 항목

| # | 항목 | 약국 현재(IR 1-6) | 제안 | 규모 | Retail 참고 |
| --- | --- | --- | --- | --- | --- |
| HA1 | 관리자 업무 등록부 하나 | 메뉴 정본이 둘, 묶음 이름·탭 규칙이 여러 파일에 손으로 겹쳐 있음 | 업무 키 → (수준: 누구나/담당/전체 관리자, 묶음) 표 하나. 서버 가드·세션 응답·메뉴가 같은 판정 함수(`canDoAdminWork`)를 씀 | 중 | `packages/shared/src/admin-work.ts`(`adminWorks`·`canDoAdminWork`), `apps/api/src/http/context.ts`(`requireAdminWork`) |
| HA2 | 경로마다 업무 키를 적고 시험으로 빠짐을 막기 | 위임 판정이 API 경로 패턴 → 메뉴 key 대응표에 기대고 순서에 의존 | 각 관리자 API 처리 코드 안에서 업무 키로 판정. 코드에서 만든 API 목록에 업무 키가 없는 관리자 경로가 있으면 시험 실패 | 중 | `apps/api/src/scripts/gen-reference.ts`, `apps/api/test/reference.test.ts` |
| HA3 | 화면 등록부 하나로 메뉴·주소·알림 링크 | 메뉴 밖 고아 화면, 같은 업무가 여러 화면 층에 있음 | 화면 id·주소·묶음·업무 키 표 하나. 메뉴·주소 판정·알림 메일 링크·할 일 건수 링크가 이 표만 씀. 표의 모든 화면을 e2e 가 열어 폭·입력칸 이름 점검 | 중 | `adminScreens`(같은 파일), `apps/web/src/pages/adminNav.ts`, `apps/web/e2e/design.spec.ts` |
| HA4 | 담당 업무별 화면 권한 자동 점검 | 업무 운영자 기준 역할 재사용으로 가드를 통과하는 역할이 늘어남 | 묶음마다 운영자 한 명을 시험 서버에 만들고, 볼 수 있는 화면을 모두 열어 403·오류 안내가 없는지, 맡지 않은 화면은 안내만 보이는지 확인 | 작음 | `apps/web/e2e/operator.spec.ts`, `apps/web/e2e/server.ts` |
| HA5 | 지정·회수 절차와 마지막 관리자 보호 | 최상위 관리자 부여·회수 절차가 화면으로 정리돼 있지 않음 | 이메일 초대(역할·담당 업무, 7일, 수락 때 그 계정 확인), 자기 변경·자기 해제 금지, 마지막 전체 관리자 강등·해제 금지(원장 잠금), 전체 관리자 변경은 다른 전체 관리자에게 메일, 감사 기록 | 중 | `apps/api/src/modules/staff.ts`, `apps/web/src/pages/AdminStaff.tsx`, `apps/api/test/admin-staff.test.ts` |
| HA6 | 처리 업무 상태·처리 이력·보완 요청 | 업무별로 상태·이력 화면이 다름 | 업무 종류 등록부(`adminTaskKinds`) + 표시 표 하나(업무 종류+대상 하나에 한 행). 실제 처리 때 표시를 지워 '완료'를 따로 저장하지 않음. 이력은 감사 기록에서 대상별로 | 중(표 1개 추가) | `apps/api/src/modules/admin-tasks.ts`, `apps/api/src/admin-tasks.ts`, `apps/web/src/parts/AdminTask.tsx` |
| HA7 | 최종 삭제를 전체 관리자 한 구역으로 | 최종 삭제 책임이 정책 문서와 메뉴 배치에서 한곳에 모이지 않음 | 시험·심사용 / 해지 사업체 / 보존기간 만료 세 가지를 한 화면에서 미리 보기 → 사유 → 확인 글 → 건수 대조 뒤 실행. 남기는 것(결제 기록·동의 증빙·계정·외부 앱 연결 설정) 목록을 화면에 함께 보임 | 중 | `apps/api/src/modules/purge.ts`, `apps/api/src/purge.ts`, `apps/web/src/pages/AdminSystem.tsx` |
| HA8 | 감사 기록 통합 조회·시스템 상태·정기 작업 화면 | 실행 기록·감사 조회 화면 없음, 예약 작업 경로 둘 | 감사 기록을 동작·대상·사람·기간으로 찾기(색인 3개), 시스템 상태(DB·마이그레이션·설정 켜짐, 비밀값 없음), 정기 작업 마지막 성공·실패 | 작음~중 | `GET /api/admin/audit`·`/api/admin/system`·`/api/admin/jobs`, `apps/api/src/jobs.ts` |
| HA9 | 관리자 홈 = 지금 처리할 일 | 관리자 홈이 메뉴 카드뿐 | 담당 업무의 대기 건수(누르면 처리 화면), 알림(담당 업무만, 메일·카카오톡 같은 기준), 내가 처리한 일 | 작음 | `adminOverview`(`apps/api/src/modules/support.ts`), `apps/api/src/modules/ops-alerts.ts` |
| HA10 | 관리자 세션 연장 확인 | (약국 세션이 확인) | 관리자 세션 확인 경로가 인증 라이브러리의 세션 연장 응답(Set-Cookie)을 버리지 않는지, 일시 오류에 로그인 화면으로 보내지 않는지 | 작음 | `apps/api/src/http/context.ts`(관리자 세션 확인의 `returnHeaders`), `spaces.test.ts` '로그인 13시간 뒤에도 그대로 쓴다' |

권장 순서: HA1 → HA2 → HA3 → HA4 → HA5 → HA9 → HA8 → HA6 → HA7 → HA10(확인만이라 언제든).

## 3. 들이지 않을 것

- Retail 의 묶음 6개 이름·화면 구성 그대로. 약국은 서비스·사업 축이 더 많으므로 묶음은 약국 업무에 맞게 정한다.
- 약국의 서비스별 관리자 층을 Retail 처럼 없애는 것. Retail 은 협업체 운영을 사업체 역할이 맡아 그 층이 없을 뿐이다.
- 경로 패턴 → 메뉴 key 대응표의 새 버전. HA2 처럼 처리 코드 안에서 키를 적는 편이 단순하다.

## 4. 약국 세션이 확인할 것

- HA1 을 시작하기 전: 지금 운영 중인 업무 운영자 계정이 어떤 역할로 가드를 통과하는지(운영 DB). 바뀌면 막히는 사람이 생기는지 대표자와 정한다.
- HA6 의 표 추가는 약국 쪽 표 구조 승인 절차를 따른다.
- 최종 삭제(HA7)를 운영에서 처음 실행하는 일은 대표자 승인 뒤.
