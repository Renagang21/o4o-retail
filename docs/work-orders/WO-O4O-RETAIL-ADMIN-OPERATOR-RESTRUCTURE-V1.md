# WO-O4O-RETAIL-ADMIN-OPERATOR-RESTRUCTURE-V1 — 관리자·운영자 전면 정비 개발

- 근거: [IR-O4O-RETAIL-ADMIN-OPERATOR-FULL-RESTRUCTURE-V1](../investigations/IR-O4O-RETAIL-ADMIN-OPERATOR-FULL-RESTRUCTURE-V1.md)
- 상태: **대표자 검토 대기 — 검토·결정(D1~D8) 전에는 시작하지 않는다.**

| 단계 | 범위 | 완료 기준 | PR |
| --- | --- | --- | --- |
| A1 권한 기반 | `platform_admins` 넓히기(역할·담당 업무·부여자·해제), `platform_invitations`, 관리자 업무 등록부(`packages/shared`), `requireAdminWork(key)` 로 관리자 경로 75개 전환, 초대·수락·담당 변경·해제 API(감사·알림), 마지막 관리자 보호, 관리자 로그인 강화, 대량 조회 감사, 세션 캐시 분리, 로그인 요청 제한 | 운영자가 Admin 업무 API 에 403, 담당 밖 묶음 403, key 없는 관리자 경로는 시험 실패, review-seed 임시 운영자 동작 확인 | 1 (A1+A2) |
| A2 두 업무환경 | `/admin`·`/operations` 주소, 등록부에서 메뉴 생성, 관리자 홈·운영자 홈, 해시 링크 전환, 업무 화면 단위 불러오기, 관리자·운영자 지정 화면, 시험·심사용 표시·지정 | e2e 화면 폭 점검·PC/휴대폰 캡처 | 1 |
| A3 업무 화면 표준화 | `DetailDrawer`·승인/반려/보완 요청·일괄 처리, 사업체 상세 서랍, 손 표 → `DataTable`, 확인 창 통일, 서버 쪽 쪽 나누기 | 디자인 점검·시험 | 2 (A3+A4) |
| A4 관리 기능 보강 | 감사 기록 조회, 시스템 상태 한 화면, 최종 삭제(Admin), 막힌 QR 목록, 지원사업 기간 수정, 빠진 할 일 5종 | 시험 | 2 |
| A5 재점검 | 관리자 경로·권한 전수, 화면 폭·접근성, 문서 | 점검 보고 | 3 |
| A6 약국 인계 | 역도입 후보 정리·전달(약국 저장소 변경 없음) | 인계 문서 | 3 |

주의: A1 은 관리자 API 가드를 바꾸므로 ChatGPT 심사 환경 생성 시점과 겹치지 않게 병합·배포 세션과 맞춘다.
