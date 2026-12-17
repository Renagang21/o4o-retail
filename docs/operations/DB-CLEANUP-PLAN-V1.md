# DB 정리 계획 V1 (2026-12-09)

> 작성: 개발 세션 · 실행: **병합·배포 세션**(대표자 승인 뒤) · 관련: WO-O4O-RETAIL-FINAL-IMPROVEMENT-V1, DEPLOY-O4O-RETAIL-V1 5-2·6장
>
> 이 문서는 **무엇을 지우고 무엇을 남길지**와 실행 순서를 정한다. 개발 세션은 운영 DB 를 직접 건드리지 않는다.
> 백업 정책은 이 문서가 아니라 DEPLOY 문서 6장에 따로 둔다.

## 1. 원칙

1. 지우기 전에 **수동 백업**을 만든다. 배포 때는 `deploy.yml` 의 마이그레이션 직전 백업이 만든다. 따로 실행할 때는 `gcloud sql backups create`로 만든다.
2. 기본은 **미리 보기**다. 실제 삭제는 확인 값(`--confirm <사업체 수>`)이 맞을 때만 한 트랜잭션으로 한다.
3. 법정 보존 자료와 동의 증빙은 지우지 않는다. 대상은 결제·환불 기록, 약관 동의 기록, 탈퇴 회원 보존 정보다.
4. 계정은 지우지 않고 **탈퇴 처리(익명화)** 한다. 관리자 화면 → 회원 관리 → 탈퇴 처리를 쓴다. 동의 증빙과 감사 기록은 남는다.
5. 파일(GCS)을 먼저 정리한다. 관리자 화면에서 사업체를 **해지**하면 7일 뒤 정기 작업이 사진·이미지 파일을 지운다(`files_purged_at`). 그 뒤에 DB 행을 지운다.

## 2. 남기는 것 / 지우는 것

| 구분 | 대상 | 처리 |
| --- | --- | --- |
| 남김 | 운영자 계정(`platform_admins`), 로그인 연결(`auth_account`) | 그대로 둔다 |
| 남김 | 외부 AI 클라이언트 등록(`oauth_client`) | **지우지 않는다**(ChatGPT 플러그인 V2). 지우면 ChatGPT·Claude 에 저장된 연결이 `invalid_client` 로 끊기고 OpenAI 매일 재검사가 실패한다. 사람별 연결은 동의·토큰(`oauth_consent`·`oauth_access_token`·`oauth_refresh_token`)을 해제해 끊는다. 코드에 `oauth_client` 삭제가 없는지 시험(`mcp-v2.test.ts`)이 확인한다 |
| 남김 | ChatGPT 심사 환경(`[심사용]` 사업체·심사 계정, 시험·심사용 지정 `organizations.sandbox`) | 게시 뒤에도 매일 재검사가 있어 남긴다. 시험·심사용 지정으로 실제 회원 자료와 섞이지 않는다. 지울 때는 `review-seed --cleanup`(미리보기) → 대표자 승인 → `--apply` → `--check` |
| 남김 | 약관 판·공지·동의 기록(`policy_documents`·`policy_notices`·`policy_acceptances`) | 동의 증빙이라 그대로 둔다 |
| 남김 | 사업자 정보(`legal_profile`), 운영 설정(`ai_settings`·`subscription_prices`) | 그대로 둔다 |
| 남김 | 검수 완료 공통 상품(`products` verified)·상품 안내(`product_guides`) | 지울 사업체가 제출한 상품은 `--move-products-to` 사업체로 옮긴다 |
| 남김 | 결제·환불(`payments`·`payment_refunds`) | 거래 기록 법정 보존. 이런 기록이 있는 사업체는 스크립트가 막는다. 대표자 확인 전에는 지우지 않는다 |
| 남김 | 감사 기록(`audit_logs`). 탈퇴 회원 보존 표 `withdrawn_accounts` 는 2026-12-12 없앰 | 보존기간 정리 작업이 기간이 지나면 지운다. 사업체를 지우면 사업체 칸만 비워진다 |
| 남김 | 정기 작업 기록(`job_runs`), 요청 제한(`request_limits`) | 운영 기록이다. 요청 제한은 자동으로 만료된다 |
| 지움 | 시험 사업체(`organizations`)와 그 사업체에 딸린 업무 자료 | 외래키 CASCADE 로 함께 지운다: 구성원·초대·상품 등록·공급 상품·거래명세서·콘텐츠·채널·PC·협업체·상품 런칭·모집·캠페인·커뮤니티 글·알림 등 |
| 지움 | 시험 사업체가 낀 발주(`orders`) | 매장·공급자·협업체 중 하나라도 지울 사업체면 지운다(발주 줄은 CASCADE) |
| 지움 | 시험 사업체가 제출한 검수 전 상품 | 지운다 |
| 탈퇴 처리 | 시험 계정 | 관리자 화면 회원 관리에서 탈퇴 처리한다(익명화, 동의 증빙 보존) |

