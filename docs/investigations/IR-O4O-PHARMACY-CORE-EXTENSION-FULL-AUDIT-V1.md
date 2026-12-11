# IR-O4O-PHARMACY-CORE-EXTENSION-FULL-AUDIT-V1 — 약국 O4O Core + Extension 전체 조사 (STAGE 1)

- 작성: 2026-12-11, Retail 개발 세션. 계획: PLAN-O4O-CORE-EXTENSION-CROSS-PLATFORM-EVOLUTION-V1 STAGE 1
- 대상: 약국 O4O `o4o-platform` origin/main `6660979b`. **읽기만 했다**(코드·DB·운영환경 변경 없음).
- 방법: 설계 문서(1부)와 업무 영역별 실제 코드(2부·3부)를 나눠 조사했다. 소비처 수는 시험·dist·node_modules 를 뺀 정적 import 파일 수다. 운영 DB·트래픽은 보지 않았다(문서의 배포 기록과 코드로만 판정, '미확인'으로 표시).
- 다음 단계: Retail 적용 적합성은 [IR-O4O-RETAIL-CORE-EXTENSION-ADOPTION-V1](IR-O4O-RETAIL-CORE-EXTENSION-ADOPTION-V1.md)(STAGE 2).

## 0. 핵심 결론

1. **Core 는 패키지 이름이 아니라 여러 서비스가 기대는 계약이다**(약국 Core Registry 정의). 실제로 쓰이는 Core 대부분은 `apps/api-server` 안에 있고, 이름에 core 가 붙은 패키지 중 `store-core`·`operator-core`·`hub-core`·`content-core`·`auth-core`·`admin-ux-core`·`organization-forum`·`organization-lms` 는 실행 소비처가 0(또는 시험뿐)이다.
2. **약국에서 실제로 돌아가는 Core + Extension 장치**
   - 변경 통제: Core 경로 목록(`scripts/ci/core-paths.mjs`) + CODEOWNERS + 대조 시험 + `core-change` 라벨(표시만, 병합 차단 아님)
   - AI: `ai-core` 확장 계약(`prepare/parse` + 호스트 `authorize/record` + 실행기 `invoke`, 조회·초안만) — 비시험 호출 9곳
   - 화면 콘텐츠: `screen-content-core` + 역할별 Source Adapter 명시 주입(매장·운영자·공급자)
   - 협력 사업: UI Core 가 확장을 가져오지 않고 `extensions/index.ts` 한 곳(구성 루트)에서 4개 사업 확장을 묶음
   - 상품 업종 확장: 공통 상품 원장 + 1:1 확장표(`product_drug_extensions`, 177,413건 운영)
   - 서비스별 차이: `serviceKey`(경로·열), 역할 접두사(`kpa:admin`), 확장표, 매장 기능 표(`store_capabilities`)
   - 외부 AI(MCP): 어댑터 등록부·출력 스키마·호출 기록·용량 제한 공통층
3. **선언만 있고 코드가 없거나 철거된 것**: 확장 등록부(`ExtensionRegistry`·`@o4o/core`)·매니페스트 실행·수명주기·동적 모듈 로더·CPT 등록부·파트너 SDK·웹훅, 프로모션 슬롯 공통 UI(DRAFT), 메뉴 아래 탭(G2). 계층 방향을 강제하는 CI·lint 도 없다.
4. **약국의 공통 모양**: 패키지는 순수 계약·엔티티만, 업무 로직은 api-server, 서비스 차이는 serviceKey·주입 함수·설정. 플러그인 방식은 쓰지 않는다.
5. **반면교사**: 같은 표에 엔티티 두 개(`organizations`), 기록 표 이중화(`action_logs`·`audit_logs`), 상품 승인 v1/v2 병행, 프로세스 안 이벤트 허브, 공급자 서비스(neture)가 상품 원장 Core 를 소유하는 경계 역전, 은퇴 서비스 설정 잔존, `/api/auth` 중복 마운트, Core 열과 확장 정책 열 중 어느 것이 판정 기준인지 불분명(확장 정책 열이 저장만 됨).


# 1부. 설계 문서와 실제 코드 대조


## 1. Core Registry · 변경 통제 (registry/governance)

| 항목 | 약국 문서 내용 | 실제 코드 위치 | 소비처 | 운영 적용 상태 | Core/Extension 연결 방식 | 약국 전용/일반 |
|---|---|---|---|---|---|---|
| Core 정의 | Core = "여러 서비스가 기대는 계약", 패키지 이름과 무관 (`docs/baseline/O4O-CORE-REGISTRY-V1.md:13-14`) | — | — | ACTIVE | 개념 정의 | 일반 |
| 등급 A/B/C | A 일반, B 계약 변경 시 통합 담당 판단, C 분리 검토 후보(분리 전까지 B) (`:37-41`) | — | — | 운영 중 | 사람 절차 + 자동 표시 | 일반 |
| B 경로 목록 | identity·organization·commerce·product·ai·assistant·schema 7영역 (`:47-55`) | `scripts/ci/core-paths.mjs:17-87` (`CORE_PATHS`, `corePathOf`, `coreChangesOf` `:93-115`) | `pr-overlap.mjs:23`, `scripts/ci/__tests__/core-paths.test.mjs` | 운영 중 | 기계 판독 단일 목록 | 일반 |
| CODEOWNERS | B 경로마다 리뷰 요청, 강제 아님 (`:85`) | `.github/CODEOWNERS:16-90` (core-paths와 같은 문자열) | GitHub | 운영 중(표시만) | 테스트가 두 목록이 같은지 대조 | 일반 |
| `core-change` 라벨 | Ready PR일 때 변경 파일을 목록과 대조해 라벨 부착·제거 (`:84`) | `scripts/ci/pr-overlap.mjs:16-20`, `.github/workflows/automation-pr-overlap.yml:10,26` (draft·fork 제외) | CI | 운영 중, 병합 gate 아님 | 라벨 + 겹침 댓글. lane(migration·core-hub·shared-package) 판정 `pr-overlap.mjs:38-59` | 일반 |
| 패키지 실태 | `auth-core`·`store-core`·`operator-core` 소비처 0, UI 패키지가 "core" 이름 사용 (`:94-98`) | `@o4o/store-core` import 0건 확인 | 0 | 잔재 | — | 일반 |

**판정:** 문서와 코드가 일치한다. 실제로 쓰이는 거버넌스 장치는 "경로 목록 + CODEOWNERS + 라벨 + 대조 테스트" 4종이고, 병합 차단은 하지 않고 표시만 한다.

---

## 2. AI Core + Extension

