# PHARMACY-HANDOVER-CORE-EXTENSION-V1 — Retail 구조 약국 도입 후보 인계 (STAGE 6)

- 작성: 2026-12-11, Retail 개발 세션. 계획: PLAN-O4O-CORE-EXTENSION-CROSS-PLATFORM-EVOLUTION-V1 STAGE 6
- **임시 문서(대표자 지시 2026-12-11).** 약국 O4O 역도입 개발을 위한 조사·인계 문서다. 약국에서 해당 개발·검증이 끝나면 Retail 저장소에서 삭제하고 링크를 정리한다(CHECK 9장 STAGE 6-후속). 그전까지는 인계에 필요하므로 유지한다.
- 받는 곳: 약국 O4O(`o4o-platform`) 개발 세션
- 근거 조사: [IR-O4O-RETAIL-TO-PHARMACY-CORE-EXTENSION-ADOPTION-V1](../investigations/IR-O4O-RETAIL-TO-PHARMACY-CORE-EXTENSION-ADOPTION-V1.md) (약국 main `6660979b`, 읽기만 함)
- 원칙
  - **Retail 개발 세션은 약국 저장소를 읽기만 했고 고치지 않았다.** 이 문서는 제안이며, 진행 여부와 순서는 약국 세션과 대표자가 정한다.
  - 약국과 Retail 은 저장소·DB·운영을 나눈다. Retail 코드나 패키지를 실행 중에 의존하지 말고, 같은 생각을 약국 코드 안에 독립적으로 만든다(공통화를 위한 공통화는 하지 않는다).
  - 각 항목은 약국 세션이 현재 코드로 다시 확인한 뒤 진행한다. 조사 뒤 약국 코드가 바뀌었을 수 있다.
  - 표 구조·핵심 계약을 바꾸는 항목은 약국 쪽 승인 절차를 따른다. 아래 항목은 모두 **표 구조 변경 없이** 시작할 수 있다.
  - 권장 순서: H1 → H2 → H3 → H6 → H4 → H5 → H7·H8(기준선 방식) → 나머지

## 1. 인계 항목