## 3. 실행 순서 (병합·배포 세션)

1. 대표자와 **시험 사업체 목록**(ID)을 확정한다. 관리자 화면의 사업체 목록에서 고른다. 이름만으로 고르지 않는다.
2. 관리자 화면에서 각 사업체를 **해지**한다. 7일 뒤 파일 정리 작업이 끝났는지 `files_purged_at` 로 확인한다.
3. 미리 보기를 실행한다.
   ```bash
   DATABASE_URL=… node dist/scripts/cleanup-test-data.js --org <id> --org <id> --move-products-to <남길 사업체 id>
   ```
   출력에서 막힘(`blocks`)과 지울 행 수(`rows`)·사업체 칸만 비울 행 수(`detached`)를 대표자와 확인한다. 막힘의 종류:
   - `NOT_CLOSED`: 아직 해지하지 않은 사업체
   - `FILES_NOT_PURGED`: 파일 정리가 아직 끝나지 않은 사업체
   - `PAYMENTS_RETAINED`: 결제·환불 기록이 있는 사업체
   - `SHARED_PRODUCTS`: 검수 완료 공통 상품을 옮길 곳을 정하지 않음
   - `NOT_FOUND`: 없는 사업체
4. 수동 백업을 만든다.
   ```bash
   gcloud sql backups create --instance o4o-retail-db --description "cleanup <날짜>"
   ```
5. 실제 삭제를 실행한다.
   ```bash
   … --apply --confirm <사업체 수>
   ```
   실패하면 트랜잭션 전체가 되돌아간다.
6. 시험 계정을 관리자 화면에서 탈퇴 처리한다.
7. CHECK 문서 4-2 에 실행 날짜·사업체 수·백업 이름을 적는다. 사업체 이름과 개인정보는 적지 않는다.

## 4. 제거한 기능의 남은 표·칸 (마이그레이션 0029 — 작성 완료, WO-O4O-RETAIL-CHATGPT-SUBMISSION-READINESS-V1 PR)

이번 배포의 0028 은 **추가만** 한다(DEPLOY 5-2: 마이그레이션은 서비스 배포 전에 돌므로 이전 판 코드와 함께 동작해야 한다).
제거한 기능의 표·칸은 이번 판 코드에서 쓰지 않는다. 0028 배포가 끝난 뒤 다음 PR 에서 `0029_remove_dropped_features.sql` 로 지웠다(schema 의 `@deprecated` 정의도 함께 삭제). 수량 0 줄 건수는 마이그레이션 로그의 NOTICE `0029: order_items 수량 0 줄 N 건 삭제` 로 남는다.

| 대상 | 제거한 기능 | 0029 에서 할 일 |
| --- | --- | --- |
| `qr_scan_daily` 표 | QR 스캔 통계 | `DROP TABLE` |
| `cooperative_notice_acks` 표, `cooperative_notices.requires_ack` | 협업체 공지 확인 추적 | `DROP TABLE`, `DROP COLUMN` |
| `order_items.requested_quantity`, `orders.adjust_note` | 일부 수량 접수 | 아래 순서로 정리 |

`order_items` 정리 순서는 다음과 같다. 0029 에서 한 트랜잭션으로 한다.

1. 옛 기능이 남긴 "품절로 뺀 줄"(`quantity = 0`)의 건수를 세어 PR 에 남긴다. 금액 합계는 그 줄을 빼고 계산해 왔으므로 지워도 바뀌지 않는다.
2. `DELETE FROM order_items WHERE quantity <= 0;`
3. 검사 조건을 `quantity > 0` 으로 좁힌다.
4. `requested_quantity` 와 `adjust_note` 칸을 지운다.

## 5. 백업과의 관계

- 백업 정책(자동 일일 백업 7개·PITR 7일·배포 전 수동 백업·복원 연습)은 DEPLOY 문서 6장에 있다.
- 이 문서의 정리 작업은 실행 직전 수동 백업이 있을 때만 한다. 수동 백업은 자동으로 지워지지 않는다. 한 달에 한 번, 최근 5개만 남기고 지운다(DEPLOY 6장).
