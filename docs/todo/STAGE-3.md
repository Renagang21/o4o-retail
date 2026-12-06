# STAGE-3 — 운영 권한 · 결정 반영

- 시작: 2026-12-05 · 상태: 결정 완료 · 개발
- 목표: 화장품 운영자(`kcos-store:admin` · `kcos-store:operator`)가 할 일과 Neture 중앙 운영이 계속 할 일을 정하고, 정한 대로 공급자 · 운영자 시나리오가 배포 주소에서 통과한다.

## 기준 — 서비스 운영자 범위 (o4o-약국 `main`, 2026-12-05)

- 화장품 운영 API 는 `requireKcosStoreScope`(`middleware/kcos-store-scope.middleware.ts`) 뒤에 둔다 — `kcos-store:admin|operator` 만, 다른 서비스 역할은 막힌다.
- 지금 화장품 운영자가 하는 일: 매장 가입 심사 · 공급 상품 **서비스 승인**(`offer_service_approvals`, 서버가 serviceKey 고정) · 주문 현황.
- 원칙: **서비스별 데이터는 화장품 운영자, 여러 서비스가 함께 쓰는 데이터(공급자 · 표준 제품 · 공용 설명)는 중앙.**

## 항목별 조사 · 추천

| #   | 항목                                 | 지금 누가                                                                             | 데이터 범위                                           | 추천                                                 |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------- |
| 1   | 공급자 등록 · 승인                   | Neture 중앙(회원 가입 승인 시 공급자 ACTIVE, 또는 `supplier:operator` 가 공급자 승인) | 전 서비스 공통(`neture_suppliers` 에 serviceKey 없음) | **중앙 유지**                                        |
| 2   | 화장품 상품 정보 제안 검토           | `platform:super_admin` 만                                                             | 표준 제품 1:1(지금 쓰는 곳은 화장품뿐)                | **결정 필요**                                        |
| 3   | 매장용 설명 검수                     | `platform:super_admin` 만                                                             | 표준 제품 공용 — 승인하면 약국 매장에도 보임          | **중앙 유지**                                        |
| 4   | 직접 등록 상품 승인                  | Neture 공급자 운영(`supplier:operator`)                                               | 상품 전체 승인(다른 서비스 공급 신청의 전제)          | **중앙 유지** — 화장품은 이미 서비스 승인으로 거른다 |
| 5   | 운영자 초대(서비스 Admin → Operator) | 서비스 Admin(범위 표에 있을 때)                                                       | 서비스별                                              | **화장품에 넘김** — o4o-약국 한 줄                   |
| 6   | 직접 등록 상품을 표준 제품에 연결    | 연결 API 없음(표준 제품 병합만 `platform:super_admin`)                                | 표준 제품 공용                                        | **중앙 유지** — 필요하면 중앙 정비 요청              |

### 1. 공급자 등록

- 새 가입(이메일 · Google · 카카오)은 모두 Neture 회원 가입 승인 대기로 시작한다 — cosmecare 가입도 같다(추정: 같은 인증 경로).
- 가입 유형이 공급자면 중앙 회원 승인 때 공급자 조직 · `ACTIVE` 가 함께 생긴다. 이미 회원인 계정은 `POST /api/v1/neture/supplier/register` → `supplier:operator` 승인.
- 화장품 운영자에게 넘기면 화장품 운영자가 약국 쪽 공급자까지 활성화하게 된다 → 중앙 유지. 화장품에서 팔 수 있는지는 공급 상품 서비스 승인이 이미 거른다.
- 할 일(o4o-화장품): 공급자 화면 안내 문구 — 「O4O 회원 가입 승인 → 공급자 승인 → 상품 등록 → 화장품 공급 신청」 순서와 각 단계 대기 상태를 분명히.

### 2. 화장품 상품 정보 제안 검토 (결정 필요)

- 지금: 공급자 제안(`/api/v1/kcos-store/supplier/cosmetic-extensions/...`) → 검토는 `/api/v1/admin/o4o-product-db/cosmetic-extension-proposals`(플랫폼 관리자만).
- 넘기려면(o4o-약국, 약 40줄 + 권한 계약 시험 수정): 같은 검토 화면을 `/api/v1/kcos-store/operator/...` 에 `requireKcosStoreScope` 로 한 번 더 열고, **화장품 서비스 승인이 있는 상품의 제안만** 보이게 한다.
- 위험: 표준 제품 데이터 쓰기 권한을 서비스 운영자에게 처음 여는 것. 「화장품 상품 정보 표는 화장품 전용」 원칙을 함께 정해야 한다.

### 3 · 6. 매장용 설명 · 표준 제품 연결

- 둘 다 표준 제품 공용 데이터 — 화장품 운영자가 바꾸면 다른 서비스 매장에도 보인다. 서비스별 설명 종류를 따로 만들기 전에는 중앙 유지.

### 4. 직접 등록 상품 승인

- 상품 승인(`APPROVED`)은 전 서비스 공통이고, 화장품 서비스 승인은 그 뒤에만 된다(`PRODUCT_NOT_APPROVED`).
- 화장품 운영자는 이미 서비스 승인으로 거르므로 중앙 상품 승인을 넘길 이유가 약하다. 대기 시간이 문제면 중앙 처리 속도를 먼저 본다.

### 5. 운영자 초대 (진행)

- o4o-약국 `services/admin/service-operator-management.service.ts` `OPERATOR_DELEGATION_SCOPES` 에 `kcos-store` 가 없어 지금은 `OPERATOR_SCOPE_NOT_FOUND`. 역할(`kcos-store:admin|operator`)은 이미 있다.
- o4o-약국: 범위 표에 `"kcos-store": "kcos-store"` + 시험.
- o4o-화장품 운영자 화면(Admin 만): 운영자 목록 · 초대(활성 kcos-store 회원 검색) · 해제 · 대기 초대 다시 보내기 · 취소.
  - `GET /api/v1/service-operator-management/kcos-store?q=` · `POST|DELETE .../kcos-store/operators/:userId`
  - `GET /api/v1/service-operator-invitations/scopes/service/kcos-store` · `/manage/:id/resend|cancel`
- 초대받은 사람은 `neture.co.kr/operator-invite` 에서 수락.

## 할 일

- [x] 2번 결정 — 화장품 운영자에게 넘김
- [x] o4o-약국: 운영자 초대 범위에 kcos-store · 화장품 운영자 제안 검토 경로(화장품 공급 승인 상품만) — o4o-약국 draft PR, PC 통합 대기
- [x] o4o-화장품: 운영자 관리 화면(Admin) · 상품 정보 제안 검토 화면 · 공급자 등록 단계 안내
- [ ] 검증(배포 주소): 화장품 Admin 이 운영자 초대 → 수락 → 운영자 화면 접근, 공급자 시나리오 안내대로 진행

## 결정 (2026-12-06 확정)

- 2(화장품 상품 정보 제안 검토) 화장품 운영자에게 넘김 — 사용자 결정
- 1 · 3 · 4 · 6 중앙(Neture) 유지, 5(운영자 초대) 화장품 Admin 에게 넘김 — 추천안대로 확정