| # | 항목 | 약국 현재 위치 | 할 일 | 규모 | Retail 참고 |
| --- | --- | --- | --- | --- | --- |
| H1 | 조합·세미프랜차이즈 참여 자격 판정 통일(R1) | `neture-pharmacy/services/supply-access.ts:80`(ACCESS_CTE, 조합원 조건 있음) vs `:457·:478`(결제·상품 화면, 조합원 조건 없음), `business-store-access.ts:9`, `cooperative-operator-access.ts:4` | `cooperative-pharmacy-link.ts` 를 원본으로 판정 함수 하나를 만들고 위 경로가 모두 쓴다. 조합원 정지·탈퇴·경영자 변경 때 목록·결제·조합 업무·커뮤니티가 같이 막히는지 한 시험으로 고정 | 중 | `apps/api/src/http/coop-access.ts`, 시험 `apps/api/test/coop.test.ts` '협업체 제공 기능 끄기' |
| H2 | 같은 요청 ID 판정 공용 함수(R2) | `external_ai_requests` 를 직접 쓰는 7곳(store-work-tools·campaign-tools·order-slip-tools·tool.service·ordering-tools·write-guard·remote-pc-work) + 거래장·업무 AI·주문전표 | 지문 = sha256(JSON[작업 이름, 입력]) 하나로. 이전 결과 읽기·기록 함수 하나. 전환 중에는 옛 지문도 인정 | 중 | `apps/api/src/http/idempotency.ts`, `apps/api/test/record-contract.test.ts` |
| H3 | 해지 자료 반환 누락 시험(R5) | `services/store-owner-termination.service.ts:228`(고정 13표), 폐업 분류 `services/store/store-closure-inventory.ts:95` | 조직 칸이 있는 표는 반환 목록에 있거나 제외 이유가 있어야 통과하는 시험. 폐업 분류표 재사용. 누락 후보: `checkout_orders`·`store_products`·`pharmacy_statistics`·`store_qr_scan_events`·`photo_transaction_*` | 작음~중 | `apps/api/src/exports/registry.ts`, `apps/api/test/data-exports.test.ts` |
| H4 | 권한 표 단일 원본(R3), 운영자·관리자 메뉴부터 | `requireRole` 54건, `*_ROLES` 55개, 쓰이지 않는 `packages/types/src/auth/permissions.ts`·`organization-core/PermissionService.ts:32` | 권한 이름 → 역할 표 하나를 서버 가드와 메뉴가 같이 쓴다. 표 고정 시험. 쓰이지 않는 'SSOT' 정리 | 중~큼(영역별) | `packages/shared/src/permissions.ts`, `apps/web/src/shell/workspaceMenu.tsx`, `apps/api/test/permissions.test.ts` |
| H5 | 외부 AI 도구 공통 경로 보강(R4) | `external-ai/mcp/mcp.routes.ts`, `tools/tool.service.ts`, `central-ai/tool-registration.ts`, `attachCampaignTools` | ① 응답 크기 상한·공통 쓰기 감사를 공통 경로에 ② 위험 표시를 도구 정의 칸으로 ③ 모듈별 권한 확인을 공통 등록으로 단계 이동 | 작음 → 중 | `apps/api/src/mcp/define.ts`, `apps/api/src/mcp.ts`, `apps/api/test/mcp.test.ts` |
| H6 | 활동 기록 라벨 누락 시험(R6) | `services/store/store-activity.service.ts:65`(라벨 없는 활동은 조회에서 빠짐), `admin-dashboard/.../CentralNetureAnalytics.tsx:8`(`actionLabels={{}}`) | 기록하는 키 ⊆ 라벨 표 시험. 운영자 분석 화면 라벨 채우기 | 작음 | `apps/api/test/activity-labels.test.ts` |
| H7 | 모듈 관계 기준선(R7) | `scripts/appstore-guard.ts` Core 의존 가드는 stub(항상 통과). 모듈 관계 약 76개, 양방향 12쌍 | 지금 관계를 기준선 파일로 고정하고 새 관계·새 순환만 CI 에서 막는다. stub 가드는 이것으로 교체 | 중 | `scripts/check-structure.mjs`(`MODULE_LINKS`) |
| H8 | 디자인 기준선(R8) | 토큰 원천 6곳 이상, .tsx hex 수천 건, 화면 폭 15종+, CI 점검 없음 | 앱별 hex 수·화면 폭 종류를 기준선으로 두고 늘지 않게. 서버 메일·PDF 색과 웹 토큰 같은지 시험 | 중 | `apps/web/scripts/check-design.mjs`, `apps/api/src/design/tokens.ts` |
| H9 | 유료 기능 제한 공통 규칙(R9) | `foreign-visitor-partner*.routes.ts` 복사된 `assertEntitled`, `service-feature-access.ts:11`(가입 행 없으면 통과, 의도된 동작) | "만료돼도 조회·내보내기·재구독 허용, 쓰기만 차단"을 공통 미들웨어 하나로. 가입 행 없을 때 통과 동작은 문서·시험으로 고정 | 작음~중 | `apps/api/src/http/service-gate.ts` |
| H10 | 한국 시간 함수 사용 강제(R10) | 공용 `utils/kst-date.ts` 를 9개 파일만 씀. 직접 계산 다수 | `kstToday` 를 공용 함수에 더하고 직접 계산을 grep 검사로 막기(기준선) | 작음 | `apps/api/src/time.ts` |
| H11 | 사본 이용 권리 기록(R11) | `packages/asset-copy-core` → `o4o_asset_snapshots`(권리 미기록), `MediaAsset` 권리 칸 미사용 | 복사 때 상업 이용·출처 표시·원본 정책을 사본에 기록하고 게시 때 확인 | 중(표 칸 추가 시 승인 필요) | `apps/api/src/modules/content.ts` 공유 콘텐츠 가져오기(`rights`) |

## 2. 하지 않을 것

- Retail 의 '구독 하나 = 모든 기능' 모델. 약국은 기능별 유료 구조를 유지한다.
- 협업체 기능 스위치 표·화면. 약국에 요구가 생길 때 H1 함수 인자로 붙인다.
- 엑셀 칸 배치 기억. 약국에 이미 있다(`supplier-product-import/mapping.ts`).

## 3. 확인이 필요한 것(약국 세션)

- H1 적용 전: 조합원 조건이 빠진 결제 경로로 통과 중인 약국 수(운영 DB). 막히는 약국이 있으면 안내 방법을 대표자와 정한다.
- 커뮤니티 판정에 정지·탈퇴 확인이 빠진 분기가 있는지(조사에서 줄 번호가 맞지 않아 미확인).
- H7 기준선을 만들 때 타입 전용 import 를 셀지.
