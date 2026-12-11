# IR-O4O-RETAIL-TO-PHARMACY-CORE-EXTENSION-ADOPTION-V1 — Retail 구조의 약국 도입 조사 (STAGE 6)

- 작성: 2026-12-11, Retail 개발 세션. 계획: PLAN-O4O-CORE-EXTENSION-CROSS-PLATFORM-EVOLUTION-V1 STAGE 6
- **임시 문서(대표자 지시 2026-12-11).** 약국 O4O 역도입 개발을 위한 조사·인계 문서다. 약국에서 해당 개발·검증이 끝나면 Retail 저장소에서 삭제하고 링크를 정리한다(CHECK 9장 STAGE 6-후속). 그전까지는 인계에 필요하므로 유지한다.
- 대상
  - Retail: STAGE 5 반영 코드(main `a60959f`, PR #54 배포·기본 운영 확인 완료)
  - 약국 O4O `o4o-platform`: origin/main `6660979b`(2026-12-11 02:24 UTC, 조사 시점 최신)
- **약국 저장소는 읽기만 했다.** 코드·DB·운영환경은 바꾸지 않았다. 이 보고서는 약국 개발 세션이 판단할 자료다. 약국에서 개발 중인 기능을 완료로 보지 않았다.
- 인계서: [PHARMACY-HANDOVER-CORE-EXTENSION-V1](../operations/PHARMACY-HANDOVER-CORE-EXTENSION-V1.md)
- 방법
  - Retail 이 STAGE 3~5 에서 다듬은 구조 12가지를 골랐다.
  - 각각에 대해 약국의 같은 관심사를 코드로 찾았다(두 갈래 병렬 조사).
  - 핵심 주장은 Retail 세션이 약국 코드에서 직접 다시 확인했다(아래 '직접 확인' 표시).
  - 수치는 정규식 grep 기준의 근사값이다. 운영 DB·트래픽은 보지 않았다.
- 판단 원칙(STAGE 4 와 같음): 코드가 비슷하다는 이유만으로 들이지 않는다. 다음 중 하나가 약국에 실제로 있을 때만 '도입 권장'이다.
  1. 같은 규칙이 여러 곳에서 서로 다르게 판정된다.
  2. 빠뜨려도 컴파일·시험이 잡지 못한다.
  3. 약속한 기능이 구조 때문에 빠질 수 있다.

## 0. 결론 요약

| # | Retail 구조 | 약국 현황(요지) | 판정 |
| --- | --- | --- | --- |
| R1 | 협업체 회원 자격·기능 판정 한 곳(`http/coop-access.ts`) | 같은 질문을 5곳 이상에서 따로 SQL 로 판정하고, 조건이 서로 다름 | **도입 권장(우선)** |
| R2 | 같은 요청 ID 재사용 판정 한 곳(`http/idempotency.ts`) | 같은 패턴이 약 10곳에 복제돼 있고, 해시·만료·대소문자 처리가 갈라짐 | **도입 권장** |
| R3 | 권한 표 단일 원본(`packages/shared/src/permissions.ts`) + 웹이 같은 표로 판단 + 표 고정 시험 | 역할 문자열 판정이 서버·웹에 흩어져 있고, 'SSOT' 표는 쓰이지 않으며, 대조 시험은 한 화면뿐 | **도입 권장(운영자·관리자 메뉴부터)** |
| R4 | 외부 AI 도구 정의 계약(`mcp/define.ts`, 공통 등록 한 곳) | 등록 경로 3개, 권한 확인이 중앙·모듈로 나뉨, 응답 크기 상한과 공통 쓰기 감사 없음 | **도입 권장(단계적)** |
| R5 | 자료 내보내기 등록부 + 조직 칸이 있는 표의 누락 시험(`exports/`) | 해지 자료 반환이 표 약 13개를 고정 목록으로 묶음. 누락 확인은 삭제 쪽에만 있음 | **도입 권장** |
| R6 | 활동 기록·AI 도구 한글 이름 누락 시험 | 라벨 없는 활동은 화면에서 숨고, 운영자 분석 화면 한 곳은 모두 영문 키로 표시됨 | **도입 권장(작음)** |
| R7 | 계층·모듈 관계 자동 점검(`scripts/check-structure.mjs`) | 등록부·Core 경로 목록·문서 대조는 이미 있음. import 방향 검사는 없고(가드 함수가 빈 껍데기), 양방향 모듈 쌍 12개 | 원칙만 도입(기준선 고정 방식) |
| R8 | 디자인 규칙 점검(`apps/web/scripts/check-design.mjs`) | 토큰 원천 여러 곳, .tsx hex 수천 건, 직접 쓴 화면 폭 15종 이상, CI 점검 없음 | 원칙만 도입(기준선 고정 방식) |
| R9 | 구독 제한 한 곳(`http/service-gate.ts`) | 기능별 유료 구조, 확인 코드가 경로마다 복사됨 | 원칙만 도입 |
| R10 | 한국 시간 함수 한 곳(`time.ts`) | 공용 함수는 이미 있으나 9개 파일만 씀. 직접 계산하는 곳이 많음 | 원칙만 도입 |
| R11 | 공유 콘텐츠 사본의 이용 권리 기록 | 복사 경로는 하나로 모여 있으나, 사본에 이용 권리가 남지 않음 | 원칙만 도입 |
| R12 | 엑셀 칸 배치 기억(`sheet_layouts`) | 공급자 상품 가져오기에 이미 있음(`supplier-product-import/mapping.ts`, 머리글 지문) | 필요 없음(약국이 먼저 있음) |

- **우선 권하는 3가지**: R1, R2, R5. 지금 실제 판정 불일치나 누락 위험이 있고, 고치는 범위가 서버 안으로 좁다.
- **원칙만 도입하는 R7·R8**: 위반이 이미 많아 바로 막으면 CI 가 모두 깨진다. "지금 수치를 기준선으로 두고 늘지 않게만" 막는다(ratchet).
- **들이지 않는 것**: Retail 의 '구독 하나 = 모든 기능' 모델(R9 본체). 약국은 기능별 유료 구조라서 맞지 않는다.
- 반대로 Retail 이 약국에서 배울 점도 확인했다(5장): 엑셀 머리글 지문, 도구 목록 대조 시험, 폐업 때 조직 표를 실행 중에 전수 확인하는 장치.

## 1. 우선 도입 권장

### R1. 협업체(조합·세미프랜차이즈) 회원 자격 판정 한 곳

**약국 현황.** 경로 접두어 `A=apps/api-server/src`.

| 위치 | 판정 내용 | 빠진 조건 |
| --- | --- | --- |
| `A/modules/neture-pharmacy/services/cooperative-pharmacy-link.ts:13` `cooperativeOwnerMemberSql` | 조합 active, 조합원 active, 경영자 owner, 사용자 active, 약사 자격 승인, neture 정지·탈퇴 아님 | — (가장 엄격). **직접 확인** |
| `A/modules/neture-pharmacy/services/supply-access.ts:80` `ACCESS_CTE` | 세미프랜차이즈 가입 active + 위 함수 | —. **직접 확인** |
| 같은 파일 `:457` `listActiveSemiFranchiseKeys`, `:478` `hasServiceSemiFranchiseSupplyAccess` | 세미프랜차이즈 가입 active 만 | **조합원 조건(`cooperativeOwnerMemberSql`)이 없다.** 주석은 "위 ACCESS_CTE 와 같은 규칙"이라고 적혀 있다. 장바구니 결제·약국 상품 화면이 쓴다. **직접 확인** |
| `A/modules/neture-pharmacy/services/business-store-access.ts:9` `resolveBusinessStoreAccess` | owner, 약사 자격, 세미프랜차이즈 상태 | 조합원 조건 없음 |
| `A/modules/cooperation-workflows/access.ts:121` | 개인 조합원 판정 | — |
| `A/modules/neture-pharmacy/services/cooperative-operator-access.ts:4` | 역할만 확인 | 조합 status 확인 없음 |
| `A/modules/neture-pharmacy/services/semi-franchise-community-access.ts` | 조합 커뮤니티 판정 | 정지·탈퇴 확인이 일부 분기에서 빠졌다는 조사 결과가 있으나, 인용된 줄 번호가 파일 길이(75줄)와 맞지 않아 **미확인** |

- 협업체별 기능 스위치는 약국에 없다(`cooperatives`, `semi_franchises` 에 features 칸 없음). `app-availability` 는 플랫폼 전체 단위다.

**문제.** "이 약국이 이 조합 사업에 참여 자격이 있는가"를 경로마다 다르게 판정한다. 그 결과 아래 상황이 생길 수 있다.

- 장바구니 결제 경로: 경영자가 조합원 자격을 잃었는데 공급 상품 결제가 통과할 수 있다.
- 공급 목록 경로(ACCESS_CTE): 같은 경우에 막힌다.

화면에서는 상품이 안 보이는데 결제는 되는 식의 불일치다. 실제 발생 여부는 운영 자료로 확인해야 한다(미확인).

**Retail 방식.** 기반 계층 함수 하나가 "승인된 회원 + 협업체 운영 중 + (지정하면) 그 기능 켜짐"을 SQL 조건·하위 질의·함수 세 가지 형태로 내준다. 업무 모듈은 이것만 부른다. 기능 스위치를 지정하지 않는 곳(승인된 공급 조건)과 지정하는 곳(공지·자료)을 함수 인자로 구분한다.

**약국 적용안.**

1. `cooperative-pharmacy-link.ts` 를 판정 원본으로 삼는다. "약국 조직 × 세미프랜차이즈" 판정 함수 하나(`semiFranchiseAccessSql(orgExpr, sfExpr)`)로 넓히고, `ACCESS_CTE`·`listActiveSemiFranchiseKeys`·`resolveBusinessStoreAccess` 가 모두 이것을 쓴다.
2. 시험: 조합원 정지·탈퇴·경영자 변경 때 공급 목록·결제·조합 업무·커뮤니티가 **모두 같이** 막히는지 한 시험에서 확인한다.
3. 기능 스위치는 요구가 생길 때 같은 함수의 인자로 붙인다(지금은 만들지 않는다).

- 규모: 중(서버 3~5개 파일 + 시험). 표 구조 변경은 없다.
- 위험: 지금 결제가 통과하던 약국이 막힐 수 있다. 바꾸기 전에 운영 DB 에서 대상 건수를 세어야 한다(약국 세션·대표자 확인).

### R2. 같은 요청 ID 재사용 판정 한 곳

**약국 현황.** 같은 규칙(requestId + 내용 지문, 다른 내용이면 409 `REQUEST_ID_REUSED`, 같으면 저장된 결과 재전송)이 공용 함수 없이 기능마다 따로 있다.

- `external_ai_requests` 를 직접 읽고 쓰는 곳(7곳):
  - `external-ai/tools/store-work-tools.ts:104`
  - `campaign-tools.ts:56`(처리 중 예약 방식으로 변형)
  - `order-slip-tools.ts`
  - `tool.service.ts`
  - `services/store-ordering/ordering-tools.ts:239`
  - `neture/supplier-product-import/write-guard.ts:24`
  - `services/local-agent/remote-pc-work.ts`
- 별도 표나 변형을 쓰는 곳:
  - `services/transaction-ledger/ledger.service.ts:301`(`photo_transaction_requests`)
  - `services/workspace-ai/workspace-business.service.ts:647`
  - `services/work-data/order-slip.service.ts:257`
- 지문 해시 함수 이름과 방식이 제각각이다(`tokenHash`·`sha`·`digest`). 대소문자 처리 주석(`ordering-tools.ts:239`)과 만료 처리도 곳마다 다르다.

**문제.** 한 곳의 규칙을 고쳐도 다른 곳은 그대로다. 또 "같은 요청 ID 를 다른 작업에 다시 쓴 경우"를 작업 이름까지 지문에 넣어 막는지가 곳마다 다르다.

**Retail 방식(`apps/api/src/http/idempotency.ts`, 40줄).**

- `requestFingerprint(op, input)`: 작업 이름과 입력을 함께 해시한다. 그래서 다른 작업에 같은 ID 를 쓰면 409 가 난다.
- `priorRequest`·`recordRequest`: 같은 트랜잭션 안에서 이전 처리 결과를 읽고 새 결과를 기록한다.
- 시험 `apps/api/test/record-contract.test.ts` 가 위 동작을 고정한다.

**약국 적용안.**

1. `external_ai_requests` 를 쓰는 7곳부터 공용 함수 하나로 모은다.
2. 지문 규칙을 `sha256(JSON[op, input])` 하나로 통일한다.
3. 전환 중에는 옛 지문과 새 지문을 둘 다 허용한다. 배포 순간에 들어오는 재시도가 409 로 막히지 않게 하려는 것이다.

- 규모: 중. 표 구조는 그대로다.

### R5. 자료 내보내기 등록부 + 누락 시험

**약국 현황.**

- 해지 자료 반환: `A/services/store-owner-termination.service.ts:228` `buildReturnPackage`
  - 표 약 13개를 코드에 고정해 JSON 하나로 만든다(sha256 포함).
  - 받는 곳은 운영자 전용 경로다(`routes/admin/store-owner-terminations.routes.ts:60`). 약국이 직접 받는 화면은 찾지 못했다.
- 폐업 삭제 쪽에는 좋은 장치가 있다: `A/services/store/store-closure-inventory.ts:95`.
  - 실행 중에 조직 칸을 가진 표를 전수 확인한다.
  - 분류(삭제·보존·법정 보존)에 없는 표에 행이 있으면 폐업을 막는다.
- 반환 묶음에서 빠졌다고 조사된 표: `checkout_orders`(발주, 법정 보존 대상), `store_products`, `pharmacy_statistics`, `store_qr_scan_events`, `photo_transaction_*`.

**문제.** 반환 목록에 누락을 막는 장치가 없다. 새 표가 생겨도 반환 자료에 들어가지 않고, 이를 알아챌 수 없다.

**Retail 방식.**

- `apps/api/src/exports/registry.ts`: 파일마다 사업체 종류·원천 표·만드는 함수를 적는다.
- `apps/api/test/data-exports.test.ts`: 조직 칸이 있는 표는 등록부에 있거나, 제외 이유가 적혀 있어야 통과한다.
- 계약 종료 ZIP 과 화면의 CSV 내려받기가 같은 등록부를 쓴다.

**약국 적용안.** 이미 있는 폐업 분류표를 재사용해 반환 쪽에도 같은 규칙을 시험으로 건다. "조직 칸이 있는 표 = 반환 목록 ∪ 제외 이유". 반환 형식(JSON→CSV/ZIP)과 약국 직접 받기 화면은 별도 결정이다.

- 규모: 작음~중(시험 + 목록 보완).

## 2. 도입 권장

### R3. 권한 표 단일 원본

**약국 현황.**

- 서버 판정: `requireRole` 54건, `requireAdmin` 12건, `requireOperatorOf` 10건.
- 서버 `*_ROLES` 상수 55개. 역할 문자열이 든 파일은 서버 201개, 웹·패키지 95개.
- 쓰이지 않는 'SSOT': `packages/types/src/auth/permissions.ts` `ROLE_PERMISSIONS`(491줄)는 다시 내보내기만 되고 앱에서 쓰는 곳이 없다. `packages/organization-core/src/services/PermissionService.ts:32` 에 또 다른 `ROLE_PERMISSIONS` 가 있다.
- 서버·웹 대조 시험은 `apps/admin-dashboard/src/tests/admin-menu-route-backend-alignment.test.ts` 한 화면뿐이다.
- 잘 된 곳: 매장 직원 기능 권한은 서버가 키·라벨을 내려주고 웹은 그리기만 한다(`service-features.ts`, `staff-feature-permissions.ts`). 다만 편집 화면이 두 앱에 복제돼 있다.

**Retail 방식.**

- 권한 이름 → (사업체 종류, 역할) 표 하나를 shared 패키지에 둔다.
- 서버 `requireOrg(…, 'perm')` 와 웹 메뉴 `perm:` 이 같은 `hasPermission` 을 부른다.
- 시험이 표 전체를 고정한다(`apps/api/test/permissions.test.ts`). 웹 메뉴가 없는 권한 이름을 쓰면 시험이 실패한다.

**약국 적용안.** 전면 교체가 아니라, 운영자·관리자 메뉴 한 영역부터 시작한다.

1. "권한 이름 → 역할 목록" 표를 만들고 서버 가드와 메뉴가 같은 표를 쓴다.
2. 쓰이지 않는 `ROLE_PERMISSIONS` 둘 중 하나를 그 표로 바꾸거나 지운다. 이름만 SSOT 인 표가 남아 있으면 혼선이 생긴다.

- 규모: 중~큼(영역별로 나눠서).

### R4. 외부 AI 도구 정의 계약

**약국 현황.**

- 공개 MCP 등록: `modules/external-ai/mcp/mcp.routes.ts`(650줄) `registerMcpTools`.
  - 설명·출력 스키마·표시(annotation)를 따로 둔다.
  - 위험 표시(`destructiveHint`)를 도구 이름 목록으로 정한다(523행 근처).
- 권한 확인: `tools/tool.service.ts` 에서 공통 경로만 중앙에서 범위를 확인한다. 약 12개 도구 군은 각 모듈이 권한·한도를 직접 확인한다.
- 등록 경로가 3개다(공개, 운영자 `central-ai/tool-registration.ts`, 캠페인 `attachCampaignTools`).
- 응답 크기 상한이 없다. 입력 8000자 제한만 있다.
- 공통 쓰기 감사가 없다. 호출 기록(`tool-call-log.ts`)은 이름·결과 코드·시간·바이트만 남긴다.
- 잘 된 곳: `submission/tool-catalog.json`(62개)을 시험이 실제 등록과 대조한다.

**Retail 방식.**

- `defineTool` 한 곳에 동의 범위·사업체 권한·표시·`confirm: 'screen'`(위험)·입력을 적는다.
- 공통 등록이 순서를 정한다: 범위 → 권한 → 구독 → 처리 → 응답 크기 100만 자 상한 → 쓰기 감사.
- 도구 파일은 권한을 직접 확인하지 않는다(시험으로 고정).
- 도구 목록 문서는 같은 원본에서 만든다.

**약국 적용안.** 단계적으로 진행한다.

1. 응답 크기 상한과 공통 쓰기 감사를 공통 경로에 넣는다(작음).
2. 위험 표시를 이름 목록이 아니라 도구 정의 칸으로 옮긴다.
3. 모듈별 권한 확인을 공통 등록으로 하나씩 옮긴다.

### R6. 한글 이름(라벨) 누락 시험

**약국 현황.**

- 매장 활동 기록 라벨 표: `services/store/store-activity.service.ts:65` `STORE_ACTIVITY_ACTIONS`(23개).
  - 조회 SQL 이 이 목록에 있는 키만 거른다(204행). 그래서 라벨이 없는 활동은 화면에 **아예 나오지 않는다**.
- 운영자 분석 화면 `apps/admin-dashboard/src/pages/operators/CentralNetureAnalytics.tsx:8` 은 `actionLabels={{}}` 를 넘긴다. 그래서 모든 활동이 영문 키 조각으로 표시된다.
- 누락을 막는 시험은 없다.

**약국 적용안.**

- "기록하는 활동 키 ⊆ 라벨 표" 시험 하나를 둔다(Retail `apps/api/test/activity-labels.test.ts` 와 같은 생각). 문자열 상수와 템플릿 문자열을 모두 본다.
- 운영자 분석 화면에 라벨을 채운다.
- 규모: 작음.

## 3. 원칙만 도입

| # | 약국 현황 | 들일 원칙 |
| --- | --- | --- |
| R7 계층 점검 | 등록부 `docs/baseline/O4O-CORE-REGISTRY-V1.md`, Core 경로 63개(`scripts/ci/core-paths.mjs`), 문서·CODEOWNERS 대조 시험은 이미 있다. 그러나 import 방향 검사는 없다. `scripts/appstore-guard.ts` 의 Core 의존 가드는 주석에 "아직 stub"이라고 적혀 있고 항상 통과한다(**직접 확인**). 모듈 간 import 관계 약 76개, 양방향 쌍 12개(neture↔external-ai, neture↔neture-pharmacy, auth↔neture 등). 타입 전용 import 포함 여부는 미확인 | 지금 관계를 기준선 파일로 고정하고, **새 관계·새 순환만** CI 에서 막는다. Retail 의 `MODULE_LINKS` 허용 목록과 같은 생각이다. 기준선은 줄어들기만 한다. 빈 껍데기 가드는 지우거나 이것으로 바꾼다 |
| R8 디자인 점검 | 토큰 원천 6곳 이상(`packages/ui/src/theme/tokens.ts`, `packages/appearance-system/src/tokens.ts`, 서비스별 `index.css`, 각 tailwind 설정 등). .tsx 의 hex 수천 건(packages 약 2,460, web-neture 약 960 등, 서로 다른 값 약 250종). 직접 쓴 화면 폭 값 15종 이상. 서버 PDF·메일의 hex 154건. CI 점검 없음 | 앱별로 "hex 수·화면 폭 종류"를 기준선으로 두고 늘지 않게만 막는다. 새 화면은 토큰만 쓴다. 서버 메일·PDF 색은 웹 토큰과 같은 값인지 시험한다(Retail `apps/api/src/design/tokens.ts` 방식) |
| R9 구독 제한 | 유료 이용권 확인 코드가 경로마다 복사돼 있다(`foreign-visitor-partner*.routes.ts`). 기능 확인 `service-feature-access.ts` 는 약국 가입 행이 없으면 통과한다. 주석상 다른 매장 업종을 위한 의도된 동작이다(**직접 확인**). 출시 전 무료 개방 확인을 4곳에서 각자 부른다 | "만료돼도 조회·내보내기·재구독은 되고, 쓰기만 막는다"를 공통 미들웨어 하나로 정한다. 기능별 유료 구조 자체는 유지한다. 가입 행이 없을 때 통과하는 동작은 의도를 문서에 적고 시험으로 고정한다 |
| R10 한국 시간 | 공용 함수 `utils/kst-date.ts`·`utils/kst-date-sql.ts` 가 이미 있다. 그러나 쓰는 파일은 9개다. `Asia/Seoul` 이 56개 파일에 있고, 같은 함수를 지역에서 다시 정의한 곳이 약 8곳, 오프셋을 직접 계산하는 곳이 약 8곳이다 | 새 함수를 만들지 않는다. `kstToday` 를 공용 함수에 더하고, 직접 계산을 grep 검사로 막는다(기준선 방식) |
| R11 사본 이용 권리 | 복사 경로는 `packages/asset-copy-core` → `o4o_asset_snapshots` 하나로 모여 있다. 사본에는 출처 이름·주소만 남고 이용 정책은 남지 않는다. 미디어의 권리 칸(`MediaAsset.entity.ts:165`)은 목록 필터에만 쓰이고, 복사·게시 때는 확인하지 않는다 | 복사 때 이용 권리(상업 이용·출처 표시·원본 정책)를 사본에 함께 기록하고, 게시 때 확인한다. 별도 권한 이름 체계는 필요 없다 |

## 4. 도입하지 않는 것

- **R12 엑셀 칸 배치 기억.** 약국 공급자 상품 가져오기에 이미 있다(`neture/supplier-product-import/mapping.ts`, 머리글 정규화·정렬 sha256 지문, 공급자당 20개). 매장 엑셀 대조 화면에도 필요하면 같은 함수를 넓히면 된다.
- **Retail '구독 하나 = 모든 기능' 모델.** 약국의 기능별 유료 구조와 맞지 않는다(R9 는 원칙만).
- **Retail 의 협업체 기능 스위치 자체.** 약국에 아직 요구가 없다. 판정 함수(R1)만 먼저 모은다.

## 5. Retail 이 약국에서 배울 점(역방향, CHECK 9장 TODO)

| 약국 | Retail 에 들일 것 | 판정 |
| --- | --- | --- |
| 폐업 때 조직 칸 표를 실행 중에 전수 확인하고, 분류되지 않은 표에 행이 있으면 막음(`store-closure-inventory.ts`) | Retail 은 내보내기 누락을 시험으로만 막는다. 해지 자료 파기 작업에도 실행 중 확인을 더할지 검토한다 | 검토(첫 운영 해지 전) |
| 도구 목록 json 을 실제 등록과 대조(`tool-catalog.spec.ts`) | Retail 은 STAGE 5 S5-D 에서 같은 원본·대조 시험을 갖췄다 | 이미 반영 |
| 엑셀 머리글 지문을 정규화·정렬 후 계산 | Retail `sheet_layouts` 의 지문 계산 방식과 같은지 대조한다 | 작음(확인만) |

## 6. 미확인

- R1: 조합원 조건이 빠진 결제 경로로 실제 통과한 사례 수(운영 DB 필요). 커뮤니티 판정의 정지·탈퇴 누락 여부(인용 줄 번호 불일치).
- R7: 모듈 간 관계 수에 타입 전용 import 가 몇 건 들어 있는지.
- R6: 템플릿 문자열로 만드는 활동 키의 라벨이 모두 있는지.
- R8: 약국 표들의 휴대폰 카드 보기 여부.
- 매장 서비스 기본 구독 상태로 업무를 막는 장치가 있는지(R9).