| 항목 | 약국 문서 내용 | 실제 코드 위치 | 소비처 | 운영 적용 상태 | Core/Extension 연결 방식 | 약국 전용/일반 |
|---|---|---|---|---|---|---|
| 계층 | Core = 실행 계약·문맥·권한 callback·이력. Extension = prompt·입출력 검증. 외부 연결부 = key·model·quota (`docs/architecture/O4O-AI-CORE-EXTENSION-FOUNDATION-V1.md:42-51`) | `packages/ai-core/src/contracts/ai-extension.contract.ts:1-73` | — | 운영 중 | 인터페이스 3개: `AiBusinessExtension{id,operation,prepare,parse}` `:32-37`, `AiExtensionRuntime.invoke` `:63-66`, `AiExtensionHost{authorize,record}` `:68-73` | 일반 |
| 실행기 | read/draft만 허용, 저장·게시·주문 없음 (`:53-61`) | `packages/ai-core/src/orchestration/run-extension.ts:24-80`. 문맥 검증 `:44-53`, consumer 대상 자료 범위 `:54-56`, authorize `:57`, 4단계 record `:60,69,73,77` | 비테스트 호출 지점 9곳: `store-ai/.../content-ai-translation.service.ts:57`, `neture/product-correction/ai-draft.service.ts:48`, `neture-pharmacy/.../consultation-guidance.extension.ts:69`, `consultation-translator.ts:57`, `community-forum-ai.service.ts:113`, `community-news-ai.service.ts:32,92`, `ai/web-research.service.ts:85`, `ai-extensions/dashboard-overview.service.ts:54`, `copilot/copilot-engine.service.ts:86` | 운영 중(PR #549·#552·#557·#805 배포 기록, 문서 `:199-209`) | Host 주입(DI). 서버 조립부가 도메인 guard를 authorize로 넘긴다 | 일반 |
| Runtime adapter | provider·quota·가격 snapshot은 호스트 책임 (`:159-162`, §10) | `apps/api-server/src/services/ai-extensions/policy-runtime.ts:7`, `accounted-runtime.ts:12`, `modules/ai-policy/*` (quota 예약·정산) | policy-runtime 6곳, accounted-runtime 3곳 | 운영 중 | `AiExtensionRuntime` 구현체 2종 | 일반 |
| 서비스 카탈로그 연결 | 카탈로그의 서비스마다 question/summary/draft Extension, `POST /api/ai/query` (`:134-157`) | `services/ai-extensions/service-query.extension.ts:5-39` (`O4O_SERVICES` 사용). `routes/ai-query.routes.ts:31`은 `GET /extensions`만 남음 | `copilot`, `dashboard-overview`, `supplier-overview-ai` | **일부 은퇴.** `POST /query`는 코드에 없음(2026-11-29 Gemini Flash 고정, 사용자 AI 4종만 유지 — 문서 상단 `:8` 부분 갱신과 일치). 문서 §9 HTTP 계약은 옛 기록 | 서비스 키 → 프로필 → Extension | 일반 |
| 약국 전용 Extension | 상담 번역·상담 안내 문단 선택 | `modules/neture-pharmacy/services/consultation-*.ts` | 약국 상담 화면 | 운영 중(미확인: 실사용량) | 같은 계약 | 약국 전용 |
| 업무 재정비 | 새 Core 불필요, 기존 계약 재사용 (`docs/investigations/IR-O4O-AI-WORK-EXTENSION-REALIGNMENT-V1.md` §4-1). TODO 체크 20 / 미체크 4 | — | — | main 통합·배포 완료, 실계정·유료 검증은 미실행 (`docs/checks/CHECK-O4O-AI-WORK-EXTENSION-REALIGNMENT-V1.md` §6) | — | 일반 |

**판정:** 계약과 실행기는 문서와 일치하고 소비처도 실제로 있다(약 9곳). 다만 "전 서비스 공통 질의 POST" 같은 §9 일부는 은퇴했다. Extension 등록은 레지스트리가 아니라 호출부가 객체를 직접 넘기는 방식이다.

---

## 3. 화면 콘텐츠 Core + Role/Channel Extension (ADR)

| 항목 | 약국 문서 내용 | 실제 코드 위치 | 소비처 | 운영 적용 상태 | Core/Extension 연결 방식 | 약국 전용/일반 |
|---|---|---|---|---|---|---|
| Core 범위 | 블록 스키마 + 순수 정규화 + resolver 조립 + 렌더 계약. 새 테이블 반려 (`docs/architecture/ADR-...-V1.md:11-17,113-129`) | `packages/screen-content-core/src/index.ts` (React·DB 없음), resolver `apps/api-server/src/routes/platform/store-public/store-public-screen-set-resolve.ts:430` | screen-content-core: 비테스트 import 2곳(resolver, `tablet-screen-set-editor`). `@o4o/tablet-kiosk-core` 34곳, `@o4o/tablet-screen-set-editor` 12곳 | 운영 중(태블릿·QR) | 순수 패키지 + 서버 resolver | 일반 |
| 자료 출처 연결점(P3) | `kpa_store_contents` 하드코딩을 저장소 인터페이스로 (`:166,186`) | **구현됨**: `store-public-tablet-content-source.ts:42` `ContentSourceAdapter`, 구현체 Store `:121`, Operator `:258`, Supplier `:287` | `store-qr.service.ts:703`, `store-tablet.routes.ts:2126`, `store-public-tablet.handler.ts:599`, `supplier-screen-set.controller.ts:173` | 운영 중 | **명시적 adapter 주입**(묵시적 DB fallback 없음, `:12`) | 일반 패턴, 기본 구현은 약국 표 |
| Role Extension | Store 제작·적용, Operator 템플릿 → 매장 사본, Supplier 자기 Screen Set → HUB (`:135-141, 212-217`) | 위 adapter 3종 + `routes/o4o-store/controllers/supplier-screen-set.controller.ts` | 위와 같음 | 운영 중(공급자 트랙은 2026-07-21 해제) | 역할별 adapter와 권한 guard | 일반 |
| Channel Extension | 태블릿·Screen Set QR은 같은 set을 공유, 일반 QR은 `landing_type`으로 분기 (`:143-151`) | `store_qr_codes.landing_type` 분기, `/qr/public/:slug` | — | 운영 중 | resolve 인자(`tabletContext`)만 다름 | 일반 |
| 복사 원칙 | 값 복사 + provenance(FK 없음) + 비멱등, 미디어는 영구 Resource 참조 (H1), QR은 Screen Set 생명주기를 따름 (H2) (`:21-41,155-166`) | `packages/asset-copy-core` (비테스트 import 7곳), `o4o_asset_snapshots` | — | H1·H2 결정 완료, 구현 gap은 별도 CHECK (미확인) | 복사 primitive | 일반 |
| 서비스 키 하드코딩 | 추출 대상 (`:187`) | `store-tablet.routes.ts:106` `TABLET_QR_SERVICE_KEY='kpa'`, `:1030` | — | **남아 있음** | — | 약국 전용 |

**판정:** 이 ADR은 설계 이후 실제 구현까지 가장 많이 진행된 사례다(P2 순수 추출, P3 seam, 공급자 Role 모두 코드 있음).

---

## 4. 협력 사업 Core + Extension (cooperation)

| 항목 | 약국 문서 내용 | 실제 코드 위치 | 소비처 | 운영 적용 상태 | Core/Extension 연결 방식 | 약국 전용/일반 |
|---|---|---|---|---|---|---|
| Core | 순수 설정 계약·등록 검증·불변 스냅샷. extension을 import하지 않음 (`docs/work-orders/WO-...-CONSOLIDATION-V1.md:17`) | `packages/shared-space-ui/src/cooperation/core.ts:1-61` (`createCooperationRegistry` `:29`: key 정규식, https origin, 같은 origin 경로 검증, `Object.freeze`) | — | 운영 중(PR #784·#787, Delivery 배포) | 레지스트리 생성 함수 | 일반 |
| Extension | 사업별 표시명·origin·진입 경로·자료 작성 도움·가입 단위 | `cooperation/extensions/{pharmacy,drugstore,carepharm,pharmcoop}.ts` (각 7~16줄), 조합 지점 `extensions/index.ts:8-10` | `getCooperationExtension`·`COOPERATION_EXTENSIONS` 비테스트 소비처: `web-pharmacy-business`(3), `web-pharmacy-coop/ConnectedApp.tsx`, `web-neture/.../CarePharmHomePage.tsx`, `operator-core-ui/.../SemiFranchiseContentFormPage.tsx` | 운영 중 | **구성 루트(composition root)**: Core는 extension을 모르고, index.ts만 4개를 묶는다. `membershipSubject`로 가입 원장 adapter 구분 | 패턴 일반, 내용 약국 전용 |
| 권한 | "registry는 권한을 주지 않는다" (`core.ts:1`) | — | — | — | 표시 계약만 담당. 권한은 서버 | 일반 |

---

## 5. 서비스 메뉴·레이아웃 Core/Config/Extension/Local

| 항목 | 약국 문서 내용 | 실제 코드 위치 | 소비처 | 운영 적용 상태 | Core/Extension 연결 방식 | 약국 전용/일반 |
|---|---|---|---|---|---|---|
| 5축 분류 | Core / Config / Extension / Local / 선행 정비 (`docs/checks/CHECK-O4O-SERVICE-MENU-LAYOUT-CORE-EXTENSION-AUDIT-V1.md:117-176`) | — | — | 조사 문서(2026-08-10) | — | 일반 |
| G1 표시명 | `getUserDisplayName` → `@o4o/auth-utils` | 실제 위치는 **`packages/account-ui/src/utils/getUserDisplayName.ts`** (문서와 패키지 다름) | 12 | 구현됨 | 공용 함수 | 일반 |
| G2 하단 탭 | `ServiceBottomNav`를 `@o4o/ui`에 | **없음**(0). `web-pharmacy-business/.../MobileBottomNav.tsx`, `web-neture/.../NetureBottomNav.tsx`는 서비스별 사본 | — | 미구현 | — | — |
| G3 필터 | `filterMenuByRole`·`filterContextualNav`를 `@o4o/ui`로 | `packages/ui/src/operator-shell/filterMenuByRole.ts`, `packages/ui/src/layout/filterContextualNav.ts` | 각 5 | 구현됨 | 순수 함수 + 서비스 Config | 일반 |
| Store 셸 | 이미 Core (`StoreDashboardLayout` + 서비스 config) | `packages/store-ui-core/src/layout/StoreDashboardLayout.tsx`, `config/storeMenuConfig.ts`, `config/menuCapabilityMap.ts` (`resolveStoreMenu`: capability OFF면 메뉴 숨김) | `StoreDashboardLayout` 8 | 운영 중 | **Config 데이터 + capability 맵 주입**. 단, 맵 대부분은 store_capabilities row 누락 때문에 주석 처리됨(`menuCapabilityMap.ts:17-33`) | 일반 |
| 중단 기준 | Core 안에 서비스 이름 분기가 필요하면 공통화 중단 (`:228`) | — | — | 원칙 | — | 일반 |

**주의:** 문서의 서비스 구성(k-cosmetics·pharmacy-hub)은 현재 `services/`(web-store·web-pharmacy-business 등 8개)와 다르다. 문서 수치는 옛 기준이다.

---

## 6. Store App Core + Extension (2026-03 감사, archive)

| 항목 | 약국 문서 내용 | 실제 코드 위치 | 소비처 | 운영 적용 상태 | Core/Extension 연결 방식 | 약국 전용/일반 |
|---|---|---|---|---|---|---|
| Store Core | 매장 identity·상품 채택(listing)·채널·정책·UI 셸·KPI (`docs/archive/audits/IR-...-V1.md:470-505`) | **이동 완료**: `apps/api-server/src/modules/store-core/entities/` (organization-store, organization-channel, organization-product-listing, organization-product-channel, StoreProductProfile, **store-capability**). Registry B 등급(`core-paths.mjs:80`) | 미확인(다수) | 운영 중 | 공유 DataSource 엔티티 | 일반 |
| 혼재 지적 | Core 엔티티가 `routes/kpa/entities`에 있음 (`:584-596`) | 해소됨(위 이동). `routes/kpa/entities`에는 kpa 전용 엔티티만 남음 | — | 해소 | — | — |
| Extension 12종 | B2C·태블릿·키오스크·POP·QR·사이니지·AI 콘텐츠·자체 상품·자산 스냅샷·블로그·자료실·마케팅 (`:274-289`) | `routes/platform/entities/*`, `routes/o4o-store/controllers/*` | — | 일부 은퇴(B2C 소비자 결제 은퇴, 온라인 판매 화면 `OnlineSalesRetiredPage.tsx`) | **organization_id 격리 + Core 엔티티 FK 참조**. Extension 테이블이 Core를 참조하고 그 반대는 없음 | 일반 |
| KPI 엔진 | `@o4o/store-core` Active (`:57`) | import 0 | 0 | 잔재(Registry `:96`와 일치) | — | — |

---

## 7. LMS Core / Extension 원칙

| 항목 | 약국 문서 내용 | 실제 코드 위치 | 소비처 | 운영 적용 상태 | Core/Extension 연결 방식 | 약국 전용/일반 |
|---|---|---|---|---|---|---|
| Core | 강좌·섹션·레슨·수강·진도·완료 (`docs/platform/lms/LMS-CORE-EXTENSION-PRINCIPLES.md:19-27,62-70`) | 이름과 실제가 어긋남: `lms_courses` = `packages/interactive-content-core/src/entities/Course.ts`, `lms_enrollments`·`lms_progress`·`lms_certificates`·`lms_events`·`lms_attendance` = **`packages/education-extension/src/entities/*`**, `packages/lms-core/src/entities`에는 InstructorApplication·EngagementLog만 | `@o4o/lms-core` 17, `@o4o/education-extension` 1 (api-server) | 운영 중(lms_courses 11행, 2026-09 실측: 마이그레이션 주석) | 실제로는 api-server `modules/lms`가 여러 패키지 엔티티를 조립 | 일반 |
| Extension 예시 | Yaksa(약사회 평점 등 `yaksa_*` 테이블) (`:29-37,72-79`) | **삭제됨**: `@o4o/lms-yaksa` 제거(`bootstrap/register-routes.ts:116-117`) | 0 | 은퇴 | — | 약국 전용 |
| 실제 도메인 확장 | — | `database/migrations/20270326000000-CreateBranchEducationCreditLedger.ts:1-20`: 분회 연수 평점 원장을 LMS를 고치지 않고 별도 1테이블로 만듦 | 분회 서비스 | 운영 중(미확인) | 별도 테이블(LMS FK 없음) | 약국 전용 |
| 규칙 | Extension→Core만 허용, Core 테이블 FK를 Extension 쪽에만 (`:42-47,89-94`) | — | — | 원칙은 유효, 이름은 부정확 | FK 방향 규칙 | 일반 |

---

## 8. Promotion(슬롯) Core / 확장앱 경계

| 항목 | 약국 문서 내용 | 실제 코드 위치 | 소비처 | 운영 적용 상태 | Core/Extension 연결 방식 | 약국 전용/일반 |
|---|---|---|---|---|---|---|
| Core C1–C4 | `CmsContent` + `CmsContentSlot`(slotKey·serviceKey·organizationId·기간·lock), `/cms/slots` 공개 조회·CRUD (`docs/platform/promotion/PROMOTION-CORE-EXTENSION-BOUNDARY-V1.md` §4) | `packages/cms-core/src/entities/CmsContentSlot.entity.ts:27`, `apps/api-server/src/routes/cms-content/cms-content.routes.ts:23-27`, `cms-content-slot.handler.ts` | 프런트 1곳: `web-neture/src/components/home/UpgradeNoticeList.tsx:15` | **DRAFT**(문서 `:3`). 백엔드는 있음 | 슬롯 키 + serviceKey/organizationId 격리, 기간·lock은 Core가 강제 | 일반 |
| Core C5–C6 | `useSlotContent`·`SlotHeroSlider`·`SlotAdGrid` | **0건** | 0 | 미구현 | — | — |
| 확장앱 금지 Y1–Y4 | 자체 프로모션 테이블·자체 기간 로직 금지 | Neture `/neture/home/hero`(`modules/neture/neture.routes.ts:547`)가 별도 경로로 운영 | — | 부분 | metadata JSONB로 서비스별 데이터 | 일반 |

---

## 9. 상품 유형 Extension (의약품 Drug Extension) — Retail 업종 확장의 직접 참고 대상

| 항목 | 약국 문서 내용 | 실제 코드 위치 | 소비처 | 운영 적용 상태 | Core/Extension 연결 방식 | 약국 전용/일반 |
|---|---|---|---|---|---|---|
| 공통 상품 마스터 | `ProductMaster.regulatoryType`(불변) = 분류 축. OTC/Rx 구분 없음이 한계 (`docs/investigations/CHECK-...-OTC-EXTENSION-REGISTRATION-POLICY-V1.md` §3) | `modules/neture/entities/ProductMaster.entity.ts:50-61` (`regulatory_type`, 빠른 분류용 `drug_category`) | Registry B 등급(`core-paths.mjs:62`) | 운영 중 | Core 엔티티에는 **판정에 필요한 최소 열만** 둔다 | 일반 |
| 분류 helper | `classifyProductType` 우선순위, 7개 분류값(DB enum 아님), 분류별 기본 노출 정책표 (OTC CHECK §4·§10) | `modules/neture/utils/product-type.util.ts:150`, `getDefaultDrugDisplayPolicy` `:325` | 비테스트 import 12곳(candidate·catalog·store 상품 요청·라이브러리·프로모션 adapter 등) | 운영 중 | 순수 함수 | 패턴 일반, 값은 의약품 |
| 1:1 Extension 테이블 | 활성 신규 엔티티 채택(죽은 `PharmaProductMaster`는 살리지 않음). `product_master_id` UNIQUE + FK CASCADE, 정책 기본값 보수적, 코드 열은 Identifier의 **읽기 전용 mirror** (`CHECK-...-PERSISTENCE-V1.md` §2·§4·§5; `WO-...-CREATION-V1.md` §1) | `ProductDrugExtension.entity.ts:45-62`, ProductMaster 쪽 `@OneToOne('ProductDrugExtension','productMaster')` `ProductMaster.entity.ts:201` (문자열 참조, ESM 규칙) | 비테스트·비migration 파일 72곳(대부분 `scripts/` 일회성 배치, 런타임 서비스 약 9곳: shared-product-description·candidate·drug-import 등) | 운영 중: 177,413건 생성(WO 상태줄 `:3`) | **부가(side) 테이블 1:1**. `ensureForProductMaster` (`product-drug-extension.service.ts:106`)가 분류 변경 시 생성·동기화 | 패턴 일반, 열은 의약품 |
| 정책 변경 guard | 노출·판매 허용 필드는 일반 update로 못 바꿈 (§8) | `updateDrugExtension` `:153` | — | 운영 중 | 서비스 계층 guard | 일반 |
| 실제 노출 판정 | — | 소비자 판매 판정은 Extension 정책 열이 아니라 **Core 열 `drug_category`**를 읽음(`guards/consumer-sale.guard.ts:59-76`). 정책 열은 후보 검토 화면 요약에만 쓰임 | — | **정책 열은 저장만, 강제 판정에는 안 쓰임** | — | — |
| 설명 파생 | Extension → 공통 설명서 seed (`shared-product-description.service.ts:146-151,828`) | 위 | — | 운영 중 | Extension이 공통 콘텐츠의 seed 출처 하나로 등록 | 일반 |

---

## 10. Extension 일반·파트너 가이드

| 항목 | 약국 문서 내용 | 실제 코드 위치 | 소비처 | 운영 적용 상태 | Core/Extension 연결 방식 | 약국 전용/일반 |
|---|---|---|---|---|---|---|
| 일반 가이드 | `extensions/{name}/manifest.json`, `ExtensionRegistry.register`, `@o4o/core` 이벤트 구독, Extension 간 통신 금지 (`docs/platform/extensions/EXTENSION-GENERAL-GUIDE.md:41-130`) | `@o4o/core` 패키지 없음. `extensions/`에는 VSCode `.vsix` 1개뿐 | 0 | **선언만(dead)**. 문서는 "확정"이라 표기 | — | 일반 |
| 파트너 가이드 | `@o4o/sdk` `O4OClient`, LMS 이벤트 webhook, 권한 신청 (`EXTENSION-PARTNER-GUIDE.md:64-125`) | `@o4o/sdk`·`O4OClient`·`lms.enrollment.created` 모두 0건 | 0 | 선언만 | — | 일반 |
| 유효한 원칙 | 의존 방향(Extension→Core만), 데이터 소유, 다른 Extension 직접 호출 금지 (`GENERAL :41-54`) | 위 1~9절의 실제 패턴에서 지켜짐 | — | 원칙만 유효 | — | 일반 |

---

## 11. Retail 시사점 (도입할 만한 구체 패턴)

1. **Core 경로 목록 + CODEOWNERS + 대조 테스트 + 자동 라벨** — 승인 단계를 새로 만들지 않고, Core 변경 PR이 눈에 띄게만 한다. Retail의 `packages/shared`·`apps/api/src/db/schema`·인증·권한 모듈을 B 등급으로 두면 된다.
   읽을 파일: `scripts/ci/core-paths.mjs`, `scripts/ci/__tests__/core-paths.test.mjs`, `scripts/ci/pr-overlap.mjs:23,38-59`, `.github/workflows/automation-pr-overlap.yml`, `docs/baseline/O4O-CORE-REGISTRY-V1.md`.
2. **AI Extension 계약(prepare/parse + Host.authorize/record + Runtime.invoke)** — provider와 업무를 떼고, 권한 확인은 호스트가 주입하며, 이력은 4단계로 남긴다. operation은 read/draft로만 제한한다. 패키지 하나와 zod 계약으로 바로 옮길 수 있다.
   읽을 파일: `packages/ai-core/src/contracts/ai-extension.contract.ts`, `packages/ai-core/src/orchestration/run-extension.ts`, `apps/api-server/src/services/ai-extensions/policy-runtime.ts`, 사례 `modules/store-ai/services/content-translation.extension.ts`.
3. **업종별 상품 1:1 side-extension 테이블** — 공통 상품 마스터에는 분류 열(`regulatory_type`·`drug_category` 수준)만 둔다. 업종 상세·정책은 `product_<업종>_extensions`(master_id UNIQUE, FK CASCADE)에 두고, `ensureFor...`로 생성·동기화하며, 정책 기본값은 보수적으로 둔다. 식별 코드는 Identifier를 SSOT로 두고 mirror만 한다. Retail의 미래 업종(식품·화장품 등)에 그대로 쓸 수 있다. **주의:** 약국은 강제 판정을 Core 열로 해서 Extension 정책 열이 저장만 되는 상태다. Retail에서는 어느 열이 판정 기준인지 처음부터 하나로 정한다.
   읽을 파일: `modules/neture/entities/ProductDrugExtension.entity.ts`, `ProductMaster.entity.ts:50-61,201`, `services/product-drug-extension.service.ts:76-160`, `utils/product-type.util.ts:150,325`, `guards/consumer-sale.guard.ts`, migration `20260606040000-CreateProductDrugExtensions.ts`.
4. **구성 루트(composition root) 레지스트리** — Core는 검증·freeze만 하고 extension을 import하지 않는다. `extensions/index.ts` 한 파일만 묶는다. Retail 업종·사업 설정(웹)에 적합하며 30줄 수준이다.
   읽을 파일: `packages/shared-space-ui/src/cooperation/core.ts`, `cooperation/extensions/index.ts`.
5. **명시적 Source Adapter 주입** — resolver는 인터페이스에만 의존하고, 역할(Store·Operator·Supplier)별 구현을 호출부가 넘긴다. 묵시적 fallback은 두지 않는다. Retail의 매장·공급자 화면 콘텐츠와 공개 페이지 resolver에 적용할 만하다.
   읽을 파일: `apps/api-server/src/routes/platform/store-public/store-public-tablet-content-source.ts:42,121,258,287`, `store-public-screen-set-resolve.ts:430`, `packages/screen-content-core/src/index.ts`.
6. **메뉴 = Core 셸 + 서비스 Config 데이터 + capability 맵 필터** — "Core 안에 서비스 이름 분기가 생기면 공통화를 중단한다"는 기준도 함께 가져온다. **주의:** 약국은 capability row 누락으로 맵 대부분을 꺼 둔 상태다. Retail에서는 capability 기본값·backfill을 먼저 정한다.
   읽을 파일: `packages/store-ui-core/src/config/menuCapabilityMap.ts`, `storeMenuConfig.ts`, `apps/api-server/src/modules/store-core/entities/store-capability.entity.ts`, 감사 문서 §4·§8.
7. **복사 원칙(값 복사 + provenance, FK 없음, 미디어는 불변 Resource 참조, 참조 중 하드삭제 금지)** — 운영자·공급자 자료를 매장 사본으로 가져오는 기능에 적용한다.
   읽을 파일: ADR §H1·§5, `packages/asset-copy-core`.
8. **도입하지 말 것:** manifest·ExtensionRegistry·이벤트 버스·파트너 SDK(가이드 2종은 코드 0), 프로모션 슬롯 공통 UI(미구현 DRAFT), 이름만 Core인 패키지(`store-core`·`auth-core`). LMS는 "Extension→Core FK만 허용" 규칙만 가져오고 패키지 구성은 따르지 않는다(이름과 실제가 어긋남).

### 미확인 항목
- 각 기능의 운영 트래픽·실사용량(정적 조사만 함). 화면 콘텐츠 H1·H2 구현 gap의 현재 해소 여부(`docs/checks/CHECK-O4O-SCREEN-CONTENT-H1-H2-GAP-ANALYSIS-V1.md`는 읽지 않음). store-core 엔티티의 정확한 소비처 수.

# 2부. 업무 영역 A (인증·조직·상품·거래·매장·공급자·협업체·펀딩·결제·알림·기록·운영자)


- 대상: `o4o-platform` (origin/main `6660979b`, 읽기 전용) ↔ `o4o-retail`
- 기준: 실제 코드(api-server modules/routes/services/entities, packages, services/web-*). 문서·manifest 는 근거로 쓰지 않음.
- 약어: AS = `apps/api-server/src`, PK = `packages`, R = `o4o-retail/apps/api/src`, RS = `o4o-retail/packages/shared/src`
- 소비처 수: `@o4o/<pkg>` 를 import 하는 파일 수(자기 패키지 제외, 시험 포함), 또는 `register-routes.ts` 마운트 수.

## 0. 공통 전제 (모든 영역에 적용)

1. **기술 기반이 다르다.** 약국 = Express + TypeORM + `@Entity`, Retail = Fastify + drizzle + better-auth. 약국 코드를 그대로 가져올 수 있는 곳은 거의 없고, "그대로 도입"은 순수 함수·규칙 수준에서만 가능하다.
2. **약국의 Core 패키지 상당수는 실소비처가 없다.** `PK/operator-core`(0), `PK/store-core`(0), `PK/hub-core`(0), `PK/admin-ux-core`(시험 1), `PK/auth-core`(시험 1), `PK/organization-core`(엔티티만 `AS/database/entities.ts:424` 에서 등록, 서비스·컨트롤러·lifecycle·manifest 는 소비처 0, PermissionGuard 는 제거됨 `AS/common/middleware/auth/authorization.middleware.ts:228`).
3. **실제로 쓰이는 "Core"는 api-server 안에 있다.** 라우트는 `AS/bootstrap/register-routes.ts`(1222줄)에 정적으로 `app.use` 된다. 서비스별 변형은 플러그인이 아니라 ① `serviceKey` 컬럼/경로 파라미터, ② `security-core` 의 역할 접두사(`kpa:`, `neture:`), ③ side table(`offer_service_prices`, `offer_service_approvals`, `service_audience_policies`, `product_drug_extensions`), ④ capability 키(`store_capabilities`), ⑤ 코드 내 if 분기로 처리된다.
4. **Retail 은 이미 단일 서비스·단일 권한표 구조로 상당 부분 구현돼 있다.** `R/http/permissions.ts`(권한 하나의 표: 사업체 종류 store/supplier/cooperative × 역할 owner/manager/staff), `R/http/context.ts`(OrgScope), `R/http/service-gate.ts`(구독 제한). 따라서 대부분의 영역에서 결론은 "Retail 기존 구현 유지" 또는 "설계 원칙만 도입"이다.

---

## 1. 인증·권한

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| 로그인·세션 | `AS/modules/auth/{routes,controllers,services}`; `/api/v1/auth`, `/api/auth`(레거시 중복 마운트 register-routes.ts:148-149, 439) | 프런트 `@o4o/auth-client` 166 파일, `auth-context` 38 | users, login_attempts | 운영 | Core(플랫폼 공통) | `R/auth.ts`(better-auth), `R/admin-auth.ts`(관리자 별도 주소 인증) | Retail 기존 구현 유지(인증 엔진이 다르고 Retail 쪽이 더 단순·최신) |
| 역할 부여 `role_assignments` | `AS/modules/auth/entities/RoleAssignment.ts:31`(user+role 문자열, 활성 1행 부분 유니크 :45), `role-assignment.service.ts` | 177 파일이 참조 | users | 운영 | Core. 역할 문자열에 서비스 접두사(`kpa:admin`)를 박아 서비스 변형 | `memberships.role`(owner/manager/staff) + `platform_admins` | 설계 원칙만 도입("활성 행 1개" 부분 유니크·이력 보존만 참고. 접두사 문자열 역할은 Retail 단일 서비스에 불필요) |
| 서비스 가입 `service_memberships` | `AS/modules/auth/entities/ServiceMembership.ts:35`(user+service_key+status+role) | 151 파일 | users | 운영 | Core. 서비스별 가입 상태를 한 표에 serviceKey 로 구분 | 없음(사업체 구성원 `memberships` 가 대신함) | 도입 불필요(Retail 은 서비스가 하나) |
| 서비스 범위 가드 `security-core` | `PK/security-core/src/service-scope-guard.ts`(접두사 역할 허용, 교차 서비스 거부), `service-configs.ts:197-263`(kpa/neture/platform/cosmetics — cosmetics 는 은퇴했는데 설정 잔존) | 86 파일(middleware 6, utils 9, neture services 9 등) | express | 운영 | Core(가드 엔진) + 서비스별 config(Extension) | `R/http/permissions.ts` 권한표 + `requireOrgScope`(context.ts) | 설계 원칙만 도입("권한은 한 곳에서 정의, 기본 거부" 원칙은 이미 Retail 에 있음. 교차 서비스 차단은 협업체 등 다중 업무공간 경계 시험 관점만 참고) |
| 약관 동의 `policy-acceptance` | `AS/modules/policy-acceptance/*`(서비스별 동의, 재동의 `policy-reacceptance.ts`, 마케팅 동의, 사업 참여 약관 `service-enrollment-policy.service.ts`) `/api/v1/auth/policy-acceptances` | 라우트 1, 다른 모듈(neture-pharmacy 등) 참조 | service_legal, users | 운영 | Core + serviceKey 변형 | `R/policy.ts`(판 수명주기·공지 7/30일·묵시 동의·DB 트리거 잠금), `R/modules/legal.ts`, `policy_documents/acceptances/notices` | Retail 기존 구현 유지(Retail 이 국내 약관규제법 수명주기까지 더 완성도 높음) |
| 서비스 법정 정보 `service-legal` | `AS/modules/service-legal/entities/ServiceLegalProfile.entity.ts:28`(service_key 유니크), `ServicePolicyDocument`, 공개/관리 컨트롤러(register-routes.ts:362-368) | 라우트 3 | action-log-core | 운영 | Core + 서비스별 행(serviceKey) | `legal_profile` 단일 행, `R/modules/legal.ts` | Retail 기존 구현 유지(단일 서비스라 서비스별 행 불필요) |
| 프런트 인증 묶음 | `PK/auth-client`(166), `auth-context`(38), `auth-react`, `auth-utils`; `PK/auth-core`(시험 1) | 위 | — | auth-client 운영 / auth-core 선언만 | Core(UI) | `apps/web/src/api.ts`, 세션 쿠키 | 도입 불필요(Retail 웹은 단일 앱) |

## 2. 조직·사업체

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| organization-core 패키지 | `PK/organization-core/src/entities/Organization.ts:29`(type `'division'|'branch'` :65, 약사회 계층 parentId) / `OrganizationMember.ts:31` / services·lifecycle·manifest | 4(엔티티 등록 1, lms-core·forum-core utils, routes 1) | typeorm | 엔티티만 운영, 서비스층은 선언만 | 명목상 Core 이나 type 값이 약사회 전용(약국 특화) | `organizations`(kind: store/supplier/cooperative, `R/db/schema/business.ts:39,64`), `memberships`, `invitations` | Retail 기존 구현 유지(Retail 사업체 모델이 업종 일반적이고 이미 동작) |
| 같은 표의 이중 엔티티 | `AS/modules/store-core/entities/organization-store.entity.ts:26` 도 `@Entity('organizations')` (store 컬럼 확장 뷰, 17 파일) | 17 | — | 운영 | Core 표 하나를 두 엔티티가 나눠 씀(경계 흐림) | 단일 drizzle 표 | 도입 불필요(반면교사: 한 표는 한 정의) |
| 사업체별 서비스 참여 | `AS/routes/kpa/entities/organization-service-enrollment.entity.ts:24`(23 파일 참조) | 23 | organizations | 운영(KPA 경로) | Extension 성격인데 kpa 폴더에 위치 | 단일 구독 `subscriptions` + `cooperative_memberships` | 도입 불필요(Retail 은 서비스 하나, 협업체 참여는 별도 표로 이미 있음) |
| 매장 주소(slug) store-identity | `PK/platform-core/src/store-identity`(`platform_store_slugs`, `_history`), `StoreSlugService` | 31 파일(o4o-store 컨트롤러 6, platform 라우트 4, cafe24·foreign-visitor 등) | typeorm | 운영 | 진짜 Core(서비스 공통 매장 주소·이력) | `store_sites`(R/modules/site.ts, public-pages.ts) | 설계 원칙만 도입(주소 변경 이력·예약어·은퇴 주소 재사용 금지 `AS/utils/retired-slug-history.ts` 규칙만 참고) |
| 매장 정책 store-policy | `PK/platform-core/src/store-policy`(`platform_store_policies`, `platform_store_payment_configs`), `/api/v1/stores/:slug/policies` | 라우트 1 + 엔티티 | — | 부분(B2C 매장 정책 표시용) | Core | 없음(매장 공개 화면에 교환·반품 안내 없음, 미확인) | 향후 검토(Retail 이 B2C 판매를 열 때 필요. 지금은 B2B·공개 안내 위주) |
| platform-core lifecycle/manifest | `PK/platform-core/src/{lifecycle,manifest.ts}` | 0(로더 없음) | — | 선언만 | — | — | 도입 불필요 |

## 3. 상품·거래

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| 상품 원장 product master | `AS/modules/neture/entities/ProductMaster.entity.ts:36`(불변 필드 regulatory_type·mfds_permit_number, drug_category :60, medical_device_grade :130) | 151 파일 | brands, categories, product_identifiers | 운영 | Core 이지만 식약처 필드가 본체에 섞임(약국 특화가 Core 오염) | `products`(barcode·brand·category·spec·tax_type, 검수 상태), `R/modules/catalog.ts`, `product-data.ts` | Retail 기존 구현 유지(업종 일반 원장. 의약 필드는 넣지 않는다) |
| 업종 확장 side table | `product_drug_extensions`, `service_audience_policies`(neture entities) | 미확인(개수 미집계) | product_masters | 운영 | **Extension 을 side table 로 분리한 좋은 예** | 없음 | 설계 원칙만 도입(업종별 속성이 필요해지면 `products` 본체가 아닌 1:1 확장표로) |
| 상품 식별자/GTIN | `AS/modules/neture/entities/ProductIdentifier.entity.ts:113`(다중 식별자, type GTIN/EAN13/UPC/JAN/약품·보험·ATC·MFDS·UDI_DI :55-65, normalized_value 인덱스 :117) | 38 | product_masters | 운영 | Core(형식) + 약품 코드 값(약국 특화) | `products.barcode` 단일 열, 바코드 정확 일치(`product-data.ts` 머리말) | Retail에 맞게 수정 도입(묶음·낱개·수입품 등 한 상품 여러 바코드가 실제로 생기면 `product_identifiers` 형 다중 식별자 표 + 정규화 값. 약품 코드 유형은 빼고) |
| 공급자 공급 조건 offer | `SupplierProductOffer.entity.ts:35`, 서비스별 가격·승인 side table `offer_service_prices`, `offer_service_approvals` | 36 | product_masters, neture_suppliers | 운영 | Core(offer) + 서비스별 side table | `supplier_offers`(R/modules/ordering.ts `/api/org/offers/bulk`) | Retail 기존 구현 유지(서비스 하나라 서비스별 가격표 불필요) |
| product-policy-v2 승인 | `AS/modules/product-policy-v2/product-approval-v2.service.ts`(offer 승인→OPL 생성, "기존 구조와 병행") | 7 | ProductApproval, OPL, offer | 부분(병행 구현, v1·v2 공존) | Core 승인 흐름 | `products` 검수(submitted/reviewed), `product_corrections` | 도입 불필요(병행 구조 자체가 정리 대상. Retail 검수는 단순하게 유지) |
| 매장 취급상품 원장 OPL | `AS/modules/store-core/entities/organization-product-listing.entity.ts:24`(service_key 기본값 `'kpa'` :38, 기간·수량 한도) | 24 | organizations, master, offer | 운영 | Core 이나 기본값이 약국 서비스 | `store_listings`(R/modules/catalog·ordering) | Retail 기존 구현 유지(기본값 서비스 키 같은 약국 흔적 없음) |
| 주문 생성 `createOrder()` | `AS/services/checkout.service.ts:160`(모든 경로의 단일 지점, 앞에서 참조 무결성 검사 :147), 호출 5곳(store-cart, b2b-checkout-confirm.core, event-offer, pharmacy-cart) | 5 호출부, `/api/checkout`·`/api/orders` | checkout_orders, order_logs | 운영 | **Core 단일 진입점 + 호출부(Extension)가 가격·재고 재검증** | `orders`·`order_items`, `R/modules/ordering.ts`(초안→발주 보내기→받음 확인) | 설계 원칙만 도입("주문 행 생성은 한 함수만, 검사는 그 앞" 원칙. Retail 은 대금 없는 발주라 결제 상태 필드 불필요) |
| 장바구니(공급자별 분할) | `AS/services/cart/store-cart.service.ts`(공급자별 N회 createOrder :142, :503), `/api/v1/store/cart/:serviceKey` | 라우트 1 | createOrder, offer | 운영 | Core + serviceKey 경로 | 발주 초안(`/api/org/orders/:id/items`) | Retail 기존 구현 유지(발주 초안이 장바구니 역할) |
| B2B 주문 전달·결제 | `AS/services/cart/b2b-checkout-confirm.core.ts:493`, `AS/services/payment/b2b/StoreB2bCheckoutPaymentEventHandler.ts`, `neture_orders`(routes/neture/entities), 공급자 주문 `createSupplierOrderController` | neture 라우트 다수 | payment-core, PaymentEventHub | 운영 | Core(결제 확인) → Extension(주문 후처리) | `supplier-orders`(공급자 받은 발주, R/modules/ordering.ts:109-142) | Retail 기존 구현 유지(**확정 정책: B2B 대금은 O4O 밖**. 약국식 결제 연동 발주는 들이지 않음) |

## 4. 매장

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| store-core 모듈(api-server) | `AS/modules/store-core/{entities,services}`: OrganizationStore, OPL, channel, product-channel, StoreProductProfile, store_capabilities | OPL 24, OrganizationStore 17, StoreChannelService 2 | organizations | 운영 | Core(매장 공통) | `organizations(kind=store)`, `store_listings`, `qr_codes`, `screens`, `store_sites` | Retail 기존 구현 유지 |
| store-core 패키지 | `PK/store-core/src`(insights/summary engine) | 0 | — | 선언만 | — | `R/modules/store-data.ts`(판매·재고 요약) | 도입 불필요 |
| 매장 capability | `PK/capabilities/src/registry.ts`(B2C_COMMERCE·TABLET·KIOSK·SIGNAGE·QR·POP·BLOG·LIBRARY·AI_CONTENT·LOCAL_PRODUCTS 10개, 기본 켜짐 여부·채널 연결), `store_capabilities`(org+key 유니크, `store-capability.entity.ts:25`) | 패키지 5, 서비스 3 | organizations | 운영(메뉴·채널 켜기) | Core 레지스트리 + 매장별 켜기 행 | 없음. Retail 은 "구독 하나로 모든 기능"(`R/http/service-gate.ts` 머리말, ADR-0001) | 설계 원칙만 도입(유료 구분 없이 "매장이 기능을 켜고 끄는 설정"이 필요해지면 레지스트리 + org별 행 구조만. 유료 권한 연결은 금지) |
| 매장 허브 | `AS/routes/o4o-store/controllers/store-hub.controller.ts`, `PK/hub-core`(0), `PK/store-ui-core`(88: web-store 71, web-pharmacy-business 15) | 위 | StoreSlugService | 운영(UI), hub-core 선언만 | Core UI + 서비스별 화면 | `apps/web/src/pages` 매장 업무공간 | Retail 기존 구현 유지(단일 웹, CSS 변수 디자인 기준 별도) |
| 공개 매장·태블릿·로컬 상품 | `AS/routes/platform/{unified-store-public,store-tablet,store-local-product,store-handled-products}.routes.ts`(register-routes.ts:411-421) | 라우트 5 | slug, capability | 운영 | Core | `R/modules/public-pages.ts`, `store-channels.ts`(QR·화면·직원 호출) | Retail 기존 구현 유지 |

## 5. 공급자 (neture)

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| 공급자 등록·관리 | `AS/modules/neture/entities/NetureSupplier.entity.ts:24`, `neture.routes.ts:96-117`(supplier 하위 라우터 다수, 주문·출고·재고·상품후보·작성) | `/api/v1/neture` 마운트 4회(register-routes 841-879 부근) | product master, offer, action-log-core(컨트롤러 5) | 운영 | **서비스(neture) 자체가 Extension 이지만 상품 원장 Core 를 소유**(경계 역전) | `organizations(kind=supplier)`, `supplier_offers`, `import_requests`, `R/modules/ordering.ts` | Retail 기존 구현 유지(공급자를 "사업체 종류"로 둔 Retail 방식이 더 일반적) |
| 상품 정보 접수·정정 | `neture/product-description-intake`, `product-correction`, `/api/v1/admin/o4o-product-db/*`(컨트롤러 15개 이상, feature flag 감싼 동적 import) | 라우트 약 15 | product master | 운영 | Core(상품 DB 운영) | `product_info_submissions`, `product_corrections`(R/modules/product-data.ts, catalog.ts) | Retail 기존 구현 유지 |
| 공급자 상품 일괄 등록 | `neture/supplier-product-import`, `catalog-import` 모듈 | 라우트 1+ | offer | 운영 | Extension | `/api/org/offers/bulk`, `apps/pc-agent` 엑셀 | Retail 기존 구현 유지 |

## 6. 협업체 (협동조합·연합회·분회)

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| 협동조합·약국 연결 | `AS/modules/neture-pharmacy/services/{cooperative.service,cooperative-management.service,cooperative-pharmacy-link,cooperative-operator-access}.ts`, `cooperative-management.routes.ts` (neture 라우터 안 `router.use` neture.routes.ts:96) | neture-pharmacy 를 10곳 이상 참조 | organizations, neture | 운영 | 약국 특화 Extension(이름부터 pharmacy) | `R/modules/coop.ts`(조합 실운영·공급 제안, "약국 설계 계승" 명시), `cooperatives.ts`(매장↔조합 참여), `cooperative_profiles(_versions)`, `coop_supply_proposals` | Retail 기존 구현 유지(이미 약국 설계를 Retail 매장 단위로 계승 완료) |
| 협력 업무(자료·지원·작업) | `AS/modules/cooperation-workflows/{work,material,support}.service.ts`, `/api/v1/cooperation-workflows`(register-routes.ts:380). 오류 타입을 `neture-pharmacy/constants` 에서 빌려 씀(model.ts:1) | 라우트 1 + external-ai 도구 | NotificationEventHub | 운영 | 명목상 공통이나 약국 모듈에 의존 | `R/modules/cooperation.ts`(1497줄), `cooperative_notices` | Retail 기존 구현 유지 |
| 분회(KPA branch) | `AS/routes/kpa-branch/entities/*`(회비·교육학점·행사·임원·연간보고 등 13 엔티티), `/api/v1/kpa-branch`, `services/web-kpa-branch` | 라우트 1, 웹 1 | organization-core(division/branch) | 운영 | 약사회 특화 Extension | 없음 | 도입 불필요(약사회 조직 업무) |
| 연합회 웹 | `services/web-pharmacy-coop`(App, FederationPolicy, CooperativeBusinessOperator 등), operator-core-ui 8 import | 웹 1 | API cooperative | 운영(최신 커밋 #1871) | Extension UI | `apps/web` 협업체 업무공간 | 설계 원칙만 도입(협업체 문서가 없으면 공통 약관을 보여 주는 대체 규칙 등 화면 규칙만) |

## 7. 펀딩·캠페인·모집

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| market-trial(유통참여형 펀딩) | `PK/market-trial/src`(entities: market_trials·participants·decisions·forums, services, manifest·lifecycle), `/api/market-trial`, `/api/v1/neture/operator/market-trial`, `AS/services/funding/*`(결제·보상 기록 action-log) | 17 파일 | payment-core, action-log-core, forum | 운영(패키지 엔티티·서비스 사용, manifest 는 죽음) | 패키지 = Core, 운영자·결제는 api-server Extension | `fundings`, `funding_participants/entries/accounts/notices`(R/modules/cooperation.ts: "참여 의사만, 입금·환불은 운영자가 기록") | Retail 기존 구현 유지(Retail 은 결제 없는 참여 등록으로 의도적으로 축소) |
| 캠페인 | `AS/modules/campaign/*`(campaign.register.ts:14-15, 결제 `campaign-payment.service.ts:15` payment-core 사용, 환불 대사·알림·자격) | 라우트 2 | payment-core, neture | 운영(campaign.neture.co.kr) | neture Extension | `campaigns`, `campaign_participations/messages`, `creator_profiles`(R/modules/cooperation.ts) | Retail 기존 구현 유지(결제 연동부는 도입 불필요) |
| 판매 매장 모집 | `AS/modules/neture/services/seller-recruitment.service.ts`, `SellerRecruitment(Application).entity.ts`, `recruitment-supply-price.service.ts` | neture 내부 | offer, neture-pharmacy | 운영 | neture Extension | `recruitments`, `recruitment_applications`(승인 시 취급상품 추가, 주문·결제 없음) | Retail 기존 구현 유지 |

## 8. 결제·구독

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| payment-core 패키지 | `PK/payment-core/src`(PaymentCoreService, PaymentRepository·ProviderAdapter·EventPublisher 인터페이스, `payment_event_logs`), 어댑터 `AS/services/payment/adapters/{Toss…,TypeORM…,EventHub…}` | 19(어댑터 3, store-entitlement 2, campaign 1, b2b 1, 시험) | Toss | 운영 | **포트/어댑터로 잘 분리된 Core**. "결제 사실만 확인, 후처리는 Extension" | `R/billing/{service,toss,crypto}.ts`(810줄: 정기결제·인상 동의·지원사업 0원·멱등 청구), `payments`, `payment_refunds` | 설계 원칙만 도입("결과 불명확(outcome unknown)" 오류 분리 `isProviderOutcomeUnknown`·결제 이벤트 로그 표·공급자 어댑터 인터페이스 개념만. Retail 결제는 구독 하나라 패키지 불필요) |
| PaymentEventHub | `AS/services/payment/PaymentEventHub.ts`(EventEmitter, payment.completed 등 5종) | 3 파일(B2B 핸들러, 퍼블리셔 어댑터) | — | 운영(B2B 결제 한정) | Core 허브 + Extension 구독 | 없음(같은 트랜잭션에서 직접 처리) | 도입 불필요(프로세스 내 EventEmitter 는 재시작 시 유실. Retail 은 트랜잭션·작업 대기열 방식 유지) |
| 매장 유료 이용권 | `AS/modules/store-entitlement/*`(org+serviceKey 이용권 `store_paid_feature_entitlements`, 플랜 카탈로그, 구독 결제·환불 복구·만료 알림) `/api/v1/store-entitlements` | 라우트 1 | payment-core | 부분(플랜 1개 FOREIGN_VISITOR_SALES_SUPPORT 만 활성, 나머지 reserved) | 이용권 = Core, 플랜 = Extension | `subscriptions` 단일 구독 + `service-gate.ts`(제한 중 조회·해지만) | Retail 기존 구현 유지(ADR-0001: 기능별 유료 권한 두지 않음. 결제 복구·환불 대사 작업 패턴만 필요 시 참고) |

## 9. 알림·이메일

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| mail-core | `PK/mail-core/src`(MailService, transport, template, `smtp_settings`·`email_logs`), `AS/services/email.service.ts`(얇은 감싸개), `/api/v1/admin/mail-status` | 3 import, EmailService 참조 18 | nodemailer(미확인) | 운영 | Core | `R/mail/{mailer,outbox,templates}.ts`(트랜잭션 대기열, 5회 재시도, 수신 설정) | Retail 기존 구현 유지(Retail outbox 가 더 안전: 업무 취소 시 메일도 없음) |
| 알림 표·서비스 | `AS/entities/Notification.ts:92`, `AS/services/NotificationService.ts`(26 파일), `/api/v1/notifications`, `/api/operator`(운영자 알림) | 26 | users | 운영 | Core | `R/notify.ts`(사업체 알림 + 같은 트랜잭션 메일), `notifications`, `notification_seen`, `user_notices`, `R/modules/ops.ts`(운영자 알림·카카오) | Retail 기존 구현 유지 |
| NotificationEventHub | `AS/services/forum/NotificationEventHub.ts`(forum 폴더에 위치), 소비 8 파일(정산·youtube·문의함·협력업무) | 8 | EventEmitter | 운영 | Core 허브가 forum 아래 있음(위치 부적절) | 없음 | 도입 불필요(실시간 푸시 필요 시 향후 검토) |

## 10. 업무 기록

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| action-log-core | `PK/action-log-core/src`(`action_logs` 엔티티, 서비스, 미들웨어, 상태 `success|failed`, DB 제약은 마이그레이션 20270225…로 추가) | 17(neture 컨트롤러 5, service-legal, 운영자 배정·회원 콘솔, funding 기록 2, platform-credentials) | typeorm | 운영(일부 영역만) | Core | `R/audit.ts`(24줄, `audit_logs`: actor·org·action·target·detail), `ai_action_logs` | Retail 기존 구현 유지(이미 단일 audit() 함수. 실패도 남길지는 필요 시 `status` 열 추가 검토) |
| audit_logs | `AS/entities/AuditLog.ts:35`(89 파일 참조) | 89 | users | 운영 | Core(action_logs 와 **이중 기록 체계**) | `audit_logs` 하나 | 도입 불필요(반면교사: 기록 표 두 개를 두지 않는다) |

## 11. 관리자·운영자

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| operator-core | `PK/operator-core/src`(signal·threshold·action·layout) | 0 | — | 선언만 | — | — | 도입 불필요 |
| operator-ux-core | `PK/operator-ux-core/src`(OperatorDashboardLayout, list, form, member-list, service-switcher, sidebar) | 125(admin-dashboard 32, operator-core-ui 41, web-neture 25, web-store 15) | React | 운영 | Core UI | `apps/web/src/{shell,ui.tsx,tables.ts}`, DataTable·Field·useListQuery(CLAUDE.md 디자인 규칙) | Retail 기존 구현 유지(디자인 기준서·check-design 으로 이미 통제) |
| operator-core-ui | `PK/operator-core-ui/src/{dashboard,modules,common}`(274 파일) | 118(admin-dashboard 36, web-neture 46, web-lecture 19, coop 8) | operator-ux-core | 운영 | Core UI + 서비스별 modules | Retail 관리자 화면(`pages/Admin*.tsx`) | 설계 원칙만 도입("운영 화면 = 공통 목록/상세 틀 + 업무별 모듈" 구조만) |
| admin-ux-core | `PK/admin-ux-core/src` | 1(시험) | — | 선언만 | — | — | 도입 불필요 |
| admin-dashboard | `apps/admin-dashboard/src`(서비스 운영자 배정, 플랫폼 계정, pending-tasks, 보안 차단 IP 등 `/api/v1/admin/*` 다수 register-routes.ts:205-225) | 앱 1 | operator-ux-core, operator-core-ui | 운영 | 플랫폼 관리 Core | 관리자 주소 공간(`R/admin-auth.ts`, `platform_admins`), `R/modules/ops-alerts.ts` | Retail 기존 구현 유지 |
| operator-role-catalog | `AS/config/operator-role-catalog.ts`(부여 가능 역할 목록 `kpa:admin`…, 서버가 판정, 프런트 `apps/admin-dashboard/src/lib/operator-role-catalog.ts` 와 시험으로 일치 강제) | 서버 5 + 프런트 1 | security-core | 운영 | Core 규칙 + 서비스별 역할(Extension) | `platform_admins`(관리자 여부만) | 설계 원칙만 도입("부여 가능한 역할은 서버 목록이 판정, 프런트 목록과의 일치는 시험으로 강제" 원칙. Retail 운영자 역할을 세분화할 때 적용) |
| 처리 대기 모음 | `AS/routes/admin/pending-tasks.routes.ts` | 라우트 1 | 여러 표 | 운영 | Core | `R/modules/ops-alerts.ts`(지금 알림 목록) | Retail 기존 구현 유지 |

---

## 12. 종합 판단

1. **그대로 도입할 대상은 없다.** 기술 기반(Express/TypeORM ↔ Fastify/drizzle)이 다르고, 실제 쓰이는 약국 Core 는 대부분 api-server 안에 serviceKey·약국 기본값과 섞여 있다.
2. **"Retail에 맞게 수정 도입" 후보는 1건**: 다중 상품 식별자(`product_identifiers` 형, 정규화 값 인덱스). 실제 묶음·낱개 바코드 요구가 생길 때.
3. **"설계 원칙만 도입" 핵심 7가지**: ① 주문 행 생성 단일 함수(검사는 그 앞), ② 업종 속성은 side table(1:1 확장표)로 분리, ③ 결제 결과 불명확 오류 분리·결제 이벤트 로그, ④ capability 레지스트리 + org별 켜기 행(유료 연결 금지), ⑤ 역할 부여 목록은 서버 판정 + 프런트 일치 시험, ⑥ 같은 (user, role) 활성 행 1개 부분 유니크·이력 보존, ⑦ 매장 주소 변경 이력·은퇴 주소 재사용 금지.
4. **반면교사(도입하지 않을 구조)**: 같은 표 이중 엔티티(`organizations`), 기록 표 이중화(`action_logs`·`audit_logs`), v1/v2 병행 승인, 프로세스 내 EventEmitter 허브, 공급자 서비스(neture)가 상품 원장 Core 를 소유하는 경계 역전, 은퇴 서비스 설정 잔존(security-core cosmetics), 레거시 중복 마운트(`/api/auth`).
5. **확정 정책과 충돌하는 약국 기능**: B2B 결제 연동 발주(PaymentEventHub·b2b-checkout), 매장 기능별 유료 이용권(store-entitlement). Retail 에 들이지 않는다.
6. **향후 검토**: 매장 B2C 정책(store-policy), 실시간 알림 푸시.

## 미확인

- `product_drug_extensions`·`service_audience_policies` 의 정확한 소비처 수.
- mail-core 전송 라이브러리 종류.
- `platform_store_policies` 의 실제 운영 데이터 유무(코드상 라우트만 확인).
- Retail 매장 공개 화면의 교환·반품 정책 표시 여부.
- 각 기능의 약국 운영 DB 실사용량(코드만 확인, 운영 데이터는 보지 않음).

# 3부. 업무 영역 B (콘텐츠·화면·사이니지·태블릿·QR·자료·커뮤니티·교육·AI·MCP·파일 이해·HUB·UI·프런트엔드·공통 계약)


- 대상: `o4o-platform` @ `6660979b` (읽기 전용). 비교: `o4o-retail`.
- 소비처 수: 패키지 실제 이름(`@o4o/…`, `@o4o-apps/…`, `@o4o-extensions/…`)으로 import 하는 파일 수(자기 패키지 제외, **시험 파일 포함**). 라우트 수는 `router.get/post…` 줄 수 기준 근사치.
- 공통 사실: 약국의 변이 처리는 거의 모두 **`serviceKey`(KPA·K-Cosmetics·Neture 등) + 주입형 API(래퍼가 함수 주입) + capability 맵**이다. 플러그인 로더·manifest 는 동작하지 않는다(`apps/api-server/src/app-manifests/appsCatalog.ts` 는 목록일 뿐). Retail 의 변이 축은 **사업체 종류(store/supplier/cooperative) + 업무 공간(서브도메인, `packages/shared/src/spaces.ts`) + 권한 키(`requireOrg(ctx, req, 'ai.use')`)** 이다.

---

## 1. 콘텐츠 (cms-core, content-core, 제작 흐름, 매장 콘텐츠)

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| cms-core 엔티티(CmsContent·Slot) | `packages/cms-core/src/entities`, `apps/api-server/src/routes/cms-content/*` (`/api/v1/cms`, `register-routes.ts:1091`) | 14 파일(api-server 전용) | TypeORM | 운영(엔티티·라우트만) | Core=엔티티·slot. 서비스 구분은 `serviceKey` 컬럼·alias | `apps/api/src/modules/content.ts`(자료함 `/api/org/contents`), `packages/shared/src/content.ts` | Retail 기존 구현 유지(Retail 쪽이 원본/사본/자체 3구분·버전·멱등성까지 이미 갖춤) |
| cms-core lifecycle·manifest·view-system·CPT | `packages/cms-core/src/{lifecycle,manifest.ts,view-system}` | 0 (admin-dashboard `content.routes.tsx:54` 주석: “CPT 테이블은 운영에 존재한 적 없음”) | — | 선언만/사실상 폐기 | Core 로 선언됐으나 미호출 | 없음 | 도입 불필요(죽은 코드) |
| content-core | `packages/content-core/src` (설명에 SKELETON) | 0 | — | 선언만 | — | 없음 | 도입 불필요 |
| 제작 흐름·문구 검사 | `modules/content-guard/product-description-guard*.ts`, `store-ai/services/content-ai-translation.service.ts`, `StoreMultilingualProductContent*` 엔티티 | api-server 내부 | ai-core | 운영 | 검사 규칙은 Core, 약사법 문구는 약국 특화 | `modules/store-channels.ts`(다국어 안내는 사람이 쓰거나 외부 AI 가 넣음, 내부 생성 없음) | 설계 원칙만 도입(“출처 근거 검사·과장 문구 차단” 규칙형 가드 아이디어만; 의약 규칙은 불필요) |

## 2. 화면 콘텐츠 (screen-content-core, ScreenSet resolver)

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| screen-content-core(순수 계약: 블록 타입·content_list 연산·저장 검증) | `packages/screen-content-core/src/index.ts`(1파일) | 1 (`packages/tablet-screen-set-editor`) + 서버가 같은 규칙 재확인(`store-public-screen-set-resolve.ts:115`) | 없음(React/DB 무의존) | 운영 | 순수 Core. 역할 차이 없음 | `packages/shared/src/content.ts` 의 `screenInput`·`screenItemInput`·`screenItemActive` | 설계 원칙만 도입(“프런트·서버가 같은 순수 계약 공유”는 Retail shared 패키지가 이미 같은 방식) |
| ScreenSet resolver(태블릿 runtime·QR landing 공용 단일 resolver) | `routes/platform/store-public/store-public-screen-set-resolve.ts`, `store-public-tablet-*.ts` | 태블릿 공개 runtime + `/qr/public/:slug` | cms·QR·상품 | 운영 | Core resolver 1개, 호출 경로 2개(문맥 유무로 분기) | `modules/public-pages.ts` `/pub/s/:key`(화면), `/pub/q/:code`(QR), `/pub/c/:key` | Retail에 맞게 수정 도입(“화면·QR 이 같은 resolver 를 쓰고 원본 복사 안 함” 원칙을 public-pages 정리 시 반영) |
| tablet-screen-set-editor | `packages/tablet-screen-set-editor` | 14 파일 | screen-content-core, tablet-kiosk-core | 운영 | API 를 `ScreenSetBuilderApi` 로 주입 | `apps/web/src/pages/Content.tsx`(화면 편집) | Retail 기존 구현 유지(단계형 편집기는 과함) |

## 3. TV·디지털 사이니지

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| digital-signage-core 엔티티(media·playlist·schedule·template) | `packages/digital-signage-core/src/backend` | 14 파일(전부 `routes/signage/*` repository·service·시험) | TypeORM | 운영(엔티티만 패키지) | 패키지=엔티티, 로직은 api-server | `screens` (SCREENS_MAX=20, SCREEN_ITEMS_MAX=50, 요일·시간대) | 설계 원칙만 도입 |
| 사이니지 API | `routes/signage/signage.routes.ts`(약 53 라우트), `signage-public.routes.ts`(5), `/api/signage/:serviceKey` (`register-routes.ts:1128,1137`), `community-signage.routes.ts` | web-store 32·web-pharmacy-business 3 파일(playlist 기준) | `validateServiceKey` | 운영 | 변이=URL `:serviceKey`. 운영자 강제 콘텐츠(forced)·전역 콘텐츠 | `modules/content.ts` `/api/org/screens*` | 향후 검토(재생목록·스케줄·강제 배포는 공급자→매장 배포 수요가 확인되면) |
| 플레이어 화면 | `packages/store-ui-core/src/components/signage/*`, `signageHelpers.ts` | web-store | store-ui-core | 운영 | — | `/pub/s/:key` 서버 렌더 화면 | Retail 기존 구현 유지(링크형 영상만 허용, 단순·안전) |

## 4. 태블릿·QR

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| tablet-kiosk-core(UI: 둘러보기·상세·관심 대기열·대기 영상) | `packages/tablet-kiosk-core/src/*`(13) | 40 파일(web-store 대부분, web-pharmacy-business, store-ui-core) | React | 운영 | “서비스 래퍼가 API 함수 주입”(package 설명) → 서비스 차이는 래퍼 | `/pub/s/:key` + 직원 호출(`consultTopics`, `packages/shared/src/channels.ts`) | 설계 원칙만 도입(API 주입형 UI 경계; Retail 은 서버 렌더라 코드 이식 불필요) |
| 태블릿 서버 | `createStoreTabletRoutes` (`/api/v1/store`, `register-routes.ts:420`), `StoreTablet`·`StoreTabletDisplay` 엔티티 | api-server | ScreenSet resolver | 운영 | — | store-channels 직원 호출 | Retail 기존 구현 유지 |
| QR landing_type | `StoreQrCode`·`StoreQrPlacement`·`StoreQrScanEvent`, 마이그레이션 `20270207000000-AddScreenSetQrLandingContract.ts`(`landing_type='screen_set'`, 화면당 QR 1개 partial unique), `services/store/store-qr-placement.service.ts` | api-server·web-store(QR 관련 269 web 파일, 키워드 기준) | cms·screen set | 운영 | landing_type 으로 대상 분기(상품·콘텐츠·화면·링크) | `qrTargetTypes=['content','product','link']`, `/api/org/qr-codes*`, 관리자 승인 `/api/admin/qr-codes/:code/:decision` | Retail에 맞게 수정 도입(대상에 `screen` 추가 + “대상당 QR 1개” 유일 제약, 스캔 이벤트 집계) |

## 5. 자료 관리·복사

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| asset-copy-core(Resolver 패턴 스냅샷 엔진) | `packages/asset-copy-core/src`(`AssetCopyService`, `ContentResolver`, `BaseResolver`, `createAssetCopyController`) | 29 파일(api-server) | TypeORM | 운영 | Core=복사 엔진·권한 검사 인터페이스, Extension=resolver(`modules/asset-snapshot/resolvers/kpa-asset.resolver.ts`, `community-signage.resolver.ts`) | `content.ts:402~` 공유 자료 가져오기(사본 생성 시 이미지도 복제, `copiedFrom` 메타) | 설계 원칙만 도입(“원천별 resolver + 공통 복사 엔진”은 원천이 3종 이상 될 때 의미. 지금은 원칙만) |
| store-asset-policy-core(스냅샷 정책·강제 섹션·필터 UI) | `packages/store-asset-policy-core/src` | 5 파일(web-store) | React | 운영(부분) | 정책 타입+UI | 콘텐츠 이용 권리 `contentRightsInput`, 상태 draft/ready/archived | Retail 기존 구현 유지 |
| 미디어 라이브러리 | `modules/media/*`, `/api/v1/platform` (`register-routes.ts:914`) | api-server | GCS | 운영 | — | `/api/org/content-assets`(2MB·사업체당 200MB, `storage.ts`) | Retail 기존 구현 유지 |

## 6. 커뮤니티

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| forum-core | `packages/forum-core`(55), `routes/forum/forum.routes.ts`(33), `service-forum.routes.ts`(36), `forum.ai.routes.ts`, `forum.recommendation.routes.ts` | 33 파일(api-server 31, web-neture, web-pharmacy-business); 프런트 forum 사용 web-neture 63 등 | TypeORM, ai-core(포럼 AI) | 운영 | Core=글·댓글·분류·태그, 서비스별=`service-forum` | `modules/community.ts`(포럼·글·댓글·좋아요·신고·포럼 개설 요청·회원·공지 article·운영자 검토) | Retail 기존 구현 유지(기능 범위 동등, 더 단순) |
| organization-forum | `packages/organization-forum` | 0 (appsCatalog·시험만) | — | 선언만(폐기) | Extension 선언 | 없음 | 도입 불필요 |
| forum-cosmetics | `packages/forum-cosmetics` | 0 | — | 선언만 | 업종 Extension | 없음 | 도입 불필요 |
| 커뮤니티 AI(뉴스·포럼 요약) | `services/community/community-forum-ai.service.ts`, `community-news-ai.service.ts`(AiBusinessExtension 구현) | api-server | ai-core | 운영 | Extension | 없음(외부 AI 가 읽기만) | 향후 검토 |

## 7. 교육

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| lms-core | `packages/lms-core`, `modules/lms/*`, `/api/v1/lms` (`register-routes.ts:157`) | 24 파일(api-server); 프런트 web-lecture 33 등 | education-extension, interactive-content-core | 운영 | Core=강의·차시 | 없음(커뮤니티 article 이 자료 역할) | 향후 검토(매장 직원 교육 수요 확인 후) |
| education-extension(수강·진도·수료·출석) | `packages/education-extension` | 2 | lms-core | 운영(부분) | Extension | 없음 | 향후 검토 |
| organization-lms | `packages/organization-lms` | 0 (`neture-asset-mount-and-dead-package-residue.spec.ts` 가 잔재 검사) | — | 폐기 | Extension 선언 | 없음 | 도입 불필요 |
| interactive-content-core(퀴즈·설문·묶음) | `packages/interactive-content-core` | 5 (lms-core 4, api 엔티티 등록) | TypeORM | 부분 | Core | 없음 | 향후 검토 |
| 약사 연수 평점 등 | `routes/pharmacist-qualifications.routes.ts`, `modules/credit` | — | — | 운영 | 약국 특화 | — | 도입 불필요 |

## 8. AI·업무 자동화

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| ai-core 계약(`AiBusinessExtension{id, operation:'read'\|'draft', prepare, parse}`, `AiExecutionContext`, `AiFunding`) | `packages/ai-core/src/contracts/ai-extension.contract.ts`, `orchestration/run-extension.ts` | 38 파일(api-server); 구현체 약 9 (`store-ai/content-translation.extension.ts`, `neture-pharmacy/consultation-*.extension.ts`, `community-*`, `services/ai-extensions/*.extension.ts`, `workspace-ai/workspace-answer.extension.ts`) | 공급자 어댑터 | 운영 | Core=계약·실행·로그 메타, Extension=업무별 prepare/parse. 권한·공급자 설정은 host | `apps/api/src/ai/{gemini,tools,pending,knowledge,voice}.ts`, `modules/ai.ts` | Retail에 맞게 수정 도입(“업무 확장 = prepare/parse + 실행 문맥 + 원문 미기록 로그” 계약을 `packages/shared/src/ai.ts` 수준으로 작게) |
| ai-core orchestration(prompt-composer·action-mapper·provider) | `packages/ai-core/src/orchestration/*` | api-server | — | 운영(부분) | Core | `ai/tools.ts`(도구 정의·권한별 노출) | 설계 원칙만 도입 |
| ai-policy(쿼터 예약·과금·단가 관측) | `modules/ai-policy/ai-quota.service.ts`, `quota-reservation-sql.ts`, `ai-billing.service.ts`, `ai-pricing*.ts` | api-server | DB | 운영 | Core(정책) | `modules/ai.ts:50` 월 요청 수 한도(`AI_QUOTA`), 운영자 단가·사용량 화면 | Retail에 맞게 수정 도입(“호출 전 예약→성공 시 확정” 방식만 가져와 동시 요청 초과 방지) |
| 사내 AI 도구·업무 대행 | `services/ai-tools/*`(work-agent·DOM·UIA 실행 계약 등 20+), `services/workspace-ai/*`, `copilot/*` | api-server | local agent | 부분(일부 V0) | 약국 사이트·프로그램 특화 다수(`pharmacy-web-executor.ts`) | `ai/tools.ts` + 승인 대기(`ai/pending.ts`, `/api/me/ai-pending`) | Retail 기존 구현 유지(“AI 는 제안, 사람이 승인” 구조가 더 단순·안전) |
| 로컬 에이전트 | `tools/o4o-local-agent/src/*.mjs`(등재 action 만, `.ps1` 5개, 창 1개 안 클릭·입력), `tools/o4o-chrome-extension`, `/api/local-agent` (`register-routes.ts:493`) | 프런트 13·api 44 파일(키워드) | Windows UIA, Chrome 확장 | 부분(V0 다수) | Core=allowlist·중계, 약국 프로그램 연동(`pharmacy-sync.mjs` 등)은 특화 | `apps/pc-agent/agent.mjs`(569줄), `windows/*.ps1`, `modules/pc.ts` | 설계 원칙만 도입(“코드에 없는 것은 설정으로도 못 켬” 금지 목록·allowlist 문서화 방식. 브라우저 DOM·컴퓨터 사용은 불필요) |

## 9. 외부 AI·MCP

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| 외부 AI MCP 서버 | `modules/external-ai/mcp/mcp.routes.ts`(`/api/external-ai/mcp`), `contracts.ts`(`toolSchemas`, `writeTools`), `tools/*`(store-work·pc·order-slip·campaign·hospital·news 등), `mcp/{capacity-limits,input-validation,output-schemas,tool-call-log}.ts` | `register-routes.ts:261`; 도구 약 60여 개(설명 사전 기준, 정확 수 미확인) | `@modelcontextprotocol/sdk`, OAuth | 운영 | Core=OAuth·용량 제한·입력 번역·출력 스키마·호출 기록, Extension=도메인 어댑터(`adapters/{store,supplier,community,organization}.adapter.ts`, `registry.ts`) | `apps/api/src/mcp.ts`(registerTool 약 34개), `mcp-reference.ts` | Retail에 맞게 수정 도입(어댑터 registry 로 도구를 업무 공간별로 분리 + 출력 스키마·호출 기록·용량 제한을 공통층으로) |
| ChatGPT 앱 위젯·작업 안내 | `external-ai/widgets/result-list-widget.ts`, `work-guides/*` | MCP | — | 운영 | Extension | `apps/web/src/pages/chatgpt-guide.ts`, `AiConnections.tsx` | 향후 검토(위젯) |
| 운영자 central-ai(OAuth·도구 등록) | `modules/central-ai/*`, `/api/v1/operator/central-ai` | api-server | — | 운영 | 운영자 전용 | 없음 | 향후 검토 |

## 10. 파일 이해

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| file-understanding-core(decode·profile·fingerprint·normalize·contract) | `packages/file-understanding-core`(7) | 8 파일(api-server: `services/ai-tools/file-understanding/*`, `structured-file-understanding.ts`) | 없음(AI·DB·DOM 무의존) | 운영(서버만; 설명과 달리 브라우저 소비처 0) | 순수 Core, 구조 추론(AI)은 api 쪽 | `apps/web/src/sheet.ts`, `ExcelImport.tsx`, `SupplierImport.tsx`, `packages/shared/src/pc.ts` | Retail에 맞게 수정 도입(엑셀 열 지문·정규화를 shared 순수 함수로 모아 웹·PC 에이전트가 같이 쓰도록) |

## 11. HUB

| 항목 | 약국 코드 위치 | 소비처 | 의존성 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|---|
| hub-core(역할별 카드 배치·signal-adapter) | `packages/hub-core/src` | 0 (`store-ui-core/StoreHomeShell.tsx:15` 은 주석만) | — | 선언만(미사용) | Core 선언 | — | 도입 불필요 |
| HUB 콘텐츠 API | `modules/hub-content/*`(`/api/v1/hub`), `/api/v1/platform/hub` | api-server, 프런트 hub 키워드 148 파일 | cms·QR | 운영 | 서비스별 hub 페이지 | `pages/MyHome.tsx`, `shell/places.ts`(갈 수 있는 공간 목록) | Retail 기존 구현 유지 |

## 12. 공통 UI·디자인 (간략)

| 항목 | 약국 코드 위치 | 소비처 | 운영 상태 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|
| `@o4o/ui` | `packages/ui` | 232 | 운영 | `apps/web/src/ui.tsx`, `parts/*` | Retail 기존 구현 유지(디자인 기준서 V1 확정) |
| appearance-system(토큰 SSOT 선언) | `packages/appearance-system` | 1(admin-dashboard) | 부분 | `styles/tokens.css`, `apps/api/src/design/tokens.ts` | Retail 기존 구현 유지 |
| shared-space-ui | `packages/shared-space-ui` | 131 | 운영 | 커뮤니티 화면 | Retail 기존 구현 유지 |
| store-ui-core(레이아웃·메뉴·capability 맵) | `packages/store-ui-core/src/config/{storeMenuConfig,menuCapabilityMap}.ts` | 65 | 운영 | `shell/workspaceMenu.tsx` | 설계 원칙만 도입(“메뉴 고정 축 + 서비스별 활성화, 데드링크 0” 규칙) |

## 13. 프런트엔드 서비스 구조

| 항목 | 약국 코드 위치 | 소비처 | 운영 상태 | Core/Extension 경계 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|---|
| 서비스별 앱 8개 + admin | `services/web-{store(455 tsx),neture(426),pharmacy-business(80),lecture(59),kpa-branch(43),pharmacy-coop(21),partner(14),account(8)}`, `apps/admin-dashboard` | — | 운영 | 공통은 패키지(ui·store-ui-core·shared-space-ui·auth-*), 서비스 차이는 앱 단위 | 한 앱(`apps/web`)이 호스트(서브도메인)로 공간을 나눔(`spaces.ts`, `http/spaces.ts`) | Retail 기존 구현 유지(앱 분할은 중복·버전 어긋남 비용이 큼) |
| serviceContext | `services/web-store/src/lib/serviceContext.ts`(web-store 109·pharmacy-business 3 파일) | web-store | 운영 | 한 앱 안에서 활성 서비스키 전환(KPA/K-Cosmetics) | 업무 공간 + 사업체 전환(`places.ts`) | 설계 원칙만 도입 |

## 14. 공통 유틸리티·업무 계약

| 항목 | 약국 코드 위치 | 소비처 | 운영 상태 | Retail 대응 | 제안 분류(이유) |
|---|---|---|---|---|---|
| `@o4o/types` | `packages/types` | 194 | 운영 | `packages/shared/src/*`(zod 스키마+타입) | Retail 기존 구현 유지(zod 단일 계약이 더 강함) |
| `@o4o/api-types`(OpenAPI 자동 생성) | `packages/api-types` | 0 | 선언만 | 없음 | 도입 불필요 |
| `@o4o/utils` | `packages/utils` | 3(admin-dashboard) | 부분 | 각 모듈 내부 | 도입 불필요 |
| `@o4o/error-handling` | `packages/error-handling` | 94 | 운영 | `apps/api/src/http/errors.ts`(`AppError`), `ai/knowledge.ts` `recoveryFor` | Retail 기존 구현 유지 |

---

## 요약 판단

- **실제로 살아 있는 Core**: tablet-kiosk-core, asset-copy-core(+resolver), forum-core, lms-core, ai-core, file-understanding-core, screen-content-core, external-ai MCP 공통층. 모두 “패키지=순수 계약/엔티티, 업무 로직=api-server, 서비스 차이=`serviceKey`·주입 API”.
- **죽은 선언**: cms-core 의 CPT/lifecycle/manifest, content-core, hub-core, organization-forum, organization-lms, forum-cosmetics, api-types (도입 불필요).
- **Retail 도입 우선 후보(수정 도입)**: ① AI 업무 확장 계약(prepare/parse+실행 문맥+메타 로그), ② MCP 어댑터 registry·출력 스키마·호출 기록·용량 제한, ③ QR 대상에 화면 추가+대상당 1개 제약, ④ AI 쿼터 예약 방식, ⑤ 파일 이해 순수층을 shared 로.
- **미확인**: MCP 도구 정확한 개수, 각 V0 자동화 기능의 실제 운영 사용량, education-extension 실제 데이터 존재 여부, store-asset-policy-core 의 운영 화면 노출 범위.
